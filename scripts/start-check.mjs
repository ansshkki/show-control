// Starts the finished app, out of sight and with its own empty data, and makes sure it comes up and stays up.
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const mac = `release/mac${process.arch === 'arm64' ? '-arm64' : ''}/Show Control.app/Contents/MacOS/Show Control`;
const exe = path.resolve(process.argv[2] ?? (process.platform === 'darwin' ? mac : 'release/win-unpacked/Show Control.exe')), data = mkdtempSync(path.join(tmpdir(), 'show-control-'));
const env = { ...process.env, SC_DATA: data, SC_TEST: '1', SC_QUIET: '1' }; delete env.ELECTRON_RUN_AS_NODE;
const p = spawn(exe, [], { env, stdio: 'inherit' }); let ended = null; p.on('error', (e) => { ended = e.message; }); p.on('exit', (c) => { ended ??= `it closed with code ${c}`; });
await new Promise((r) => setTimeout(r, 12000));
let log = ''; try { const d = path.join(data, 'logs'); log = readdirSync(d).map((f) => readFileSync(path.join(d, f), 'utf8')).join('\n'); } catch { /* none */ }
const bad = ended ?? (!log.includes('app.start') ? 'it never started' : /main\.(error|rejection)/.test(log) ? 'it reported an error' : null);
console.log(log); p.kill();
console.log(bad ? `FAILED: ${bad}` : 'The app starts'); process.exit(bad ? 1 : 0);
