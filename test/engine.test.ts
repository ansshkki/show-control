import { describe, expect, it } from 'vitest';
import { blocks, tagOf } from '../src/shared/content';
import { mix, newEngine, newShow, reduce, type Action } from '../src/shared/engine';
import { BROWSE, DEFAULT_KEYS, readKey, toAction } from '../src/shared/keys';
import type { Engine, Item, Project } from '../src/shared/types';

const base = (id: string, x: object) => ({ id, title: id, notes: '', transition: 'cut', volume: 100, end: 'hold', duck: true, ...x }) as unknown as Item;
const slides = (n: number) => Array.from({ length: n }, (_, i) => ({ asset: 'a', title: String(i), notes: '' }));
const project = (over: Partial<Project> = {}): Project => ({
  v: 1, id: 'proj00000', name: 'x', createdAt: 0, openedAt: 0,
  items: [base('v', { type: 'video', asset: 'a', fit: 'contain' }), base('d', { type: 'deck', source: 'pdf', slides: slides(12), interval: null, fit: 'contain' }), base('h', { type: 'html', dir: 'html/h', entry: 'i.html', slides: slides(3), thumbs: [], external: [], report: { presenter: true } }), base('w', { type: 'web', url: 'https://x.test' })],
  music: ['m1', 'm2'], assets: { a: { id: 'a', name: 'a', path: 'media/a', size: 1, sha256: '', kind: 'video', hasAudio: true } }, settings: { panic: 'black-silent', duckAmount: 75, music: { loop: true, fade: 1 } }, ...over
});
const run = (p: Project, e: Engine, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, p).e, e);
const start = (p = project()) => run(p, newEngine(newShow(p.id)), { t: 'start' });

describe('engine', () => {
  it('starts on the first item and moves by item', () => {
    const p = project(); let e = start(p);
    expect(e.show.live).toEqual({ itemId: 'v', slide: 0 });
    e = run(p, e, { t: 'nextItem' }); expect(e.show.live).toEqual({ itemId: 'd', slide: 0 });
  });
  it('never changes the live place while browsing privately', () => {
    const p = project(); let e = run(p, start(p), { t: 'nextItem' }); const live = e.show.live;
    for (let i = 0; i < 12; i++) { e = run(p, e, { t: 'preview', at: { itemId: 'd', slide: i } }); expect(e.show.live).toBe(live); }
  });
  it('jumps by number and returns to the exact earlier place', () => {
    const p = project(); let e = run(p, start(p), { t: 'tick', pos: 42 }, { t: 'preview', at: { itemId: 'd', slide: 6 } }, { t: 'enter' });
    expect(e.show.live).toEqual({ itemId: 'd', slide: 6 });
    e = run(p, e, { t: 'digit', d: '1' }, { t: 'digit', d: '1' }, { t: 'enter' }); expect(e.show.live!.slide).toBe(10);
    e = run(p, e, { t: 'back' }); expect(e.show.live!.slide).toBe(6);
    e = run(p, e, { t: 'back' }); expect(e.show.live!.itemId).toBe('v'); expect(e.show.pos).toBe(42);
  });
  it('rejects slide numbers that do not exist', () => {
    const p = project(); const e = run(p, start(p), { t: 'nextItem' }, { t: 'digit', d: '9' }, { t: 'digit', d: '9' }, { t: 'enter' });
    expect(e.show.live!.slide).toBe(0); expect(e.ui.hint).toBe('noSuchSlide');
  });
  it('crosses into the next and the previous file at the ends', () => {
    const p = project(); let e = run(p, start(p), { t: 'next' }); expect(e.show.live).toEqual({ itemId: 'd', slide: 0 });
    e = run(p, e, { t: 'jump', at: { itemId: 'd', slide: 11 } }, { t: 'next' }); expect(e.show.live).toEqual({ itemId: 'h', slide: 0 });
    e = run(p, e, { t: 'atEnd', d: -1 }); expect(e.show.live).toEqual({ itemId: 'd', slide: 11 });
    e = run(p, e, { t: 'jump', at: { itemId: 'v', slide: 0 } }, { t: 'prev' }); expect(e.show.live!.itemId).toBe('v'); expect(e.ui.hint).toBe('startOfShow');
    e = run(p, e, { t: 'jump', at: { itemId: 'w', slide: 0 } }, { t: 'next' }); expect(e.show.live!.itemId).toBe('w'); expect(e.ui.hint).toBe('endOfShow');
  });
  it('panic keeps the exact place and silences by mode', () => {
    const p = project(); const e = run(p, start(p), { t: 'musicToggle' }, { t: 'tick', pos: 9 }, { t: 'panic' });
    expect(mix(e, p, false)).toMatchObject({ item: 0, itemPlaying: false, musicPlaying: false });
    expect(mix(e, project({ settings: { ...p.settings, panic: 'logo-music' } }), false).musicPlaying).toBe(true);
    const back = run(p, e, { t: 'panic' }); expect(back.show.pos).toBe(9); expect(mix(back, p, false).itemPlaying).toBe(true);
  });
  it('follows each end behaviour', () => {
    const at = (end: string) => { const p = project(); (p.items[0] as Item).end = end as never; return run(p, start(p), { t: 'ended' }); };
    expect(at('hold').show).toMatchObject({ playing: false, endedBlack: false });
    expect(at('black').show.endedBlack).toBe(true); expect(at('next').show.live!.itemId).toBe('d'); expect(at('loop').show.playing).toBe(true);
  });
  it('ducks music only when the item allows it', () => {
    const p = project(); const e = start(p); expect(mix(e, p, true).music).toBeCloseTo(0.15);
    p.items[0].duck = false; expect(mix(e, p, true).music).toBeCloseTo(0.6);
  });
  it('sends html steps to the page instead of guessing', () => {
    const p = project(); const e = run(p, start(p), { t: 'preview', at: { itemId: 'h', slide: 0 } }, { t: 'goLive' });
    expect(reduce(e, { t: 'next' }, p).fx).toEqual([{ t: 'html', op: 'next', itemId: 'h' }]);
  });
  it('plays music in each mode', () => {
    const at = (mode: string, index: number) => { const p = project(); p.settings.music.mode = mode as never; const e = run(p, start(p), { t: 'musicGo', index }); const r = reduce(e, { t: 'musicEnded' }, p); return [r.e.show.music.index, r.e.show.music.playing, r.fx.length]; };
    expect(at('all', 0)).toEqual([1, true, 0]); expect(at('all', 1)).toEqual([0, true, 0]); expect(at('list', 0)).toEqual([1, true, 0]); expect(at('list', 1)).toEqual([0, false, 0]);
    expect(at('one', 1)).toEqual([1, true, 1]); expect(at('single', 1)).toEqual([1, false, 1]);
  });
  it('jumps straight to any slide of any file, and back', () => {
    const p = project(); let e = run(p, start(p), { t: 'jump', at: { itemId: 'd', slide: 9 } }); expect(e.show.live).toEqual({ itemId: 'd', slide: 9 });
    e = run(p, e, { t: 'back' }); expect(e.show.live!.itemId).toBe('v');
  });
  it('survives edits that remove the live item', () => {
    const p = project(); const e = run(p, start(p), { t: 'nextItem' }); p.items = p.items.filter((i) => i.id !== 'd');
    expect(run(p, e, { t: 'projectChanged' }).show.live).toBeNull();
  });
  it('labels and blocks honestly', () => {
    const p = project(); const w = p.items[3];
    expect(tagOf(w, p)).toBe('net'); expect(blocks(w, p)).toBe(true); w.accepted = true; expect(blocks(w, p)).toBe(false);
  });
  it('stays valid under 20,000 random actions', () => {
    const p = project(); let e = start(p); let seed = 7; const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
    const acts: (() => Action)[] = [() => ({ t: 'nextItem' }), () => ({ t: 'next' }), () => ({ t: 'prev' }), () => ({ t: 'enter' }), () => ({ t: 'back' }), () => ({ t: 'panic' }), () => ({ t: 'digit', d: String(rnd(10)) }), () => ({ t: 'preview', at: { itemId: p.items[rnd(4)].id, slide: rnd(14) } }), () => ({ t: 'ended' }), () => ({ t: 'autoAdvance' }), () => ({ t: 'musicEnded' }), () => ({ t: 'start' }), () => ({ t: 'useFallback', itemId: 'w', on: true })];
    for (let i = 0; i < 20000; i++) {
      e = run(p, e, acts[rnd(acts.length)]());
      const item = p.items.find((x) => x.id === e.show.live!.itemId)!; expect(item).toBeTruthy();
      expect(e.show.live!.slide).toBeGreaterThanOrEqual(0); expect(e.show.live!.slide).toBeLessThan(item.type === 'deck' ? 12 : 3);
      expect(e.show.history.length).toBeLessThanOrEqual(50);
    }
  });
});

