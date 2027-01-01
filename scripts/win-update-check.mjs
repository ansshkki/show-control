// On GitHub's Windows computer: installs the finished app, lets it find a newer version, and presses "Restart to update".
// It really installs the app, so it does not run on anyone's own computer.
import { execFileSync, execSync } from 'node:child_process';
import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { App, until, wait } from '../e2e/lib.mjs';
if (!process.env.CI) { console.error('Only for GitHub\'s computers'); process.exit(1); }
execSync('node scripts/win.mjs -c.extraMetadata.version=99.0.0 -c.directories.output=release-next', { stdio: 'inherit' });
const setup = path.resolve('release', readdirSync('release').find((f) => f.endsWith('-Windows.exe'))), dir = path.join(process.env.LOCALAPPDATA, 'Programs');
execFileSync(setup, ['/S']); await wait(3000);
const exe = await until(() => ['Show Control', 'show-control'].map((n) => path.join(dir, n, 'Show Control.exe')).find((f) => existsSync(f)), 'the installed app', 60000); console.log('installed:', exe);
const srv = createServer((q, r) => { const f = path.join('release-next', path.basename(decodeURIComponent(q.url.split('?')[0]))); if (!existsSync(f)) { r.statusCode = 404; return void r.end(); } const size = statSync(f).size, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ''); if (m) { const a = +m[1], b = m[2] ? +m[2] : size - 1; r.writeHead(206, { 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1 }); createReadStream(f, { start: a, end: b }).pipe(r); } else { r.setHeader('content-length', size); createReadStream(f).pipe(r); } }).listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r));
process.env.SC_QUIET = '1'; process.env.SC_FEED = `http://127.0.0.1:${srv.address().port}`;
const ps = (c) => execFileSync('powershell', ['-NoProfile', '-Command', c], { encoding: 'utf8' }).trim();
let bad = null;
try {
  const a = await new App('win-update', exe).fresh().launch(), pid = a.app.process().pid;
  const u = await until(async () => { const { update } = await a.snap(); return ['ready', 'page', 'failed'].includes(update.kind) ? update : null; }, 'the update', 90000); console.log('found:', JSON.stringify(u)); if (u.kind !== 'ready') throw new Error('it was not fetched');
  await a.page.getByText('Restart to update').click(); const t = Date.now();
  await until(() => { const v = ps(`(Get-Process 'Show Control' -ErrorAction SilentlyContinue | Where-Object { $_.Id -ne ${pid} } | Select-Object -First 1).Path`); return v && ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`).startsWith('99.'); }, 'the new version to open', 90000);
  console.log(`new version open after ${Math.round((Date.now() - t) / 1000)} s`);
} catch (e) { bad = e; }
ps("Get-Process 'Show Control' -ErrorAction SilentlyContinue | Stop-Process -Force"); srv.close(); srv.closeAllConnections();
console.log(bad ? `FAILED: ${bad.message}` : 'The app updates itself and opens again'); process.exit(bad ? 1 : 0);
