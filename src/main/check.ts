import path from 'node:path';
import { createHash } from 'node:crypto';
import { net, powerMonitor } from 'electron';
import { assetIdsOf, blocks, tagOf } from '../shared/content';
import { en } from '../shared/en';
import type { CheckResult, Project } from '../shared/types';
import { testDeck } from './decktest';
import * as ff from './ffmpeg';
import { exists, freeSpace, safeJoin } from './files';
import { digestOf, type Ingest } from './ingest';
import { within } from './util';

/** Anything that changes how the show plays changes this, which marks the last check as out of date. */
export const fingerprint = (p: Project) => createHash('sha256').update(JSON.stringify([p.items.map((i) => ({ ...i, notes: '', accepted: undefined, ...(i.type === 'deck' ? { slides: i.slides.map((s) => s.asset) } : i.type === 'html' ? { slides: 0, thumbs: 0, sharp: 0, report: 0, attempt: 0, backup: 0 } : {}) })), p.music, Object.values(p.assets).map((a) => [a.id, a.sha256]), p.settings.logo, p.settings.panic])).digest('hex').slice(0, 24);

async function responds(url: string) {
  try { const r = await within(net.fetch(url, { method: 'GET', credentials: 'omit' }), 10000); void r.body?.cancel(); return r.status < 500 && r.status !== 404; } catch { return false; }
}

export async function checkShow(p: Project, dir: string, ingest: Ingest, screenName: string | null, beep: () => void, progress: (f: number) => void): Promise<CheckResult[]> {
  const t = en.check, out: CheckResult[] = [];
  const add = (level: CheckResult['level'], id: string, title: string, detail = '', x: Partial<CheckResult> = {}) => { out.push({ id: `${id}:${x.itemId ?? ''}`, level, title, detail, ...x }); };
  const bad = () => out.filter((r) => r.level === 'bad').length;
  if (!p.items.length) add('bad', 'empty', t.empty, t.emptyFix);

  const total = p.items.length + p.music.length + 1;
  let n = 0;
  const seen = new Map<string, boolean>();
  const intact = async (id: string) => { if (!seen.has(id)) seen.set(id, !!p.assets[id] && (await ingest.intact(p.assets[id]))); return seen.get(id)!; };

  for (const item of p.items) {
    const x = { itemId: item.id };
    let whole = true;
    for (const id of assetIdsOf(item)) {
      const a = p.assets[id];
      if (await intact(id)) continue;
      whole = false; add('bad', 'file', t.file(item.title), t.fileFix(a?.name ?? item.title), x); break;
    }
    const flawed = assetIdsOf(item).map((id) => p.assets[id]).find((a) => a?.problem);
    if (whole && flawed) add('bad', 'format', flawed.problem === 'needsConvert' ? t.convert(item.title) : t.unreadable(item.title), flawed.problem === 'needsConvert' ? t.convertFix : t.unreadableFix, { ...x, fix: flawed.problem === 'needsConvert' ? 'convert' : undefined });
    if (whole && !flawed) for (const a of assetIdsOf(item).map((id) => p.assets[id]).filter((a) => a.kind === 'video')) {
      const d = a.duration ?? 0, points = [['start', 0], ['middle', d / 2], ['end', Math.max(0, d - 1)]] as const;
      const res = await Promise.all(points.map(([, at]) => ff.decodes(safeJoin(dir, a.path)!, at)));
      const i = res.indexOf(false);
      if (i >= 0) add('bad', 'decode', t.decode(item.title), t.decodeFix(t.at[points[i][0]]), x);
      if (a.hasAudio && a.gainDb === undefined) add('warn', 'loud', t.loud(item.title), t.loudFix, x);
    }
    if (item.type === 'html') {
      const folder = safeJoin(dir, item.dir)!;
      if (!(await exists(path.join(folder, item.entry))) || (item.digest && (await digestOf(folder)) !== item.digest)) add('bad', 'file', t.file(item.title), t.fileFix(item.entry), x);
      else {
        const r = await testDeck(item, dir);
        if (item.report?.presenter && !r.report.presenter) add('bad', 'deck', t.deck(item.title), t.deckFix, { ...x, fix: 'retest' });
        else if (!item.report?.presenter && r.report.checks.some((c) => /time|crash|ERR_/i.test(c.actual ?? ''))) add('bad', 'deck', t.deckLoad(item.title), t.deckFix, x);
      }
    }
    const tag = tagOf(item, p);
    if (tag === 'net') {
      const spare = (item.type === 'web' && item.fallback) || (item.type === 'canva' && item.offline);
      if (blocks(item, p)) add('net', 'online', t.online(item.title), spare ? t.onlineFallback : t.onlineNone, { ...x, fix: 'accept' });
      if ('url' in item && item.url && !(await responds(item.url))) add('warn', 'link', t.link(item.title), t.linkFix, x);
    }
    if (tag === 'old') add('warn', 'old', t.old(item.title), t.oldFix, { ...x, fix: 'addCopy' });
    progress(++n / total);
  }
  for (const id of [...p.music, ...(p.settings.logo ? [p.settings.logo] : [])]) {
    const a = p.assets[id];
    if (!(await intact(id))) add('bad', `music-${id}`, t.file(a?.name ?? '?'), t.fileFix(a?.name ?? '?'));
    else if (a.problem || ((a.kind === 'audio' || a.kind === 'video') && !(await ff.decodes(safeJoin(dir, a.path)!, (a.duration ?? 0) / 2)))) add('bad', `music-${id}`, t.unreadable(a.name), t.unreadableFix);
    progress(++n / total);
  }
  if (p.items.length && !bad()) add('ok', 'files', t.files);
  if (screenName) add('ok', 'display', t.display, screenName); else add('bad', 'display', t.displayNone, t.displayFix, { fix: 'display' });
  beep(); add('ok', 'sound', t.sound, t.soundFix);
  const free = await freeSpace(dir);
  add(free > 1e9 ? 'ok' : 'warn', 'disk', free > 1e9 ? t.disk : t.diskLow, free > 1e9 ? '' : t.diskFix);
  const battery = powerMonitor.isOnBatteryPower();
  add(battery ? 'warn' : 'ok', 'power', battery ? t.battery : t.power, battery ? t.batteryFix : '');
  add('ok', 'local', t.local);
  add('warn', 'dnd', t.dnd, t.dndFix);
  return out;
}
