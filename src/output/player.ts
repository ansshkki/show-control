import { setShape } from './shape';
// Plays local video and images. It never draws text, so guests can't see an error or a spinner.
type Cmd =
  | { op: 'prepare'; key: string; kind: 'video' | 'image'; url: string; fit: string; db: number; pos?: number }
  | { op: 'show'; key: string; playing: boolean; loop: boolean; pos?: number }
  | { op: 'play'; on: boolean } | { op: 'loop'; on: boolean } | { op: 'seek'; pos: number } | { op: 'gain'; item: number; slow?: boolean }
  | { op: 'rename'; key: string; to: string } | { op: 'shape'; squeezed: boolean; aspect: number } | { op: 'keep'; keys: string[] } | { op: 'none' };
interface Slot { el: HTMLVideoElement | HTMLImageElement; ready: Promise<boolean>; gain?: GainNode; src?: MediaElementAudioSourceNode }

const slots = new Map<string, Slot>();
let live = '';
let wantPlay = false;
const ctx = new AudioContext();
const limiter = new DynamicsCompressorNode(ctx, { threshold: -3, knee: 2, ratio: 20, attack: 0.002, release: 0.15 });
const out = new GainNode(ctx, { gain: 1 });
out.connect(limiter).connect(ctx.destination);
const send = (op: string, d: object = {}) => window.bridge.send('player:event', { op, ...d });
const isVideo = (el: Element): el is HTMLVideoElement => el instanceof HTMLVideoElement;

/** Resolves once the picture at `pos` is decoded, not just once the file has opened. */
function videoReady(v: HTMLVideoElement, pos: number) {
  return new Promise<boolean>((res) => {
    const fail = () => res(false);
    v.addEventListener('error', fail, { once: true });
    v.addEventListener('loadedmetadata', () => {
      const at = Math.min(pos, Math.max(0, (v.duration || 0) - 0.05));
      const done = () => (v.readyState >= 2 ? res(true) : v.addEventListener('canplay', () => res(true), { once: true }));
      if (at > 0.02) { v.addEventListener('seeked', done, { once: true }); v.currentTime = at; } else done();
    }, { once: true });
  });
}
function prepare(c: Extract<Cmd, { op: 'prepare' }>): Slot {
  const old = slots.get(c.key);
  if (old) { (old.el as HTMLElement).style.objectFit = c.fit; return old; }
  let slot: Slot;
  if (c.kind === 'video') {
    const v = document.createElement('video');
    v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.playsInline = true; v.disablePictureInPicture = true;
    const ready = videoReady(v, c.pos ?? 0);
    v.src = c.url;
    const src = ctx.createMediaElementSource(v), gain = ctx.createGain();
    gain.gain.value = 10 ** (c.db / 20);
    src.connect(gain).connect(out);
    v.addEventListener('ended', () => { if (live === c.key) send('ended', { key: c.key }); });
    v.addEventListener('error', () => send('error', { key: c.key }));
    slot = { el: v, ready, gain, src };
  } else {
    const i = new Image();
    i.src = c.url;
    slot = { el: i, ready: i.decode().then(() => true, () => { send('error', { key: c.key }); return false; }) };
  }
  slot.el.style.objectFit = c.fit;
  document.body.append(slot.el);
  slots.set(c.key, slot);
  void slot.ready.then((ok) => send('ready', { key: c.key, ok, duration: isVideo(slot.el) ? slot.el.duration : 0 }));
  return slot;
}
function drop(key: string) {
  const s = slots.get(key);
  if (!s) return;
  slots.delete(key);
  if (isVideo(s.el)) { s.el.pause(); s.src?.disconnect(); s.gain?.disconnect(); s.el.removeAttribute('src'); s.el.load(); }
  s.el.remove();
}
const setPlay = () => { const el = slots.get(live)?.el; if (el && isVideo(el)) { if (wantPlay) { if (!el.ended || el.loop) void ctx.resume().then(() => el.play()).catch(() => {}); } else el.pause(); } };

window.bridge.on('player', async (c: Cmd) => {
  switch (c.op) {
    case 'prepare': prepare(c); break;
    case 'show': {
      const s = slots.get(c.key);
      if (!s || !(await s.ready)) return send('shown', { key: c.key, ok: false });
      if (isVideo(s.el)) {
        s.el.loop = c.loop;
        if (c.pos !== undefined && Math.abs(s.el.currentTime - c.pos) > 0.1) { await new Promise<void>((r) => { s.el.addEventListener('seeked', () => r(), { once: true }); (s.el as HTMLVideoElement).currentTime = c.pos!; setTimeout(r, 3000); }); }
      }
      live = c.key; wantPlay = c.playing;
      for (const [k, o] of slots) { o.el.classList.toggle('live', k === live); if (k !== live && isVideo(o.el)) o.el.pause(); }
      setPlay();
      requestAnimationFrame(() => requestAnimationFrame(() => send('shown', { key: c.key, ok: true, duration: isVideo(s.el) ? s.el.duration : 0 })));
      break;
    }
    case 'none': live = ''; for (const o of slots.values()) { o.el.classList.remove('live'); if (isVideo(o.el)) o.el.pause(); } break;
    case 'play': wantPlay = c.on; setPlay(); break;
    case 'loop': { const el = slots.get(live)?.el; if (el && isVideo(el)) el.loop = c.on; break; }
    case 'seek': { const el = slots.get(live)?.el; if (el && isVideo(el)) { el.currentTime = Math.min(c.pos, el.duration || c.pos); setPlay(); } break; }
    case 'gain': out.gain.cancelScheduledValues(ctx.currentTime); out.gain.setTargetAtTime(c.item, ctx.currentTime, c.slow ? 0.08 : 0.012); break;
    case 'shape': setShape(c.squeezed, c.aspect); break;
    case 'rename': { const o = slots.get(c.key); if (o) { const other = slots.get(c.to); if (other && other !== o) drop(c.to); slots.delete(c.key); slots.set(c.to, o); if (live === c.key) live = c.to; } break; }
    case 'keep': for (const k of [...slots.keys()]) if (k !== live && !c.keys.includes(k)) drop(k); break;
  }
});
setInterval(() => { const el = slots.get(live)?.el; if (el && isVideo(el)) send('time', { key: live, pos: el.currentTime, duration: el.duration || 0, running: !el.paused }); }, 200);
send('hello');
export {};
