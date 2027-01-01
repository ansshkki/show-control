import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const newId = () => randomUUID().replace(/-/g, '').slice(0, 16);

export async function hashFile(file: string): Promise<string> {
  const h = createHash('sha256');
  await pipeline(createReadStream(file, { highWaterMark: 1 << 20 }), h);
  return h.digest('hex');
}

/** Copies in a stream and hashes on the way through, so a large video never sits in memory. */
export async function copyHashed(from: string, to: string, onBytes?: (n: number) => void, signal?: AbortSignal) {
  await fs.mkdir(path.dirname(to), { recursive: true });
  const h = createHash('sha256');
  let size = 0;
  const tap = new Transform({ transform(chunk, _e, cb) { h.update(chunk); size += chunk.length; onBytes?.(chunk.length); cb(null, chunk); } });
  const tmp = to + '.part';
  try {
    await pipeline(createReadStream(from, { highWaterMark: 1 << 20 }), tap, createWriteStream(tmp), { signal });
    await fs.rename(tmp, to);
  } catch (err) { await fs.rm(tmp, { force: true }); throw err; }
  return { size, sha256: h.digest('hex') };
}

/** Joins a relative path to a root and refuses anything that would escape it. */
export function safeJoin(root: string, rel: string): string | null {
  if (!rel || rel.includes('\0') || rel.includes('\\') || path.posix.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) return null;
  if (rel.split('/').some((s) => s === '..' || s === '.' || s === '')) return null;
  const full = path.resolve(root, ...rel.split('/'));
  const base = path.resolve(root);
  return full.startsWith(base + path.sep) ? full : null;
}

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
/** True when a file name can exist on Windows and macOS alike. */
export const portableName = (name: string) => !/[<>:"\\|?*\x00-\x1f]/.test(name) && !/[. ]$/.test(name) && !RESERVED.test(name);

export async function walk(dir: string, base = ''): Promise<{ rel: string; size: number }[]> {
  const out: { rel: string; size: number }[] = [];
  for (const d of await fs.readdir(path.join(dir, base), { withFileTypes: true }).catch(() => [])) {
    const rel = base ? `${base}/${d.name}` : d.name;
    if (d.isSymbolicLink()) continue;
    if (d.isDirectory()) out.push(...(await walk(dir, rel)));
    else if (d.isFile()) out.push({ rel, size: (await fs.stat(path.join(dir, rel))).size });
  }
  return out;
}
export async function freeSpace(dir: string) { const s = await fs.statfs(dir); return s.bavail * s.bsize; }
export const exists = (p: string) => fs.access(p).then(() => true, () => false);
