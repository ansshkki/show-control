import type { MouseEvent } from 'react';
import { musicMode } from '../shared/engine';
import { slideInfo } from '../shared/content';
import type { Item, MusicMode, Project, Snapshot } from '../shared/types';
import { act, run } from './lib';

export interface Entry { label: string; run?: () => unknown; off?: boolean; on?: boolean; key?: string; sub?: Menu }
/** null draws a line; false and undefined are left out. */
export type Menu = (Entry | null | false | undefined)[];
interface Plain { id: string; label: string; enabled: boolean; checked?: boolean; key?: string; sub?: Plain[] | undefined }

export interface Point { x: number; y: number }
let draw: ((m: Menu, at: Point) => void) | null = null;
export const onMenu = (fn: (m: Menu, at: Point) => void) => { draw = fn; return () => { if (draw === fn) draw = null; }; };

/** Opens a menu at the pointer. */
export async function openMenu(e: MouseEvent | Point, menu: Menu) {
  const at = 'clientX' in e ? { x: e.clientX, y: e.clientY } : e;
  if ('clientX' in e) { e.preventDefault(); e.stopPropagation(); }
  if (!window.bridge.testing) return draw?.(menu, at);
  // The automatic tests read the entries and answer for the person.
  const jobs = new Map<string, () => unknown>();
  const plain = (m: Menu, at: string): (Plain | null)[] => m.filter((x): x is Entry | null => x !== false && x !== undefined).map((x, n) => { if (!x) return null; const id = `${at}${n}`; if (x.run) jobs.set(id, x.run); return { id, label: x.label, enabled: !x.off, checked: x.on, key: x.key, sub: x.sub && (plain(x.sub, `${id}.`) as Plain[]) }; });
  const id = await run('menu', { items: plain(menu, '') });
  if (typeof id === 'string') await jobs.get(id)?.();
}

/** The look of an entry follows from what it does, so the same action looks the same in every menu. */
const DRESS: [RegExp, string, ('danger' | 'show')?][] = [
  [/^Show on the big screen|^Bring back|^Show the logo/, 'play', 'show'], [/^(Remove|Delete)/, 'trash', 'danger'], [/^Hide the big|^Black$/, 'dark'], [/^Logo$|logo…$/, 'badge'], [/^Preview$/, 'eye'], [/^Rehearse/, 'screen'], [/^Rename/, 'pen'], [/^(Duplicate|Copy|Export)/, 'copy'], [/^Add /, 'plus'],
  [/^(Play|Play now)$/, 'play'], [/^Pause$/, 'pause'], [/^Next$|^Move right/, 'next'], [/^Previous$|^Move left/, 'prev'], [/^(Next file|Play next|Play after)/, 'skip'], [/^(Back to|Undo)/, 'undo'], [/^(Move up|Move to the top|Move to the start)/, 'up'], [/^(Move down|Move to the bottom|Move to the end)/, 'down'],
  [/^(Reload|Test again|Look for|Convert|Change by|Replace)/, 'again'], [/^Interact/, 'hand'], [/^(Set up|When it|Transition|Picture$|This file)/, 'gear'], [/^How music/, 'note'], [/^Open/, 'open']
];
export const dressOf = (e: Entry): { icon?: string; tone?: string } => { const d = DRESS.find(([r]) => r.test(e.label)); return d && e.on === undefined ? { icon: d[1], tone: d[2] } : {}; };

const set = (id: string, key: string, value: unknown) => () => run('setItem', { id, key, value });
const pick = <T,>(now: T, all: [T, string][], go: (v: T) => () => unknown): Menu => all.map(([v, label]) => ({ label, on: v === now, run: go(v) }));
const orderOf = (p: Project, i: Item): Menu => { const n = p.items.indexOf(i), last = p.items.length - 1, to = (x: number) => () => run('moveItem', { id: i.id, to: x }); return [{ label: 'Move up', key: 'Alt+Up', off: n <= 0, run: to(n - 1) }, { label: 'Move down', key: 'Alt+Down', off: n >= last, run: to(n + 1) }, { label: 'Move to the top', off: n <= 0, run: to(0) }, { label: 'Move to the bottom', off: n >= last, run: to(last) }]; };

export const addMenu = (link?: () => void): Menu => [{ label: 'Add files…', run: () => run('chooseFiles') }, { label: 'Add folder…', run: () => run('chooseFolder') }, link && { label: 'Add link…', run: link }];