describe('keys', () => {
  const k = (code: string, x = {}) => ({ code, repeat: false, ctrl: false, meta: false, alt: false, shift: false, ...x });
  const live = { typing: false, captured: false };
  it('steps slides with Space and clickers, unless the key was reassigned', () => {
    expect(readKey(k('Space'), DEFAULT_KEYS, live)).toEqual({ cmd: 'next' }); expect(readKey(k('PageUp'), DEFAULT_KEYS, live)).toEqual({ cmd: 'prev' });
    expect(readKey(k('Space'), { ...DEFAULT_KEYS, togglePlay: 'Space' }, live)).toEqual({ cmd: 'togglePlay' });
  });
  it('reads positions, not letters, so an Arabic layout works', () => {
    for (const [cmd, code] of Object.entries(DEFAULT_KEYS)) expect(readKey(k(code), DEFAULT_KEYS, live)).toEqual({ cmd });
    expect(readKey(k('Numpad7'), DEFAULT_KEYS, live)).toEqual({ cmd: 'digit', digit: '7' });
  });
  it('ignores held keys, but lets volume repeat', () => {
    expect(readKey(k('Space', { repeat: true }), DEFAULT_KEYS, live)).toBe('swallow');
    expect(readKey(k('Equal', { repeat: true }), DEFAULT_KEYS, live)).toEqual({ cmd: 'musicUp' });
  });
  it('leaves typing alone except for the panic chord', () => {
    const t = { typing: true, captured: false };
    expect(readKey(k('KeyB'), DEFAULT_KEYS, t)).toBeNull(); expect(readKey(k('KeyB', { ctrl: true, shift: true }), DEFAULT_KEYS, t)).toEqual({ cmd: 'panic' });
  });
  it('leaves the show its own keys while all slides are open', () => { for (const c of ['ArrowDown', 'Enter', 'Escape', 'Digit4', 'Numpad4']) expect(BROWSE.test(c)).toBe(true); for (const c of ['Space', 'PageDown', 'PageUp', 'KeyB', 'KeyL', 'KeyG', 'Backspace', 'KeyN']) expect(BROWSE.test(c)).toBe(false); });
  it('escape never does anything', () => expect(readKey(k('Escape'), DEFAULT_KEYS, live)).toBe('swallow'));
  it('maps to actions', () => expect(toAction('digit', '3')).toEqual({ t: 'digit', d: '3' }));
});
