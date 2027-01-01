import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as ff from '../src/main/ffmpeg';

const bin = path.resolve('node_modules/ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'), m = (n: string) => path.resolve('samples/media', n);
// Needs `node scripts/samples.mjs` first.
describe.skipIf(!existsSync(bin) || !existsSync(m('phone.mov')))('real ffmpeg', () => {
  let dir = '';
  beforeAll(async () => { ff.setFfmpeg(bin); dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-')); });
  afterAll(() => fs.rm(dir, { recursive: true, force: true }));
  it('reads files with Arabic names and judges them', async () => {
    const f = m('فيديو العائلة.mp4'), p = await ff.probe(f);
    expect(p.duration).toBeCloseTo(40, 0); expect(ff.isSafeVideo(p, f)).toBe(true);
    expect(ff.isSafeVideo(await ff.probe(m('phone.mov')), 'phone.mov')).toBe(false);
    expect((await ff.probe(m('slides.pdf'))).ok).toBe(false);
  });
  it('converts phone video, HDR included, to the safe format', async () => {
    const hdr = path.join(dir, 'hdr.mov'), out = path.join(dir, 'out.mp4');
    await ff.ffmpeg(['-i', m('phone.mov'), '-c:v', 'libx265', '-pix_fmt', 'yuv420p10le', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc', '-x265-params', 'log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc', '-tag:v', 'hvc1', hdr]);
    const p = await ff.probe(hdr); expect(p.video!.hdr).toBe(true);
    let last = 0; await ff.convertVideo(hdr, out, p, (f) => { last = f; });
    expect(ff.isSafeVideo(await ff.probe(out), out)).toBe(true); expect(last).toBeGreaterThan(0); expect(await ff.decodes(out, 2)).toBe(true);
  }, 60000);
  it('can be cancelled and leaves nothing behind', async () => {
    const c = new AbortController(), out = path.join(dir, 'x.mp4'), f = m('فيديو العائلة.mp4'); setTimeout(() => c.abort(), 400);
    await expect(ff.convertVideo(f, out, await ff.probe(f), undefined, c.signal)).rejects.toThrow(); expect((await fs.readdir(dir)).filter((n) => n.startsWith('x'))).toEqual([]);
  }, 30000);
  it('measures loud and quiet music', async () => { const [l, q] = await Promise.all([ff.measureGain(m('loud.mp3')), ff.measureGain(m('quiet.mp3'))]); expect(l!).toBeLessThan(q!); expect(q!).toBeLessThanOrEqual(12); });
  it('notices a damaged video', async () => {
    const bad = path.join(dir, 'bad.mp4'), b = await fs.readFile(m('فيديو العائلة.mp4')); b.fill(0x3c, Math.floor(b.length * 0.4), Math.floor(b.length * 0.7)); await fs.writeFile(bad, b);
    expect(await ff.decodes(m('فيديو العائلة.mp4'), 20)).toBe(true); expect(await ff.decodes(bad, 20)).toBe(false); expect(await ff.decodes(m('فيديو العائلة.mp4'), 39)).toBe(true);
  });
});
