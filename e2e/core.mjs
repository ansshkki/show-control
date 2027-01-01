import { copyFileSync, mkdirSync, rmSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { App, check, finish, guard, media, until, wait } from './lib.mjs';
const a = await new App('core').fresh().launch();
await guard(a, async () => {
  await a.shot('home-empty');
  await a.do('newProject', { name: 'حفلة ليلى وعمر' });
  // Work from copies that are deleted afterwards: the show must not need the originals.
  const tmp = path.join(a.data, 'originals'); mkdirSync(tmp, { recursive: true });
  const files = ['فيديو العائلة.mp4', 'slides.pdf', 'photo 1.jpg', 'photo 2.jpg', 'photo 3.jpg', 'silent.mp4', 'loud.mp3', 'quiet.mp3'].map((n) => { const to = path.join(tmp, n); copyFileSync(media(n), to); return to; });
  await a.do('addFiles', { files }); await a.idle();
  rmSync(tmp, { recursive: true });
  let s = await a.snap(); const p = s.project;
  check('adds video, photos, PDF and music', p.items.length === 4 && p.music.length === 2, p.items.map((i) => i.type).join());
  const deckItem = p.items.find((i) => i.source === 'pdf'), video = p.items.find((i) => i.title.includes('العائلة')), photos = p.items.find((i) => i.source === 'photos'), silent = p.items.find((i) => i.title === 'silent');
  check('PDF becomes 20 slides with thumbnails', deckItem.slides.length === 20 && deckItem.slides.every((x) => p.assets[x.asset].thumb));
  const gains = p.music.map((m) => p.assets[m].gainDb); check('loudness is matched', gains[0] < gains[1], gains.join(' / '));
  for (const [i, id] of [video.id, deckItem.id, photos.id, silent.id].entries()) await a.do('moveItem', { id, to: i });
  await a.do('undo'); await a.do('redo'); s = await a.snap(); check('undo and redo', s.project.items.map((i) => i.id).join() === [video.id, deckItem.id, photos.id, silent.id].join());
  await a.do('setItem', { id: deckItem.id, key: 'title', value: 'Our story قصتنا' });
  await a.do('setSlide', { id: deckItem.id, slide: 6, key: 'notes', value: 'Pause here. Let the parents react first. خذ وقتك.' });
  await a.do('setSlide', { id: deckItem.id, slide: 7, key: 'notes', value: 'ملاحظة طويلة جداً '.repeat(120) });
  for (const [w, h] of [[1280, 720], [1366, 700], [1920, 1010], [1000, 620]]) { await a.size(w, h); const o = await a.overflow(); check(`Prepare fits ${w} x ${h}`, !o.length, o.join(' | ')); }
  await a.size(1280, 720); await a.do('theme', { value: 'light' }); await wait(100); await a.shot('prepare-light'); await a.do('theme', { value: 'dark' }); await wait(100); await a.shot('prepare-dark');

  // ---- running
  await a.do('start', { window: true });
  let l = await a.shown((x) => x.live.itemId === video.id, 'video on screen');
  await until(async () => (await a.live()).pos > 1, 'video plays'); check('video plays from the project copy after the original is deleted', true);
  await a.do('act', { action: { t: 'musicToggle' } }); await wait(700);
  check('music is lowered while a video with sound plays', (await a.snap()).ducked);
  await a.shot('show-video'); await a.output('output-video');
  await a.do('act', { action: { t: 'seek', pos: 20 } }); await wait(500); l = await a.live(); check('seeking works', Math.abs(l.pos - 20.4) < 1.2, l.pos.toFixed(2));

  // Force-quit during a video
  await wait(1500); const before = (await a.live()).pos; await a.kill(); await a.launch();
  l = await a.live(); check('after a forced quit the app offers to resume', l.screen === 'recover'); await wait(800); await a.shot('recover');
  const quiet = await a.main((s) => ({ audible: s.audio.webContents.isCurrentlyAudible(), shown: s.shown, status: s.output.status })); check('it opens black, silent and paused', !quiet.audible && quiet.shown === '' && quiet.status === 'window');
  await a.key('Enter'); await a.shown((x) => x.live.itemId === video.id, 'resumed'); l = await a.live();
  check('acceptance 1: video resumes within about 1 second', Math.abs(l.pos - before) <= 1.3, `was ${before.toFixed(2)}, now ${l.pos.toFixed(2)}`);
  check('music resumes', l.music.playing && l.music.pos > 0, l.music.pos.toFixed(1));

  // Keyboard, as an Arabic layout sends it
  await wait(500); await a.key('KeyN', 'ى'); l = await a.shown((x) => x.live.itemId === deckItem.id, 'deck'); check('N goes to the next file', true);
  await a.key('KeyN', 'ى'); check('an accidental double press is ignored', (await a.live()).live.itemId === deckItem.id); await a.key('Space', ' '); await a.key('PageDown'); check('Space and a clicker step slides', (await a.live()).live.slide === 2); await a.key('PageUp'); await a.key('PageUp'); check('a clicker steps back', (await a.live()).live.slide === 0);
  await a.key('ArrowRight'); await a.key('ArrowRight'); await a.key('ArrowLeft'); check('arrows move slides', (await a.live()).live.slide === 1);
  await a.key('Digit7', '٧'); await a.key('Enter'); l = await a.shown((x) => x.live.slide === 6 && x.shown.endsWith('|6'), 'slide 7'); check('typing a number jumps', true);
  await wait(300); await a.shot('show-deck-dark'); await a.do('theme', { value: 'light' }); await wait(150); await a.shot('show-deck-light');
  await a.key('Backspace'); check('Backspace undoes the jump', (await a.live()).live.slide === 1);
  await a.key('Digit7', '٧'); await a.key('Enter');
  await a.key('KeyB', 'لا'); check('B hides the screen on an Arabic keyboard', (await a.live()).panic); await wait(250); await a.shot('show-black'); await a.output('output-black');
  await a.key('KeyB', 'لا'); check('B again brings it back', !(await a.live()).panic);
  const v0 = (await a.live()).vol.music; await a.key('Equal', '='); await a.key('Minus', '-'); await a.key('Minus', '-'); check('music volume keys', (await a.live()).vol.music === v0 - 5);
  const m0 = (await a.live()).music.playing; await a.key('KeyM', 'ة'); check('M toggles music', (await a.live()).music.playing !== m0); await a.key('KeyM', 'ة');
  await a.key('KeyP', 'ح'); check('P pauses', !(await a.live()).playing); await a.key('KeyP', 'ح');
  await a.key('Escape'); check('Escape does nothing', (await a.live()).status === 'window');
  await a.key('KeyB', 'b', 'player.html'); check('shortcuts work when the big screen has focus', (await a.live()).panic); await a.key('KeyB', 'b', 'player.html');
  await a.key('F1'); await wait(150); check('F1 lists the shortcuts', await a.page.getByText('Hide the screen from anywhere').isVisible()); await a.shot('help'); await a.page.getByText('Done').click();

  // Private browsing
  await a.shown((x) => x.shown.endsWith('|6'), 'slide 7 again'); const was = (await a.live()).shown; let changed = 0; const grab = await a.main((s) => s.output.still());
  for (let i = 0; i < 20; i++) { if (i === 6) continue; await a.do('act', { action: { t: 'preview', at: { itemId: deckItem.id, slide: i } } }); await wait(30); if ((await a.live()).shown !== was) changed++; }
  const grab2 = await a.main((s) => s.output.still()); check('acceptance 11: browsing 20 slides never changes the big screen', !changed && grab === grab2);
  await a.shot('show-preview'); let o = await a.overflow(); check('show screen with preview fits', !o.length, o.join(' | '));
  await a.do('act', { action: { t: 'preview', at: { itemId: deckItem.id, slide: 7 } } }); await wait(200); await a.shot('show-long-notes'); o = await a.overflow(); check('very long notes scroll inside their own box', !o.length && await a.page.getByTestId('notes').evaluate((e) => e.scrollHeight > e.clientHeight), o.join(' | ')); await a.do('act', { action: { t: 'preview', at: null } });
  for (const [w, h] of [[1366, 700], [1920, 1010], [1000, 620]]) { await a.size(w, h); o = await a.overflow(); check(`Show fits ${w} x ${h}`, !o.length, o.join(' | ')); } await a.size(1280, 720);

  // Slide 7 after a forced quit, then a damaged save
  await wait(200); await a.kill(); await a.launch(); await a.key('Enter'); await a.shown((x) => x.live.itemId === deckItem.id && x.live.slide === 6, 'slide 7'); check('acceptance 2: PDF returns to slide 7', true);
  await a.key('ArrowRight'); await wait(300); await a.kill();
  const dir = path.join(a.data, 'data/state', p.id), newest = readdirSync(dir).filter((f) => f.endsWith('.json')).sort().at(-1); writeFileSync(path.join(dir, newest), '{"sum":"0","data":"{broken');
  await a.launch(); l = await a.live(); check('acceptance 4: a damaged newest save falls back to the previous one', l.screen === 'recover' && l.live.itemId === deckItem.id); await a.key('Enter');

  // Crash of the big-screen page
  await a.shown((x) => x.live.itemId === deckItem.id, 'deck'); await a.do('act', { action: { t: 'preview', at: { itemId: video.id, slide: 0 } } }); await a.key('Enter'); await a.shown((x) => x.live.itemId === video.id, 'video'); await wait(1500);
  if (!(await a.live()).music.playing) await a.key('KeyM'); await wait(600);
  const c0 = await a.live(); // On a busy computer the system can take a moment to report a crash, so this waits for the report itself.
  const crash = () => a.main((s) => new Promise((r) => { const w = s.output.player.webContents, t = setTimeout(() => r('never reported'), 15000); w.once('render-process-gone', () => setImmediate(() => { clearTimeout(t); r([...s.output.dark].join()); })); w.forcefullyCrashRenderer(); }));
  const dark = await crash(); const back = await a.shown((x) => x.live.itemId === video.id, 'recovered'); const c1 = await a.live();
  check('acceptance 5: crash is covered, repaired and music goes on', dark.includes('crash') && back && c1.music.pos >= c0.music.pos, `video ${c0.pos.toFixed(1)} to ${c1.pos.toFixed(1)}`);
  await wait(300); await crash(); l = await until(async () => { const x = await a.live(); return x.error ? x : null; }, 'second crash'); check('a second crash within a minute stops on black and says so', /twice/.test(l.error)); await wait(200); await a.shot('show-crashed-twice');
  await wait(500); await a.key('KeyN'); await a.shown((x) => x.live.itemId === deckItem.id, 'moves on'); check('the show can go on with another item', true);

  // Panic speed, and the last ten seconds
  const times = []; for (let i = 0; i < 20; i++) { times.push(await a.main(async (s) => { const t = performance.now(); s.act({ t: 'panic' }); const m = s.engine.show.panic ? 'black' : 'none'; const ok = await s.output.coverDo({ op: 'panic', mode: m }); if (!ok) return 9999; return performance.now() - t; })); await wait(30); }
  check('panic is painted within 100 ms', Math.max(...times) < 100, `slowest ${Math.max(...times).toFixed(0)} ms`);
  await a.do('act', { action: { t: 'preview', at: { itemId: silent.id, slide: 0 } } }); await a.key('Enter'); await a.shown((x) => x.live.itemId === silent.id, 'silent video'); await wait(500); check('music is not lowered by a silent video', !(await a.snap()).ducked);
  await a.do('act', { action: { t: 'seek', pos: 13 } }); await wait(500); await a.shot('show-last-seconds'); check('last 10 seconds are marked', (await a.page.getByTestId('left').getAttribute('class')).includes('t-bad'));

  // Screen unplugged and plugged back in, using a stand-in for the second screen
  await a.main((s) => { const o = s.output; o.close(); globalThis.fake = { id: 99, bounds: { x: 40, y: 40, width: 640, height: 360 }, size: { width: 640, height: 360 }, scaleFactor: 1, label: 'Test' }; o.target = () => globalThis.fake; });
  await a.main(async (s) => { await s.output.open('screen'); s.shown = ''; s.lastMix = ''; await s.pump(); }); await a.do('act', { action: { t: 'seek', pos: 5 } }); await wait(700);
  await a.main((s) => { globalThis.fake = null; s.output.place(); }); await wait(250); const u0 = await a.live(); await a.shot('show-unplugged'); const vis = await a.main((s) => s.output.win.isVisible()); await wait(900); const u1 = await a.live();
  check('acceptance 7: unplugging hides the output and holds the video', !vis && u1.status === 'disconnected' && Math.abs(u1.pos - u0.pos) < 0.3, `${u0.pos.toFixed(2)} to ${u1.pos.toFixed(2)}`);
  await a.main((s) => { globalThis.fake = { id: 100, bounds: { x: 40, y: 40, width: 640, height: 360 }, size: { width: 640, height: 360 }, scaleFactor: 1, label: 'Test' }; s.output.place(); }); await wait(900); const u2 = await a.live(); check('plugging it back in continues by itself', u2.status === 'connected' && u2.pos > u1.pos && await a.main((s) => s.output.win.isVisible()));
  await a.do('endShow'); check('ending the show closes the output', (await a.live()).status === 'off'); await a.close(); await a.launch(); check('a normal exit does not ask to resume', (await a.live()).screen === 'home'); await a.shot('home');
});
finish('core');
