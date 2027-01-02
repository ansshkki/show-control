import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { holdKeys, Icon, run } from './lib';
import { dressOf, onMenu, openMenu, type Entry, type Menu, type Point } from './menu';

const KEYS: Record<string, string> = { Up: '↑', Down: '↓', Delete: 'Del' };
type Row = Entry | null;
/** Lines only between entries, never doubled, first or last. */
const tidy = (m: Menu): Row[] => { const all = m.filter((x): x is Row => x !== false && x !== undefined); return all.filter((x, i) => x || (i > 0 && all[i - 1] !== null && all.slice(i).some(Boolean))); };
const usable = (r: Row | undefined) => !!r && !r.off;

/** One panel. `box` is where it belongs: at the pointer, or beside the entry it opens from. */
function Panel({ rows, box, path, at, hover, choose }: { rows: Row[]; box: { x: number; y: number; left?: number }; /** The chosen row in each open panel. */ path: number[]; at: number; hover: (depth: number, n: number, el: HTMLElement) => void; choose: (e: Entry, depth: number, n: number, el: HTMLElement) => void }) {
  const ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const r = ref.current!, w = r.offsetWidth, h = r.offsetHeight, room = 8;
    const x = box.x + w > innerWidth - room ? (box.left !== undefined ? box.left - w : box.x - w) : box.x;
    setPos({ x: Math.max(room, Math.min(innerWidth - w - room, x)), y: Math.max(room, Math.min(innerHeight - h - room, box.y)) });
  }, [box.x, box.y, rows.length]);
  useEffect(() => { ref.current?.querySelector('.at')?.scrollIntoView({ block: 'nearest' }); }, [path[at]]);
  return <div ref={ref} className="menu" role="menu" style={{ left: pos?.x ?? box.x, top: pos?.y ?? box.y, visibility: pos ? undefined : 'hidden' }}>
    {rows.map((r, n) => { if (!r) return <hr key={n} />; const d = dressOf(r); return <button key={n} tabIndex={-1} role={r.on === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={r.on} aria-haspopup={r.sub ? 'menu' : undefined} disabled={r.off} className={`${path[at] === n ? 'at' : ''} ${d.tone ?? ''}`} data-at={`${at}:${n}`}
      onPointerMove={(e) => { hover(at, n, e.currentTarget); }} onClick={(e) => choose(r, at, n, e.currentTarget)}>
      <span className="i">{r.on ? <Icon n="check" /> : d.icon && r.on === undefined ? <Icon n={d.icon} /> : null}</span><span className="cut grow" dir="auto">{r.label}</span>{r.key && <span className="k">{r.key.split('+').map((x) => KEYS[x] ?? x).join(' ')}</span>}{r.sub && <Icon n="next" />}</button>; })}
  </div>;
}

