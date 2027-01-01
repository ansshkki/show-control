// On a Mac: lets the finished app find a "newer" version on this computer, fetch it, and replace itself.
import { execFileSync } from 'node:child_process';
import { createReadStream, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { App, until } from '../e2e/lib.mjs';
const arch = process.arch, home = mkdtempSync(path.join(tmpdir(), 'apps-')), app = path.join(home, 'Show Control.app'), exe = path.join(app, 'Contents/MacOS/Show Control');
execFileSync('/usr/bin/ditto', [`release/mac${arch === 'arm64' ? '-arm64' : ''}/Show Control.app`, app]);
const yml = readFileSync('release/latest-mac.yml', 'utf8').replace(/^version: .*/m, 'version: 99.0.0');
const srv = createServer((q, r) => { const n = decodeURIComponent(q.url.split('?')[0].slice(1)); if (n === 'latest-mac.yml') return void r.end(yml); try { const f = path.join('release', path.basename(n)); r.setHeader('content-length', statSync(f).size); createReadStream(f).pipe(r); } catch { r.statusCode = 404; r.end(); } }).listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r));
process.env.SC_QUIET = '1'; process.env.SC_FEED = `http://127.0.0.1:${srv.address().port}`;
const running = () => { try { return execFileSync('/usr/bin/pgrep', ['-f', exe], { encoding: 'utf8' }).trim().split('\n'); } catch { return []; } };
let bad = null; const before = statSync(app).ino, a = new App('mac-update', exe); a.fresh();
try {
  await a.launch(); const old = running();
  const u = await until(async () => { const { update } = await a.snap(); return update.kind === 'ready' || update.kind === 'page' || update.kind === 'failed' ? update : null; }, 'the update', 60000); console.log('found:', JSON.stringify(u)); if (u.kind !== 'ready') throw new Error('it was not fetched');
  await a.page.getByText('Restart to update').click();
  await until(() => statSync(app, { throwIfNoEntry: false })?.ino !== before && statSync(exe, { throwIfNoEntry: false }), 'the swap', 40000);
  await until(() => running().some((p) => !old.includes(p)), 'the new one to open', 20000);
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', app]);
} catch (e) { bad = e; }
try { execFileSync('/usr/bin/pkill', ['-f', exe]); } catch { /* closed */ }
srv.close(); srv.closeAllConnections(); rmSync(home, { recursive: true, force: true }); console.log(bad ? `FAILED: ${bad.message}` : 'The app replaces itself and opens again'); process.exit(bad ? 1 : 0);
