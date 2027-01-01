// Makes the media files the tests use. They are not part of the app.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
const ff = `node_modules/ffmpeg-static/ffmpeg${process.platform === 'win32' ? '.exe' : ''}`, out = 'samples/media';
mkdirSync(out, { recursive: true });
const run = (name, ...a) => { if (!existsSync(`${out}/${name}`)) execFileSync(ff, ['-v', 'error', '-y', ...a, `${out}/${name}`], { stdio: 'inherit' }); };
const h264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-c:a', 'aac'];
run('فيديو العائلة.mp4', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=40', '-f', 'lavfi', '-i', 'sine=f=300:d=40', ...h264);
run('short.mp4', '-f', 'lavfi', '-i', 'testsrc=s=1280x720:r=30:d=4', '-f', 'lavfi', '-i', 'sine=f=500:d=4', ...h264);
run('silent.mp4', '-f', 'lavfi', '-i', 'smptebars=s=1280x720:r=30:d=20', '-c:v', 'libx264', '-pix_fmt', 'yuv420p');
run('phone.mov', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=4', '-f', 'lavfi', '-i', 'sine=f=400:d=4', '-c:v', 'libx265', '-pix_fmt', 'yuv420p10le', '-tag:v', 'hvc1', '-x265-params', 'log-level=error', '-c:a', 'aac');
run('loud.mp3', '-f', 'lavfi', '-i', 'sine=f=220:d=60', '-af', 'volume=12dB');
run('quiet.mp3', '-f', 'lavfi', '-i', 'sine=f=330:d=60', '-af', 'volume=-25dB');
for (let i = 1; i <= 3; i++) run(`photo ${i}.jpg`, '-f', 'lavfi', '-i', `color=c=${['red', 'green', 'blue'][i - 1]}:s=1600x1200`, '-frames:v', '1');
run('logo.png', '-f', 'lavfi', '-i', 'color=c=orange:s=600x400', '-frames:v', '1');
// A 20-page PDF, written by hand: each page has its own colour and number.
if (!existsSync(`${out}/slides.pdf`)) {
  const n = 20, objs = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${n}/Kids[${Array.from({ length: n }, (_, i) => `${4 + i * 2} 0 R`).join(' ')}]>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold>>'];
  for (let i = 0; i < n; i++) { const c = [i / n, 0.4, 1 - i / n].map((x) => x.toFixed(2)).join(' '), s = `${c} rg 0 0 960 540 re f 1 1 1 rg BT /F1 200 Tf 330 200 Td (${i + 1}) Tj ET`; objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 960 540]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`, `<</Length ${s.length}>>stream\n${s}\nendstream`); }
  let pdf = '%PDF-1.4\n'; const at = objs.map((o, i) => { const p = pdf.length; pdf += `${i + 1} 0 obj${o}endobj\n`; return p; });
  const x = pdf.length; pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  writeFileSync(`${out}/slides.pdf`, pdf);
}
console.log('samples ready');
