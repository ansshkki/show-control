// Some big screens are 4:3 but show a 16:9 picture pressed together: they are fed by a box that only takes 16:9, or
// they mirror a 16:9 screen. Everything is then laid out in a 4:3 area and stretched to the shape of the source
// screen, so the squeeze gives it its true proportions back. This holds for a window on that screen as well.
let on = false, aspect = 16 / 9;
const fit = () => {
  const b = document.body.style;
  if (!on) { b.cssText = ''; return; }
  const w = Math.min(innerWidth, innerHeight * aspect), h = w / aspect, k = w / ((h * 4) / 3), x = (innerWidth - w) / 2, y = (innerHeight - h) / 2;
  // A transformed body also becomes the frame for everything fixed inside it. The variables give the whole window back.
  b.cssText = `position:absolute;left:${x}px;top:${y}px;width:${(h * 4) / 3}px;height:${h}px;transform-origin:0 0;transform:scaleX(${k});--fx:${-x / k}px;--fy:${-y}px;--fw:${innerWidth / k}px;--fh:${innerHeight}px`;
};
export function setShape(squeezed: boolean, source?: number) { on = squeezed; if (source) aspect = source; fit(); }
addEventListener('resize', fit);
