import { existsSync } from 'node:fs';
import path from 'node:path';
import { app, net, shell } from 'electron';
import { autoUpdater, CancellationToken } from 'electron-updater';
import type { UpdateState } from '../shared/types';
import { log } from './log';
import { bundleOf, fetchMac, fileFor, swapMac, type MacFile } from './macswap';

const REPO = 'https://github.com/ansshkki/show-control/releases';
const HOUR = 3600_000;

/** Looks for a newer version, fetches it out of sight and waits for "Restart to update". Never works during a show. */
export class Updater {
  state: UpdateState = { kind: 'idle' };
  private stop: (() => void) | null = null;
  private asking = false;
  /** How this copy gets replaced: by the Windows installer, by the swap on a Mac, or by hand. */
  private way: 'installer' | 'swap' | 'hand' = 'hand';
  private bundle = '';
  private fresh = '';
  private get dir() { return path.join(app.getPath('userData'), 'update'); }
  constructor(private busy: () => boolean, private changed: () => void, private closeDown: () => Promise<void>) {}

  async init() {
    const feed = process.env.SC_TEST ? process.env.SC_FEED : undefined;
    if (!app.isPackaged || (process.env.SC_TEST && !feed)) return;
    if (process.platform === 'darwin') { const b = await bundleOf(process.execPath); if (b) { this.bundle = b; this.way = 'swap'; } }
    else if (existsSync(path.join(path.dirname(process.execPath), `Uninstall ${path.basename(process.execPath)}`))) this.way = 'installer';
    autoUpdater.autoDownload = false;
    // Installing while the app closes could get in the way of someone who opens it again at once.
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.logger = null;
    if (feed) autoUpdater.setFeedURL({ provider: 'generic', url: feed });
    autoUpdater.on('error', (e) => log('update.error', { message: String(e?.message ?? e).slice(0, 160) }));
    autoUpdater.on('download-progress', (p) => this.progress(Math.round(p.percent)));
    setTimeout(() => void this.look(), feed ? 500 : 10_000);
    setInterval(() => void this.look(), HOUR);
  }
  private set(s: UpdateState) { this.state = s; this.changed(); }
  private progress(percent: number) { if (this.state.kind === 'loading' && percent !== this.state.percent) this.set({ ...this.state, percent }); }

  /** `asked`: the person pressed the button, so they also hear that there is nothing new or that it failed. */
  async look(asked = false) {
    if (this.asking || this.busy() || this.state.kind === 'loading' || this.state.kind === 'ready') return;
    if (!app.isPackaged) { if (asked) this.set({ kind: 'failed' }); return; }
    this.asking = true; const before = this.state; if (asked) this.set({ kind: 'looking' });
    try {
      const r = await autoUpdater.checkForUpdates();
      if (!r?.isUpdateAvailable) return this.set(asked ? { kind: 'latest' } : { kind: 'idle' });
      const version = r.updateInfo.version;
      if (this.way === 'hand') return this.set({ kind: 'page', version });
      if (this.busy()) return this.set({ kind: 'idle' });
      this.set({ kind: 'loading', version, percent: 0 });
      if (this.way === 'swap') await this.fetchMac(version, r.updateInfo.files);
      else { const t = new CancellationToken(); this.stop = () => t.cancel(); await autoUpdater.downloadUpdate(t); }
      log('update.ready', { version }); this.set({ kind: 'ready', version });
    } catch (e) {
      log('update.failed', { message: String((e as Error)?.message ?? e).slice(0, 160) });
      // No internet or a show that began. It is tried again later by itself.
      this.set(asked ? { kind: 'failed' } : before.kind === 'page' ? before : { kind: 'idle' });
    } finally { this.asking = false; this.stop = null; }
  }
  private async fetchMac(version: string, files: MacFile[]) {
    const f = fileFor(files, app.runningUnderARM64Translation ? 'arm64' : process.arch); if (!f) throw new Error('no file for this Mac');
    const c = new AbortController(); this.stop = () => c.abort();
    this.fresh = await fetchMac(f, process.env.SC_TEST && process.env.SC_FEED ? process.env.SC_FEED : `${REPO}/download/v${version}`, this.dir, c.signal, (p) => this.progress(p), (u, o) => net.fetch(u, o));
  }
  /** A show began: the connection belongs to it. */
  pause() { this.stop?.(); }
  resume() { setTimeout(() => void this.look(), 5000); }

  async install() {
    if (this.busy()) return;
    if (this.state.kind === 'page') return void shell.openExternal(`${REPO}/latest`);
    if (this.state.kind !== 'ready') return;
    log('update.install', { version: this.state.version });
    await this.closeDown();
    if (this.way === 'swap') { swapMac(this.bundle, this.fresh, this.dir); app.quit(); }
    else autoUpdater.quitAndInstall(true, true);
  }
}
