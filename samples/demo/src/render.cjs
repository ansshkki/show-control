// Draws the demo's pictures, videos and PDF. Run with: electron samples/demo/src/render.cjs
const { app, BrowserWindow } = require('electron'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const root = path.resolve(__dirname, '../../..'), out = path.join(root, 'samples/demo/files'), ff = path.join(root, 'node_modules/ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
app.commandLine.appendSwitch('allow-file-access-from-files');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 1920, height: 1080, webPreferences: { backgroundThrottling: false } }); await w.loadFile(path.join(__dirname, 'scenes.html'));
  const js = (c) => w.webContents.executeJavaScript(c), shot = async (n, t = 0, q = 0.93) => { await js(`draw('${n}',${t})`); return Buffer.from(await js(`png(${q})`), 'base64'); };
  fs.mkdirSync(path.join(out, 'photos'), { recursive: true });
  for (const [n, f] of [['sea', '1 غروب البحر'], ['city', '2 المدينة بالليل'], ['desert', '3 طريق الصحرا'], ['hills', '4 صبح الجبل'], ['balloons', '5 المناطيد'], ['garden', '6 سهرة الحديقة']]) fs.writeFileSync(path.join(out, 'photos', f + '.jpg'), await shot(n));
  fs.writeFileSync(path.join(out, 'logo.jpg'), await shot('logo')); fs.writeFileSync(path.join(out, 'fallback.jpg'), await shot('fallback'));
  const film = async (n, secs, file, audio) => { const c = spawn(ff, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', '30', '-c:v', 'mjpeg', '-i', '-', ...audio, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-vf', 'scale=in_range=pc:out_range=tv', '-crf', '17', '-preset', 'medium', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-t', String(secs), path.join(out, file)], { stdio: ['pipe', 'inherit', 'inherit'] }); for (let i = 0; i < secs * 30; i++) if (!c.stdin.write(await shot(n, i / 30))) await new Promise((r) => c.stdin.once('drain', r)); c.stdin.end(); await new Promise((r) => c.on('close', r)); };
  await film('welcome', 8, 'welcome.mp4', []);
  await film('count', 15, 'countdown.mp4', ['-f', 'lavfi', '-i', "aevalsrc='if(lt(t,10),0.5*sin(2*PI*660*t)*exp(-mod(t,1)*14),0)':s=44100", '-ss', '8', '-t', '5', '-i', path.join(root, 'samples/music/3 Party time.mp3'), '-filter_complex', '[2:a]aresample=44100,adelay=10000|10000,afade=t=out:st=13.6:d=1.4[m];[1:a]aformat=channel_layouts=stereo[b];[b][m]amix=inputs=2:duration=longest:normalize=0[a]', '-map', '0:v', '-map', '[a]']);
  await w.loadFile(path.join(__dirname, 'pdf.html')); await js('document.fonts.ready.then(()=>1)'); fs.writeFileSync(path.join(out, 'برنامج السهرة.pdf'), await w.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true }));
  console.log('rendered'); app.exit(0);
});
