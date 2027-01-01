import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Project, ProjectSummary, ShowState } from '../shared/types';
import { assetIdsOf, bigOf, blocks } from '../shared/content';
import { newId, walk } from './files';
import { VersionedStore } from './store';

export const isProject = (v: unknown): v is Project => {
  const p = v as Project;
  return !!p && p.v === 1 && typeof p.id === 'string' && /^[a-z0-9]{8,32}$/.test(p.id) && Array.isArray(p.items) && Array.isArray(p.music) && !!p.assets && !!p.settings;
};
export const isShow = (v: unknown): v is ShowState => {
  const s = v as ShowState;
  return !!s && s.v === 1 && typeof s.projectId === 'string' && typeof s.active === 'boolean' && !!s.music && !!s.vol && Array.isArray(s.history);
};

export function blankProject(name: string): Project {
  return { v: 1, id: newId(), name, createdAt: Date.now(), openedAt: Date.now(), items: [], music: [], assets: {}, settings: { panic: 'black-silent', duckAmount: 75, music: { loop: true, fade: 1.5 } } };
}

export class Projects {
  private stores = new Map<string, VersionedStore<Project>>();
  private shows = new Map<string, VersionedStore<ShowState>>();
  constructor(readonly root: string) {}

  dir = (id: string) => path.join(this.root, 'projects', id);
  store(id: string) { let s = this.stores.get(id); if (!s) this.stores.set(id, (s = new VersionedStore(path.join(this.dir(id), 'versions')))); return s; }
  show(id: string) { let s = this.shows.get(id); if (!s) this.shows.set(id, (s = new VersionedStore(path.join(this.root, 'state', id)))); return s; }

  async list(checks: Record<string, 'ready' | 'issues' | 'unchecked'> = {}): Promise<ProjectSummary[]> {
    const ids = await fs.readdir(path.join(this.root, 'projects')).catch(() => [] as string[]);
    const all = await Promise.all(ids.filter((i) => !i.startsWith('.')).map(async (id): Promise<ProjectSummary | null> => {
      const p = (await this.store(id).load(isProject))?.value;
      if (!p) return null;
      const s = (await this.show(id).load(isShow))?.value;
      const thumb = p.items.flatMap((i) => (i.type === 'html' ? i.thumbs : assetIdsOf(i).map((a) => p.assets[a]?.thumb))).find(Boolean);
      return { id, name: p.name, items: p.items.length, openedAt: p.openedAt, thumb, check: p.items.some((i) => blocks(i, p)) ? 'issues' : checks[id] ?? 'unchecked', crashed: !!s?.active && !!s.live };
    }));
    return all.filter((p): p is ProjectSummary => !!p).sort((a, b) => b.openedAt - a.openedAt);
  }

  async create(name: string) { const p = blankProject(name); await this.store(p.id).save(p); return p; }

  async duplicate(id: string, suffix: string) {
    const src = (await this.store(id).load(isProject))?.value;
    if (!src) throw new Error('missing');
    const p: Project = { ...structuredClone(src), id: newId(), name: `${src.name} ${suffix}`, createdAt: Date.now(), openedAt: Date.now() };
    for (const d of ['media', 'html']) await fs.cp(path.join(this.dir(id), d), path.join(this.dir(p.id), d), { recursive: true, force: true }).catch((e) => { if (e.code !== 'ENOENT') throw e; });
    await this.store(p.id).save(p);
    return p;
  }

  async remove(id: string) {
    await fs.rm(this.dir(id), { recursive: true, force: true });
    await fs.rm(path.join(this.root, 'state', id), { recursive: true, force: true });
    this.stores.delete(id); this.shows.delete(id);
  }

  /** Files kept for undo are only removed the next time the project opens, when undo is empty anyway. */
  async tidy(p: Project) {
    const dir = this.dir(p.id);
    const keep = new Set(Object.values(usedAssets(p)).flatMap((a) => [a.path, a.thumb, a.original]).filter(Boolean) as string[]);
    const dirs = p.items.flatMap((i) => (i.type === 'html' ? [i.dir, i.backup?.dir, ...i.thumbs, ...i.thumbs.map(bigOf), ...(i.backup?.thumbs ?? []), ...(i.backup?.thumbs ?? []).map(bigOf)] : [])).filter(Boolean) as string[];
    for (const f of [...(await walk(dir, 'media')), ...(await walk(dir, 'html'))]) {
      if (!keep.has(f.rel) && !dirs.some((d) => f.rel === d || f.rel.startsWith(d + '/'))) await fs.rm(path.join(dir, f.rel), { force: true });
    }
  }
}

export function usedAssets(p: Project): Project['assets'] {
  const ids = new Set([...p.items.flatMap(assetIdsOf), ...p.music, ...(p.settings.logo ? [p.settings.logo] : [])]);
  return Object.fromEntries(Object.entries(p.assets).filter(([id]) => ids.has(id)));
}
