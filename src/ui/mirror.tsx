import { useEffect, useRef, useState } from 'react';
import { run } from './lib';

/**
 * The real picture from the big screen, as a live stream. A new stream takes over only once its first picture
 * has arrived. Until then, or if it never comes, small pictures taken by the app are shown instead, so this can
 * never stay black while guests see something.
 */
export function Mirror({ still }: { still?: string }) {
  const videos = [useRef<HTMLVideoElement>(null), useRef<HTMLVideoElement>(null)], canvas = useRef<HTMLCanvasElement>(null), [shown, setShown] = useState<'still' | 'pictures' | 0 | 1>('still'), now = useRef(shown);
  const show = (x: typeof shown) => { now.current = x; setShown(x); };
  useEffect(() => {
    const streams: (MediaStream | null)[] = [null, null]; let turn = 0, gone = false, retry = 0;
    const drop = (n: number) => { streams[n]?.getTracks().forEach((t) => t.stop()); streams[n] = null; const v = videos[n].current; if (v) v.srcObject = null; };
    const first = (v: HTMLVideoElement, ms: number) => new Promise<boolean>((r) => { const t = setTimeout(() => r(false), ms); v.requestVideoFrameCallback(() => { clearTimeout(t); r(true); }); });
    const start = async (wait = 2000) => {
      const mine = ++turn, stale = () => gone || mine !== turn; clearTimeout(retry);
      const n = now.current === 0 ? 1 : 0;
      try {
        const px = ((await run('pixels')) ?? { width: 1280, height: 720 }) as { width: number; height: number };
        const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 60, width: { max: Math.min(1920, px.width) }, height: { max: Math.min(1080, px.height) } }, audio: false });
        if (stale()) return s.getTracks().forEach((t) => t.stop());
        drop(n); streams[n] = s; const v = videos[n].current!; v.srcObject = s; void v.play().catch(() => {});
        // A page that stands still may send nothing until it is asked to draw again.
        let ok = await first(v, 500); for (let i = 0; i < 3 && !ok && !stale(); i++) { window.bridge.send('op:nudge'); ok = await first(v, 500); }
        if (stale()) return;
        if (!ok) throw new Error('no picture');
        s.getVideoTracks()[0].addEventListener('ended', () => { if (streams[n] === s && !gone) { window.bridge.send('op:streaming', false); void start(); } });
        show(n); drop(1 - n); window.bridge.send('op:streaming', true);
      } catch { if (stale()) return; drop(n); window.bridge.send('op:streaming', false); retry = window.setTimeout(() => void start(Math.min(15000, wait * 2)), wait); }
    };
    void start();
    const offs = [window.bridge.on('front', () => void start()), window.bridge.on('mirror', async ({ jpg }: { jpg: Uint8Array<ArrayBuffer> }) => {
      const at = turn, b = await createImageBitmap(new Blob([jpg], { type: 'image/jpeg' })).catch(() => null), el = canvas.current;
      // Pictures cover the old stream while a new one is on its way.
      if (b && el && at === turn) { if (el.width !== b.width || el.height !== b.height) { el.width = b.width; el.height = b.height; } el.getContext('2d')!.drawImage(b, 0, 0); if (now.current === 'still' || waiting()) show('pictures'); }
      b?.close();
    })];
    const waiting = () => typeof now.current !== 'number' || !streams[now.current] || !!streams[1 - now.current];
    return () => { gone = true; clearTimeout(retry); offs.forEach((f) => f()); drop(0); drop(1); window.bridge.send('op:streaming', false); };
  }, []);
  const vis = (on: boolean) => ({ visibility: on ? 'visible' : 'hidden' }) as const;
  return <>{shown === 'still' && still && <img src={still} alt="" />}{videos.map((v, n) => <video key={n} className="from-screen" ref={v} muted playsInline data-testid={shown === n ? 'mirror' : undefined} style={vis(shown === n)} />)}<canvas className="from-screen" ref={canvas} data-testid={shown === 'pictures' ? 'mirror-pictures' : undefined} style={vis(shown === 'pictures')} /></>;
}
