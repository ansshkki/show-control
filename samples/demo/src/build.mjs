// Puts the demo show together in a private folder, plays every item once and exports it as one file.
import fs from 'node:fs'; import path from 'node:path';
import { App, check, finish, guard, until, wait } from '../../../e2e/lib.mjs';
const f = (...n) => path.resolve('samples/demo/files', ...n), out = path.resolve('samples/عرض تجريبي - كل الأنواع.showpack');
const a = await new App('demo').fresh().launch();
await guard(a, async () => {
  await a.do('newProject', { name: 'عرض تجريبي: كل الأنواع' });
  const add = async (...files) => { const n = (await a.snap()).project.items.length; await a.do('addFiles', { files }); await a.idle(120000); const i = (await a.snap()).project.items; if (i.length <= n) throw new Error(`not added: ${files[0]}`); return i.at(-1).id; };
  const set = async (id, o) => { for (const [key, value] of Object.entries(o)) await a.do('setItem', { id, key, value }); };
  let id = await add(f('welcome.mp4')); await set(id, { title: '1. فيديو ترحيب، بيعيد لحاله', end: 'loop', notes: 'هاد فيديو بلا صوت، بيضل يعيد لحد ما تنتقل.\n\nجرّب: شغّل موسيقى من الزاوية تحت، وبعدين اكبس B للشاشة السودة وارجع.\n\nللملف التالي اكبس N.' });
  id = await add(f('countdown.mp4')); await set(id, { title: '2. عدّ تنازلي مع صوت', transition: 'black', notes: 'فيديو فيه صوت، فالموسيقى بتوطى لحالها وبترجع بس يخلص.\n\nجرّب: P للإيقاف، واسحب الشريط لأي ثانية. آخر 10 ثواني بيصير الوقت أحمر.' });
  const photos = fs.readdirSync(f('photos')).sort().map((n) => f('photos', n)); id = await add(...photos); await set(id, { title: '3. صور، كل 4 ثواني', interval: 4, end: 'loop', fit: 'cover', notes: 'الصور بتتبدّل لحالها. P بيوقفها، والأسهم بتنقّلك بإيدك.' });
  id = await add(f('برنامج السهرة.pdf')); await set(id, { title: '4. ملف PDF: برنامج السهرة' });
  const pdfNotes = ['أول صفحة من PDF. Space أو السهم للصفحة التالية.', 'جرّب: اكتب 6 وبعدين Enter، بتروح مباشرة لصفحة فحص الوضوح. Backspace بيرجعك.', 'اسحب الشريط تحت بالدولاب، ودبل كليك على أي صفحة لتعرضها فوراً.', 'لحظة صمت، وابتسم.', 'تأكد إنو العربي والإنكليزي طالعين مظبوط على شاشتك.', 'وقّف بآخر الصالة: شو أصغر سطر بتقدر تقراه؟', 'آخر صفحة. إذا كبست Space بيقلّك شو تكبس لتكمّل.']; for (const [slide, value] of pdfNotes.entries()) await a.do('setSlide', { id, slide, key: 'notes', value });
  id = await add(f('قصتنا بالصور.pptx')); await set(id, { title: '5. ملف PowerPoint: قصتنا' });
  id = await add(f('مسابقة العيلة.html')); await set(id, { title: '6. مسابقة تفاعلية، HTML كامل' });
  id = await add(f('نصايح للسهرة.html')); await set(id, { title: '7. صفحة HTML عادية', notes: 'صفحة HTML عادية: الأسهم بتوصل للصفحة نفسها، بس ما في شريط سلايدات.' });
  await a.do('addLink', { url: 'https://www.canva.com/' }); id = (await a.snap()).project.items.at(-1).id; await a.do('attach', { id, files: [photos[4], photos[5]] }); await a.idle(); await set(id, { title: '8. تصميم Canva، نسخة أوفلاين', notes: 'هدول صورتين بس ليفرجوك كيف بيشتغل. حط تصميمك: نزّله من Canva كـ MP4 أو PDF، ومن شاشة التحضير اكبس Replace copy.' });
  await a.do('addLink', { url: 'https://ar.wikipedia.org/wiki/منطاد' }); id = (await a.snap()).project.items.at(-1).id; await a.do('attach', { id, files: [f('fallback.jpg')] }); await a.idle(); await set(id, { title: '9. موقع إنترنت', accepted: true, notes: 'بدها إنترنت. اكبس Interact لتعمل سكرول بالصفحة من اللابتوب.\n\nحرف O بيبدّل للصورة الاحتياطية وبيرجع.' });
  await a.do('addFiles', { files: fs.readdirSync('samples/music').sort().map((n) => path.resolve('samples/music', n)) }); await a.idle(60000);
  await a.do('logo', { file: f('logo.jpg') }); await a.do('setting', { key: 'panic', value: 'black-silent' }); await a.idle(60000);
  const s = await a.snap(), items = s.project.items; console.log(items.map((i) => `${i.title} [${s.tags[i.id]}]`).join('\n'));
  check('nine items, music and logo', items.length === 9 && s.project.music.length === 5 && s.project.settings.logo); const quiz = items[5], ppt = items[4]; check('the quiz passes every presenter test', quiz.report.presenter && quiz.report.exactResume, quiz.report.checks.filter((c) => !c.ok).map((c) => c.id + ': ' + c.actual).join()); check('PowerPoint kept notes and left the hidden slide out', ppt.slides.length === 5 && ppt.slides.every((x) => x.notes && x.title !== 'سلايد مخفي'), ppt.slides.map((x) => x.title).join('، '));
  await a.size(1280, 720); await wait(200); await a.shot('demo-prepare');
  await a.do('start', { window: true }); await a.do('act', { action: { t: 'mute' } }); await a.do('act', { action: { t: 'musicToggle' } });
  for (const [n, i] of items.entries()) { const slide = { 3: 0, 4: 1, 5: 1 }[n] ?? 0; await a.do('act', { action: { t: 'jump', at: { itemId: i.id, slide } } }); const l = await until(async () => { const x = await a.live(); return x.shown.startsWith(i.id) || x.error ? x : null; }, i.title, 40000); await wait(1300); check(`plays: ${i.title}`, l.shown.startsWith(i.id) && !l.error, l.error ?? ''); await a.shot(`demo-${n + 1}`); }
  await a.do('endShow'); fs.rmSync(out, { force: true }); await a.do('export', { file: out }); await until(async () => fs.existsSync(out), 'export', 60000); await a.idle(); check('exported', fs.statSync(out).size > 1e6, `${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
});
finish('demo');
