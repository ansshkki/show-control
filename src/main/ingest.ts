import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Asset, DeckItem, HtmlItem, Item, Slide, VideoItem } from '../shared/types';
import * as ff from './ffmpeg';
import { copyHashed, exists, hashFile, newId, portableName, safeJoin, walk } from './files';
import { mediaUrl } from './protocol';
import { dropTemp, fromPowerPoint, matchNotes, NoOffice, readPptx, toPdf } from './office';
import { scanFolder } from './scan';
import type { Tools } from './tools';
import { screen } from 'electron';

const EXT = {
  video: /\.(mp4|m4v|mov|mkv|avi|webm|wmv|mpg|mpeg|mts|m2ts|3gp|flv|ogv)$/i,
  image: /\.(jpe?g|png|webp|gif|avif|bmp|heic|heif|tiff?|jfif)$/i,
  audio: /\.(mp3|m4a|aac|wav|flac|ogg|opus|wma|aiff?)$/i,
  pdf: /\.pdf$/i, ppt: /\.(pptx|pptm|ppsx|ppsm|ppt|pps|odp)$/i, html: /\.html?$/i, pack: /\.showpack$/i
};
export type Kind = keyof typeof EXT | 'folder' | 'unknown';
export async function kindOf(file: string): Promise<Kind> {
  const st = await fs.stat(file).catch(() => null);
  if (!st) return 'unknown';
  if (st.isDirectory()) return 'folder';
  return (Object.keys(EXT) as (keyof typeof EXT)[]).find((k) => EXT[k].test(file)) ?? 'unknown';
}
export class IngestError extends Error { constructor(readonly code: 'space' | 'noHtml' | 'names' | 'unreadable' | 'kind' | 'noOffice', readonly detail = '') { super(code); } }

const titleOf = (f: string) => path.basename(f, path.extname(f)).normalize('NFC').replace(/[_]+/g, ' ').trim() || 'Untitled';
const defaults = { notes: '', transition: 'fade' as const, volume: 100, end: 'hold' as const, duck: true };
export const digestOf = async (dir: string) => {
  const h = createHash('sha256');
  for (const f of (await walk(dir)).sort((a, b) => (a.rel < b.rel ? -1 : 1))) h.update(`${f.rel}\n${await hashFile(path.join(dir, f.rel))}\n`);
  return h.digest('hex');
};

/** As sharp as the best screen connected, and never less than 2560 wide. */
const slideWidth = () => Math.min(3840, Math.max(2560, ...screen.getAllDisplays().map((d) => Math.round(d.size.width * d.scaleFactor))));
export type Note = (f: number, note?: string) => void;

export class Ingest {
  constructor(private dir: string, private projectId: string, private tools: Tools) {}
  private full = (rel: string) => safeJoin(this.dir, rel)!;
  private async write(rel: string, data: Uint8Array) { await fs.mkdir(path.dirname(this.full(rel)), { recursive: true }); await fs.writeFile(this.full(rel), data); }

  private async store(file: string, kind: Asset['kind'], onProgress?: (f: number) => void, signal?: AbortSignal): Promise<Asset> {
    const id = newId(), rel = `media/${id}${path.extname(file).toLowerCase()}`;
    const { size: total } = await fs.stat(file);
    let done = 0;
    try {
      const r = await copyHashed(file, this.full(rel), (n) => { done += n; onProgress?.(done / (total || 1)); }, signal);
      return { id, name: path.basename(file).normalize('NFC'), path: rel, kind, ...r };
    } catch (e) { throw (e as NodeJS.ErrnoException).code === 'ENOSPC' ? new IngestError('space') : e; }
  }

