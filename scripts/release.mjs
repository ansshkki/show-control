// One command for a new version: checks the code, raises the number and uploads it. GitHub then builds it for Windows and Mac.
//   npm run release            the next small version (1.0.0 the first time)
//   npm run release 1.2.0      a version you choose
import { execFileSync, execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const repo = 'ansshkki/show-control', stop = (t) => { console.error(`\n${t}`); process.exit(1); };
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
if (git('branch', '--show-current') !== 'main') stop('Switch to the main branch first.');
const now = JSON.parse(readFileSync('package.json', 'utf8')).version, seen = await fetch(`https://api.github.com/repos/${repo}/releases/tags/v${now}`).then((r) => r.status, () => 0);
if (seen !== 200 && seen !== 404) stop('GitHub could not be reached. Try again in a while.');
const out = seen === 200, v = process.argv[2] ?? (out ? now.replace(/\d+$/, (n) => String(+n + 1)) : now), num = (x) => x.split('.').reduce((a, n) => a * 10000 + +n, 0);
if (!/^\d+\.\d+\.\d+$/.test(v)) stop('A version looks like 1.0.1');
if (out ? num(v) <= num(now) : num(v) < num(now)) stop(`Choose a number higher than ${now}.`);
console.log(`Checking version ${v}`);
execSync('npm run typecheck && npm test', { stdio: 'inherit' });
if (v !== now) execSync(`npm version ${v} --no-git-tag-version`, { stdio: 'inherit' });
git('add', '-A'); if (git('status', '--porcelain')) git('commit', '-q', '-m', `Version ${v}`);
// A build that failed never reached anyone, so its number can be used again.
git('tag', '-f', `v${v}`); git('push', '-q', 'origin', 'main'); 
// GitHub only starts for a tag that is new there. Without this, trying the same version again would do nothing.
if (git('ls-remote', '--tags', 'origin', `v${v}`)) git('push', '-q', '--delete', 'origin', `refs/tags/v${v}`);
git('push', '-q', 'origin', `refs/tags/v${v}`);
console.log(`\nVersion ${v} is being built for Windows and Mac:\nhttps://github.com/${repo}/actions\n\nWhen it is done it appears here, and the app offers it by itself:\nhttps://github.com/${repo}/releases/latest`);
