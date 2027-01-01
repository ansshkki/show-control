import { spawn } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let bin = 'ffmpeg';
export function setFfmpeg(p: string) { bin = p; if (process.platform !== 'win32' && existsSync(p)) void fs.chmod(p, 0o755).catch(() => {}); }

export function ffmpeg(args: string[], opts: { signal?: AbortSignal; onLine?: (l: string) => void; low?: boolean; timeout?: number } = {}): Promise<{ code: number; log: string }> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(new Error('cancelled'));
    const child = spawn(bin, ['-hide_banner', '-nostdin', '-y', ...args], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    if (opts.low && child.pid) try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* already finished */ }
    let log = '', rest = '';
    const stop = () => child.kill();
    const timer = opts.timeout ? setTimeout(stop, opts.timeout) : null;
    opts.signal?.addEventListener('abort', stop, { once: true });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d: string) => {
      log = (log + d).slice(-60000);
      const lines = (rest + d).split(/\r|\n/); rest = lines.pop()!;
      if (opts.onLine) lines.forEach(opts.onLine);
    });
    const done = () => { if (timer) clearTimeout(timer); opts.signal?.removeEventListener('abort', stop); };
    child.on('error', (e) => { done(); reject(e); });
    child.on('close', (code) => { done(); opts.signal?.aborted ? reject(new Error('cancelled')) : resolve({ code: code ?? 1, log }); });
  });
}

const secs = (h: string, m: string, s: string) => Number(h) * 3600 + Number(m) * 60 + Number(s);
export interface Probe { ok: boolean; duration: number; video?: { codec: string; pix: string; width: number; height: number; hdr: boolean }; audio?: { codec: string } }
export function parseProbe(log: string): Probe {
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(log);
  const v = /Stream #[^\n]*?: Video: ([^\s,]+)[^\n]*/.exec(log.replace(/[^\n]*\(attached pic\)[^\n]*/g, ''));
  const a = /Stream #[^\n]*?: Audio: ([^\s,]+)/.exec(log);
  const pix = v && /, (yuv\w+|nv12|gbr\w*|rgb\w*|bgr\w*|gray\w*|pal8)/.exec(v[0]);
  const dim = v && /, (\d{2,5})x(\d{2,5})/.exec(v[0]);
  return { ok: !!(v || a), duration: d ? secs(d[1], d[2], d[3]) : 0, video: v ? { codec: v[1], pix: pix?.[1] ?? '', width: Number(dim?.[1] ?? 0), height: Number(dim?.[2] ?? 0), hdr: /arib-std-b67|smpte2084/.test(v[0]) } : undefined, audio: a ? { codec: a[1] } : undefined };
}
export const probe = async (file: string) => parseProbe((await ffmpeg(['-i', file], { timeout: 30000 })).log);

export function isSafeVideo(p: Probe, file: string) {
  return !!p.video && p.video.codec === 'h264' && /^yuvj?420p$/.test(p.video.pix) && p.video.width <= 4096 && (!p.audio || ['aac', 'mp3'].includes(p.audio.codec)) && /\.(mp4|m4v|mov)$/i.test(file);
}

const progress = (duration: number, cb?: (f: number) => void) => (l: string) => {
  const t = /time=(\d+):(\d+):([\d.]+)/.exec(l);
  if (t && duration && cb) cb(Math.min(0.99, secs(t[1], t[2], t[3]) / duration));
};

export async function convertVideo(from: string, to: string, p: Probe, onProgress?: (f: number) => void, signal?: AbortSignal) {
  const size = "scale='min(3840,iw)':'min(2160,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2";
  const tone = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv';
  const tmp = to.replace(/\.mp4$/, '.part.mp4');
  const run = (vf: string) => ffmpeg(['-i', from, '-map', '0:v:0', '-map', '0:a:0?', '-vf', `${vf},format=yuv420p`, '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'fast', '-crf', '18', '-g', '60', '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '48000', '-movflags', '+faststart', '-map_metadata', '-1', tmp], { signal, low: true, onLine: progress(p.duration, onProgress) });
  try {
    let r = await run(p.video?.hdr ? `${size},${tone}` : size);
    if (r.code && p.video?.hdr) r = await run(size);
    if (r.code) throw new Error('convert');
    await fs.rename(tmp, to);
  } catch (e) { await fs.rm(tmp, { force: true }); throw e; }
}
export async function convertAudio(from: string, to: string, signal?: AbortSignal) {
  const r = await ffmpeg(['-i', from, '-vn', '-c:a', 'aac', '-b:a', '256k', '-map_metadata', '-1', to], { signal, low: true });
  if (r.code) throw new Error('convert');
}
export async function convertImage(from: string, to: string) {
  const r = await ffmpeg(['-i', from, '-frames:v', '1', to], { timeout: 60000 });
  if (r.code) throw new Error('convert');
}

/** Gain that brings a file to -16 LUFS without ever pushing its peak above -1 dBTP. */
export function gainFrom(log: string): number | undefined {
  const tail = log.slice(log.lastIndexOf('Summary:'));
  const i = /I:\s+(-?[\d.]+) LUFS/.exec(tail), peak = /Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(tail);
  if (!i || !tail.startsWith('Summary:')) return undefined;
  const loud = Number(i[1]);
  if (loud <= -69) return 0; // silence
  const head = peak && peak[1] !== '-inf' ? -1 - Number(peak[1]) : 0;
  return Math.round(Math.max(-24, Math.min(-16 - loud, 12, head)) * 10) / 10;
}
export async function measureGain(file: string, signal?: AbortSignal) {
  return gainFrom((await ffmpeg(['-i', file, '-map', '0:a:0', '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'], { signal, low: true })).log);
}
export async function videoThumb(file: string, to: string, at: number) {
  return (await ffmpeg(['-ss', String(at), '-i', file, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', to], { timeout: 30000 })).code === 0;
}
/** Decodes a short piece for real; a damaged stretch makes this fail. */
export async function decodes(file: string, at: number) {
  const r = await ffmpeg(['-v', 'error', '-xerror', '-ss', at.toFixed(2), '-i', file, '-t', '0.5', '-f', 'null', '-'], { timeout: 30000 });
  return r.code === 0 && !/Invalid data|Error while decoding|corrupt/i.test(r.log);
}
export const tmpFile = (ext: string) => path.join(os.tmpdir(), `show-control-${process.pid}-${Math.random().toString(36).slice(2)}.${ext}`);
