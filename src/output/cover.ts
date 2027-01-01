import { setShape } from './shape';
// Sits above everything on the big screen in its own process, so it works even when the content is frozen.
const $ = (id: string) => document.getElementById(id)!;
const still = $('still') as HTMLImageElement, dark = $('dark'), panic = $('panic'), logo = $('logo') as HTMLImageElement, clip = $('clip') as HTMLVideoElement;
const painted = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
const fade = (el: HTMLElement, to: number, ms: number) => {
  el.getAnimations().forEach((a) => { a.commitStyles(); a.cancel(); });
  if (!ms) { el.style.opacity = String(to); return Promise.resolve(); }
  const a = el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: String(to) }], { duration: ms, easing: 'ease-in-out', fill: 'forwards' });
  return a.finished.then(() => { a.commitStyles(); a.cancel(); }, () => {});
};
/** A moving logo plays only while guests see it. It has no sound, so it never fights with the music. */
const runClip = () => { if (panic.dataset.mode === 'logo' && !clip.hidden) void clip.play().catch(() => {}); else clip.pause(); };
clip.addEventListener('error', () => { clip.hidden = true; });
window.bridge.on('cover', async (c: { op: string; id?: number; image?: string; ms?: number; mode?: string; url?: string | null; fit?: string; video?: boolean; squeezed?: boolean; aspect?: number }) => {
  switch (c.op) {
    case 'shape': setShape(!!c.squeezed, c.aspect); break;
    case 'logo': {
      const url = c.url ?? '', show = c.video ? clip : logo, other = c.video ? logo : clip;
      logo.className = clip.className = `logo ${c.fit ?? 'cover'}`;
      other.hidden = true; other.removeAttribute('src'); if (other === clip) clip.load();
      show.hidden = !url;
      // Changing only the size must not start a playing logo over.
      if (url && show.getAttribute('src') !== url) { show.src = url; if (!c.video) await logo.decode().catch(() => { logo.hidden = true; }); }
      if (!url) show.removeAttribute('src');
      runClip();
      break;
    }
    case 'panic': {
      const was = panic.dataset.mode; panic.dataset.mode = c.mode;
      if (c.mode === 'logo' && was !== 'logo' && clip.src) clip.currentTime = 0;
      runClip(); await painted(); break;
    }
    case 'still': still.src = c.image!; await still.decode().catch(() => {}); still.style.opacity = '1'; await painted(); break;
    case 'clear': await fade(still, 0, c.ms ?? 0); still.removeAttribute('src'); break;
    case 'dark': await fade(dark, 1, c.ms ?? 0); await painted(); break;
    case 'light': await fade(dark, 0, c.ms ?? 0); break;
  }
  if (c.id) window.bridge.send('cover:done', c.id);
});
window.bridge.send('cover:hello');
export {};
