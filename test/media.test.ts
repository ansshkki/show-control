import { expect, it } from 'vitest';
import { gainFrom, isSafeVideo, parseProbe } from '../src/main/ffmpeg';
import { externalRefs } from '../src/main/scan';

const probe = (v: string, a = '') => parseProbe(`  Duration: 00:01:02.50, start: 0\n  Stream #0:0[0x1](und): Video: ${v}\n${a && `  Stream #0:1: Audio: ${a}`}`);
it('recognises safe and unsafe video', () => {
  const good = probe('h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 1920x1080, 8000 kb/s, 30 fps', 'aac (LC), 48000 Hz');
  expect(good.duration).toBe(62.5); expect(isSafeVideo(good, 'a.mp4')).toBe(true); expect(isSafeVideo(good, 'a.mkv')).toBe(false);
  const phone = probe('hevc (Main 10) (hvc1), yuv420p10le(tv, bt2020nc/bt2020/arib-std-b67), 3840x2160, 30 fps', 'aac (LC)');
  expect(isSafeVideo(phone, 'a.mov')).toBe(false); expect(phone.video!.hdr).toBe(true);
  expect(isSafeVideo(probe('h264 (High 4:2:2), yuv422p10le(progressive), 1920x1080'), 'a.mp4')).toBe(false);
});
it('levels loudness without clipping', () => {
  const s = (i: number, p: number) => `Summary:\n\n  Integrated loudness:\n    I:         ${i} LUFS\n  True peak:\n    Peak:       ${p} dBFS`;
  expect(gainFrom(s(-8, 0))).toBe(-8); expect(gainFrom(s(-30, -20))).toBe(12); expect(gainFrom(s(-20, -2))).toBe(1); expect(gainFrom(s(-70, -90))).toBe(0); expect(gainFrom('nope')).toBeUndefined();
});
it('finds online files but not ordinary links', () => {
  const html = `<link rel="canonical" href="https://a.test/"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?x"><a href="https://b.test">x</a><img src="//c.test/i.png"><script src="https://d.test/x.js"></script><style>a{background:url('https://e.test/b.png')}</style><svg xmlns="http://www.w3.org/2000/svg"></svg><!-- <img src="https://f.test/z.png"> --><img src="local.png">`;
  expect(externalRefs(html).map((u) => new URL(u).host)).toEqual(['fonts.googleapis.com', 'c.test', 'd.test', 'e.test']);
});
