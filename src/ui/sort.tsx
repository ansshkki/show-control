import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointer, type RefObject } from 'react';

interface Drag { from: number; to: number; shift: number; done: boolean }
/**
 * Drag to reorder with the pointer. The picked entry follows the hand, the others slide aside to show where it
 * will land, and the list scrolls by itself near its edges. Every entry must take up the same `pitch` in pixels.
 */
export function useSort({ axis, pitch, count, box, order, move }: { axis: 'x' | 'y'; pitch: number; count: number; box: RefObject<HTMLElement | null>; order: string; move: (from: number, to: number) => void }) {
  const [drag, setDrag] = useState<Drag | null>(null), now = useRef<Drag | null>(null), start = useRef({ at: 0, scroll: 0, point: 0, n: -1 }), frame = useRef(0), moved = useRef(false), args = useRef({ pitch, count, move });
  args.current = { pitch, count, move };
  const put = (d: Drag | null) => { now.current = d; setDrag(d); };
  // The new order has arrived, so the entries are already where they were shown.
  useEffect(() => { if (now.current?.done) put(null); }, [order]);
  useEffect(() => { if (!drag?.done) return; const t = setTimeout(() => put(null), 800); return () => clearTimeout(t); }, [drag?.done]);
  const scrollOf = () => (axis === 'x' ? box.current!.scrollLeft : box.current!.scrollTop);
  const update = () => {
    const s = start.current, { pitch, count } = args.current, low = -s.n * pitch, high = (count - 1 - s.n) * pitch;
    const shift = Math.max(low - pitch * 0.4, Math.min(high + pitch * 0.4, s.point - s.at + scrollOf() - s.scroll));
    put({ from: s.n, to: Math.max(0, Math.min(count - 1, s.n + Math.round(shift / pitch))), shift, done: false });
  };
  const roll = () => {
    const b = box.current; if (!b || !now.current || now.current.done) { frame.current = 0; return; }
    const r = b.getBoundingClientRect(), [a, z] = axis === 'x' ? [r.left, r.right] : [r.top, r.bottom], p = start.current.point, pull = p < a + 44 ? p - (a + 44) : p > z - 44 ? p - (z - 44) : 0;
    if (pull) { b[axis === 'x' ? 'scrollLeft' : 'scrollTop'] += Math.max(-16, Math.min(16, pull * 0.3)); update(); }
    frame.current = requestAnimationFrame(roll);
  };
  const end = useCallback((keep: boolean) => {
    cancelAnimationFrame(frame.current); frame.current = 0; const d = now.current; start.current.n = -1;
    if (!d || d.done) return;
    if (keep && d.to !== d.from) { put({ ...d, shift: (d.to - d.from) * args.current.pitch, done: true }); args.current.move(d.from, d.to); } else put(null);
  }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && now.current) end(false); }; addEventListener('keydown', k); return () => { removeEventListener('keydown', k); cancelAnimationFrame(frame.current); }; }, [end]);
  const bind = useCallback((n: number) => ({
    onPointerDown: (e: RPointer<HTMLElement>) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('[data-no-drag]')) return;
      moved.current = false; if (now.current) put(null);
      const at = axis === 'x' ? e.clientX : e.clientY, id = e.pointerId, el = e.currentTarget;
      start.current = { at, point: at, scroll: scrollOf(), n };
      // Listening on the window keeps hold of the entry however fast the hand moves away from it.
      const go = (m: PointerEvent) => {
        const s = start.current; if (m.pointerId !== id || s.n !== n) return;
        s.point = axis === 'x' ? m.clientX : m.clientY;
        if (!now.current) { if (Math.abs(s.point - s.at) < 6) return; moved.current = true; try { el.setPointerCapture(id); } catch { /* already let go */ } frame.current = requestAnimationFrame(roll); }
        update();
      };
      const stop = (m: PointerEvent) => { if (m.pointerId !== id) return; off(); if (m.type === 'pointerup') go(m); end(m.type === 'pointerup'); };
      const off = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop); };
      addEventListener('pointermove', go); addEventListener('pointerup', stop); addEventListener('pointercancel', stop);
    },
    // Letting go after a drag is not a click.
    onClickCapture: (e: { stopPropagation(): void; preventDefault(): void }) => { if (moved.current) { e.stopPropagation(); e.preventDefault(); moved.current = false; } }
  }), [axis, end]);
  /** How far entry `n` is drawn from its normal place. */
  const offset = (n: number) => !drag ? 0 : n === drag.from ? drag.shift : drag.from < n && n <= drag.to ? -pitch : drag.to <= n && n < drag.from ? pitch : 0;
  return { bind, offset, held: drag && !drag.done ? drag.from : -1, active: !!drag };
}
/** Where an entry is drawn while things are being moved around. */
export const slid = (axis: 'x' | 'y', px: number, held: boolean, active: boolean) => (active ? { transform: `translate${axis.toUpperCase()}(${px}px)${held ? ' scale(1.03)' : ''}`, transition: held ? 'none' : 'transform .18s ease', zIndex: held ? 5 : undefined, filter: held ? 'drop-shadow(0 6px 12px #0006)' : undefined } : undefined);
