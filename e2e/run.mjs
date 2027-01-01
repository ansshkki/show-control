// Runs the real-app tests side by side, each with its own data folder.
import { spawn } from 'node:child_process';
const sets = process.argv[2] ? [process.argv.slice(2)] : [['core'], ['html'], ['pack'], ['extras'], ['live'], ['edit'], ['menu'], ['stage'], ['match'], ['shape'], ['sites'], ['kill', '17', 'a'], ['kill', '17', 'b'], ['kill', '16', 'c']];
await import('../scripts/samples.mjs');
let bad = 0;
for (let i = 0; i < sets.length; i += 3) await Promise.all(sets.slice(i, i + 3).map(([n, ...x]) => new Promise((r) => { const c = spawn(process.execPath, [`e2e/${n}.mjs`, ...x]); let out = ''; c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (out += d)); c.on('close', (code) => { console.log(`\n=== ${[n, ...x].join(' ')} ===\n${out}`); if (code) bad++; r(); }); })));
process.exit(bad ? 1 : 0);
