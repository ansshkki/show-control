// Acceptance 9, the part about files over 4 GB. Needs about 4.5 GB free here and in the temp folder: BIG=1 npx vitest run test/big.test.ts
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { hashFile } from '../src/main/files';
import { exportPack, importPack } from '../src/main/pack';
import { blankProject } from '../src/main/projects';

it.skipIf(!process.env.BIG)('exports and imports a file over 4 GB without filling memory', async () => {
  const here = path.resolve('.e2e/big'), there = await fs.mkdtemp(path.join(os.tmpdir(), 'sc-big-')); await fs.mkdir(path.join(here, 'media'), { recursive: true });
  try {
    const f = path.join(here, 'media/a.mp4'), size = 4.1 * 2 ** 30 + 7; await fs.writeFile(f, 'start');
    if (process.platform === 'win32') execFileSync('fsutil', ['sparse', 'setflag', f]);
    const h = await fs.open(f, 'r+'); await h.truncate(Math.floor(size)); await h.write('middle past 4 GB', 2 ** 32 + 5); await h.close();
    const p = blankProject('Big'), sha256 = await hashFile(f); p.assets.a = { id: 'a', name: 'فيلم.mp4', path: 'media/a.mp4', size: Math.floor(size), sha256, kind: 'video' };
    p.items = [{ id: 'v', title: 'v', type: 'video', asset: 'a', fit: 'contain', notes: '', transition: 'cut', volume: 100, end: 'hold', duck: true }];
    const pack = path.join(there, 'big.showpack'); let peak = 0; const t = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 50);
    await exportPack(here, p, pack); const r = await importPack(pack, there); clearInterval(t);
    expect(await hashFile(path.join(there, r.project.id, 'media/a.mp4'))).toBe(sha256); expect(peak / 1e6).toBeLessThan(900); console.log(`peak memory ${Math.round(peak / 1e6)} MB`);
  } finally { await fs.rm(here, { recursive: true, force: true }); await fs.rm(there, { recursive: true, force: true }); }
}, 600000);