  async video(file: string, onProgress?: (f: number) => void, signal?: AbortSignal): Promise<Asset> {
    const a = await this.store(file, 'video', onProgress, signal), f = this.full(a.path), p = await ff.probe(f);
    if (!p.video) return { ...a, problem: 'unreadable' };
    a.duration = p.duration; a.hasAudio = !!p.audio;
    if (!ff.isSafeVideo(p, f)) a.problem = 'needsConvert';
    const thumb = `media/${a.id}.thumb.jpg`;
    if (await ff.videoThumb(f, this.full(thumb), Math.min(1, p.duration / 10))) a.thumb = thumb;
    return a;
  }
  async image(file: string): Promise<Asset> {
    let from = file, tmp: string | null = null;
    if (/\.hei[cf]$/i.test(file)) {
      tmp = from = ff.tmpFile('jpg');
      const ok = await new Promise<boolean>((r) => { const w = new Worker(path.join(__dirname, 'heic.cjs'), { workerData: { from: file, to: tmp } }); w.on('message', (m) => r(m === 'ok')); w.on('error', () => r(false)); });
      if (!ok) throw new IngestError('unreadable', path.basename(file));
    } else if (/\.tiff?$/i.test(file)) { tmp = from = ff.tmpFile('png'); await ff.convertImage(file, tmp).catch(() => { throw new IngestError('unreadable', path.basename(file)); }); }
    try {
      const a = { ...(await this.store(from, 'image')), name: path.basename(file).normalize('NFC') };
      try { const r = await this.tools.image(mediaUrl(this.projectId, a.path)); a.thumb = `media/${a.id}.thumb.jpg`; await this.write(a.thumb, r.thumb); } catch { a.problem = 'unreadable'; }
      return a;
    } finally { if (tmp) await fs.rm(tmp, { force: true }); }
  }
  async audio(file: string, signal?: AbortSignal): Promise<Asset> {
    let from = file, tmp: string | null = null;
    if (/\.(wma|aiff?)$/i.test(file)) { tmp = from = ff.tmpFile('m4a'); await ff.convertAudio(file, tmp, signal); }
    try {
      const a = { ...(await this.store(from, 'audio', undefined, signal)), name: path.basename(file).normalize('NFC') }, p = await ff.probe(this.full(a.path));
      return p.audio ? { ...a, duration: p.duration, hasAudio: true } : { ...a, problem: 'unreadable' };
    } finally { if (tmp) await fs.rm(tmp, { force: true }); }
  }
  async pdf(file: string, onProgress?: Note, signal?: AbortSignal): Promise<{ pdf: Asset; pages: Asset[] }> {
    const pdf = await this.store(file, 'pdf', undefined, signal), pages: Asset[] = [];
    try {
      await this.tools.pdf(mediaUrl(this.projectId, pdf.path), slideWidth(), async (p) => {
        const id = newId(), rel = `media/${id}.${p.ext === 'png' ? 'png' : 'jpg'}`, thumb = `media/${id}.thumb.jpg`;
        await this.write(rel, p.image); await this.write(thumb, p.thumb);
        pages.push({ id, name: `${pdf.name} ${p.n}`, path: rel, thumb, kind: 'image', size: p.image.byteLength, sha256: createHash('sha256').update(p.image).digest('hex') });
        onProgress?.(p.n / p.count, `${p.n} of ${p.count}`);
      }, signal);
    } catch (e) { if (signal?.aborted) throw e; throw new IngestError('unreadable', path.basename(file)); }
    return { pdf, pages };
  }

