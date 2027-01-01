import type { Job } from '../shared/types';
import { newId } from './files';
import { log } from './log';

type Progress = (f: number, note?: string) => void;
interface Entry extends Job { run: (progress: Progress, signal: AbortSignal) => Promise<void>; abort: AbortController; heavy: boolean; lane: Lane }
type Lane = 'add' | 'back';
/**
 * Two queues side by side. Adding files never waits for slow work on files that are already there, such as
 * testing decks, matching loudness or converting. That slow work also waits while a show is running.
 */
export class Jobs {
  private list: Entry[] = [];
  private busy: Record<Lane, Entry | null> = { add: null, back: null };
  live = false;
  constructor(private changed: () => void, private failed: (label: string, e: Error) => void) {}

  add(label: string, run: Entry['run'], o: { itemId?: string; heavy?: boolean; cancellable?: boolean; back?: boolean; row?: Job['row'] } = {}): Promise<void> {
    return new Promise((done) => {
      const e: Entry = { id: newId(), label, progress: 0, cancellable: o.cancellable ?? true, itemId: o.itemId, row: o.row, heavy: o.heavy ?? false, lane: o.back || o.heavy ? 'back' : 'add', abort: new AbortController(), run: async (p, s) => { try { await run(p, s); } finally { done(); } } };
      e.abort.signal.addEventListener('abort', () => { if (this.busy[e.lane] !== e) done(); });
      this.list.push(e); this.changed(); void this.pump(e.lane);
    });
  }
  setLive(on: boolean) {
    this.live = on;
    const b = this.busy.back;
    if (on && b?.heavy) { b.abort.abort(); this.list.unshift({ ...b, abort: new AbortController(), progress: 0 }); } // starts again after the show
    if (!on) void this.pump('back');
  }
  private get working() { return [this.busy.add, this.busy.back].filter((x): x is Entry => !!x); }
  cancel(id: string) { const e = [...this.list, ...this.working].find((x) => x.id === id); if (!e) return; this.list = this.list.filter((x) => x !== e); e.abort.abort(); this.changed(); }
  cancelAll() { for (const e of [...this.list, ...this.working]) this.cancel(e.id); }
  get all(): Job[] { return [...this.working, ...this.list].map(({ id, label, progress, note, cancellable, itemId, row }) => ({ id, label, progress, note, cancellable, itemId, row })); }

  private async pump(lane: Lane) {
    if (this.busy[lane]) return;
    const i = this.list.findIndex((e) => e.lane === lane && !(this.live && e.heavy));
    if (i < 0) return;
    const e = this.list.splice(i, 1)[0];
    this.busy[lane] = e; this.changed();
    let last = 0;
    try { await e.run((f, note) => { e.progress = f; const news = note !== undefined && note !== e.note; if (news) e.note = note; if (news || Date.now() - last > 120) { last = Date.now(); this.changed(); } }, e.abort.signal); }
    catch (err) { if (!e.abort.signal.aborted) { log('job.failed', { reason: String((err as Error).message).slice(0, 80) }); this.failed(e.label, err as Error); } }
    this.busy[lane] = null; this.changed(); void this.pump(lane);
  }
}
