// Builds the Windows installer. The Electron that is already here is used when there is one, which is much faster.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
const here = existsSync('node_modules/electron/dist/electron.exe') ? ' -c.electronDist=node_modules/electron/dist' : '';
execSync('node scripts/build.mjs', { stdio: 'inherit' });
execSync(`npx electron-builder --win --publish never${here} ${process.argv.slice(2).join(' ')}`, { stdio: 'inherit' });