  /** PowerPoint files become sharp slides through a PDF, with titles and speaker notes read from the file. */
  async ppt(file: string, onProgress?: Note, signal?: AbortSignal): Promise<{ assets: Asset[]; slides: Slide[]; pdf?: string; moving: number }> {
    const about = await readPptx(file), base = path.basename(file).normalize('NFC'), got: { a: Asset; n: number }[] = [];
    onProgress?.(0.02, 'Opening PowerPoint');
    const direct = await fromPowerPoint(file, slideWidth(), async (picture, n, done, count) => {
      const a = await this.store(picture, 'image', undefined, signal); a.name = `${base} ${n}`;
      a.thumb = `media/${a.id}.thumb.jpg`; await this.write(a.thumb, (await this.tools.image(mediaUrl(this.projectId, a.path))).thumb);
      got.push({ a, n }); onProgress?.(done / count, `${done} of ${count}`);
    }, signal).catch((e) => { if (signal?.aborted) throw e; throw new IngestError('unreadable', path.basename(file)); });
    if (direct) return { assets: got.map((x) => x.a), slides: got.map(({ a, n }) => ({ asset: a.id, title: about[n - 1]?.title ?? '', notes: about[n - 1]?.notes ?? '' })), moving: got.filter((x) => about[x.n - 1]?.moving).length };
    let tmp: string;
    try { tmp = await toPdf(file, signal); } catch (e) { if (signal?.aborted) throw e; throw new IngestError(e instanceof NoOffice ? 'noOffice' : 'unreadable', path.basename(file)); }
    try {
      const r = await this.pdf(tmp, onProgress, signal), info = matchNotes(about, r.pages.length), name = base;
      r.pdf.name = name; r.pages.forEach((a, i) => { a.name = `${name} ${i + 1}`; });
      return { assets: [r.pdf, ...r.pages], pdf: r.pdf.id, slides: r.pages.map((a, i): Slide => ({ asset: a.id, title: info[i]?.title ?? '', notes: info[i]?.notes ?? '' })), moving: info.filter((s) => s.moving).length };
    } finally { await dropTemp(tmp); }
  }

