// The 4:3 demo: the same scenes, cut to the middle 1440 x 1080. Run with: electron samples/demo/src/render43.cjs
const { app, BrowserWindow } = require('electron'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const root = path.resolve(__dirname, '../../..'), out = path.join(root, 'samples/demo/files43'), ff = path.join(root, 'node_modules/ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
app.commandLine.appendSwitch('allow-file-access-from-files');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 1920, height: 1080, webPreferences: { backgroundThrottling: false } }); await w.loadFile(path.join(__dirname, 'scenes.html')); const js = (c) => w.webContents.executeJavaScript(c);
  await js("window.cut=document.createElement('canvas');cut.width=1440;cut.height=1080;window.mid=(q)=>{cut.getContext('2d').drawImage(c,-240,0);return cut.toDataURL('image/jpeg',q).split(',')[1]};1");
  const shot = async (n, t = 0, q = 0.94) => { await js(`draw('${n}',${t})`); return Buffer.from(await js(`mid(${q})`), 'base64'); };
  fs.mkdirSync(path.join(out, 'photos'), { recursive: true }); fs.writeFileSync(path.join(out, 'فحص.jpg'), await shot('test43')); fs.writeFileSync(path.join(out, 'logo.jpg'), await shot('logo'));
  for (const [n, f] of [['sea', '1 غروب البحر'], ['city', '2 المدينة بالليل'], ['hills', '3 صبح الجبل'], ['balloons', '4 المناطيد']]) fs.writeFileSync(path.join(out, 'photos', f + '.jpg'), await shot(n));
  const film = async (n, secs, file, audio) => { const p = spawn(ff, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', '30', '-c:v', 'mjpeg', '-i', '-', ...audio, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-vf', 'scale=in_range=pc:out_range=tv', '-crf', '17', '-preset', 'medium', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-t', String(secs), path.join(out, file)], { stdio: ['pipe', 'inherit', 'inherit'] }); for (let i = 0; i < secs * 30; i++) if (!p.stdin.write(await shot(n, i / 30))) await new Promise((r) => p.stdin.once('drain', r)); p.stdin.end(); await new Promise((r) => p.on('close', r)); };
  await film('welcome', 8, 'welcome.mp4', []); await film('count', 15, 'countdown.mp4', ['-i', path.join(root, 'samples/demo/files/countdown.mp4'), '-map', '0:v', '-map', '1:a']);
  await w.loadFile(path.join(__dirname, 'pdf43.html')); await js('document.fonts.ready.then(()=>1)'); fs.writeFileSync(path.join(out, 'سلايدات 4-3.pdf'), await w.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true })); console.log('rendered'); app.exit(0);
});
