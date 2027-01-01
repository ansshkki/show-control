import { promises as fs } from 'node:fs';
import path from 'node:path';
import { BrowserWindow, session as sessions, type NativeImage } from 'electron';
import type { DeckReport, HtmlItem } from '../shared/types';
import { JS } from './deckscript';
import { newId } from './files';
import { deckUrl, lockDown, preload } from './pages';
import { handleDeck } from './protocol';
import { sleep, within } from './util';

type Check = DeckReport['checks'][number];
export interface DeckTest { report: DeckReport; slides: { title: string; notes: string }[]; thumbs: Shot[] }
/** A small picture for lists and a sharp one for large views. */
export interface Shot { small: Buffer; big: Buffer }
const shotOf = (i: NativeImage): Shot => ({ small: i.resize({ width: 480, quality: 'best' }).toJPEG(84), big: i.toJPEG(88) });

/** True when every pixel is practically the same colour. */
export function isBlank(img: NativeImage) {
  const s = img.resize({ width: 160 }).toBitmap();
  const lo = [255, 255, 255], hi = [0, 0, 0];
  for (let i = 0; i < s.length; i++) {
    const c = i % 4;
    if (c === 3) continue;
    if (s[i] < lo[c]) lo[c] = s[i];
    if (s[i] > hi[c]) hi[c] = s[i];
    if (hi[c] - lo[c] > 12) return false;
  }
  return true;
}
export function difference(a: NativeImage, b: NativeImage) {
  const x = a.resize({ width: 160, height: 90 }).toBitmap(), y = b.resize({ width: 160, height: 90 }).toBitmap();
  let d = 0; for (let i = 0; i < x.length; i++) d += Math.abs(x[i] - y[i]);
  return d / x.length / 255;
}
/** Equal, except that running timers may have moved on a little. */
export function similar(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 3 || (a > 1e11 && Math.abs(a - b) < 60000);
  if (a && b && typeof a === 'object' && typeof b === 'object') { const k = Object.keys(a), j = Object.keys(b); return k.length === j.length && k.every((x) => similar((a as never)[x], (b as never)[x])); }
  return a === b;
}

class Bench {
  win: BrowserWindow;
  private frame: NativeImage | null = null;
  private frames = 0;
  errors: string[] = [];
  contacts = new Set<string>();
  external = new Set<string>();
  constructor(item: HtmlItem, projectDir: string) {
    const s = sessions.fromPartition(`test-${newId()}`);
    lockDown(s, { testing: true, onExternal: (u, isStatic) => (isStatic ? this.external : this.contacts).add(u.slice(0, 300)) });
    handleDeck(s, item.id, () => path.join(projectDir, item.dir));
    this.win = new BrowserWindow({ show: false, width: 1920, height: 1080, useContentSize: true, webPreferences: { session: s, preload: preload('deck'), offscreen: true, sandbox: true, contextIsolation: true, backgroundThrottling: false } });
    this.win.setContentSize(1920, 1080); // creation limits the window to this computer's screen, resizing does not
    const wc = this.win.webContents;
    wc.setAudioMuted(true);
    wc.on('paint', (_e, _dirty, image) => { this.frame = image; this.frames++; });
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => { if (!e.url.startsWith(`showdeck://${item.id}/`)) e.preventDefault(); });
    wc.on('console-message', (e) => { if (e.level === 'error' && this.errors.length < 20 && !/ERR_BLOCKED_BY_CLIENT/.test(e.message)) this.errors.push(e.message.slice(0, 300)); });
  }
  run<T>(code: string, ms = 5000) { return within(this.win.webContents.executeJavaScript(code, true) as Promise<T>, ms); }
  /** Asks for a new frame first. The last one could still show the slide before. */
  async shot(): Promise<NativeImage> {
    const from = this.frames, end = Date.now() + 3000;
    this.win.webContents.invalidate();
    while (this.frames < from + 2 && Date.now() < end) { await sleep(20); if (this.frames === from + 1) this.win.webContents.invalidate(); }
    if (!this.frame || this.frames === from) throw new Error('no picture');
    return this.frame;
  }
  async open(item: HtmlItem, query: string) { await within(this.win.loadURL(deckUrl(item, query)), 20000).catch((e) => { if (e.code !== 'ERR_ABORTED') throw e; }); }
  async ready() { for (let i = 0; i < 100; i++) { if (await this.run<boolean>(JS.isReady, 3000)) return true; await sleep(100); } return false; }
  close() { if (!this.win.isDestroyed()) this.win.destroy(); }
}

