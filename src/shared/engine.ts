import { contentOf, slideCount } from './content';
import type { Engine, Id, Item, MusicMode, Place, Project, ShowState } from './types';

export type Action =
  /** `from: null` opens the big screen with nothing on it yet. */
  | { t: 'start'; from?: Place | null }
  | { t: 'stop' }
  | { t: 'resume' }
  | { t: 'nextItem' }
  | { t: 'next' }
  | { t: 'prev' }
  | { t: 'preview'; at: Place | null }
  | { t: 'goLive' }
  /** Straight to the big screen, without a private look first. */
  | { t: 'jump'; at: Place }
  | { t: 'digit'; d: string }
  | { t: 'enter' }
  | { t: 'clearDigits' }
  | { t: 'back' }
  | { t: 'togglePlay' }
  | { t: 'seek'; pos: number }
  /** Hides the big screen, or brings it back when it already looks that way. Without `look` it is plain black. */
  | { t: 'panic'; look?: 'black' | 'logo' | 'test' }
  | { t: 'tick'; pos?: number; musicPos?: number; dt?: number }
  | { t: 'ended' }
  | { t: 'autoAdvance' }
  /** An HTML deck was asked for a step and nothing moved: it is at its first or last one. */
  | { t: 'atEnd'; d: 1 | -1 }
  | { t: 'htmlAt'; itemId: Id; slide: number }
  | { t: 'htmlState'; itemId: Id; state: unknown }
  | { t: 'useFallback'; itemId: Id; on: boolean }
  | { t: 'interact' }
  | { t: 'unlock'; on: boolean }
  | { t: 'musicToggle' }
  | { t: 'musicGo'; index: number }
  | { t: 'musicEnded' }
  | { t: 'musicSeek'; pos: number }
  | { t: 'volume'; which: 'music' | 'item' | 'master'; value: number }
  | { t: 'mute' }
  | { t: 'projectChanged' };

/** Things the reducer cannot do itself because the page owns its own steps. */
export type Effect = { t: 'html'; op: 'next' | 'prev' | 'goTo'; itemId: Id; slide?: number } | { t: 'seek'; pos: number } | { t: 'musicSeek'; pos: number; hold?: boolean };

export const musicMode = (p: Project): MusicMode => p.settings.music.mode ?? (p.settings.music.loop ? 'all' : 'list');
export function newShow(projectId: Id): ShowState {
  return {
    v: 1, projectId, active: false, live: null, pos: 0, playing: false, endedBlack: false, history: [], panic: false,
    music: { index: 0, pos: 0, playing: false }, vol: { music: 60, item: 100, master: 100, muted: false },
    fallback: {}, html: {}, showElapsed: 0, itemElapsed: 0, savedAt: 0
  };
}
export const newEngine = (show: ShowState): Engine => ({ show, ui: { preview: null, digits: '', interact: false, unlocked: false, hint: null } });

const find = (p: Project, id: Id | undefined) => p.items.find((i) => i.id === id);
export const liveItem = (e: Engine, p: Project): Item | undefined => find(p, e.show.live?.itemId);
export function itemAfter(e: Engine, p: Project): Item | undefined {
  const i = p.items.findIndex((x) => x.id === e.show.live?.itemId);
  return p.items[i + 1];
}
export function itemBefore(e: Engine, p: Project): Item | undefined {
  const i = p.items.findIndex((x) => x.id === e.show.live?.itemId);
  return p.items[i - 1];
}
export const liveContent = (e: Engine, p: Project) => {
  const item = liveItem(e, p);
  return item ? contentOf(item, e.show.fallback[item.id]) : null;
};
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo));

