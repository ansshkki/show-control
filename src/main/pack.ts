import { createHash } from 'node:crypto';
import { createWriteStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import yazl from 'yazl';
import { bigOf } from '../shared/content';
import type { Project, ShowState } from '../shared/types';
import { exists, freeSpace, hashFile, newId, safeJoin, walk } from './files';
import { isProject, isShow, usedAssets } from './projects';

export interface Manifest { format: 'showpack'; version: 1; app: string; createdAt: string; project: string; files: { path: string; size: number; sha256: string }[]; hasPosition: boolean; onlineItems: string[] }
export class PackError extends Error { constructor(readonly code: 'notPack' | 'newer' | 'damaged' | 'unsafe' | 'space' | 'missing' | 'cancelled', readonly detail = '') { super(`${code} ${detail}`.trim()); } }
type Progress = (fraction: number) => void;

/** Text compresses well; video, photos and music are already compressed, so they are stored as they are. */
const compressible = (p: string) => /\.(html?|js|mjs|css|json|svg|txt|xml|csv)$/i.test(p);

export async function exportPack(dir: string, project: Project, target: string, opts: { show?: ShowState | null; onProgress?: Progress; signal?: AbortSignal } = {}) {
  const p: Project = { ...structuredClone(project), assets: usedAssets(project) };
  delete p.settings.display; // belongs to this computer only
  const wanted = new Set<string>();
  for (const a of Object.values(p.assets)) { delete a.original; wanted.add(a.path); if (a.thumb) wanted.add(a.thumb); }
  for (const i of p.items) if (i.type === 'html') {
    delete i.backup;
    for (const f of await walk(dir, i.dir)) wanted.add(f.rel);
    for (const t of i.thumbs) if (t) { wanted.add(t); if (i.sharp) wanted.add(bigOf(t)); }
  }
  const files: Manifest['files'] = [];
  let total = 0;
  for (const rel of [...wanted].sort()) {
    const full = safeJoin(dir, rel);
    if (!full || !(await exists(full))) throw new PackError('missing', Object.values(p.assets).find((a) => a.path === rel)?.name ?? rel);
    const { size } = await fs.stat(full);
    files.push({ path: rel, size, sha256: await hashFile(full) });
    total += size;
    opts.signal?.throwIfAborted();
  }
  if ((await freeSpace(path.dirname(target))) < total * 1.02 + 5e6) throw new PackError('space');
  const manifest: Manifest = { format: 'showpack', version: 1, app: 'Show Control', createdAt: new Date().toISOString(), project: p.name, files, hasPosition: !!opts.show, onlineItems: p.items.filter((i) => i.type === 'web' || (i.type === 'canva' && !i.offline) || (i.type === 'html' && i.external.length)).map((i) => i.title) };

  const zip = new yazl.ZipFile();
  const tmp = `${target}.part`;
  try {
    let done = 0;
    const meter = new Transform({ transform(c, _e, cb) { done += c.length; opts.onProgress?.(Math.min(0.8, (done / (total + 1)) * 0.8)); cb(null, c); } });
    zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 1)), 'manifest.json');
    zip.addBuffer(Buffer.from(JSON.stringify(p)), 'project.json');
    if (opts.show) zip.addBuffer(Buffer.from(JSON.stringify({ ...opts.show, active: false })), 'position.json');
    for (const f of files) zip.addFile(safeJoin(dir, f.path)!, f.path, { compress: compressible(f.path) });
    zip.end();
    await pipeline(zip.outputStream, meter, createWriteStream(tmp), { signal: opts.signal });
    // Read the finished file back before calling it a backup.
    await readPack(tmp, null, (x) => opts.onProgress?.(0.8 + x * 0.2), opts.signal);
    const h = await fs.open(tmp, 'r+'); await h.sync(); await h.close();
    await fs.rename(tmp, target);
    opts.onProgress?.(1);
    return manifest;
  } catch (err) {
    await fs.rm(tmp, { force: true });
    if (opts.signal?.aborted) throw new PackError('cancelled');
    throw err;
  }
}

const allowed = (p: string) => p === 'manifest.json' || p === 'project.json' || p === 'position.json' || /^(media|html)\/.+/.test(p);

