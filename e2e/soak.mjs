// Acceptance 13: a long mixed show. Usage: node e2e/soak.mjs <minutes>
import { appendFileSync, writeFileSync } from 'node:fs';
import { App, check, deck, finish, guard, media, wait } from './lib.mjs';
const minutes = Number(process.argv[2] ?? 240), out = '.e2e/soak.csv';
const a = await new App('soak').fresh().launch(); writeFileSync(out, 'minute,totalMB,processes,main,rest\n');
await guard(a, async () => {
  await a.do('newProject', { name: 'Soak' }); await a.do('addFiles', { files: ['فيديو العائلة.mp4', 'slides.pdf', 'photo 1.jpg', 'photo 2.jpg', 'silent.mp4', 'loud.mp3', 'quiet.mp3'].map(media) }); await a.do('addFiles', { files: [deck('quiz.html')] }); await a.do('addFiles', { files: [deck('plain.html')] }); await a.idle(120000);
  const items = (await a.snap()).project.items; await a.do('start', { window: true }); await a.do('act', { action: { t: 'mute' } }); await a.do('act', { action: { t: 'musicToggle' } });
  const pids = async () => a.app.evaluate(({ app }) => app.getAppMetrics().map((m) => ({ t: m.type, kb: m.memory.workingSetSize })));
  const first = await pids(), start = Date.now(), log = []; let n = 0, stuck = 0, nextLog = 0;
  while (Date.now() - start < minutes * 60000) {
    const i = items[n++ % items.length]; await a.do('act', { action: { t: 'preview', at: { itemId: i.id, slide: (n * 3) % 20 } } }); await a.do('act', { action: { t: 'goLive' } }); await wait(2500);
    const l = await a.live(); if (!l.shown.startsWith(i.id) || l.error) { stuck++; console.log('not shown', n, i.type, l.error); }
    for (let k = 0; k < 4; k++) { await a.do('act', { action: { t: 'next' } }); await wait(900); } if (n % 5 === 0) { await a.do('act', { action: { t: 'panic' } }); await wait(800); await a.do('act', { action: { t: 'panic' } }); }
    const min = (Date.now() - start) / 60000; if (min >= nextLog) { const m = await pids(), mb = (x) => Math.round(x.reduce((s, y) => s + y.kb, 0) / 1024), row = [min.toFixed(1), mb(m), m.length, mb(m.filter((x) => x.t === 'Browser')), mb(m.filter((x) => x.t !== 'Browser'))]; log.push(row); appendFileSync(out, row.join() + '\n'); nextLog = min + 1; }
  }
  const mid = log.slice(Math.floor(log.length / 3), Math.floor(log.length / 3) + 5), end = log.slice(-5), avg = (r) => r.reduce((s, x) => s + x[1], 0) / r.length, grow = avg(end) - avg(mid);
  check(`${minutes} minutes of mixed show, ${n} item changes, nothing stuck`, !stuck, `${stuck} problems`); check('no steady memory growth', grow < Math.max(60, avg(mid) * 0.1), `${Math.round(avg(mid))} MB early, ${Math.round(avg(end))} MB at the end`); check('no process was lost', log.at(-1)[2] >= first.length - 1);
});
finish('soak');