export function reduce(e: Engine, a: Action, p: Project): { e: Engine; fx: Effect[] } {
  const s = e.show;
  const fx: Effect[] = [];
  const out = (show: Partial<ShowState>, ui: Partial<Engine['ui']> = {}) => ({ e: { show: { ...s, ...show }, ui: { ...e.ui, hint: null, ...ui } }, fx });
  const same = { e, fx };
  const item = liveItem(e, p);
  const count = item ? slideCount(item, s.fallback[item.id]) : 0;
  const isHtml = item?.type === 'html';

  /** Move the big screen. A jump is remembered so Backspace can undo it. */
  const go = (to: Place, jump: boolean, pos = 0) => {
    const target = find(p, to.itemId);
    if (!target) return same;
    const n = slideCount(target, s.fallback[target.id]);
    const slide = n ? clamp(to.slide, 0, n - 1) : 0;
    const history = jump && s.live ? [...s.history, { ...s.live, pos: s.pos }].slice(-50) : s.history;
    const stay = s.live?.itemId === target.id;
    if (stay && target.type === 'html') fx.push({ t: 'html', op: 'goTo', itemId: target.id, slide });
    if (stay && contentOf(target, s.fallback[target.id]).kind === 'video') fx.push({ t: 'seek', pos });
    return out(
      { live: { itemId: target.id, slide }, pos, playing: true, endedBlack: false, history, itemElapsed: stay ? s.itemElapsed : 0 },
      { preview: null, digits: '', interact: stay && e.ui.interact }
    );
  };

  /** Past the last slide comes the next file; before the first one comes the end of the previous file. */
  const cross = (d: number) => {
    const to = d > 0 ? itemAfter(e, p) : itemBefore(e, p);
    if (!to) return out({}, { hint: d > 0 ? 'endOfShow' : 'startOfShow' });
    return go({ itemId: to.id, slide: d > 0 ? 0 : Math.max(0, slideCount(to, s.fallback[to.id]) - 1) }, false);
  };

  switch (a.t) {
    case 'start': {
      const first = a.from === null ? null : a.from ?? (p.items[0] && { itemId: p.items[0].id, slide: 0 });
      if (a.from !== null && (!first || !find(p, first.itemId))) return same;
      const fresh = newShow(p.id);
      const show: ShowState = { ...fresh, vol: s.vol, music: { ...s.music }, fallback: {}, active: true, live: first || null, playing: true };
      return { e: { show, ui: newEngine(show).ui }, fx };
    }
    case 'stop': return { e: newEngine({ ...newShow(p.id), vol: s.vol }), fx };
    case 'resume': return out({ active: true, panic: false, playing: s.playing });
    case 'nextItem': {
      const n = itemAfter(e, p);
      return n ? go({ itemId: n.id, slide: 0 }, false) : out({}, { hint: 'endOfShow' });
    }
    case 'next':
    case 'prev': {
      if (!item || !s.live) return same;
      const d = a.t === 'next' ? 1 : -1;
      if (isHtml) {
        // The deck may still have reveal steps on its last slide, so it always gets the key.
        fx.push({ t: 'html', op: a.t, itemId: item.id });
        return out({}, { preview: null });
      }
      const to = s.live.slide + d;
      if (!count || to >= count || to < 0) return cross(d);
      return out({ live: { ...s.live, slide: to }, endedBlack: false }, { preview: null, digits: '' });
    }
    case 'atEnd': return cross(a.d);
    case 'preview': {
      if (a.at && !find(p, a.at.itemId)) return same;
      const isLive = a.at && s.live && a.at.itemId === s.live.itemId && a.at.slide === s.live.slide;
      return out({}, { preview: isLive ? null : a.at });
    }
    case 'jump': return go(a.at, true);
    case 'goLive': return e.ui.preview ? go(e.ui.preview, true) : same;
    case 'digit': return out({}, { digits: (e.ui.digits + a.d).replace(/^0+/, '').slice(0, 4) });
    case 'clearDigits': return out({}, { digits: '' });
    case 'enter': {
      if (e.ui.digits) {
        const n = Number(e.ui.digits);
        if (!s.live || n < 1 || n > count) return out({}, { digits: '', hint: 'noSuchSlide' });
        return go({ itemId: s.live.itemId, slide: n - 1 }, true);
      }
      return e.ui.preview ? go(e.ui.preview, true) : same;
    }
    case 'back': {
      if (e.ui.digits) return out({}, { digits: e.ui.digits.slice(0, -1) });
      const h = s.history[s.history.length - 1];
      if (!h) return out({}, { hint: 'noJump' });
      const r = go(h, false, h.pos);
      return { ...r, e: { ...r.e, show: { ...r.e.show, history: s.history.slice(0, -1) } } };
    }
    case 'togglePlay': return s.live ? out({ playing: !s.playing, endedBlack: false }) : same;
    case 'seek': fx.push({ t: 'seek', pos: Math.max(0, a.pos) }); return out({ pos: Math.max(0, a.pos), endedBlack: false });
    case 'panic': {
      const look = a.look ?? 'black';
      if (look === 'logo' && !p.settings.logo) return out({}, { hint: 'noLogo' });
      return s.panic && (s.look ?? 'black') === look ? out({ panic: false }, { interact: false }) : out({ panic: true, look }, { interact: false });
    }
    case 'tick': {
      const dt = a.dt ?? 0;
      return { e: { ...e, show: { ...s, pos: a.pos ?? s.pos, music: { ...s.music, pos: a.musicPos ?? s.music.pos }, showElapsed: s.showElapsed + (s.active ? dt : 0), itemElapsed: s.itemElapsed + (s.active && !s.panic ? dt : 0) } }, fx };
    }
    case 'ended':
    case 'autoAdvance': {
      if (!item || !s.live || s.panic) return same;
      if (a.t === 'autoAdvance' && s.live.slide < count - 1) return { e: { ...e, show: { ...s, live: { ...s.live, slide: s.live.slide + 1 } } }, fx };
      if (item.end === 'next') return itemAfter(e, p) ? go({ itemId: itemAfter(e, p)!.id, slide: 0 }, false) : out({ playing: false });
      if (item.end === 'loop') {
        if (a.t === 'ended') { fx.push({ t: 'seek', pos: 0 }); return out({ pos: 0 }); }
        return { e: { ...e, show: { ...s, live: { ...s.live, slide: 0 } } }, fx };
      }
      return out({ playing: false, endedBlack: item.end === 'black' });
    }
    case 'htmlAt':
      return s.live?.itemId === a.itemId && s.live.slide !== a.slide ? { e: { ...e, show: { ...s, live: { ...s.live, slide: a.slide } } }, fx } : same;
    case 'htmlState': return { e: { ...e, show: { ...s, html: { ...s.html, [a.itemId]: a.state } } }, fx };
    case 'useFallback': {
      const target = find(p, a.itemId);
      if (!target) return same;
      const fallback = { ...s.fallback, [a.itemId]: a.on };
      if (s.live?.itemId !== a.itemId) return out({ fallback });
      const n = slideCount(target, a.on);
      return out({ fallback, pos: 0, playing: true, live: { itemId: a.itemId, slide: n ? clamp(s.live.slide, 0, n - 1) : 0 } }, { interact: false });
    }
    case 'interact': return isHtml || item?.type === 'web' ? out({}, { interact: !e.ui.interact && !s.panic }) : same;
    case 'unlock': return out({}, { unlocked: a.on });
    case 'musicToggle': return p.music.length ? out({ music: { ...s.music, playing: !s.music.playing } }) : out({}, { hint: 'noMusic' });
    case 'musicGo': {
      if (!p.music.length) return same;
      const n = p.music.length;
      if (((a.index % n) + n) % n === s.music.index) fx.push({ t: 'musicSeek', pos: 0 });
      return out({ music: { index: ((a.index % n) + n) % n, pos: 0, playing: true } });
    }
    case 'musicEnded': {
      const n = p.music.length, i = s.music.index + 1, mode = musicMode(p);
      if (n && mode === 'one') { fx.push({ t: 'musicSeek', pos: 0 }); return { e: { ...e, show: { ...s, music: { ...s.music, pos: 0 } } }, fx }; }
      if (n && mode === 'single') { fx.push({ t: 'musicSeek', pos: 0, hold: true }); return { e: { ...e, show: { ...s, music: { ...s.music, pos: 0, playing: false } } }, fx }; }
      if (!n) return out({ music: { index: 0, pos: 0, playing: false } });
      if (i >= n && mode === 'list') { if (n === 1) fx.push({ t: 'musicSeek', pos: 0, hold: true }); return { e: { ...e, show: { ...s, music: { index: 0, pos: 0, playing: false } } }, fx }; }
      if (n === 1) fx.push({ t: 'musicSeek', pos: 0 });
      return { e: { ...e, show: { ...s, music: { index: i % n, pos: 0, playing: true } } }, fx };
    }
    case 'musicSeek': fx.push({ t: 'musicSeek', pos: a.pos }); return out({ music: { ...s.music, pos: a.pos } });
    case 'volume': return { e: { ...e, show: { ...s, vol: { ...s.vol, [a.which]: clamp(Math.round(a.value), 0, 100) } } }, fx };
    case 'mute': return out({ vol: { ...s.vol, muted: !s.vol.muted } });
    case 'projectChanged': {
      // Edits while unlocked must never leave the show pointing at something that is gone.
      const live = s.live && find(p, s.live.itemId) ? s.live : null;
      const n = live ? slideCount(find(p, live.itemId)!, s.fallback[live.itemId]) : 0;
      const ok = (h: Place) => !!find(p, h.itemId);
      return { e: { show: { ...s, live: live && n ? { ...live, slide: clamp(live.slide, 0, n - 1) } : live, history: s.history.filter(ok), music: p.music[s.music.index] ? s.music : { index: 0, pos: 0, playing: s.music.playing && p.music.length > 0 } }, ui: { ...e.ui, preview: e.ui.preview && ok(e.ui.preview) ? e.ui.preview : null } }, fx };
    }
  }
}

/** Volumes that really reach the speakers, 0-1. */
export function mix(e: Engine, p: Project, ducking: boolean) {
  const { vol, panic, music } = e.show;
  const silentPanic = panic && p.settings.panic.endsWith('silent');
  const master = vol.muted ? 0 : vol.master / 100;
  const item = liveItem(e, p);
  const duck = ducking && item?.duck !== false && !panic ? 1 - p.settings.duckAmount / 100 : 1;
  return {
    item: panic ? 0 : (master * vol.item * (item?.volume ?? 100)) / 10000,
    music: (master * vol.music * duck) / 100,
    musicPlaying: music.playing && !silentPanic,
    itemPlaying: e.show.playing && !panic
  };
}
