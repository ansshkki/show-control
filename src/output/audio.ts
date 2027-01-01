// Background music. A separate page, so it keeps playing when the content on the big screen crashes.
const ctx = new AudioContext();
const limiter = new DynamicsCompressorNode(ctx, { threshold: -3, knee: 2, ratio: 20, attack: 0.002, release: 0.15 });
const bus = new GainNode(ctx, { gain: 0 });
bus.connect(limiter).connect(ctx.destination);
interface Track { el: HTMLAudioElement; gain: GainNode; key: string }
let cur: Track | null = null;
let playing = false, fade = 1, pauseTimer = 0;
const send = (op: string, d: object = {}) => window.bridge.send('audio:event', { op, ...d });

function retire(t: Track) {
  t.gain.gain.setTargetAtTime(0, ctx.currentTime, Math.max(0.03, fade / 4));
  setTimeout(() => { t.el.pause(); t.el.removeAttribute('src'); t.el.load(); t.gain.disconnect(); }, fade * 1000 + 100);
}
function load(key: string, url: string, db: number, pos: number) {
  if (cur) retire(cur);
  const el = new Audio(); el.crossOrigin = 'anonymous'; el.preload = 'auto';
  const gain = ctx.createGain(); gain.gain.value = 0;
  ctx.createMediaElementSource(el).connect(gain).connect(bus);
  const t: Track = { el, gain, key };
  el.addEventListener('loadedmetadata', () => { if (pos > 0.1) el.currentTime = Math.min(pos, el.duration - 0.2); });
  el.addEventListener('ended', () => { if (cur === t) send('ended', { key: t.key }); });
  el.addEventListener('error', () => { if (cur === t) send('error', { key: t.key }); });
  el.src = url;
  gain.gain.setTargetAtTime(10 ** (db / 20), ctx.currentTime, Math.max(0.02, fade / 5));
  cur = t;
  if (playing) void ctx.resume().then(() => el.play()).catch(() => {});
}
window.bridge.on('audio', (c: { op: string; key: string; url: string; db: number; pos: number; playing: boolean; volume: number; fade: number; quick: boolean; hold?: boolean }) => {
  if (c.op === 'track') load(c.key, c.url, c.db, c.pos);
  // The list was reordered: same track, new name for it.
  if (c.op === 'rekey' && cur) cur.key = c.key;
  if (c.op === 'none' && cur) { retire(cur); cur = null; }
  if (c.op === 'seek' && cur) { cur.el.currentTime = c.pos; if (c.hold) cur.el.pause(); else if (playing) void cur.el.play().catch(() => {}); }
  if (c.op === 'state') {
    fade = c.fade;
    const was = playing; playing = c.playing;
    clearTimeout(pauseTimer);
    const speed = c.quick ? 0.005 : was !== playing ? Math.max(0.02, fade / 4) : 0.25;
    bus.gain.setTargetAtTime(playing ? c.volume : 0, ctx.currentTime, speed);
    if (playing && cur) void ctx.resume().then(() => cur?.el.play()).catch(() => {});
    else if (cur) { const t = cur; pauseTimer = window.setTimeout(() => t.el.pause(), c.quick ? 40 : fade * 1000); }
  }
  if (c.op === 'beep') {
    void ctx.resume();
    const o = new OscillatorNode(ctx, { frequency: 440 }), g = new GainNode(ctx, { gain: 0 });
    o.connect(g).connect(ctx.destination);
    g.gain.setTargetAtTime(0.25, ctx.currentTime, 0.03); g.gain.setTargetAtTime(0, ctx.currentTime + 0.8, 0.08);
    o.start(); o.stop(ctx.currentTime + 1.4);
  }
});
setInterval(() => { if (cur) send('time', { key: cur.key, pos: cur.el.currentTime, duration: cur.el.duration || 0 }); }, 250);
send('hello');
export {};