  /** Copies an HTML file with the local files it uses, or a whole folder. */
  /**
   * What a dropped folder means. With an index page it is one website or deck. Otherwise every file in it is
   * added on its own, just as if the files had been picked by hand.
   */
  async folder(dir: string): Promise<{ whole: boolean; files: string[] }> {
    const names = (await fs.readdir(dir, { withFileTypes: true })).filter((d) => d.isFile() && !d.name.startsWith('.')).map((d) => d.name).sort(new Intl.Collator(undefined, { numeric: true }).compare);
    if (names.some((n) => /^index\.html?$/i.test(n))) return { whole: true, files: [] };
    const known = names.filter((n) => Object.values(EXT).some((r) => r.test(n)) && !EXT.pack.test(n)), pages = known.some((n) => EXT.html.test(n));
    // Pictures beside web pages nearly always belong to those pages.
    const files = known.filter((n) => !(pages && EXT.image.test(n))).map((n) => path.join(dir, n));
    if (files.length) return { whole: false, files };
    return { whole: (await walk(dir)).some((f) => EXT.html.test(f.rel)), files: [] };
  }
  async html(file: string): Promise<{ dir: string; entry: string; external: string[]; digest: string }> {
    const dir = `html/${newId()}`, to = this.full(dir), st = await fs.stat(file);
    await fs.mkdir(to, { recursive: true });
    try {
      let entry: string;
      if (st.isDirectory()) {
        const files = (await walk(file)).filter((f) => !/(^|\/)(\.|__MACOSX|node_modules\/)/.test(f.rel));
        const odd = files.find((f) => f.rel.split('/').some((s) => !portableName(s)));
        if (odd) throw new IngestError('names', odd.rel);
        const pages = files.filter((f) => EXT.html.test(f.rel)).map((f) => f.rel).sort((a, b) => a.split('/').length - b.split('/').length || a.length - b.length);
        const found = pages.find((p) => /^index\.html?$/i.test(p)) ?? pages[0];
        if (!found) throw new IngestError('noHtml');
        entry = found.normalize('NFC');
        for (const f of files) await copyHashed(path.join(file, f.rel), path.join(to, f.rel.normalize('NFC')));
      } else {
        const name = path.basename(file).normalize('NFC');
        entry = portableName(name) ? name : 'index.html';
        await copyHashed(file, path.join(to, entry));
        const home = path.dirname(file), seen = new Set<string>();
        await this.neighbours(home, path.basename(file), to, seen);
      }
      return { dir, entry, external: await scanFolder(to), digest: await digestOf(to) };
    } catch (e) { await fs.rm(to, { recursive: true, force: true }); throw e; }
  }
  private async neighbours(root: string, rel: string, to: string, seen: Set<string>) {
    const st = await fs.stat(path.join(root, rel)).catch(() => null);
    if (!st || st.size > 20e6 || !/\.(html?|css|js|mjs)$/i.test(rel)) return;
    const text = await fs.readFile(path.join(root, rel), 'utf8');
    for (const m of text.matchAll(/(?:\b(?:src|href|poster)\s*=\s*["']|url\(\s*["']?|@import\s+["']|from\s+["'])([^"')#?]+)/gi)) {
      if (/^([a-z][\w+.-]*:|\/|#)/i.test(m[1])) continue;
      let ref: string; try { ref = path.posix.normalize(path.posix.join(path.posix.dirname(rel), decodeURIComponent(m[1].trim()))); } catch { continue; }
      if (seen.has(ref) || !safeJoin(root, ref) || !ref.split('/').every(portableName)) continue;
      seen.add(ref);
      if (!(await fs.stat(path.join(root, ref)).catch(() => null))?.isFile()) continue;
      await copyHashed(path.join(root, ref), path.join(to, ref.normalize('NFC')));
      await this.neighbours(root, ref, to, seen);
    }
  }

  slides = (pages: Asset[], named = false): Slide[] => pages.map((a) => ({ asset: a.id, title: named ? titleOf(a.name) : '', notes: '' }));
  videoItem = (a: Asset): VideoItem => ({ ...defaults, id: newId(), type: 'video', title: titleOf(a.name), asset: a.id, fit: 'contain' });
  deckItem = (title: string, source: DeckItem['source'], slides: Slide[], pdf?: string): DeckItem => ({ ...defaults, id: newId(), type: 'deck', source, title, slides, interval: null, fit: 'contain', pdf });
  htmlItem = (file: string, h: Awaited<ReturnType<Ingest['html']>>): HtmlItem => ({ ...defaults, id: newId(), type: 'html', title: titleOf(file), slides: [], thumbs: [], ...h });
  linkItem(url: string): Item {
    const u = new URL(url), canva = /(^|\.)canva\.com$/i.test(u.hostname);
    const b = { ...defaults, id: newId(), title: canva ? 'Canva design' : u.hostname.replace(/^www\./, ''), url: u.href, fit: 'contain' as const };
    return canva ? { ...b, type: 'canva', stale: false, online: true } : { ...b, type: 'web' };
  }
  titleOf = titleOf;

  async convert(a: Asset, onProgress: (f: number) => void, signal: AbortSignal): Promise<Partial<Asset>> {
    const from = this.full(a.original ?? a.path), rel = `media/${newId()}.mp4`, to = this.full(rel);
    await ff.convertVideo(from, to, await ff.probe(from), onProgress, signal);
    const p = await ff.probe(to);
    if (!ff.isSafeVideo(p, to) || !(await ff.decodes(to, 0))) { await fs.rm(to, { force: true }); throw new Error('convert'); }
    const thumb = `media/${newId()}.thumb.jpg`;
    const hasThumb = await ff.videoThumb(to, this.full(thumb), Math.min(1, p.duration / 10));
    return { path: rel, original: a.original ?? a.path, size: (await fs.stat(to)).size, sha256: await hashFile(to), duration: p.duration, hasAudio: !!p.audio, problem: undefined, ...(hasThumb ? { thumb } : {}) };
  }
  gain = (a: Asset, signal?: AbortSignal) => ff.measureGain(this.full(a.path), signal);
  intact = async (a: Asset) => (await exists(this.full(a.path))) && (await fs.stat(this.full(a.path))).size === a.size && (await hashFile(this.full(a.path))) === a.sha256;
}
