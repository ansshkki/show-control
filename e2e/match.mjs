// The laptop's picture must be what guests see, after every kind of change.
import path from 'node:path';
import { App, check, finish, guard, until, wait } from './lib.mjs';
const a = await new App('match').fresh().launch();
const diff = (x, y) => (x ? x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0) / x.length : 999);
await guard(a, async () => {
  await a.do('import', { file: path.resolve('samples/عرض تجريبي - كل الأنواع.showpack') }); await until(async () => (await a.snap()).screen === 'prepare', 'import', 60000); await a.idle(120000);
  const it = (await a.snap()).project.items; await a.do('start', { window: true }); await wait(1500);
  const mine = () => a.page.evaluate(() => { const v = document.querySelector('[data-testid=mirror],[data-testid=mirror-pictures]'); if (!v) return null; const c = new OffscreenCanvas(32, 18).getContext('2d'); c.drawImage(v, 0, 0, 32, 18); return [...c.getImageData(0, 0, 32, 18).data].filter((_, i) => i % 4 < 3); });
  const real = () => a.main(async (s) => { const b = (await s.output.front.webContents.capturePage()).resize({ width: 32, height: 18 }).toBitmap(), o = []; for (let i = 0; i < b.length; i += 4) o.push(b[i + 2], b[i + 1], b[i]); return o; });
  const bad = [], order = [7, 0, 7, 8, 2, 4, 8, 3, 5, 8, 6, 1, 7, 8, 7, 3, 0, 4, 5, 2, 6, 7]; let n = 0;
  for (const k of order) { await a.do('act', { action: { t: 'jump', at: { itemId: it[k].id, slide: k === 3 || k === 4 ? n % 4 : 0 } } }); await until(async () => (await a.live()).shown.startsWith(it[k].id), it[k].title, 40000); await wait(1500); const d = diff(await mine(), await real()); if (d > 16) bad.push(`${k + 1}: ${d.toFixed(0)}`); n++; }
  check(`the laptop shows what guests see after ${n} changes, websites included`, !bad.length, bad.join(', '));
  check('watching the page does not change its scale', await a.main(async (s) => (await s.output.player.webContents.executeJavaScript('devicePixelRatio')) === (await s.audio.webContents.executeJavaScript('devicePixelRatio'))));
});
finish('match');
