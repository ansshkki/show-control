import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { slideInfo } from '../shared/content';
import type { Item, Project, Snapshot } from '../shared/types';
import { clock, Icon, IconButton, kindName, run, sharpOf, TagText, thumbOf } from './lib';
import { slid, useSort } from './sort';

/** A line between two panels that can be dragged. Double-click puts it back. */
export function Split({ dir, size, set, start, min, max, flip, label }: { dir: 'v' | 'h'; size: number; set: (n: number) => void; start: number; min: number; max: number; flip?: boolean; label: string }) {
  const [on, setOn] = useState(false), from = useRef({ at: 0, size: 0 });
  const put = (n: number) => set(Math.round(Math.max(min, Math.min(max, n))));
  return <div className={`split ${dir} ${on ? 'on' : ''}`} role="separator" aria-label={label} aria-orientation={dir === 'v' ? 'vertical' : 'horizontal'} aria-valuenow={size} aria-valuemin={min} aria-valuemax={max} tabIndex={0}
    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = { at: dir === 'v' ? e.clientX : e.clientY, size }; setOn(true); }}
    onPointerMove={(e) => { if (on) put(from.current.size + ((dir === 'v' ? e.clientX : e.clientY) - from.current.at) * (flip ? -1 : 1)); }}
    onPointerUp={() => setOn(false)} onDoubleClick={() => set(start)}
    onKeyDown={(e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); put(size + d * 16 * (flip ? -1 : 1)); } }} />;
}

