// Puts the 4:3 demo together, plays every item with the stretch on, and exports it as one file.
import fs from 'node:fs'; import path from 'node:path';
import { App, check, finish, guard, until, wait } from '../../../e2e/lib.mjs';
const f = (...n) => path.resolve('samples/demo/files43', ...n), wide = (...n) => path.resolve('samples/demo/files', ...n), out = path.resolve('samples/تجربة شاشة 4-3.showpack');
const a = await new App('demo43').fresh().launch();
await guard(a, async () => {
  await a.do('newProject', { name: 'تجربة شاشة 4:3' });
  const add = async (files, o) => { const n = (await a.snap()).project.items.length; await a.do('addFiles', { files }); await a.idle(120000); const i = (await a.snap()).project.items; if (i.length <= n) throw new Error(`not added: ${files[0]}`); for (const [key, value] of Object.entries(o)) await a.do('setItem', { id: i.at(-1).id, key, value }); return i.at(-1).id; };
  await add([f('فحص.jpg')], { title: '1. صورة الفحص', notes: 'ابدأ من هون، والشاشة الكبيرة موصولة.\n\nالدوائر الخمسة لازم تطلع مدوّرة، والمربع مربع، والزوايا البيضا الأربعة ظاهرة.\n\nإذا الدوائر طلعت رفيعة: روح على Edit، بعدها Settings، واختار 4:3 screen من Shape of the big screen.' });
  await add([f('welcome.mp4')], { title: '2. فيديو 4:3، بيعيد لحاله', end: 'loop', notes: 'لازم يملا الشاشة كلها بلا شرايط سودا.' });
  await add([f('countdown.mp4')], { title: '3. فيديو 4:3 مع صوت', transition: 'black', notes: 'اتطلع على الدايرة: لازم تضل مدوّرة وهي عم تنقص، والحركة ناعمة.' });
  await add(fs.readdirSync(f('photos')).sort().map((n) => f('photos', n)), { title: '4. صور 4:3، كل 4 ثواني', interval: 4, end: 'loop', notes: 'الشمس والقمر والمناطيد لازم يكونوا طبيعيين.' });
  const pdf = await add([f('سلايدات 4-3.pdf')], { title: '5. ملف PDF بقياس 4:3' }); for (const [slide, value] of ['لازم يملا الشاشة كلها.', 'الأشكال الأربعة متناسقة؟', 'الخط طبيعي، لا رفيع ولا عريض؟', 'الإطار الأصفر باين من الجهات الأربعة؟ إذا لأ، السيرفر عم يقص من الأطراف.', 'شو أصغر سطر بتقدر تقراه من آخر الصالة؟'].entries()) await a.do('setSlide', { id: pdf, slide, key: 'notes', value });
  await add([f('باوربوينت 4-3.pptx')], { title: '6. ملف PowerPoint بقياس 4:3' });
  await add([wide('مسابقة العيلة.html')], { title: '7. مسابقة HTML' });
  await add([wide('countdown.mp4')], { title: '8. فيديو عريض 16:9، كامل', notes: 'هاد فيديو 16:9. بيطلع بنسبه الصح، مع شريط أسود فوق وتحت. هاد طبيعي.' });
  await add([wide('countdown.mp4')], { title: '9. نفس الفيديو، بيملا الشاشة', fit: 'cover', notes: 'نفس الفيديو مع Fill screen: بلا شرايط، بس بينقص من الجوانب. قارنه مع يلي قبله واختار يلي بيعجبك.' });
  await a.do('addLink', { url: 'https://ar.wikipedia.org/wiki/منطاد' }); const site = (await a.snap()).project.items.at(-1).id; await a.do('attach', { id: site, files: [f('logo.jpg')] }); await a.idle(); for (const [key, value] of Object.entries({ title: '10. موقع إنترنت', accepted: true, notes: 'انطر لتصير جنبه كلمة Ready، وبعدها بيطلع فوراً.\n\nاكبس Interact لتعمل سكرول من اللابتوب.' })) await a.do('setItem', { id: site, key, value });
  await a.do('addFiles', { files: fs.readdirSync('samples/music').sort().slice(0, 3).map((n) => path.resolve('samples/music', n)) }); await a.do('logo', { file: f('logo.jpg') }); await a.idle(60000);
  const s = await a.snap(), items = s.project.items; console.log(items.map((i) => `${i.title} [${s.tags[i.id]}]`).join('\n')); check('ten items', items.length === 10);
  await a.do('shape', { value: 'squeezed' }); await a.size(1280, 720); await a.main((s) => { const b = { x: -4000, y: 900, width: 960, height: 540 }; s.output.target = () => ({ id: 99, bounds: b, size: b, scaleFactor: 1, label: 'T' }); }); await until(async () => (await a.snap()).sites[site] === 'ready', 'website', 60000).catch(() => console.log('website not reachable right now'));
  await a.do('start', { override: true }); await a.do('act', { action: { t: 'mute' } });
  // As the real screen would: what is sent, pressed together to 4:3
  for (const [n, i] of items.entries()) { await a.do('act', { action: { t: 'jump', at: { itemId: i.id, slide: { 4: 1, 5: 2, 6: 1 }[n] ?? 0 } } }); const l = await until(async () => { const x = await a.live(); return x.shown.startsWith(i.id) || x.error ? x : null; }, i.title, 60000); await wait(1500); check(`plays: ${i.title}`, l.shown.startsWith(i.id) && !l.error, l.error ?? ''); fs.writeFileSync(`.e2e/q${String(n).padStart(2, '0')}.png`, Buffer.from(await a.main(async (s) => (await s.output.front.webContents.capturePage()).resize({ width: 480, height: 360 }).toPNG().toString('base64')), 'base64')); }
  await a.do('endShow'); fs.rmSync(out, { force: true }); await a.do('export', { file: out }); await until(async () => fs.existsSync(out), 'export', 60000); await a.idle(); check('exported', fs.statSync(out).size > 1e6, `${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
});
finish('demo43');
