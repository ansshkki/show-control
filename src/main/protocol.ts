import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { protocol, type Session } from 'electron';
import { safeJoin } from './files';

const MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', wasm: 'application/wasm', pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', vtt: 'text/vtt', bcmap: 'application/octet-stream'
};

/** Must run before the app is ready. */
export function registerSchemes() {
  const privileges = { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true };
  protocol.registerSchemesAsPrivileged(['app', 'media', 'showdeck'].map((scheme) => ({ scheme, privileges })));
}

/** Serves one file, with byte ranges: video seeking depends on them. */
export async function serveFile(req: Request, file: string | null, extra: Record<string, string> = {}): Promise<Response> {
  if (!file) return new Response('', { status: 403 });
  const st = await fs.stat(file).catch(() => null);
  if (!st?.isFile()) return new Response('', { status: 404 });
  const headers: Record<string, string> = { 'content-type': MIME[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-cache', ...extra };
  let start = 0, end = st.size - 1, status = 200;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '');
  if (range && (range[1] || range[2])) {
    if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); } else start = Math.max(0, st.size - Number(range[2]));
    if (start > end || start >= st.size) return new Response('', { status: 416, headers: { 'content-range': `bytes */${st.size}` } });
    status = 206;
    headers['content-range'] = `bytes ${start}-${end}/${st.size}`;
  }
  headers['content-length'] = String(Math.max(0, end - start + 1));
  if (req.method === 'HEAD' || !st.size) return new Response(null, { status, headers });
  const stream = createReadStream(file, { start, end, highWaterMark: 1 << 18 });
  stream.on('error', () => stream.destroy());
  return new Response(Readable.toWeb(stream) as ReadableStream, { status, headers });
}
const relOf = (url: string) => { try { return decodeURIComponent(new URL(url).pathname).replace(/^\/+/, ''); } catch { return ''; } };

/** app:// serves our own pages; media://<project>/ serves the open project's media folder to our own pages only. */
export function handleApp(session: Session, distDir: string, projectDir: (id: string) => string) {
  session.protocol.handle('app', (req) => serveFile(req, safeJoin(distDir, relOf(req.url))));
  session.protocol.handle('media', (req) => {
    const id = new URL(req.url).host;
    const rel = relOf(req.url);
    const ok = /^[a-z0-9]{8,32}$/.test(id) && /^(media|html)\//.test(rel);
    return serveFile(req, ok ? safeJoin(projectDir(id), rel) : null, { 'access-control-allow-origin': 'app://ui' });
  });
}
/** showdeck://<item>/ can reach that item's own folder and nothing else. */
export const WRAP = '__show_control__';
export function handleDeck(session: Session, host: string, dir: (() => string) | null, wrap?: () => string) {
  if (session.protocol.isProtocolHandled('showdeck')) session.protocol.unhandle('showdeck');
  session.protocol.handle('showdeck', (req) => {
    const mine = new URL(req.url).host === host;
    if (mine && wrap && relOf(req.url) === WRAP) return new Response(wrap(), { headers: { 'content-type': 'text/html; charset=utf-8' } });
    return serveFile(req, mine && dir ? safeJoin(dir(), relOf(req.url)) : null);
  });
}
export const urlPath = (rel: string) => rel.split('/').map(encodeURIComponent).join('/');
export const mediaUrl = (projectId: string, rel: string) => `media://${projectId}/${urlPath(rel)}`;
