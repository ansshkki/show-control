import { appendFile, mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';

let dir = '';
let chain: Promise<unknown> = Promise.resolve();
export const logDir = () => dir;
export function initLog(d: string) { dir = d; }

/** Small rotating log. Call it with event names and codes only: never notes, page text, titles or addresses. */
export function log(event: string, data: Record<string, string | number | boolean | undefined> = {}) {
  if (!dir) return;
  const line = JSON.stringify({ at: new Date().toISOString(), event, ...data }) + '\n';
  chain = chain.then(async () => {
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, 'show-control.log');
    if ((await stat(file).catch(() => null))?.size! > 1e6) {
      await rename(file, path.join(dir, `show-control-${Date.now()}.log`));
      const old = (await readdir(dir)).filter((f) => /^show-control-\d+\.log$/.test(f)).sort().reverse().slice(4);
      await Promise.all(old.map((f) => rm(path.join(dir, f), { force: true })));
    }
    await appendFile(file, line);
  }).catch(() => {});
}
