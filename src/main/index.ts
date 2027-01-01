import path from 'node:path';
import { app, Menu, session } from 'electron';
import { ShowApp } from './app';
import { setFfmpeg } from './ffmpeg';
import { initLog, log } from './log';
import { handleApp, registerSchemes } from './protocol';

registerSchemes();
if (process.env.SC_DATA) app.setPath('userData', process.env.SC_DATA);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Windows and macOS may slow down or stop painting windows they believe are covered.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,MediaSessionService,HardwareMediaKeyHandling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
// Handing video to the graphics card's overlay planes can make a second screen flicker when something appears
// or disappears above it, which is exactly what the panic cover does. Everything is drawn in one picture instead.
app.commandLine.appendSwitch('disable-direct-composition-video-overlays');

if (process.env.SC_QUIET) app.commandLine.appendSwitch('mute-audio');

let show: ShowApp | null = null;
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (show?.op) { if (show.op.isMinimized()) show.op.restore(); show.op.focus(); } });
  process.on('uncaughtException', (e) => log('main.error', { name: e.name, message: e.message.slice(0, 200), at: (e.stack ?? '').split('\n')[1]?.trim().slice(0, 160) }));
  process.on('unhandledRejection', (e) => log('main.rejection', { message: String((e as Error)?.message ?? e).slice(0, 200), at: ((e as Error)?.stack ?? '').split('\n')[1]?.trim().slice(0, 160) }));
  void app.whenReady().then(async () => {
    const root = path.join(app.getPath('userData'), 'data'), dist = path.join(__dirname, '..');
    initLog(path.join(app.getPath('userData'), 'logs'));
    log('app.start', { version: app.getVersion(), platform: process.platform });
    const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    setFfmpeg(app.isPackaged ? path.join(process.resourcesPath, exe) : path.join(app.getAppPath(), 'node_modules', 'ffmpeg-static', exe));
    // On Windows there is no menu, so Alt can't steal the keyboard. macOS needs one for copy and paste.
    Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }]) : null);
    handleApp(session.defaultSession, path.join(dist, 'ui'), (id) => path.join(root, 'projects', id));
    session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(p === 'clipboard-sanitized-write' || (p as string) === 'display-capture'));
    show = new ShowApp(root, dist);
    await show.init();
    if (process.env.SC_TEST) (globalThis as Record<string, unknown>).show = show;
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (e) => { if (show && !show.allowQuit()) e.preventDefault(); });
  let done = false;
  app.on('will-quit', (e) => { if (done || !show || show.closedDown) return; e.preventDefault(); void Promise.race([show.shutdown(), new Promise((r) => setTimeout(r, 3000))]).finally(() => { done = true; log('app.quit'); setTimeout(() => app.exit(0), 50); }); });
}
