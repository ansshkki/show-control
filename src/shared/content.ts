import type { Item, Offline, Project, Slide, Tag, Id } from './types';

/** What an item actually plays right now, after offline copies and fallbacks are taken into account. */
export type Content =
  | { kind: 'video'; asset: Id }
  | { kind: 'deck'; slides: Slide[]; interval: number | null }
  | { kind: 'html' }
  | { kind: 'web'; url: string }
  | { kind: 'canva'; url: string }
  | { kind: 'none' };

const offline = (o: Offline): Content => (o.kind === 'video' ? { kind: 'video', asset: o.asset } : { kind: 'deck', slides: o.slides, interval: null });

export function contentOf(item: Item, useFallback = false): Content {
  switch (item.type) {
    case 'video': return { kind: 'video', asset: item.asset };
    case 'deck': return { kind: 'deck', slides: item.slides, interval: item.interval };
    case 'html': return { kind: 'html' };
    case 'web': return useFallback && item.fallback ? offline(item.fallback) : { kind: 'web', url: item.url };
    case 'canva':
      if (item.offline && (!item.online || useFallback)) return offline(item.offline);
      return item.url ? { kind: 'canva', url: item.url } : { kind: 'none' };
  }
}

export function slideInfo(item: Item, useFallback = false): { title: string; notes: string }[] {
  const c = contentOf(item, useFallback);
  if (c.kind === 'deck') return c.slides;
  if (c.kind === 'html' && item.type === 'html') return item.report?.presenter ? item.slides : [];
  return [];
}
export const bigOf = (thumb: string) => thumb.replace(/\.thumb\.jpg$/, '.big.jpg');
export const slideCount = (item: Item, useFallback = false) => slideInfo(item, useFallback).length;

export function assetIdsOf(item: Item): Id[] {
  const off = (o?: Offline): Id[] => (!o ? [] : o.kind === 'video' ? [o.asset] : [...o.slides.map((s) => s.asset), ...(o.pdf ? [o.pdf] : [])]);
  switch (item.type) {
    case 'video': return [item.asset];
    case 'deck': return [...item.slides.map((s) => s.asset), ...(item.pdf ? [item.pdf] : [])];
    case 'canva': return off(item.offline);
    case 'web': return off(item.fallback);
    default: return [];
  }
}

export function tagOf(item: Item, p: Project): Tag {
  const ids = assetIdsOf(item);
  if (ids.some((id) => !p.assets[id] || p.assets[id].problem)) return 'bad';
  switch (item.type) {
    case 'video': return 'ok';
    case 'deck': return item.slides.length ? 'ok' : 'bad';
    case 'html': return item.external.length ? 'net' : 'ok';
    case 'web': return 'net';
    case 'canva':
      if (!item.offline) return item.url ? 'net' : 'bad';
      if (item.online) return 'net';
      return item.stale ? 'old' : 'ok';
  }
}

/** Online items stop blocking the show once there is a local fallback or the operator accepted them. */
export function blocks(item: Item, p: Project): boolean {
  const tag = tagOf(item, p);
  if (tag === 'bad') return true;
  return tag === 'net' && !item.accepted;
}

export function hasSound(item: Item, p: Project, useFallback = false): boolean {
  const c = contentOf(item, useFallback);
  return c.kind === 'video' && p.assets[c.asset]?.hasAudio !== false;
}