/** Draws the right-click menus in the app's own style. There is one for the whole window. */
export function Menus({ theme }: { theme: string }) {
  const [open, setOpen] = useState<{ menu: Menu; at: Point; id: number } | null>(null), [path, setPath] = useState<number[]>([]), [sides, setSides] = useState<DOMRect[]>([]), timer = useRef(0), over = useRef(''), aside = useRef(false), layer = useRef<HTMLDivElement>(null);
  const close = () => { clearTimeout(timer.current); setOpen(null); };
  useEffect(() => onMenu((menu, at) => { clearTimeout(timer.current); over.current = ''; setPath([]); setSides([]); setOpen(tidy(menu).length ? { menu, at, id: Date.now() } : null); }), []);
  // The system tells which editing actions fit the text under the pointer.
  useEffect(() => { let at: Point = { x: 0, y: 0 }; const mark = (e: globalThis.MouseEvent) => { at = { x: e.clientX, y: e.clientY }; }; addEventListener('contextmenu', mark, true); const off = window.bridge.on('menu:text', (d) => { const go = (what: string) => () => run('textAction', { what }), m = d as { what: string; label: string; key: string; on: boolean }[]; void openMenu(at, m.map((x) => (x ? { label: x.label, key: x.key, off: !x.on, run: go(x.what) } : null))); }); return () => { removeEventListener('contextmenu', mark, true); off(); }; }, []);

  const levels: Row[][] = []; if (open) { let m: Menu | undefined = open.menu; for (let d = 0; m && d <= sides.length; d++) { const rows: Row[] = tidy(m); levels.push(rows); m = d < sides.length ? rows[path[d]]?.sub : undefined; } }
  const rectOf = (d: number, n: number) => layer.current?.querySelector(`[data-at="${d}:${n}"]`)?.getBoundingClientRect();
  const enter = (d: number, n: number, r: DOMRect | undefined, first: boolean) => { const sub = levels[d]?.[n]?.sub; if (!sub || !r) return; setSides([...sides.slice(0, d), r]); setPath([...path.slice(0, d), n, ...(first ? [tidy(sub).findIndex(usable)] : [])]); };
  const hover = (d: number, n: number, el: HTMLElement) => {
    const key = `${d}:${n}`; if (over.current === key) return;
    over.current = key; clearTimeout(timer.current); if (path[d] === n && sides.length > d) return;
    const r = levels[d]?.[n], head = path.slice(0, d), before = sides.slice(0, d), box = el.getBoundingClientRect(), go = () => { setPath([...head, n]); setSides(before); if (r?.sub && !r.off) timer.current = window.setTimeout(() => setSides([...before, box]), 90); };
    // On the way to an open submenu the pointer often crosses other entries, so it gets a moment to arrive.
    if (sides.length > d) timer.current = window.setTimeout(go, 130); else go();
  };
  const choose = (e: Entry, d: number, n: number, el: HTMLElement | DOMRect | undefined) => { if (e.off) return; if (e.sub) return enter(d, n, el instanceof HTMLElement ? el.getBoundingClientRect() : el, !(el instanceof HTMLElement)); close(); void e.run?.(); };
  const now = useRef({ levels, path, sides, enter, choose }); now.current = { levels, path, sides, enter, choose };

  useEffect(() => {
    if (!open) return;
    const free = holdKeys(), k = (e: KeyboardEvent) => {
      const q = now.current, d = q.sides.length, rows = q.levels[d] ?? [], n = q.path[d] ?? -1;
      const step = (by: 1 | -1, from: number) => { for (let i = 1; i <= rows.length; i++) { const x = (from + by * i + rows.length * 2) % rows.length; if (usable(rows[x])) return x; } return n; };
      const to = (x: number) => { clearTimeout(timer.current); over.current = ''; setPath([...q.path.slice(0, d), x]); };
      if (e.ctrlKey && e.shiftKey) return;
      if (e.code === 'ArrowDown') to(step(1, n)); else if (e.code === 'ArrowUp') to(step(-1, n < 0 ? 0 : n));
      else if (e.code === 'Home') to(step(1, -1)); else if (e.code === 'End') to(step(-1, 0));
      else if (e.code === 'ArrowRight') q.enter(d, n, rectOf(d, n), true);
      else if (e.code === 'ArrowLeft') { if (d) { setSides(q.sides.slice(0, -1)); setPath(q.path.slice(0, d)); } }
      else if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') { const r = rows[n]; if (r && !e.repeat) q.choose(r, d, n, rectOf(d, n)); }
      else if (e.code === 'Escape' || e.code === 'Tab') close();
      e.preventDefault(); e.stopImmediatePropagation();
    };
    // Pressing a live deck, or another window, takes the focus away from here.
    addEventListener('keydown', k, true); addEventListener('blur', close); addEventListener('resize', close);
    return () => { free(); removeEventListener('keydown', k, true); removeEventListener('blur', close); removeEventListener('resize', close); };
  }, [open?.id]);
  // A live deck is a layer above this window, so it steps aside while a menu lies over it.
  useLayoutEffect(() => {
    const tell = (on: boolean) => { if (aside.current !== on) { aside.current = on; window.bridge.send('op:editAside', on); } };
    if (!open) return tell(false);
    const s = document.querySelector('[data-testid=stage]')?.getBoundingClientRect();
    tell(!!s && [...layer.current!.querySelectorAll('.menu')].some((x) => { const r = x.getBoundingClientRect(); return r.left - 24 < s.right && r.right + 24 > s.left && r.top - 24 < s.bottom && r.bottom + 24 > s.top; }));
  });
  if (!open) return null;
  const again = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); close(); if ((e.target as HTMLElement).closest('.menu')) return; const { clientX, clientY } = e; setTimeout(() => document.elementFromPoint(clientX, clientY)?.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY, button: 2 })), 20); };
  return <div className={`menus ${theme}`} ref={layer} onPointerDown={(e) => { e.stopPropagation(); if (e.button === 0 && e.target === e.currentTarget) close(); }} onMouseDown={(e) => e.preventDefault()} onContextMenu={again}>
    {levels.map((rows, d) => <Panel key={d ? `${d}:${path[d - 1]}` : open.id} rows={rows} at={d} path={path} hover={hover} choose={choose} box={d ? { x: sides[d - 1].right + 2, left: sides[d - 1].left - 2, y: sides[d - 1].top - 6 } : open.at} />)}
  </div>;
}
