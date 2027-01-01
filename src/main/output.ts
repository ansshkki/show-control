import { BaseWindow, WebContentsView, screen, type Display, type WebContents } from 'electron';
import type { DisplayInfo, OutputStatus, Settings, Shape, Transition } from '../shared/types';
import { log } from './log';
import { Page, preload } from './pages';
import { sleep, within } from './util';

export type Target =
  | { type: 'local'; key: string; group: string; media: 'video' | 'image'; url: string; fit: string; db: number; loop: boolean }
  | { type: 'page'; key: string; group: string; page: Page; state?: unknown; slide: number }
  | { type: 'view'; key: string; group: string; view: WebContentsView };
export interface OutputEvents {
  time(key: string, pos: number, duration: number): void;
  ended(key: string): void;
  failed(key: string): void;
  playerCrashed(): void;
  status(): void;
  /** Another page came to the front, so the laptop's live picture must follow it. */
  front(): void;
  /** The picture goes out on a screen of another shape. */
  reshaped(): void;
}
type DarkReason = 'idle' | 'ended' | 'crash';

const own = () => new WebContentsView({ webPreferences: { preload: preload('bridge'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
const gone = (w: WebContents | undefined) => !w || w.isDestroyed();

/** The audience's screen: a local player, HTML pages and, always on top, an independent cover. */
export class Output {
  win: BaseWindow | null = null;
  player!: WebContentsView;
  cover!: WebContentsView;
  mode: 'screen' | 'window' = 'screen';
  status: OutputStatus = 'off';
  current: Target | null = null;
  private front: WebContentsView | null = null;
  private dark = new Set<DarkReason>(['idle']);
  private waits = new Map<number, () => void>();
  private ready = new Map<string, { ok: boolean; duration: number }>();
  private readyWaits = new Map<string, ((r: { ok: boolean; duration: number }) => void)[]>();
  private seq = 0;
  private turn = 0;
  private closing = false;
  private stillUp = false;
  private coverBusy = 0;
  shape: Shape = 'normal';
  private panicMode: string = 'none';
  private logo: { url: string | null; fit: string; video: boolean } = { url: null, fit: 'cover', video: false };
  private wanted: Settings['display'];
  private opening: Promise<void> | null = null;
  gain = 1;

  constructor(private ev: OutputEvents) {
    screen.on('display-removed', () => this.place());
    screen.on('display-added', () => this.place());
    screen.on('display-metrics-changed', () => this.place());
  }

  static displays(current?: number): DisplayInfo[] {
    const main = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((d, i) => ({ id: d.id, label: d.label || `Screen ${i + 1}`, width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor), primary: d.id === main, current: d.id === current }));
  }
  /** Finds the remembered screen again, even when the system gave it a new number after replugging. */
  target(operator: Electron.Rectangle | null): Display | null {
    const mine = operator ? screen.getDisplayMatching(operator).id : -1;
    const others = screen.getAllDisplays().filter((d) => d.id !== mine);
    const w = this.wanted;
    if (w) {
      const px = (d: Display) => Math.round(d.size.width * d.scaleFactor) === w.width && Math.round(d.size.height * d.scaleFactor) === w.height;
      return others.find((d) => d.id === w.id) ?? others.find((d) => d.label === w.label && px(d)) ?? (others.length === 1 ? others[0] : null);
    }
    return others.length === 1 ? others[0] : others.find((d) => !d.internal) ?? null;
  }
  /** Lets the controller hear shortcuts typed while the big screen has focus. */
  onView: (w: WebContents) => void = () => {};
  operatorBounds: () => Electron.Rectangle | null = () => null;
  /** Shape of the screen the picture goes out on: the big one, or the one a rehearsal window is on. */
  get source() {
    const d = this.mode === 'screen' && this.win ? this.target(this.operatorBounds()) : screen.getDisplayMatching(this.win?.getBounds() ?? screen.getPrimaryDisplay().bounds);
    return d ? d.size.width / d.size.height : 16 / 9;
  }
  get stretch() { return this.shape === 'squeezed' ? this.source : 0; }
  setShape(shape: Shape) {
    this.shape = shape;
    const m = { op: 'shape', squeezed: shape === 'squeezed', aspect: this.source };
    this.send(m); void this.coverDo(m);
    this.sentAspect = m.aspect;
    // A rehearsal window is stretched too: it may well sit on the very screen that the big one copies.
    if (this.win && this.mode === 'window') this.snap();
  }
  private sentAspect = 0;
  /** After the picture moved to another screen. */
  private reshape() {
    if (!this.stretch || Math.abs(this.source - this.sentAspect) < 0.001) return;
    this.setShape(this.shape); this.ev.reshaped();
  }
  /** Keeps the rehearsal window in the shape of its screen. The system's own way of doing so counts the title bar in. */
  private snap() {
    if (!this.win || this.mode !== 'window' || this.win.isMaximized()) return;
    const [w, h] = this.win.getContentSize(), b = this.win.getBounds(), to = Math.round(w / (this.stretch || 16 / 9));
    // Only the difference is applied: setContentSize adds the frame a second time on Windows.
    if (Math.abs(to - h) > 1) this.win.setBounds({ ...b, height: b.height + to - h });
    this.layout();
  }
  setDisplay(d: Settings['display']) { this.wanted = d; this.place(); }
  get visible() { return this.status === 'connected' || this.status === 'window'; }

  open(mode: 'screen' | 'window'): Promise<void> {
    if (this.win && this.mode !== mode) this.close();
    this.mode = mode;
    return (this.opening ??= this.create());
  }
  private async create() {
    this.closing = false;
    const windowed = this.mode === 'window';
    this.win = new BaseWindow({ show: false, frame: windowed, title: 'Rehearsal', width: 960, height: 540, useContentSize: true, minWidth: 320, minHeight: 180, backgroundColor: '#000000', focusable: windowed, skipTaskbar: !windowed, resizable: windowed, movable: windowed, minimizable: windowed, maximizable: windowed, fullscreenable: false, hasShadow: windowed, autoHideMenuBar: true, roundedCorners: windowed });
    this.win.on('close', (e) => { if (!this.closing) e.preventDefault(); });
    let settle: NodeJS.Timeout;
    this.win.on('resize', () => { this.layout(); clearTimeout(settle); settle = setTimeout(() => { if (this.stretch) this.snap(); if (this.win && this.current) this.ev.front(); }, 400); });
    let moved: NodeJS.Timeout;
    this.win.on('move', () => { clearTimeout(moved); moved = setTimeout(() => { if (this.win) this.reshape(); }, 250); });
    this.player = own(); this.cover = own();
    this.onView(this.player.webContents); this.onView(this.cover.webContents);
    this.player.setBackgroundColor('#000000');
    this.cover.setBackgroundColor('#00000000');
    this.win.contentView.addChildView(this.player);
    this.win.contentView.addChildView(this.cover);
    this.front = this.player;
    this.wire();
    this.layout();
    await Promise.all([this.boot(this.player, 'player'), this.boot(this.cover, 'cover')]);
    this.setShape(this.shape); this.applyDark(0); this.setLogo(this.logo); this.panic(this.panicMode as 'none');
    this.place();
  }
  private boot(v: WebContentsView, name: string) { v.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); return v.webContents.loadURL(`app://ui/${name}.html`); }

  private wire() {
    const p = this.player.webContents, c = this.cover.webContents;
    p.ipc.on('player:event', (_e, m: { op: string; key: string; ok?: boolean; pos: number; duration: number }) => {
      if (m.op === 'ready' || m.op === 'shown') {
        const id = m.op === 'ready' ? m.key : `shown:${m.key}`, r = { ok: !!m.ok, duration: m.duration || 0 };
        if (m.op === 'ready') this.ready.set(m.key, r);
        this.readyWaits.get(id)?.forEach((f) => f(r)); this.readyWaits.delete(id);
      } else if (m.op === 'time') this.ev.time(m.key, m.pos, m.duration);
      else if (m.op === 'ended') this.ev.ended(m.key);
      else if (m.op === 'error') this.ev.failed(m.key);
    });
    c.ipc.on('cover:done', (_e, id: number) => { this.waits.get(id)?.(); this.waits.delete(id); });
    p.on('render-process-gone', async (_e, d) => {
      if (this.closing) return;
      log('player.gone', { reason: d.reason });
      this.setDark('crash', true, 0);
      this.ready.clear(); this.readyWaits.clear();
      if (this.current?.type === 'local') this.current = null;
      await this.boot(this.player, 'player').catch(() => {});
      this.send({ op: 'shape', squeezed: this.shape === 'squeezed', aspect: this.source });
      this.ev.playerCrashed();
    });
    c.on('render-process-gone', async () => {
      if (this.closing) return;
      log('cover.gone');
      // The bare window behind the pages is black, so hiding them is a cover in itself.
      this.front?.setVisible(false);
      await this.boot(this.cover, 'cover').catch(() => {});
      this.setShape(this.shape); this.applyDark(0); this.setLogo(this.logo); await this.panic(this.panicMode as 'none');
      this.front?.setVisible(true);
    });
  }
  private layout() {
    if (!this.win || this.win.isDestroyed()) return;
    const [width, height] = this.win.getContentSize();
    for (const v of this.win.contentView.children) v.setBounds({ x: 0, y: 0, width, height });
  }
  /** Puts the window on the big screen, or hides it at once when that screen is gone. Never on the laptop. */
  place() {
    const w = this.win;
    if (!w || w.isDestroyed()) return;
    const before = this.status;
    if (this.mode === 'window') { if (process.env.SC_QUIET) w.setPosition(-4000, 900); if (!w.isVisible()) w.showInactive(); this.status = 'window'; }
    else {
      const d = this.target(this.operatorBounds());
      if (!d) { w.hide(); this.status = 'disconnected'; }
      else {
        w.setBounds(d.bounds); w.setAlwaysOnTop(true, 'screen-saver');
        if (!w.isVisible()) w.showInactive();
        w.setBounds(d.bounds); // the second call corrects sizes when the two screens use different scaling
        this.status = 'connected';
      }
    }
    this.layout(); this.reshape();
    if (before !== this.status) { log('output.status', { status: this.status }); this.ev.status(); }
  }

  private coverDo(m: object, ms = 1500) {
    if (!this.win || gone(this.cover.webContents)) return Promise.resolve(false);
    const op = (m as { op: string }).op, id = ++this.seq;
    if (op === 'still') this.stillUp = true;
    if (op !== 'logo' && op !== 'shape') { this.coverBusy++; this.cover.setVisible(true); }
    const done = new Promise<boolean>((r) => this.waits.set(id, () => r(true)));
    this.cover.webContents.send('cover', { ...m, id });
    return within(done, ms).catch(() => { this.waits.delete(id); return false; }).finally(() => {
      if (op === 'clear') this.stillUp = false;
      if (op !== 'logo' && op !== 'shape') { this.coverBusy = Math.max(0, this.coverBusy - 1); this.restCover(); }
    });
  }
  /** With nothing to hide, the cover leaves the screen completely, so the show is not drawn through it. */
  private restCover() {
    if (this.win && !this.coverBusy && !this.stillUp && !this.dark.size && this.panicMode === 'none' && !gone(this.cover.webContents)) this.cover.setVisible(false);
  }
  private applyDark(ms: number) { return this.coverDo({ op: this.dark.size ? 'dark' : 'light', ms }, ms + 1500); }
  setDark(why: DarkReason, on: boolean, ms: number) {
    const was = this.dark.size > 0;
    if (on) this.dark.add(why); else this.dark.delete(why);
    return was === this.dark.size > 0 ? Promise.resolve(true) : this.applyDark(ms);
  }
  setLogo(logo: { url: string | null; fit: string; video: boolean }) { this.logo = logo; void this.coverDo({ op: 'logo', ...logo }); }

  /** Hides everything. If the cover itself does not answer in time, the pages are hidden instead. */
  async panic(mode: 'none' | 'black' | 'logo' | 'test') {
    this.panicMode = mode;
    if (!this.win) return;
    if (mode !== 'none') {
      if (!gone(this.player.webContents)) this.player.webContents.send('player', { op: 'gain', item: 0 });
      if (this.current?.type === 'page') this.current.page.mute();
      if (this.current?.type === 'view') this.current.view.webContents.setAudioMuted(true);
    }
    const ok = await this.coverDo({ op: 'panic', mode }, 80);
    if (this.panicMode !== mode) return;
    if (!ok && mode !== 'none') this.front?.setVisible(false);
    if (mode === 'none') { this.front?.setVisible(true); if (this.current?.type === 'view') this.current.view.webContents.setAudioMuted(this.gain <= 0.001); }
  }

  send(m: object) { if (this.win && !gone(this.player.webContents)) this.player.webContents.send('player', m); }
  setGain(v: number, slow = false) {
    this.gain = v;
    this.send({ op: 'gain', item: v, slow });
    if (this.current?.type === 'page' && !this.current.page.frozen) this.current.page.setVolume(v);
    if (this.current?.type === 'view' && !gone(this.current.view.webContents)) this.current.view.webContents.setAudioMuted(v <= 0.001);
  }
  private wait(id: string, ms: number) {
    return within(new Promise<{ ok: boolean; duration: number }>((r) => { this.readyWaits.set(id, [...(this.readyWaits.get(id) ?? []), r]); }), ms).catch(() => ({ ok: false, duration: 0 }));
  }
  /** Loads ahead of time, behind what is showing. */
  async prepare(t: Target, pos = 0): Promise<boolean> {
    if (t.type === 'local') {
      const done = this.ready.get(t.key);
      this.send({ op: 'prepare', key: t.key, kind: t.media, url: t.url, fit: t.fit, db: t.db, pos });
      return (done ?? (await this.wait(t.key, 20000))).ok;
    }
    if (t.type === 'page') {
      this.attach(t.page.view);
      try { await t.page.load(t.state, t.slide); return true; } catch { return false; }
    }
    this.attach(t.view);
    return true;
  }
  /** New views go to the very back, so they can paint without being seen. */
  attach(v: WebContentsView) {
    if (!this.win || this.win.contentView.children.includes(v)) return;
    this.win.contentView.addChildView(v, 0);
    this.layout();
  }
  private raise(v: WebContentsView) {
    if (!this.win) return;
    const kids = this.win.contentView.children;
    v.setVisible(true);
    this.win.contentView.addChildView(v, kids.length - 1);
    this.win.contentView.addChildView(this.cover);
    this.front = v;
    this.ev.front();
  }
  /** The slide on screen got another number, but it is the same picture. */
  rename(from: string, to: string) { this.send({ op: 'rename', key: from, to }); const r = this.ready.get(from); if (r) { this.ready.delete(from); this.ready.set(to, r); } }
  forget(keys: string[]) { this.send({ op: 'keep', keys }); for (const k of [...this.ready.keys()]) if (!keys.includes(k) && k !== this.current?.key) this.ready.delete(k); }

  async still(): Promise<string | null> {
    const v = this.front;
    if (!v || !this.win || !this.visible || this.dark.size || this.panicMode !== 'none') return null;
    const img = await within(v.webContents.capturePage(), 700).catch(() => null);
    return img && !img.isEmpty() ? `data:image/jpeg;base64,${img.toJPEG(92).toString('base64')}` : null;
  }
  /** Small live picture for the laptop, taken from what is really on the big screen. */
  async mirror(width: number): Promise<Buffer | null> {
    const v = this.front;
    if (!v || !this.win || gone(v.webContents)) return null;
    const img = await within(v.webContents.capturePage(), 1000).catch(() => null);
    if (!img || img.isEmpty()) return null;
    return img.resize({ width, quality: 'good' }).toJPEG(78);
  }

  /** Changes what guests see, but only once the new content is ready. The old picture stays until then. */
  async show(t: Target, o: { transition: Transition; pos: number; playing: boolean }): Promise<'ok' | 'stale' | 'failed'> {
    const turn = ++this.turn;
    const stale = () => turn !== this.turn || !this.win;
    if (!(await this.prepare(t, o.pos))) return stale() ? 'stale' : 'failed';
    if (stale()) return 'stale';
    const from = this.current;
    const slideChange = from?.group === t.group;
    const how: Transition = slideChange || !from || this.dark.size ? 'cut' : o.transition;
    if (how === 'fade') {
      const image = await this.still();
      if (stale()) return 'stale';
      if (image) { await this.coverDo({ op: 'still', image }); this.quiet(); await sleep(180); }
    } else if (how === 'black') { this.quiet(); await this.coverDo({ op: 'dark', ms: 350 }, 2000); }
    const abandon = async () => { await this.coverDo({ op: 'clear', ms: 0 }); await this.applyDark(0); return 'stale' as const; };
    if (stale()) return abandon();

    if (t.type === 'local') {
      const shown = this.wait(`shown:${t.key}`, 6000);
      this.send({ op: 'show', key: t.key, playing: o.playing, loop: t.loop, pos: t.media === 'video' ? o.pos : undefined });
      if (!(await shown).ok) { await abandon(); return 'failed'; }
      this.current = t;
      if (this.front !== this.player) this.raise(this.player);
    } else {
      const view = t.type === 'page' ? t.page.view : t.view;
      view.setVisible(true);
      if (t.type === 'page') { t.page.used = true; if (o.playing) await t.page.release(); await t.page.at(t.slide); }
      await sleep(60); // one or two frames, so the page has painted before it comes forward
      this.current = t;
      this.raise(view);
      this.send({ op: 'none' });
    }
    if (from && from.group !== t.group) this.rest(from);
    this.setGain(this.panicMode === 'none' ? this.gain : 0);
    this.dark.delete('idle'); this.dark.delete('crash'); this.dark.delete('ended');
    if (how === 'fade') void this.coverDo({ op: 'clear', ms: 500 }, 2500);
    if (how === 'black' || how === 'cut') void this.applyDark(how === 'black' ? 350 : from ? 0 : 400);
    return 'ok';
  }
  get frame() { const w = this.front?.webContents; return w && !gone(w) ? w.mainFrame : null; }
  /** Real pixels of the big picture. A stream must never ask for more, or the browser redraws the page at another scale. */
  get pixels() { const w = this.win; if (!w) return { width: 1280, height: 720 }; const [a, b] = w.getContentSize(), k = screen.getDisplayMatching(w.getBounds()).scaleFactor; return { width: Math.floor(a * k), height: Math.floor(b * k) }; }
  /** Makes the front page draw once more, for a stream that is still waiting for its first picture. */
  async nudge() {
    const w = this.front?.webContents; if (!w || gone(w)) return;
    // Only a real change makes the browser send a picture. This one is far too faint to see, and is taken away again.
    const key = await w.insertCSS(':root{outline:1px solid rgba(128,128,128,.006)!important;outline-offset:-1px!important}').catch(() => null);
    if (!key) return;
    await sleep(90);
    if (!gone(w)) await w.removeInsertedCSS(key).catch(() => {});
  }
  private quiet() { this.send({ op: 'gain', item: 0, slow: true }); if (this.current?.type === 'page') this.current.page.mute(); }
  private rest(t: Target) {
    if (t.type === 'page' && !t.page.dead) { t.page.view.setVisible(false); void t.page.hold(true); }
    if (t.type === 'view' && !gone(t.view.webContents)) { t.view.webContents.setAudioMuted(true); t.view.setVisible(false); }
  }
  detach(v: WebContentsView) { if (this.win && !this.win.isDestroyed()) this.win.contentView.removeChildView(v); if (this.front === v) this.front = this.player; if (this.current && 'view' in this.current && this.current.view === v) this.current = null; }
  close() {
    this.closing = true; this.turn++;
    const w = this.win;
    this.win = null; this.opening = null; this.current = null; this.front = null; this.status = 'off'; this.panicMode = 'none';
    this.ready.clear(); this.readyWaits.clear(); this.waits.clear(); this.dark = new Set(['idle']); this.stillUp = false; this.coverBusy = 0;
    if (w && !w.isDestroyed()) { for (const v of [this.player, this.cover]) if (!gone(v.webContents)) v.webContents.close(); w.destroy(); }
    this.ev.status();
  }
}
