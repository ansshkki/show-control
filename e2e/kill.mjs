// Acceptance 3: many forced quits at random moments. Usage: node e2e/kill.mjs [times] [lane]
import { App, check, finish, media, until, wait } from './lib.mjs';
const times = Number(process.argv[2] ?? 50), lane = process.argv[3] ?? '0';
const a = await new App(`kill${lane}`).fresh().launch();
await a.do('newProject', { name: 'Kill' }); await a.do('addFiles', { files: ['slides.pdf', 'silent.mp4', 'quiet.mp3'].map(media) }); await a.idle(); await a.do('start', { window: true });
let bad = 0, slips = [];
for (let i = 0; i < times; i++) {
  const end = Date.now() + 300 + Math.random() * 1700; let last = null;
  while (Date.now() < end) { const r = Math.random(); await a.main((s, r) => { if (r < 0.15) s.act({ t: 'nextItem' }); else if (r < 0.6) s.act({ t: 'next' }); else if (r < 0.7) s.act({ t: 'panic' }); else if (r < 0.8) s.act({ t: 'back' }); else if (r < 0.9) s.edit((p) => { p.name = `Kill ${r}`; }, 'live:x'); else if (r < 0.95) s.act({ t: 'start' }); else s.act({ t: 'volume', which: 'music', value: r * 100 }); }, r); last = await a.live(); await wait(Math.random() * 60); }
  await a.kill(); await a.launch(); const l = await a.live(), s = await a.snap();
  if (l.screen !== 'recover' || !l.live || s.project.items.length !== 2) { bad++; console.log('bad', i, l.screen, s.project?.items.length); }
  else if (last && (l.live.itemId !== last.live.itemId || l.live.slide !== last.live.slide)) slips.push(i);
  await a.do('resume'); await until(async () => (await a.live()).screen === 'show', 'resume');
}
check(`acceptance 3: ${times} forced quits, no damage and state always loads`, !bad); check('and the exact place was kept', !slips.length, `${slips.length} of ${times} were one step behind`);
await a.close(); finish('kill');
