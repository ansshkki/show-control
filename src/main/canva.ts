import { BaseWindow, session as sessions, shell, WebContentsView, type WebContents } from 'electron';
import { log } from './log';

/**
 * Canva's own windows. Nothing here reads Canva's pages or depends on how they are built: the app only
 * decides which of the windows Canva opens is shown to guests.
 */
export class Canva {
  private win: BaseWindow | null = null;
  private views: WebContentsView[] = [];
  /** The window guests would see. Canva opens it when you start presenting. */
  audience: WebContentsView | null = null;
  constructor(private changed: () => void, private released: (v: WebContentsView) => void, private onView: (w: WebContents) => void) {}
  get open() { return !!this.win; }
  get count() { return this.views.length; }

  start(url: string) {
    if (this.win) { this.win.show(); return; }
    const s = sessions.fromPartition('persist:canva');
    s.setPermissionRequestHandler((_w, p, cb) => cb(p === 'fullscreen' || p === 'clipboard-sanitized-write'));
    s.on('will-download', (e) => e.preventDefault());
    this.win = new BaseWindow({ width: 1180, height: 760, title: 'Canva', backgroundColor: '#ffffff', autoHideMenuBar: true });
    this.win.on('resize', () => this.layout());
    this.win.on('close', () => { this.win = null; for (const v of this.views) { this.released(v); if (!v.webContents.isDestroyed()) v.webContents.close(); } this.views = []; this.audience = null; this.changed(); });
    const v = new WebContentsView({ webPreferences: { session: s, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    this.adopt(v, false);
    void v.webContents.loadURL(url).catch(() => log('canva.load.failed'));
    this.changed();
  }
  private adopt(v: WebContentsView, popup: boolean) {
    const wc = v.webContents;
    this.views.push(v); this.onView(wc);
    wc.setWindowOpenHandler(({ url }) => {
      if (url && url !== 'about:blank' && !/^https:/.test(url)) { if (/^mailto:/.test(url)) void shell.openExternal(url); return { action: 'deny' }; }
      return { action: 'allow', createWindow: (options) => { const child = new WebContentsView(options as Electron.WebContentsViewConstructorOptions); this.adopt(child, true); return child.webContents; } };
    });
    wc.on('destroyed', () => { this.views = this.views.filter((x) => x !== v); this.released(v); if (this.audience === v) this.audience = null; this.layout(); this.changed(); });
    // A sign-in pop-up also arrives here, so a new window only becomes the audience view once it shows a Canva page.
    if (popup) wc.on('did-navigate', (_e, url) => { if (!this.audience && /^https:\/\/([\w-]+\.)?canva\.com\//.test(url)) { this.audience = v; this.changed(); } });
    this.win?.contentView.addChildView(v);
    this.layout(); this.changed();
  }
  /** Swaps which window guests see. With only one window, that one can be sent on its own. */
  swap() {
    const i = this.audience ? this.views.indexOf(this.audience) : -1;
    const old = this.audience;
    this.audience = this.views[(i + 1) % Math.max(1, this.views.length)] ?? null;
    if (old && old !== this.audience) { this.released(old); if (this.win) this.win.contentView.addChildView(old); }
    this.layout(); this.changed();
    return this.audience;
  }
  private layout() {
    if (!this.win) return;
    const [width, height] = this.win.getContentSize();
    for (const v of this.win.contentView.children) v.setBounds({ x: 0, y: 0, width, height });
  }
  /** Brings a window back to the laptop after it was on the big screen. */
  home(v: WebContentsView) { if (this.win && this.views.includes(v)) { v.setVisible(true); this.win.contentView.addChildView(v, 0); this.layout(); } }
  bounds() { return this.win?.getBounds() ?? null; }
  close() { this.win?.close(); }
}