const ROW = 47;
/** Every file in the show. Click to look inside, drag to reorder, and the arrow button sends it live. */
export function FileList({ s, selected, live, state, onPick, onLive, onMenu, onBlank }: { s: Snapshot; selected?: string; live?: string; state?: string; onPick: (i: Item) => void; onLive?: (i: Item) => void; onMenu?: (e: MouseEvent, i: Item) => void; onBlank?: (e: MouseEvent) => void }) {
  const p = s.project!, box = useRef<HTMLDivElement>(null), order = p.items.map((i) => i.id).join();
  const sort = useSort({ axis: 'y', pitch: ROW, count: p.items.length, box, order, move: (from, to) => void run('moveItem', { id: p.items[from].id, to }) });
  useEffect(() => { box.current?.querySelector('[data-live]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [live, selected]);
  const coming = s.jobs.filter((j) => j.row), busy = (id: string) => s.jobs.find((j) => j.itemId === id);
  useEffect(() => { if (coming.length) box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' }); }, [coming.length]);
  return <div className="scroll grow" data-scroll ref={box} style={{ paddingBottom: 8 }} onContextMenu={onBlank}>
    {p.items.map((i, n) => { const isL = i.id === live, n2 = slideInfo(i).length, group = i.type === 'deck' && i.source !== 'pdf' && i.source !== 'ppt'; return <div key={i.id} data-live={isL || (!live && selected === i.id) || undefined} data-add={group && !onLive ? i.id : undefined} className={`file ${isL ? 'on' : ''} ${selected === i.id ? 'browse' : ''}`} {...sort.bind(n)} onContextMenu={(e) => onMenu?.(e, i)} style={{ height: ROW, ...slid('y', sort.offset(n), sort.held === n, sort.active) }}>
      <button onClick={() => onPick(i)} onDoubleClick={() => onLive?.(i)} aria-current={isL || undefined} title={i.title} onKeyDown={(e) => { if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); void run('moveItem', { id: i.id, to: n + (e.key === 'ArrowUp' ? -1 : 1) }); } if (e.key === 'Delete' && !onLive) void run('removeItem', { id: i.id }); }}>
        <span className="tiny">{thumbOf(p, i) && <img src={thumbOf(p, i)} alt="" loading="lazy" draggable={false} />}</span>
        <span className="grow" style={{ position: 'relative' }}><span className="cut" dir="auto" style={{ display: 'block', textAlign: 'left', fontWeight: isL ? 600 : 400 }}>{i.title}</span><span className="s m cut" style={{ display: 'block' }}>{kindName(i)}{i.type === 'video' && p.assets[i.asset]?.duration ? ` ${clock(p.assets[i.asset].duration!)}` : n2 ? `, ${n2}` : ''} {busy(i.id) ? <span title={busy(i.id)!.label}>getting ready, {Math.round(busy(i.id)!.progress * 100)}%</span> : i.type === 'web' && s.sites[i.id] ? <span className={s.sites[i.id] === 'ready' ? 't-ok' : s.sites[i.id] === 'failed' ? 't-bad' : ''} title={{ ready: 'Open in the background. It shows at once.', loading: 'Opening in the background', failed: 'It could not be opened. Trying again by itself.' }[s.sites[i.id]]}>{{ ready: '✓ Ready', loading: 'opening…', failed: '✕ Not reachable' }[s.sites[i.id]]}</span> : <TagText tag={s.tags[i.id]} short />}</span></span>
        {isL && <span className="pill live state">{state}</span>}
      </button>
      {onLive && <button data-no-drag className="go live" title="Show on the big screen now" aria-label={`Show ${i.title} on the big screen`} onClick={() => onLive(i)}><Icon n="play" /></button>}</div>; })}
    {coming.map((j, n) => <div key={j.id} className="file coming" data-testid="coming" role="status" style={{ height: ROW }}><div className="row" style={{ height: 46, padding: '0 6px', gap: 9 }}><span className="tiny wait"><i className="spin" /></span><span className="grow"><span className="cut" dir="auto" style={{ display: 'block', textAlign: 'left' }}>{j.row!.title}</span><span className="s m cut" style={{ display: 'block' }}>{j.row!.kind}, {j.note ?? (j.progress ? `${Math.round(j.progress * 100)}%` : n ? 'waiting' : 'adding')}</span><span className="bar" style={{ display: 'block', height: 2, marginTop: 1 }}><i style={{ width: `${Math.max(3, j.progress * 100)}%` }} /></span></span><IconButton n="close" label={`Stop adding ${j.row!.title}`} onClick={() => run('cancelJob', { id: j.id })} /></div></div>)}
  </div>;
}

const Shot = memo(function Shot({ src, n, x, w, title, dx, held, active, bind, onPick, onLive, onRemove, onMenu }: { src?: string; n: number; x: number; w: number; title: string; dx: number; held: boolean; active: boolean; bind?: (n: number) => object; onPick: (n: number) => void; onLive?: (n: number) => void; onRemove?: (n: number) => void; onMenu?: (e: MouseEvent, n: number) => void }) {
  return <div className="shot" {...bind?.(n)} onContextMenu={(e) => onMenu?.(e, n)} style={{ left: x, width: w, ...slid('x', dx, held, active) }}>
    <button aria-label={`Slide ${n + 1}${title ? `, ${title}` : ''}`} title={title || undefined} onClick={() => onPick(n)} onDoubleClick={() => onLive?.(n)} onKeyDown={(e) => { if (e.key === 'Delete') onRemove?.(n); }}>{src && <img src={src} alt="" loading="lazy" draggable={false} />}</button>
    {onLive && w > 90 && <button data-no-drag className="go live" aria-label={`Show slide ${n + 1} on the big screen`} title="Show on the big screen now" onClick={() => onLive(n)}><Icon n="play" /></button>}
    {onRemove && <button data-no-drag className="go gone" aria-label={`Remove slide ${n + 1}`} title="Remove" onClick={() => onRemove(n)}><Icon n="close" /></button>}
    <span className="n">{n + 1}</span></div>;
});

/**
 * All slides of one file on a strip that slides sideways: wheel, Shift and wheel, trackpad, drag the bar or
 * use the arrows. The live and preview frames glide from slide to slide, so it is clear what changed.
 */
export function Film({ p, item, fallback, live, preview, state, color, onPick, onLive, edit, onStep, ends, onMenu }: { p: Project; item: Item; fallback?: boolean; live?: number; preview?: number; state?: string; color?: string; onPick: (n: number) => void; onLive?: (n: number) => void; /** Slides can be moved, removed and added. */ edit?: boolean; /** The arrows turn slides instead of sliding the strip. */ onStep?: (d: 1 | -1) => void; ends?: { l: boolean; r: boolean }; onMenu?: (e: MouseEvent, n: number) => void }) {
  const box = useRef<HTMLDivElement>(null), slides = slideInfo(item, fallback), [h, setH] = useState(90), goal = useRef<number | null>(null), frame = useRef(0), [edge, setEdge] = useState({ l: false, r: false });
  const w = Math.max(56, Math.round(((h - 34) * 16) / 9)), gap = 10, total = slides.length * (w + gap) + gap + (edit ? w + gap : 0), xOf = (n: number) => gap + n * (w + gap);
  const edges = () => { const b = box.current; if (b) setEdge((e) => { const l = b.scrollLeft > 2, r = b.scrollLeft < b.scrollWidth - b.clientWidth - 2; return e.l === l && e.r === r ? e : { l, r }; }); };
  /** One animator for wheel, arrows and following the live slide, so they never pull against each other. */
  const glide = useCallback((to: number) => {
    const b = box.current; if (!b) return;
    goal.current = Math.max(0, Math.min(b.scrollWidth - b.clientWidth, to));
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { b.scrollLeft = goal.current; goal.current = null; return; }
    if (frame.current) return;
    let at = b.scrollLeft, last = performance.now();
    const step = (now: number) => {
      const g = goal.current; if (g === null || !box.current) { frame.current = 0; return; }
      at += (g - at) * (1 - Math.exp(-(now - last) / 90)); last = now;
      if (Math.abs(g - at) < 0.6) { b.scrollLeft = g; goal.current = null; frame.current = 0; return; }
      b.scrollLeft = at; frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, []);
  useLayoutEffect(() => { const b = box.current!; const o = new ResizeObserver(() => { setH(b.clientHeight); edges(); }); o.observe(b); return () => o.disconnect(); }, []);
  useEffect(() => {
    const b = box.current!;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      e.preventDefault();
      const d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode === 1 ? 32 : 1);
      // A trackpad already moves in tiny steps; a mouse wheel jumps, so it is smoothed.
      if (Math.abs(d) < 40 && goal.current === null) b.scrollLeft += d; else glide((goal.current ?? b.scrollLeft) + d * 1.4);
    };
    const stop = () => { goal.current = null; };
    b.addEventListener('wheel', wheel, { passive: false }); b.addEventListener('pointerdown', stop); b.addEventListener('scroll', edges, { passive: true });
    return () => { b.removeEventListener('wheel', wheel); b.removeEventListener('pointerdown', stop); b.removeEventListener('scroll', edges); cancelAnimationFrame(frame.current); frame.current = 0; };
  }, [glide]);
  const follow = live ?? preview ?? 0, seen = useRef('');
  useEffect(() => { const b = box.current!; const to = xOf(follow) - (b.clientWidth - w) / 2; if (seen.current !== item.id) { seen.current = item.id; goal.current = null; b.scrollLeft = to; } else glide(to); edges(); }, [item.id, follow, w]);
  const page = (d: number) => glide((goal.current ?? box.current!.scrollLeft) + d * Math.max(w + gap, box.current!.clientWidth * 0.75));
  const order = item.type === 'deck' ? item.slides.map((x) => x.asset).join() : '', sort = useSort({ axis: 'x', pitch: w + gap, count: slides.length, box, order, move: (from, to) => { void run('moveSlide', { id: item.id, from, to }); onPick(to); } });
  const remove = useCallback((n: number) => void run('removeSlide', { id: item.id, slide: n }), [item.id]);
  const pickRef = useRef(onPick), liveRef = useRef(onLive), menuRef = useRef(onMenu); menuRef.current = onMenu; pickRef.current = onPick; liveRef.current = onLive;
  const pick = useCallback((n: number) => pickRef.current(n), []), go = useCallback((n: number) => liveRef.current?.(n), []), menu = useCallback((e: MouseEvent, n: number) => menuRef.current?.(e, n), []);
  return <div className="row" style={{ flex: 1, minHeight: 0, gap: 0, alignItems: 'stretch' }}>
    <IconButton n="prev" label={onStep ? 'Previous slide' : 'Scroll left'} k={onStep ? '←' : undefined} disabled={onStep ? !ends?.l : !edge.l} onClick={() => (onStep ? onStep(-1) : page(-1))} style={{ height: 'auto', borderRadius: 0 }} />
    <div className="film" data-scroll data-testid="film" ref={box}><div style={{ width: total }}>
      {live !== undefined && live < slides.length && <div className="mark" data-testid="live-mark" style={{ transform: `translateX(${xOf(live)}px)`, width: w, height: (w * 9) / 16, outline: `3px solid ${color}` }}><span className="pill" style={{ background: color, color: 'var(--onlive)' }}>{state}</span></div>}
      {preview !== undefined && !sort.active && <div className="mark" style={{ transform: `translateX(${xOf(preview)}px)`, width: w, height: (w * 9) / 16, outline: '2px dashed var(--pv)', outlineOffset: 2 }} />}
      {slides.map((x, n) => <Shot key={edit && item.type === 'deck' ? item.slides[n].asset + n : n} n={n} x={xOf(n)} w={w} src={w * devicePixelRatio > 520 ? sharpOf(p, item, n, fallback) : thumbOf(p, item, n, fallback)} title={x.title} dx={sort.offset(n)} held={sort.held === n} active={sort.active} bind={edit ? sort.bind : undefined} onPick={pick} onLive={onLive ? go : undefined} onRemove={edit && slides.length > 1 ? remove : undefined} onMenu={onMenu ? menu : undefined} />)}
      {edit && <button className="add" aria-label="Add pictures" title="Add pictures, or drop them here" style={{ left: xOf(slides.length), width: w, height: (w * 9) / 16 }} onClick={() => run('addSlides', { id: item.id })}><Icon n="plus" />Add</button>}
    </div></div>
    <IconButton n="next" label={onStep ? 'Next slide' : 'Scroll right'} k={onStep ? '→' : undefined} disabled={onStep ? !ends?.r : !edge.r} onClick={() => (onStep ? onStep(1) : page(1))} style={{ height: 'auto', borderRadius: 0 }} />
  </div>;
}

/** Appears only when there is a newer version. Pressing it restarts the app, so it waits for the big screen to be free. */
export function UpdateButton({ s }: { s: Snapshot }) {
  const u = s.update, live = s.engine?.show.active;
  if (u.kind === 'loading') return <span className="m s">Version {u.version}, {u.percent}%</span>;
  if (u.kind !== 'ready' && u.kind !== 'page') return null;
  return <button className="pri" disabled={live} title={live ? 'After the show' : u.kind === 'ready' ? `Version ${u.version} is ready. Your shows stay as they are.` : `Opens the page with version ${u.version}`} onClick={() => run('installUpdate')}>{u.kind === 'ready' ? 'Restart to update' : `Get version ${u.version}`}</button>;
}
