import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { access, constants, mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

// macOS only lets its own updater replace apps signed with a paid Apple certificate. So the app fetches the new copy
// itself, checks it against the published fingerprint, and a small script swaps the two once the app has closed.
const call = promisify(execFile);
export interface MacFile { url: string; sha512: string; size?: number }

/** `/Applications/Show Control.app`, or null when this copy can't be replaced: still in the disk image, or moved aside by macOS. */
export async function bundleOf(exe: string, writable = (f: string) => access(f, constants.W_OK)): Promise<string | null> {
  const app = path.posix.resolve(exe, '../../..');
  if (!app.endsWith('.app') || app.includes('/AppTranslocation/') || app.startsWith('/Volumes/')) return null;
  try { await writable(app); await writable(path.posix.dirname(app)); return app; } catch { return null; }
}
export const fileFor = (files: MacFile[], arch: string) => files.find((f) => f.url.endsWith(`-${arch}.zip`)) ?? null;

async function fingerprint(file: string) { const h = createHash('sha512'); await pipeline(createReadStream(file), h); return h.digest('base64'); }

/** Downloads, checks and unpacks the new app. Gives its path. */
export async function fetchMac(f: MacFile, base: string, dir: string, signal: AbortSignal, progress: (percent: number) => void, get: (url: string, o: { signal: AbortSignal }) => Promise<Response>) {
  await mkdir(dir, { recursive: true });
  const zip = path.join(dir, 'new.zip'), out = path.join(dir, 'new');
  // One that arrived before, but was not installed yet, is used again.
  if ((await fingerprint(zip).catch(() => '')) !== f.sha512) {
    const r = await get(`${base}/${f.url}`, { signal });
    if (!r.ok || !r.body) throw new Error(`download ${r.status}`);
    const all = Number(r.headers.get('content-length')) || f.size || 0; let got = 0;
    await pipeline(Readable.fromWeb(r.body as never), new Transform({ transform(c: Buffer, _e, cb) { got += c.length; if (all) progress(Math.min(100, Math.round((got / all) * 100))); cb(null, c); } }), createWriteStream(zip), { signal });
    if ((await fingerprint(zip)) !== f.sha512) { await rm(zip, { force: true }); throw new Error('the download is damaged'); }
  }
  await rm(out, { recursive: true, force: true });
  await call('/usr/bin/ditto', ['-x', '-k', zip, out]);
  const name = (await readdir(out)).find((n) => n.endsWith('.app')); if (!name) throw new Error('no app inside');
  await call('/usr/bin/codesign', ['--verify', '--deep', path.join(out, name)]);
  return path.join(out, name);
}

/** Waits for the app to close, swaps the copies and opens the app. If anything fails, the old one comes back. */
export const SWAP = `pid="$1"; app="$2"; new="$3"; dir="$4"; open="$5"
n=0; while kill -0 "$pid" 2>/dev/null && [ $n -lt 300 ]; do sleep 0.1; n=$((n+1)); done
kill -0 "$pid" 2>/dev/null && exit 1
rm -rf "$dir/old"
if mv "$app" "$dir/old"; then
  if mv "$new" "$app"; then rm -rf "$dir"; else rm -rf "$app"; mv "$dir/old" "$app"; fi
fi
"$open" "$app"
`;
export function swapMac(app: string, fresh: string, dir: string, pid = process.pid) {
  spawn('/bin/sh', ['-c', SWAP, 'swap', String(pid), app, fresh, dir, '/usr/bin/open'], { detached: true, stdio: 'ignore' }).unref();
}