/** Verifies a pack and, when `into` is set, unpacks it there. Nothing outside `into` is ever written. */
async function readPack(file: string, into: string | null, onProgress?: Progress, signal?: AbortSignal) {
  let zip: yauzl.ZipFile;
  try {
    zip = await new Promise((res, rej) => yauzl.open(file, { lazyEntries: true, autoClose: false, strictFileNames: true, validateEntrySizes: true }, (e, z) => (e ? rej(e) : res(z!))));
  } catch { throw new PackError('notPack'); }
  try {
    const entries = await new Promise<yauzl.Entry[]>((res, rej) => {
      const list: yauzl.Entry[] = [];
      zip.on('entry', (e: yauzl.Entry) => { list.push(e); zip.readEntry(); });
      zip.on('end', () => res(list));
      zip.on('error', (e: Error) => rej(/invalid|absolute|relative|characters/i.test(e.message) ? new PackError('unsafe') : new PackError('damaged')));
      zip.readEntry();
    });
    const byName = new Map<string, yauzl.Entry>();
    for (const e of entries) {
      if (!safeJoin('/x', e.fileName) || !allowed(e.fileName) || byName.has(e.fileName)) throw new PackError('unsafe', e.fileName);
      byName.set(e.fileName, e);
    }
    const open = (e: yauzl.Entry) => new Promise<NodeJS.ReadableStream>((res, rej) => zip.openReadStream(e, (err, s) => (err ? rej(new PackError('damaged', e.fileName)) : res(s!))));
    const json = async (name: string) => {
      const e = byName.get(name);
      if (!e || e.uncompressedSize > 64e6) throw new PackError(name === 'manifest.json' ? 'notPack' : 'damaged', name);
      try {
        const chunks: Buffer[] = [];
        for await (const c of await open(e)) chunks.push(c as Buffer);
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch { throw new PackError('damaged', name); }
    };
    const manifest = (await json('manifest.json')) as Manifest;
    if (manifest?.format !== 'showpack' || !Array.isArray(manifest.files)) throw new PackError('notPack');
    if (manifest.version > 1) throw new PackError('newer');
    const project: unknown = await json('project.json');
    if (!isProject(project)) throw new PackError('damaged', 'project.json');
    const listed = new Set(manifest.files.map((f) => f.path));
    const names = (rel: string) => Object.values(project.assets).find((a) => a.path === rel)?.name ?? path.posix.basename(rel);
    const missing = manifest.files.filter((f) => !byName.has(f.path));
    const needed = Object.values(project.assets).filter((a) => !listed.has(a.path));
    if (missing.length || needed.length) throw new PackError('missing', [...missing.map((f) => names(f.path)), ...needed.map((a) => a.name)].join(', '));
    const total = manifest.files.reduce((n, f) => n + f.size, 0);
    if (into && (await freeSpace(into)) < total * 1.02 + 5e6) throw new PackError('space');

    const bad: string[] = [];
    let done = 0;
    for (const f of manifest.files) {
      signal?.throwIfAborted();
      const e = byName.get(f.path)!;
      const hash = createHash('sha256');
      const tap = new Transform({ transform(c, _e, cb) { hash.update(c); done += c.length; onProgress?.(done / (total + 1)); cb(null, into ? c : undefined); } });
      try {
        if (e.uncompressedSize !== f.size) throw new Error('size');
        const src = await open(e);
        if (into) {
          const to = safeJoin(into, f.path);
          if (!to) throw new PackError('unsafe', f.path);
          await fs.mkdir(path.dirname(to), { recursive: true });
          await pipeline(src, tap, createWriteStream(to), { signal });
        } else { tap.resume(); await pipeline(src, tap, { signal }); }
        if (hash.digest('hex') !== f.sha256) throw new Error('hash');
      } catch (err) {
        if (signal?.aborted) throw new PackError('cancelled');
        if (err instanceof PackError && err.code === 'unsafe') throw err;
        if ((err as NodeJS.ErrnoException).code === 'ENOSPC') throw new PackError('space');
        bad.push(names(f.path));
      }
    }
    if (bad.length) throw new PackError('damaged', [...new Set(bad)].join(', '));
    const position: unknown = byName.has('position.json') ? await json('position.json') : null;
    return { manifest, project, position: isShow(position) ? position : null };
  } finally { zip.close(); }
}

/** Unpacks into a hidden staging folder first, so a bad pack leaves every existing project untouched. */
export async function importPack(file: string, projectsRoot: string, onProgress?: Progress, signal?: AbortSignal): Promise<{ project: Project; position: ShowState | null; manifest: Manifest }> {
  const id = newId();
  const staging = path.join(projectsRoot, `.import-${id}`);
  await fs.mkdir(staging, { recursive: true });
  try {
    const r = await readPack(file, staging, onProgress, signal);
    const project: Project = { ...r.project, id, openedAt: Date.now() };
    for (const a of Object.values(project.assets)) if (!safeJoin(staging, a.path) || (a.thumb && !safeJoin(staging, a.thumb))) throw new PackError('unsafe', a.path);
    for (const i of project.items) if (i.type === 'html' && (!safeJoin(staging, i.dir) || !safeJoin(staging, `${i.dir}/${i.entry}`))) throw new PackError('unsafe', i.title);
    const { VersionedStore } = await import('./store');
    await new VersionedStore<Project>(path.join(staging, 'versions')).save(project);
    await fs.rename(staging, path.join(projectsRoot, id));
    return { project, position: r.position ? { ...r.position, projectId: id, active: false } : null, manifest: r.manifest };
  } catch (err) {
    await fs.rm(staging, { recursive: true, force: true });
    if (signal?.aborted) throw new PackError('cancelled');
    throw err instanceof PackError ? err : new PackError('damaged', String((err as Error).message));
  }
}
