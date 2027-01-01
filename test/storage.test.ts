import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import yazl from 'yazl';
import { portableName, safeJoin } from '../src/main/files';
import { exportPack, importPack, PackError } from '../src/main/pack';
import { blankProject, isProject, Projects } from '../src/main/projects';
import { VersionedStore } from '../src/main/store';
import type { Project } from '../src/shared/types';

let dir: string;
beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sc-')); });
afterEach(() => fs.rm(dir, { recursive: true, force: true }));
const num = (v: unknown): v is { n: number } => typeof (v as { n: number })?.n === 'number';

it('keeps several versions and falls back when the newest is damaged', async () => {
  const s = new VersionedStore<{ n: number }>(dir, 4);
  for (let n = 1; n <= 9; n++) await s.save({ n });
  const files = (await fs.readdir(dir)).sort(); expect(files).toHaveLength(4);
  await fs.writeFile(path.join(dir, files[3]), '{"sum":"x","da');
  expect(await new VersionedStore<{ n: number }>(dir).load(num)).toEqual({ value: { n: 8 }, recovered: true });
  const again = new VersionedStore<{ n: number }>(dir); await again.save({ n: 10 });
  expect((await again.load(num))!.value.n).toBe(10);
});
it('ignores half-written temporary files and collapses rapid saves', async () => {
  const s = new VersionedStore<{ n: number }>(dir); for (let n = 0; n < 500; n++) void s.save({ n }); await s.flush();
  await fs.writeFile(path.join(dir, '000000000999.json.tmp'), 'junk');
  expect((await new VersionedStore<{ n: number }>(dir).load(num))!.value.n).toBe(499);
});
it('refuses paths that escape', () => {
  for (const bad of ['../a', 'a/../../b', '/etc/x', 'C:/x', 'a\\b', '', 'a//b', './a']) expect(safeJoin('/root', bad)).toBeNull();
  expect(safeJoin('/root', 'media/صورة.png')).toBeTruthy();
  expect(portableName('عرض.html')).toBe(true); expect(portableName('a:b')).toBe(false); expect(portableName('nul.txt')).toBe(false);
});

async function sample(): Promise<{ ps: Projects; p: Project; pdir: string }> {
  const ps = new Projects(path.join(dir, 'data')); const p = blankProject('حفلة ليلى'); const pdir = ps.dir(p.id);
  await fs.mkdir(path.join(pdir, 'media'), { recursive: true }); await fs.mkdir(path.join(pdir, 'html/h1/صور'), { recursive: true });
  const body = Buffer.alloc(3e6, 7); await fs.writeFile(path.join(pdir, 'media/a.mp4'), body);
  await fs.writeFile(path.join(pdir, 'html/h1/عرض.html'), '<h1>مرحبا</h1>'); await fs.writeFile(path.join(pdir, 'html/h1/صور/١.svg'), '<svg/>');
  p.assets.a = { id: 'a', name: 'فيديو العائلة.mp4', path: 'media/a.mp4', size: body.length, sha256: createHash('sha256').update(body).digest('hex'), kind: 'video' };
  const b = { notes: 'ملاحظة', transition: 'fade' as const, volume: 100, end: 'hold' as const, duck: true };
  p.items = [{ ...b, id: 'v', title: 'فيديو', type: 'video', asset: 'a', fit: 'contain' }, { ...b, id: 'h', title: 'Quiz', type: 'html', dir: 'html/h1', entry: 'عرض.html', slides: [], thumbs: [], external: [] }, { ...b, id: 'w', title: 'Wall', type: 'web', url: 'https://x.test', fit: 'contain' }];
  p.settings.display = { id: 1, label: 'x', width: 1, height: 1 };
  await ps.store(p.id).save(p); return { ps, p, pdir };
}
it('exports and imports with Arabic names, unchanged', async () => {
  const { ps, p, pdir } = await sample(); const out = path.join(dir, 'حفلة.showpack');
  const m = await exportPack(pdir, p, out); expect(m.onlineItems).toEqual(['Wall']);
  const r = await importPack(out, path.join(dir, 'data/projects'));
  expect(r.project.name).toBe(p.name); expect(r.project.id).not.toBe(p.id); expect(r.project.settings.display).toBeUndefined();
  expect(await fs.readFile(path.join(ps.dir(r.project.id), 'html/h1/صور/١.svg'), 'utf8')).toBe('<svg/>');
  expect((await new Projects(path.join(dir, 'data')).store(r.project.id).load(isProject))!.value.items).toHaveLength(3);
  expect((await ps.list()).length).toBe(2);
});
it('rejects truncated and altered packs and changes nothing', async () => {
  const { ps, p, pdir } = await sample(); const out = path.join(dir, 'a.showpack'); await exportPack(pdir, p, out);
  const root = path.join(dir, 'data/projects'); const before = await fs.readdir(root); const good = await fs.readFile(out);
  const flip = Buffer.from(good); flip[Math.floor(good.length / 2)] ^= 0xff;
  for (const [name, buf] of [['cut', good.subarray(0, good.length * 0.7)], ['flip', flip], ['junk', Buffer.from('hello')]] as const) {
    const f = path.join(dir, name); await fs.writeFile(f, buf);
    await expect(importPack(f, root)).rejects.toBeInstanceOf(PackError);
    expect(await fs.readdir(root)).toEqual(before);
  }
  expect((await ps.store(p.id).load(isProject))!.value).toEqual(p);
});
it('rejects packs that try to write elsewhere', async () => {
  const evil = async (name: string) => { const z = new yazl.ZipFile(); z.addBuffer(Buffer.from('x'), 'aa/aa/evil.txt'); z.end(); const c: Buffer[] = []; for await (const b of z.outputStream) c.push(b as Buffer); return Buffer.from(Buffer.concat(c).toString('latin1').replaceAll('aa/aa/evil.txt', name), 'latin1'); };
  await fs.mkdir(path.join(dir, 'p'));
  for (const n of ['../../evil.txt', '/a/aa/evil.txt', 'C:/aa/evil.txt', 'aa/aa/evil.txt']) { const f = path.join(dir, 'e'); await fs.writeFile(f, await evil(n)); await expect(importPack(f, path.join(dir, 'p'))).rejects.toMatchObject({ code: 'unsafe' }); }
  expect(await fs.readdir(path.join(dir, 'p'))).toEqual([]);
});
it('duplicates and tidies without losing used files', async () => {
  const { ps, p, pdir } = await sample(); await fs.writeFile(path.join(pdir, 'media/unused.bin'), 'x'); await ps.tidy(p);
  expect(await fs.readdir(path.join(pdir, 'media'))).toEqual(['a.mp4']);
  const c = await ps.duplicate(p.id, 'copy'); expect(await fs.readdir(path.join(ps.dir(c.id), 'media'))).toEqual(['a.mp4']);
});
