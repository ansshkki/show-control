import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { slideInfo } from '../shared/content';
import type { Item, Project } from '../shared/types';
import { holdKeys, Icon, IconButton, sharpOf, thumbOf, useKept } from './lib';
import { openMenu } from './menu';

const Cell = memo(function Cell({ n, title, small, large, live, picked, state, color, where, onPick, onOpen, onShow, onMenu }: { n: number; title: string; small?: string; large?: string; live: boolean; picked: boolean; state: string; color: string; where: string; onPick: (n: number) => void; onOpen: (n: number) => void; onShow: (n: number) => void; onMenu: (e: MouseEvent, n: number) => void }) {
  const box = useRef<HTMLDivElement>(null), [near, setNear] = useState(false), [sharp, setSharp] = useState(false);
  // Full-size pictures are only kept for what is on screen or about to be, so a long file stays light during a show.
  useEffect(() => { const o = new IntersectionObserver(([x]) => { setNear(x.isIntersecting); if (!x.isIntersecting) setSharp(false); }, { root: box.current!.closest('.scroll'), rootMargin: '40% 0px' }); o.observe(box.current!); return () => o.disconnect(); }, []);
  return <div className="cell" ref={box} data-n={n} onContextMenu={(e) => onMenu(e, n)}>
    <div className="pic" style={{ outline: live ? `3px solid ${color}` : picked ? '3px dashed var(--pv)' : undefined }}>
      <button tabIndex={-1} aria-current={live || undefined} aria-pressed={picked} aria-label={`Slide ${n + 1}${title ? `, ${title}` : ''}`} onClick={() => onPick(n)} onDoubleClick={() => onOpen(n)}>
        {small && <img src={small} alt="" loading="lazy" draggable={false} />}
        {near && large && large !== small && <img src={large} alt="" decoding="async" draggable={false} onLoad={() => setSharp(true)} style={{ opacity: sharp ? 1 : 0 }} />}
      </button>
      {live && <span className="pill" style={{ background: color, color: state === 'LIVE' ? 'var(--onlive)' : 'var(--bg)' }}>{state}</span>}
      {!live && <button tabIndex={-1} className={`go live ${picked ? 'stay' : ''}`} aria-label={`Show slide ${n + 1} ${where}`} title={`Show ${where} now`} onClick={() => onShow(n)}><Icon n="play" />Show</button>}
    </div>
    <div className="row" style={{ height: 22 }}><b style={{ color: picked ? 'var(--pvtext)' : live ? 'var(--livetext)' : undefined }}>{n + 1}</b><span className="cut m" dir="auto">{title}</span></div>
  </div>;
});

/**
 * Every slide of a file, large, over the whole laptop screen. Guests don't see it. A click looks at a slide,
 * and a double-click, Enter or the button in its corner acts on it.
 */
export function AllSlides({ p, item, fallback, live, picked, state, color, where, hint, extra, onPick, onOpen, onShow, onFile, onMenu, close }: { p: Project; item: Item; fallback?: boolean; live?: number; /** The slide being looked at. */ picked?: number; state: string; color: string; where: string; hint: string; extra?: ReactNode; onPick: (n: number) => void; onOpen: (n: number) => void; onShow: (n: number) => void; onFile: (i: Item) => void; onMenu: (e: MouseEvent, n: number) => void; close: () => void }) {
  const info = slideInfo(item, fallback), slides = info.length ? info : [{ title: item.title, notes: '' }], [cols, setCols] = useKept('grid-cols', 3), box = useRef<HTMLDivElement>(null);
  const at = Math.min(picked ?? live ?? 0, slides.length - 1), typed = useRef({ text: '', at: 0 }), last = useRef('');
  const now = useRef({ at, cols, count: slides.length, onPick, onOpen, onShow, onMenu, close }); now.current = { at, cols, count: slides.length, onPick, onOpen, onShow, onMenu, close };
  const pick = useCallback((n: number) => now.current.onPick(n), []), open = useCallback((n: number) => now.current.onOpen(n), []), show = useCallback((n: number) => now.current.onShow(n), []), menu = useCallback((e: MouseEvent, n: number) => now.current.onMenu(e, n), []);
  // The arrows, Enter, Escape and numbers belong to this view while it is open. Everything else still runs the show.
  useEffect(() => { (document.activeElement as HTMLElement | null)?.blur(); return holdKeys(); }, []);
  useLayoutEffect(() => { const fresh = last.current !== item.id; last.current = item.id; box.current?.querySelector(`[data-n="${at}"]`)?.scrollIntoView({ block: fresh ? 'center' : 'nearest', behavior: fresh || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); }, [item.id, at, cols]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.veil,.menus')) return;
      const q = now.current, to = (n: number) => { const x = Math.max(0, Math.min(q.count - 1, n)); if (x !== q.at) q.onPick(x); };
      const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1];
      const move = { ArrowRight: q.at + 1, ArrowLeft: q.at - 1, ArrowDown: q.at + q.cols, ArrowUp: q.at - q.cols, Home: 0, End: q.count - 1 }[e.code];
      if (digit) { const t = typed.current, text = (Date.now() - t.at < 1500 ? t.text : '') + digit; typed.current = { text, at: Date.now() }; if (Number(text)) to(Number(text) - 1); }
      else if (e.code === 'Escape') { if (!e.repeat) q.close(); }
      else if (e.code === 'Enter' || e.code === 'NumpadEnter') { if (!e.repeat) q.onOpen(q.at); }
      else if (move !== undefined) to(move);
      else return;
      e.preventDefault(); e.stopPropagation();
    };
    addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true);
  }, []);
  const files = (e: MouseEvent) => void openMenu(e, p.items.map((i) => ({ label: i.title, on: i.id === item.id, run: () => onFile(i) })));
  return <div className="all" role="dialog" aria-label="All slides" data-testid="all-slides">
    <header>
      <button className="sec" title="Choose another file" onClick={files} style={{ maxWidth: '34%' }}><b className="cut" dir="auto">{item.title}</b><span style={{ transform: 'rotate(180deg)', display: 'inline-flex' }}><Icon n="fold" /></span></button>
      <span className="m" style={{ flex: 'none' }}>{info.length ? `${info.length} slides` : 'No slides'}</span>
      <span className="m s cut grow">{hint}</span>
      {extra}
      <span className="seg" role="group" aria-label="Size of the slides"><button disabled={cols >= 6} aria-label="Smaller slides" title="Smaller slides" onClick={(e) => { e.currentTarget.blur(); setCols(cols + 1); }}>−</button><button disabled={cols <= 2} aria-label="Larger slides" title="Larger slides" onClick={(e) => { e.currentTarget.blur(); setCols(cols - 1); }}>+</button></span>
      <IconButton n="close" label="Close" k="Esc" onClick={close} />
    </header>
    <div className="scroll grow" data-scroll ref={box}><div className="cells" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {slides.map((x, n) => <Cell key={`${item.id}:${n}`} n={n} title={x.title} small={thumbOf(p, item, n, fallback)} large={sharpOf(p, item, n, fallback)} live={n === live} picked={n === picked} state={state} color={color} where={where} onPick={pick} onOpen={open} onShow={show} onMenu={menu} />)}
    </div></div>
  </div>;
}
