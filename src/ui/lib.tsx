import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Action } from '../shared/engine';
import { assetIdsOf, bigOf, contentOf } from '../shared/content';
import type { Item, Project, Snapshot, Tag } from '../shared/types';
import '../output/bridge.d';
import { en } from '../shared/en';

export const run = (cmd: string, args: Record<string, unknown> = {}) => window.bridge.call('op:do', { cmd, args }).catch(() => undefined);
export const act = (action: Action) => run('act', { action });
export interface Tick { pos: number; music: number; show: number; item: number; duration: number; musicDuration: number }

export function useSnapshot() {
  const [s, set] = useState<Snapshot | null>(null);
  useEffect(() => { const off = window.bridge.on('snapshot', set); void window.bridge.call<Snapshot>('op:do', { cmd: 'snapshot' }).then(set); return off; }, []);
  return s;
}
/** Only small pieces listen to the clock, so the rest of the window stays still while a video plays. */
export function useTick() {
  const [t, set] = useState<Tick>({ pos: 0, music: 0, show: 0, item: 0, duration: 0, musicDuration: 0 });
  useEffect(() => window.bridge.on('tick', set), []);
  return t;
}
/** Text boxes keep what is being typed and save as you go, without the saved copy jumping back in. */
export function useDraft(value: string, save: (v: string) => void, id: string) {
  const [draft, set] = useState(value);
  const last = useRef(id), focus = useRef(false);
  useEffect(() => { if (last.current !== id || !focus.current) { last.current = id; set(value); } }, [value, id]);
  return { value: draft, onChange: (e: { target: { value: string } }) => { set(e.target.value); save(e.target.value); }, onFocus: () => { focus.current = true; }, onBlur: () => { focus.current = false; } };
}
/** A choice this computer remembers, such as a panel's width. */
export function useKept<T>(key: string, start: T) {
  const [v, set] = useState<T>(() => { try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return start; } });
  return [v, (x: T) => { set(x); localStorage.setItem(key, JSON.stringify(x)); }] as const;
}
let held = 0;
/** While something on the laptop is open that uses the arrows, Enter and Escape. Other keys keep running the show. */
export function holdKeys() { held++; window.bridge.send('op:browsing', true); let done = false; return () => { if (done) return; done = true; held--; window.bridge.send('op:browsing', held > 0); }; }
/** A slider that follows the pointer at once and doesn't fight updates coming back. */
export function Slider({ label, value, max = 100, step = 1, onChange }: { label: string; value: number; max?: number; step?: number; onChange: (v: number) => void }) {
  const [held, hold] = useState<number | null>(null);
  return <input type="range" aria-label={label} min={0} max={max} step={step} value={held ?? value} onChange={(e) => { const v = Number(e.target.value); hold(v); onChange(v); }} onPointerUp={() => setTimeout(() => hold(null), 150)} onBlur={() => hold(null)} onKeyUp={() => hold(null)} />;
}
export const clock = (s: number) => { const t = Math.max(0, Math.floor(s)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, x = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
export const keyName = (c: string) => ({ ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓', Backspace: '⌫', Minus: '-', Equal: '=' })[c] ?? c.replace(/^(Key|Digit)/, '');

const PATHS: Record<string, ReactNode> = {
  prev: <path d="M10 3 5 8l5 5" />, next: <path d="m6 3 5 5-5 5" />, play: <path className="f" d="M4.5 2.6v10.8L13.2 8z" />, pause: <><rect className="f" x="3.6" y="2.8" width="3.2" height="10.4" rx=".8" /><rect className="f" x="9.2" y="2.8" width="3.2" height="10.4" rx=".8" /></>,
  skip: <><path className="f" d="M3 3v10l7-5z" /><path d="M12.4 3v10" /></>, undo: <path d="M6 3 2.5 6.5 6 10M3 6.5h6.2a3.4 3.4 0 0 1 0 6.8H7" />, plus: <path d="M8 3v10M3 8h10" />, close: <path d="m4 4 8 8M12 4l-8 8" />,
  sun: <><circle cx="8" cy="8" r="2.8" /><path d="M8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" /></>, moon: <path d="M13 9.6A5.6 5.6 0 0 1 6.4 3a5.6 5.6 0 1 0 6.6 6.6z" />,
  note: <><path d="M6 12.2V3.4l7-1.4v8.6" /><circle cx="4.3" cy="12.2" r="1.7" /><circle cx="11.3" cy="10.6" r="1.7" /></>, sound: <><path d="M2.5 6v4h2.6L8.6 13V3L5.1 6z" /><path d="M11 5.8a3.2 3.2 0 0 1 0 4.4" /></>, mute: <><path d="M2.5 6v4h2.6L8.6 13V3L5.1 6z" /><path d="m11 6 3.4 4M14.4 6 11 10" /></>,
  dark: <rect className="f" x="2" y="3.2" width="12" height="9.6" rx="1.4" />, badge: <><rect x="2" y="3.2" width="12" height="9.6" rx="1.4" /><circle className="f" cx="8" cy="8" r="2.2" /></>,
  up: <path d="M8 13V3M4 7l4-4 4 4" />, down: <path d="M8 3v10M4 9l4 4 4-4" />, check: <path d="m3 8.5 3.2 3.2L13 4.8" />, trash: <path d="M3 4.5h10M6.2 4.5V3h3.6v1.5M4.2 4.5l.6 8.5h6.4l.6-8.5" />, pen: <path d="M3 13l.7-2.9L10.9 3l2.1 2.1-7.1 7.2z" />, copy: <><rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.4" /><path d="M10.5 3H4.4A1.4 1.4 0 0 0 3 4.4v6.1" /></>,
  again: <path d="M13 3v3.2H9.8M12.7 6.2A5 5 0 1 0 13 8.6" />, open: <path d="M9 3h4v4M13 3 7.5 8.5M7 4H3.5v8.5H12V9" />, screen: <><rect x="2" y="3" width="12" height="8" rx="1.2" /><path d="M6 13.5h4" /></>, fold: <path d="m4 10 4-4 4 4" />, eyeoff: <path d="M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4zM3 13 13 3" />, eye: <><path d="M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4z" /><circle cx="8" cy="8" r="1.6" /></>, hand: <path d="M3 2.5 12.5 7 8.6 8.6 7 12.5z" />, gear: <><circle cx="8" cy="8" r="2" /><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6 5 5M11 11l1.4 1.4M3.6 12.4 5 11M11 5l1.4-1.4" /></>
};
export const Icon = ({ n }: { n: string }) => <svg viewBox="0 0 16 16" aria-hidden="true">{PATHS[n]}</svg>;
export const IconButton = ({ n, label, k, ...x }: { n: string; label: string; k?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...x} className={`ic ${x.className ?? ''}`} aria-label={label} title={k ? `${label} (${k})` : label}><Icon n={n} /></button>;

const ICON: Record<Tag, string> = { ok: '✓', net: '◌', old: '↻', bad: '✕' };
export const TagText = ({ tag, short }: { tag: Tag; short?: boolean }) => <span className={`t-${tag} s`} title={en.tag[tag]}>{ICON[tag]}{short && tag === 'ok' ? <span style={{ position: 'absolute', clipPath: 'inset(50%)' }}>{en.tag.ok}</span> : ` ${en.tag[tag]}`}</span>;
export const kindName = (i: Item) => (i.type === 'deck' ? en.kind[i.source] : en.kind[i.type]);
export const url = (p: Project, rel?: string) => (rel ? `media://${p.id}/${rel.split('/').map(encodeURIComponent).join('/')}` : undefined);

/** The small picture for an item, or for one of its slides. */
export function thumbOf(p: Project, i: Item, slide = 0, fallback = false): string | undefined {
  const c = contentOf(i, fallback);
  if (i.type === 'html') return url(p, i.thumbs[slide] || i.thumbs[0]);
  if (c.kind === 'video') return url(p, p.assets[c.asset]?.thumb);
  if (c.kind === 'deck') return url(p, p.assets[c.slides[slide]?.asset]?.thumb);
  return url(p, assetIdsOf(i).map((a) => p.assets[a]?.thumb).find(Boolean));
}
/** The same picture at full quality, for anything larger than a list entry. */
export function sharpOf(p: Project, i: Item, slide = 0, fallback = false): string | undefined {
  const c = contentOf(i, fallback);
  if (c.kind === 'deck') return url(p, p.assets[c.slides[slide]?.asset]?.path);
  if (i.type === 'html' && i.sharp) return url(p, i.thumbs[slide] ? bigOf(i.thumbs[slide]) : i.thumbs[0] && bigOf(i.thumbs[0]));
  return thumbOf(p, i, slide, fallback);
}
/** The logo as guests see it: still, or playing over and over without sound. */
export function LogoPic({ p, faint }: { p: Project; faint?: boolean }) {
  const a = p.settings.logo ? p.assets[p.settings.logo] : undefined, fit = p.settings.logoFit ?? 'cover', small = fit === 'small';
  const style = { position: 'absolute', inset: small ? '20%' : 0, width: small ? '60%' : '100%', height: small ? '60%' : '100%', objectFit: fit === 'cover' ? 'cover' : 'contain', opacity: faint ? 0.35 : 1 } as const;
  return !a ? null : a.kind === 'video' ? <video key={a.path} src={url(p, a.path)} style={style} muted autoPlay loop playsInline disablePictureInPicture aria-label="Logo" /> : <img src={url(p, a.path)} alt="Logo" style={style} />;
}
export const Pic = ({ src, first, title }: { src?: string; first?: string; title: string }) => (src ? <>{first && first !== src && <img src={first} alt="" draggable={false} />}<img src={src} alt="" draggable={false} /></> : <div className="over" style={{ background: '#22262B' }}><b dir="auto" style={{ fontSize: 15 }}>{title}</b></div>);

export function Dialog({ title, onClose, children, width }: { title: string; onClose: () => void; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const first = ref.current?.querySelector<HTMLElement>('input,textarea,select,button'); first?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  return <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && onClose()}><div className="dialog" role="dialog" aria-modal="true" aria-label={title} ref={ref} style={{ width }}><h2>{title}</h2>{children}</div></div>;
}
