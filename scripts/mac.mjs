// Builds the Mac app for both kinds of Mac. Runs on a Mac only, which GitHub provides.
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
const run = (cmd, args, env = {}) => execFileSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } });
for (const arch of ['arm64', 'x64']) {
  const file = path.resolve('build/ffmpeg', arch, 'ffmpeg'); mkdirSync(path.dirname(file), { recursive: true });
  if (!existsSync(file)) run('node', ['node_modules/ffmpeg-static/install.js'], { FFMPEG_BIN: file, npm_config_arch: arch, npm_config_platform: 'darwin' });
  chmodSync(file, 0o755);
}
run('node', ['scripts/build.mjs']);
run('npx', ['electron-builder', '--mac', '--publish', 'never']);