export async function testDeck(item: HtmlItem, projectDir: string, onProgress?: (f: number) => void, signal?: AbortSignal): Promise<DeckTest> {
  const checks: Check[] = [], thumbs: Shot[] = [];
  let slides: DeckTest['slides'] = [];
  const add = (id: string, ok: boolean, x: Partial<Check> = {}) => { checks.push({ id, ok, ...(ok ? {} : x) }); return ok; };
  const b = new Bench(item, projectDir);
  const all = [b];
  const finish = async (): Promise<DeckTest> => {
    const pass = (id: string) => checks.some((c) => c.id === id) && checks.filter((c) => c.id === id).every((c) => c.ok);
    if (!thumbs.length) { const s = await b.shot().catch(() => null); if (s && !s.isEmpty()) thumbs.push(shotOf(s)); }
    all.forEach((x) => x.close());
    return { slides, thumbs, report: { testedAt: Date.now(), presenter: ['ready', 'members', 'slides', 'steps', 'json', 'quiet'].every(pass), exactResume: pass('resume'), checks, errors: [...new Set(all.flatMap((x) => x.errors))].slice(0, 10), external: [...new Set(all.flatMap((x) => [...x.external, ...x.contacts]))] } };
  };
  try {
    await b.open(item, '?showdeck=preview');
    await sleep(400);
    let has = false;
    for (let i = 0; i < 15 && !has; i++) { has = await b.run<boolean>(JS.hasDeck).catch(() => false); if (!has) await sleep(100); }
    if (!add('ready', has && (await b.ready().catch(() => false)), { expected: 'window.ShowDeck exists and ready becomes true within 10 seconds', actual: has ? 'ready stayed false' : 'window.ShowDeck was not found' })) return finish();

    const d = JSON.parse(await b.run<string>(JS.describe)) as { version: unknown; missing: string[]; slides: DeckTest['slides'] | null; current: number };
    const okMembers = d.version === 1 && !d.missing.length && !!d.slides?.length;
    add('members', okMembers, { expected: 'version 1, every function, and a slides array that is not empty', actual: [d.version !== 1 && `version is ${String(d.version)}`, d.missing.length && `missing: ${d.missing.join(', ')}`, !d.slides?.length && 'slides is empty'].filter(Boolean).join('; ') });
    if (!okMembers) return finish();
    slides = d.slides!;
    await b.run(JS.countChanges);

    for (let i = 0; i < slides.length; i++) {
      signal?.throwIfAborted();
      onProgress?.((i / slides.length) * 0.6);
      const at = await b.run<number>(JS.goTo(i)).catch((e: Error) => e.message.slice(0, 120));
      await b.run(JS.settleSoon).catch(() => {});
      let img = await b.shot().catch(() => null);
      // An entrance animation may still be running; give it a moment before calling the slide blank.
      for (let k = 0; k < 6 && (!img || img.isEmpty() || isBlank(img)); k++) { await sleep(250); img = await b.shot().catch(() => null); }
      // Then let fades and entrances finish, so the picture shows the slide as guests will see it.
      for (let k = 0, was = 1; k < 5 && img && !img.isEmpty(); k++) {
        await sleep(100); const later = await b.shot().catch(() => null); if (!later) break;
        const moved = difference(img, later); img = later;
        // Settled, or a background that never stops: neither gets better by waiting.
        if (moved < 0.002 || (k > 0 && moved > was * 0.6)) break;
        was = moved;
      }
      const blank = !img || img.isEmpty() || isBlank(img);
      thumbs.push(img && !img.isEmpty() ? shotOf(img) : { small: Buffer.alloc(0), big: Buffer.alloc(0) });
      if (at !== i || blank) add('slides', false, { slide: i + 1, expected: `goTo(${i}) shows slide ${i + 1} and getCurrent() returns ${i}`, actual: at !== i ? `getCurrent() returned ${String(at)}` : 'the slide is blank' });
    }
    if (!checks.some((c) => c.id === 'slides')) add('slides', true);

    await b.run(JS.goTo(0));
    const c0 = await b.run<number>(JS.changes);
    // A slide can have several reveal steps, so keep pressing until the number moves.
    let moved = slides.length === 1, back = moved;
    for (let i = 0; i < 60 && !moved; i++) moved = (await b.run<number>(JS.next).catch(() => -1)) > 0;
    const c1 = await b.run<number>(JS.changes);
    for (let i = 0; i < 60 && moved && !back; i++) back = (await b.run<number>(JS.prev).catch(() => -1)) === 0;
    const fired = slides.length === 1 || c1 > c0;
    add('steps', moved && back && fired, { expected: 'next() and prev() move between slides and fire showdeck:change', actual: !moved ? 'next() never left slide 1' : !back ? 'prev() did not return to slide 1' : 'showdeck:change was not fired' });

    const raw = await b.run<string>(JS.getState).catch(() => undefined);
    let jsonOk = false; try { jsonOk = typeof raw === 'string' && JSON.parse(raw) !== null; } catch { /* reported below */ }
    add('json', jsonOk, { expected: 'getState() returns JSON-safe data', actual: raw === undefined ? 'it returned nothing or threw an error' : 'it could not be converted to JSON' });

    await sleep(500);
    const sound = await b.run<boolean>(JS.soundOn).catch(() => false);
    add('quiet', !sound && !b.contacts.size, { expected: 'with showdeck=preview the page is silent and contacts no server', actual: [sound && 'sound was playing', b.contacts.size && `it contacted ${[...b.contacts].slice(0, 3).join(', ')}`].filter(Boolean).join('; ') });
    onProgress?.(0.7);

    if (jsonOk && okMembers) {
      const target = Math.min(slides.length - 1, Math.max(1, Math.floor(slides.length / 2)));
      const first = new Bench(item, projectDir); all.push(first);
      await first.open(item, ''); await first.ready();
      await first.run(JS.goTo(target)); await first.run(JS.next).catch(() => {});
      await sleep(900);
      const state = JSON.parse(await first.run<string>(JS.getState)), at = await first.run<number>(JS.current), before = await first.shot();
      first.close();
      onProgress?.(0.85);
      const second = new Bench(item, projectDir); all.push(second);
      await second.open(item, ''); await second.ready();
      const set = await second.run<boolean>(JS.setState(state)).catch(() => false);
      await sleep(900);
      const again = JSON.parse(await second.run<string>(JS.getState).catch(() => 'null')), at2 = await second.run<number>(JS.current).catch(() => -1), after = await second.shot();
      const same = similar(state, again), looks = difference(before, after) < 0.06;
      add('resume', set && at === at2 && same && looks, { slide: at + 1, expected: 'a freshly opened copy returns to the same slide, state and picture after setState()', actual: !set ? 'setState() failed' : at !== at2 ? `it opened on slide ${at2 + 1}` : !same ? 'the restored state was different' : 'the picture looked different' });
    }
    onProgress?.(1);
  } catch (e) {
    if (signal?.aborted) { all.forEach((x) => x.close()); throw e; }
    add('ready', false, { expected: 'the page answers within the time limit', actual: String((e as Error).message).slice(0, 200) });
  }
  return finish();
}

export async function fixPrompt(promptDir: string, r: DeckReport) {
  const [fix, full] = await Promise.all(['fix-v1.txt', 'convert-v1.txt'].map((f) => fs.readFile(path.join(promptDir, f), 'utf8')));
  const bad = r.checks.filter((c) => !c.ok);
  const rules = full.slice(full.indexOf('Add a global object'), full.indexOf('Return the complete'));
  return fix
    .replace('{{FAILURES}}', () => bad.map((c, i) => `${i + 1}. ${c.slide ? `Slide ${c.slide}: ` : ''}expected ${c.expected}. Actual: ${c.actual}.`).join('\n') || 'None.')
    .replace('{{ERRORS}}', () => r.errors.map((e) => `- ${e}`).join('\n') || 'None.')
    .replace('{{EXTERNAL}}', () => r.external.map((e) => `- ${e}`).join('\n') || 'None.')
    .replace('{{RULES}}', () => rules.trim() + '\n\nReturn the complete corrected HTML file, not a partial one.');
}
