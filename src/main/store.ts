import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

const sum = (s: string) => createHash('sha256').update(s).digest('hex');
const NAME = /^(\d{12})\.json$/;

/**
 * Crash-safe JSON storage. Every save is a new numbered file, written to a temporary name, flushed to
 * disk and then renamed, so the last good version is never touched. Loading walks back from the newest
 * file until one passes its checksum.
 */
export class VersionedStore<T> {
  private seq = 0;
  private queued: { value: T } | null = null;
  private running: Promise<void> | null = null;
  lastError: Error | null = null;

  constructor(private dir: string, private keep = 6) {}

  private async list(): Promise<number[]> {
    const names = await fs.readdir(this.dir).catch(() => [] as string[]);
    return names.map((n) => NAME.exec(n)?.[1]).filter((n): n is string => !!n).map(Number).sort((a, b) => b - a);
  }
  private file = (n: number) => path.join(this.dir, String(n).padStart(12, '0') + '.json');

  async load(valid: (v: unknown) => v is T): Promise<{ value: T; recovered: boolean } | null> {
    const seqs = await this.list();
    this.seq = Math.max(this.seq, seqs[0] ?? 0);
    for (let i = 0; i < seqs.length; i++) {
      try {
        const box = JSON.parse(await fs.readFile(this.file(seqs[i]), 'utf8'));
        if (typeof box.data !== 'string' || box.sum !== sum(box.data)) continue;
        const value: unknown = JSON.parse(box.data);
        if (valid(value)) return { value, recovered: i > 0 };
      } catch { /* damaged or half-written: try the one before it */ }
    }
    return null;
  }

  /** Never waits for the disk. Rapid saves collapse into the most recent one. */
  save(value: T): Promise<void> {
    this.queued = { value };
    this.running ??= this.drain().finally(() => { this.running = null; });
    return this.running;
  }
  async flush() { while (this.running) await this.running; }

  private async drain() {
    while (this.queued) {
      const { value } = this.queued;
      this.queued = null;
      try { await this.write(value); this.lastError = null; } catch (err) { this.lastError = err as Error; }
    }
  }
  private async write(value: T) {
    await fs.mkdir(this.dir, { recursive: true });
    if (!this.seq) this.seq = (await this.list())[0] ?? 0;
    const data = JSON.stringify(value);
    const target = this.file(++this.seq);
    const tmp = target + '.tmp';
    const h = await fs.open(tmp, 'w');
    try { await h.writeFile(JSON.stringify({ sum: sum(data), data })); await h.sync(); } finally { await h.close(); }
    await fs.rename(tmp, target);
    const names = await fs.readdir(this.dir);
    const old = (await this.list()).slice(this.keep).map((n) => path.basename(this.file(n)));
    const stray = names.filter((n) => n.endsWith('.tmp') && n !== path.basename(tmp));
    await Promise.all([...old, ...stray].map((n) => fs.rm(path.join(this.dir, n), { force: true })));
  }
}