export function fileMenu(p: Project, i: Item, s: Snapshot, o: { rename: () => void; deck: () => void }): Menu {
  const spare = i.type === 'canva' ? i.offline : i.type === 'web' ? i.fallback : null, every = i.type === 'deck' ? i.interval : null;
  return [
    { label: 'Show on the big screen now', run: () => run('present', { from: { itemId: i.id, slide: 0 } }) }, { label: 'Rehearse from here', off: s.engine?.show.active, run: () => run('start', { window: true, from: { itemId: i.id, slide: 0 } }) }, null,
    { label: 'Rename', key: 'F2', run: o.rename }, { label: 'Duplicate', run: () => run('duplicateItem', { id: i.id }) },
    s.tags[i.id] === 'bad' && { label: 'Convert to a safe format', run: () => run('convert', { id: i.id }) },
    i.type === 'deck' && { label: 'Add pictures…', run: () => run('addSlides', { id: i.id }) },
    i.type === 'html' && { label: 'Set up presenter view…', run: o.deck }, i.type === 'html' && { label: 'Test again', run: () => run('retest', { id: i.id }) },
    i.type === 'canva' && { label: 'Open Canva', run: () => run('openCanva', { id: i.id }) }, i.type === 'canva' && !!spare && { label: 'I changed this design', on: i.stale, run: set(i.id, 'stale', !i.stale) },
    (i.type === 'canva' || i.type === 'web') && { label: spare ? 'Replace offline copy…' : 'Add offline copy…', run: () => run('attach', { id: i.id }) }, null,
    i.type === 'deck' && { label: 'Change by itself', sub: pick(every, [[null, 'Off'], ...[3, 4, 5, 8, 10, 15, 30].map((n): [number | null, string] => [n, `Every ${n} seconds`])], (v) => set(i.id, 'interval', v)) },
    { label: 'When it ends', sub: pick(i.end, [['hold', 'Hold'], ['black', 'Black'], ['loop', 'Loop'], ['next', 'Next file']], (v) => set(i.id, 'end', v)) },
    { label: 'Transition in', sub: pick(i.transition, [['fade', 'Fade'], ['cut', 'Cut'], ['black', 'Fade through black']], (v) => set(i.id, 'transition', v)) },
    'fit' in i && { label: 'Picture', sub: pick(i.fit, [['contain', 'Show all'], ['cover', 'Fill screen']], (v) => set(i.id, 'fit', v)) }, null,
    ...orderOf(p, i), null, { label: 'Remove', key: 'Delete', run: () => run('removeItem', { id: i.id }) }
  ];
}
export function liveFileMenu(p: Project, i: Item, live: string | undefined): Menu {
  const at = p.items.findIndex((x) => x.id === live), n = p.items.indexOf(i), mine = i.id === live;
  return [
    { label: 'Show on the big screen now', off: mine, run: () => act({ t: 'jump', at: { itemId: i.id, slide: 0 } }) }, { label: 'Preview', off: mine, run: () => act({ t: 'preview', at: { itemId: i.id, slide: 0 } }) },
    { label: 'Play after the current file', off: mine || n === at + 1, run: () => run('moveItem', { id: i.id, to: n < at ? at : at + 1 }) }, null, ...orderOf(p, i), null,
    { label: 'Remove from the show', off: mine, run: () => run('removeItem', { id: i.id, sure: true }) }
  ];
}
export function slideMenu(i: Item, n: number, o: { file?: Menu; running?: boolean } = {}): Menu {
  const count = slideInfo(i).length, to = (x: number) => () => run('moveSlide', { id: i.id, from: n, to: x }), edit = i.type === 'deck';
  return [
    { label: 'Show on the big screen now', run: () => run('present', { from: { itemId: i.id, slide: n } }) }, { label: 'Rehearse from this slide', off: o.running, run: () => run('start', { window: true, from: { itemId: i.id, slide: n } }) },
    ...(edit ? ([null, { label: 'Duplicate slide', run: () => run('duplicateSlide', { id: i.id, slide: n }) }, { label: 'Add pictures after this…', run: () => run('addSlides', { id: i.id, at: n + 1 }) }, null, { label: 'Move left', off: n <= 0, run: to(n - 1) }, { label: 'Move right', off: n >= count - 1, run: to(n + 1) }, { label: 'Move to the start', off: n <= 0, run: to(0) }, { label: 'Move to the end', off: n >= count - 1, run: to(count - 1) }, null, { label: 'Remove slide', key: 'Delete', off: count < 2, run: () => run('removeSlide', { id: i.id, slide: n }) }] as Menu) : []),
    ...(o.file ? [null, { label: 'This file', sub: o.file }] : [])
  ];
}
export const liveSlideMenu = (i: Item, n: number, isLive: boolean): Menu => [{ label: 'Show on the big screen now', off: isLive, run: () => act({ t: 'jump', at: { itemId: i.id, slide: n } }) }, { label: 'Preview', off: isLive, run: () => act({ t: 'preview', at: { itemId: i.id, slide: n } }) }];

export const MODES: [MusicMode, string][] = [['all', 'Play all, repeat'], ['list', 'Play all once'], ['one', 'Repeat one'], ['single', 'Play one once']];
export function trackMenu(p: Project, n: number, o: { live?: { index: number; playing: boolean }; rename?: () => void }): Menu {
  const last = p.music.length - 1, to = (x: number) => () => run('moveMusic', { index: n, to: x }), on = o.live?.index === n;
  return [
    o.live && { label: on && o.live.playing ? 'Pause' : 'Play now', run: () => act(on ? { t: 'musicToggle' } : { t: 'musicGo', index: n }) }, o.live && { label: 'Play next', off: on || n === o.live.index + 1, run: to(n < o.live.index ? o.live.index : o.live.index + 1) }, o.live && null,
    o.rename && { label: 'Rename', run: o.rename }, { label: 'Move up', off: n <= 0, run: to(n - 1) }, { label: 'Move down', off: n >= last, run: to(n + 1) }, null,
    { label: 'How music plays', sub: pick(musicMode(p), MODES, (v) => () => run('setting', { key: 'musicMode', value: v })) }, { label: 'Add music…', run: () => run('chooseFiles') }, null,
    { label: 'Remove', off: on && o.live?.playing, run: () => run('removeMusic', { index: n }) }
  ];
}
export const volumeMenu = (go: (v: number) => unknown, now: number): Menu => [100, 75, 50, 25, 0].map((v) => ({ label: v ? `${v}%` : 'Off', on: v === now, run: () => go(v) }));
