import path from 'node:path';
import { session as sessions, WebContentsView, type Session, type WebContents } from 'electron';
import type { HtmlItem, WebItem } from '../shared/types';
import { JS } from './deckscript';
import { log } from './log';
import { handleDeck, urlPath, WRAP } from './protocol';
import { sleep, within } from './util';

export const preload = (n: string) => path.join(__dirname, '..', 'preload', `${n}.cjs`);
export const partitionOf = (projectId: string, itemId: string) => `persist:item-${projectId}-${itemId}`;
const STATIC = new Set(['script', 'stylesheet', 'font', 'image', 'media']);

/** Untrusted pages get no permissions, no downloads and, in tests, no contact with servers. */
export function lockDown(s: Session, opts: { onExternal?: (url: string, isStatic: boolean) => void; testing?: boolean; framed?: boolean } = {}) {
  s.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  s.setPermissionCheckHandler(() => false);
  s.setDevicePermissionHandler(() => false);
  s.removeAllListeners('will-download');
  s.on('will-download', (e) => e.preventDefault());
  // Inside the 4:3 frame a website is no longer the top page. This page is made by the app and holds nothing else,
  // so there is nobody the site's own "don't frame me" rule would have to protect it from.
  s.webRequest.onHeadersReceived(opts.framed ? (d, cb) => { if (d.resourceType !== 'subFrame') return cb({}); const h = { ...d.responseHeaders }; for (const k of Object.keys(h)) { if (/^x-frame-options$/i.test(k)) delete h[k]; else if (/^content-security-policy$/i.test(k)) h[k] = h[k].map((v) => v.replace(/frame-ancestors[^;]*;?/gi, '')); } cb({ responseHeaders: h }); } : null);
  s.webRequest.onBeforeRequest((d, cb) => {
    if (!/^(https?|wss?):/.test(d.url)) return cb({ cancel: /^file:/.test(d.url) });
    const isStatic = STATIC.has(d.resourceType) && d.method === 'GET';
    opts.onExternal?.(d.url, isStatic);
    cb({ cancel: !!opts.testing && !isStatic });
  });
}
export const deckUrl = (item: { id: string; entry: string }, query = '') => `showdeck://${item.id}/${urlPath(item.entry)}${query}`;
export const isDeckState = (s: unknown): s is { deck: 1; slide: number; data: unknown } => !!s && (s as { deck?: number }).deck === 1;

export interface PageEvents { changed(page: Page): void; crashed(page: Page): void; stuck(page: Page, on: boolean): void; audible(page: Page): void; navigated(page: Page): void }

/** One HTML deck or website, kept loaded so switching away and back loses nothing. */
export class Page {
  view: WebContentsView;
  kind: 'deck' | 'basic' | 'web' = 'basic';
  used = false;
  frozen = false;
  dead = false;
  ready = false;
  loadedAt = 0;
  private loading: Promise<void> | null = null;
  private polling = false;
  private volume = 1;
  /** Where the page is while it sits in a 4:3 frame. */
  private inner = '';
  private failed = '';
  private frameHtml = () => {
    const src = this.inner.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    return `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;overflow:hidden;background:#000;cursor:none}iframe{border:0;position:absolute;left:0;top:0;height:100%;transform-origin:0 0}</style><iframe src="${src}"></iframe><script>let A=${this.stretch};const f=document.querySelector('iframe'),fit=()=>{const w=Math.min(innerWidth,innerHeight*A),h=w/A,c=h*4/3;Object.assign(f.style,{left:(innerWidth-w)/2+'px',top:(innerHeight-h)/2+'px',width:c+'px',height:h+'px',transform:'scaleX('+w/c+')'})};fit();addEventListener('resize',fit);addEventListener('focus',()=>f.focus());f.addEventListener('load',()=>f.focus())</script>`;
  };
  constructor(readonly item: HtmlItem | WebItem, projectId: string, private dir: string | null, private ev: PageEvents, /** Shape of the source screen when everything is stretched for a squeezing 4:3 screen, otherwise 0. */ private stretch = 0) {
    const s = sessions.fromPartition(partitionOf(projectId, item.id)), framed = this.framed;
    lockDown(s, { framed: framed && item.type === 'web' });
    if (dir || framed) handleDeck(s, item.id, dir ? () => this.dir! : null, framed ? this.frameHtml : undefined);
    this.view = new WebContentsView({ webPreferences: { session: s, preload: preload('deck'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, nodeIntegrationInSubFrames: framed, allowRunningInsecureContent: framed && item.type === 'web' && item.url.startsWith('http:') } });
    this.view.setBackgroundColor('#000000');
    const wc = this.wc;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    const stay = (e: Electron.Event, url: string) => { if (item.type === 'html' ? !url.startsWith(`showdeck://${item.id}/`) : !/^https?:/.test(url)) e.preventDefault(); };
    // In a frame, the page may move about inside it but never replace the frame itself.
    if (framed) { wc.on('will-navigate', (e) => e.preventDefault()); wc.on('will-frame-navigate', (e) => { if (!e.isMainFrame) stay(e, e.url); }); wc.on('did-fail-load', (_e, code, text, _u, main) => { if (!main && code !== -3) this.failed ||= text || String(code); }); }
    else wc.on('will-navigate', (e) => stay(e, e.url));
    wc.on('will-redirect', (e) => stay(e, e.url));
    wc.on('dom-ready', () => void this.hideCursor());
    wc.on('did-finish-load', () => this.setVolume(this.volume));
    wc.on('render-process-gone', () => { if (!this.dead) { this.dead = true; this.ev.crashed(this); } });
    wc.on('unresponsive', () => this.ev.stuck(this, true));
    wc.on('responsive', () => this.ev.stuck(this, false));
    wc.on('audio-state-changed', () => this.ev.audible(this));
    // Another site means another process, so whatever was watching this page has to look again.
    wc.on('did-navigate', () => this.ev.navigated(this));
    wc.on('login', (e) => e.preventDefault());
    wc.ipc.on('deck:event', () => this.ev.changed(this));
    wc.setAudioMuted(true);
  }
  private hideCursor() {
    if (this.gone) return;
    if (!this.framed) return void this.wc.insertCSS('*{cursor:none!important}').catch(() => {});
    for (const f of this.wc.mainFrame.framesInSubtree) void f.executeJavaScript('{const s=new CSSStyleSheet();s.replaceSync("*{cursor:none!important}");document.adoptedStyleSheets=[...document.adoptedStyleSheets,s];1}').catch(() => {});
  }
  /** The frame holding the item itself. */
  private get frame() { return this.framed ? this.wc.mainFrame.frames[0] ?? null : this.wc.mainFrame; }
  get framed() { return this.stretch > 0; }
  /** The picture now goes out on a screen of another shape. The page itself stays open as it is. */
  reshape(aspect: number) {
    if (!this.framed || !aspect || this.gone || Math.abs(aspect - this.stretch) < 0.001) return;
    this.stretch = aspect; void this.wc.executeJavaScript(`A=${aspect};fit()`).catch(() => {});
  }
  get gone() { return this.dead || !this.wc || this.wc.isDestroyed(); }
  mute() { if (!this.gone) this.wc.setAudioMuted(true); }
  get audible() { return !this.gone && !this.frozen && this.wc.isCurrentlyAudible(); }
  get wc(): WebContents { return this.view.webContents; }
  run<T>(code: string, ms = 1500): Promise<T> {
    if (this.frozen || this.gone) return Promise.reject(new Error('unavailable'));
    const f = this.frame;
    return f ? within(f.executeJavaScript(code, true) as Promise<T>, ms) : Promise.reject(new Error('unavailable'));
  }

  load(state?: unknown, slide = 0): Promise<void> { return (this.loading ??= this.open(state, slide)); }
  private async open(state: unknown, slide: number) {
    const { item } = this;
    const basicHref = item.type === 'html' && state && (state as { basic?: number; href?: string }).basic ? (state as { href: string }).href : null;
    const url = item.type === 'web' ? item.url : basicHref?.startsWith('/') ? `showdeck://${item.id}${basicHref}` : deckUrl(item);
    this.inner = url; this.failed = '';
    const opening = within(this.wc.loadURL(this.framed ? `showdeck://${item.id}/${WRAP}` : url), item.type === 'web' ? 60000 : 25000);
    // A website counts as open once its text and layout are there. Waiting for every last picture and counter can take many times longer.
    await (item.type === 'web' ? Promise.race([opening, this.readable()]) : opening).catch((e) => { if (e.code !== 'ERR_ABORTED') throw e; });
    if (this.failed) throw new Error(this.failed);
    if (this.framed) this.hideCursor();
    if (item.type === 'web') { opening.catch(() => {}); this.kind = 'web'; this.ready = true; this.loadedAt = Date.now(); return; }
    if (item.report?.presenter) {
      for (let i = 0; i < 80 && !(await this.run<boolean>(JS.isReady).catch(() => false)); i++) await sleep(100);
      this.kind = (await this.run<boolean>(JS.isReady).catch(() => false)) ? 'deck' : 'basic';
    }
    if (this.kind === 'deck') {
      const restored = isDeckState(state) && (await this.run<boolean>(JS.setState(state.data), 5000).catch(() => false));
      const at = restored ? await this.run<number>(JS.current).catch(() => -1) : -1;
      const want = isDeckState(state) ? state.slide : slide;
      if (at !== want) await this.run(JS.goTo(want), 5000).catch(() => log('deck.goto.failed'));
    } else if (state) await this.run(JS.basicSet(state)).catch(() => {});
    await this.run(JS.settleSoon).catch(() => {});
  }
  /** A deck loaded ahead of time may still be on another slide. This moves it before guests see it. */
  async at(slide: number) {
    if (this.gone || this.kind !== 'deck') return;
    if (this.frozen) await this.release();
    if ((await this.run<number>(JS.current).catch(() => -1)) !== slide) { await this.run(JS.goTo(slide), 5000).catch(() => {}); await this.run(JS.settleSoon).catch(() => {}); }
  }
  private async readable(): Promise<void> {
    for (;;) {
      await sleep(150);
      if (this.gone || this.failed) return new Promise(() => {}); // the real outcome comes from loading itself
      const f = this.frame;
      if (f && /^https?:/.test(f.url) && (await this.run<boolean>('document.readyState!=="loading"&&!!document.body&&document.body.innerText.trim().length+document.images.length>0', 1000).catch(() => false))) { await sleep(900); return; }
    }
  }
  async step(op: 'next' | 'prev' | 'goTo', slide = 0): Promise<number | null> {
    this.used = true;
    if (this.kind === 'deck') return this.run<number>(op === 'goTo' ? JS.goTo(slide) : JS[op], 5000).catch(() => null);
    if (op === 'goTo') return null;
    if (await this.run<boolean>(JS.hasReveal).catch(() => false)) await this.run(JS.reveal(op)).catch(() => {});
    else this.key(op === 'next' ? 'Right' : 'Left');
    return null;
  }
  /** A website inside the 4:3 frame runs in a process of its own, which ordinary input events never reach. */
  private get apart() { return this.framed && this.item.type === 'web'; }
  private tell(cmd: string, args: object) { try { if (!this.wc.debugger.isAttached()) this.wc.debugger.attach('1.3'); void this.wc.debugger.sendCommand(cmd, args).catch(() => {}); } catch { log('page.input.failed'); } }
  mouse(type: 'mouseDown' | 'mouseUp' | 'mouseMove', x: number, y: number, right: boolean) {
    if (this.apart) this.tell('Input.dispatchMouseEvent', { type: { mouseDown: 'mousePressed', mouseUp: 'mouseReleased', mouseMove: 'mouseMoved' }[type], x, y, button: type === 'mouseMove' ? 'none' : right ? 'right' : 'left', clickCount: type === 'mouseMove' ? 0 : 1 });
    else this.wc.sendInputEvent({ type, x, y, button: right ? 'right' : 'left', clickCount: 1 });
  }
  wheel(x: number, y: number, dx: number, dy: number) {
    if (this.apart) this.tell('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: dx, deltaY: dy });
    else this.wc.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: -dx, deltaY: -dy, canScroll: true });
  }
  private echoes = 0;
  private echoAt = 0;
  /** True once for each key the app itself sent here, so it is never mistaken for a new shortcut. */
  isEcho() { if (this.echoes <= 0 || Date.now() - this.echoAt > 1000) { this.echoes = 0; return false; } this.echoes--; return true; }
  key(keyCode: string, modifiers: Electron.InputEvent['modifiers'] = []) {
    if (Date.now() - this.echoAt > 1000) this.echoes = 0;
    this.echoes++; this.echoAt = Date.now();
    if (this.apart) {
      const code = { Left: 37, Up: 38, Right: 39, Down: 40, Enter: 13, Backspace: 8, Tab: 9, Delete: 46, Space: 32, Home: 36, End: 35, PageUp: 33, PageDown: 34 }[keyCode] ?? keyCode.toUpperCase().charCodeAt(0), text = keyCode === 'Space' ? ' ' : keyCode === 'Enter' ? '\r' : keyCode.length === 1 ? keyCode : undefined;
      const key = { Left: 'ArrowLeft', Up: 'ArrowUp', Right: 'ArrowRight', Down: 'ArrowDown', Space: ' ' }[keyCode] ?? keyCode, mods = (modifiers ?? []).reduce((n, m) => n | ({ alt: 1, control: 2, meta: 4, shift: 8 } as Record<string, number>)[m], 0), plain = !(mods & 7);
      const at = { key, windowsVirtualKeyCode: code, modifiers: mods };
      this.tell('Input.dispatchKeyEvent', { type: plain && text ? 'keyDown' : 'rawKeyDown', ...(plain && text ? { text } : {}), ...at }); this.tell('Input.dispatchKeyEvent', { type: 'keyUp', ...at });
      return;
    }
    this.wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    if (keyCode.length === 1 || keyCode === 'Enter' || keyCode === 'Space') this.wc.sendInputEvent({ type: 'char', keyCode: keyCode === 'Space' ? ' ' : keyCode === 'Enter' ? '\r' : keyCode, modifiers });
    this.wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  }
  /** Small JSON record of where the page is. Returns undefined when the page is busy. */
  async read(): Promise<{ state: unknown; slide: number | null } | undefined> {
    if (this.polling || this.frozen || this.dead || this.kind === 'web') return undefined;
    this.polling = true;
    try {
      if (this.kind === 'deck') {
        const [data, slide] = [await this.run<string>(JS.getState, 900), await this.run<number>(JS.current, 900)];
        if (typeof data !== 'string' || data.length > 2e6 || !Number.isInteger(slide)) return undefined;
        return { state: { deck: 1, slide, data: JSON.parse(data) }, slide };
      }
      const raw = await this.run<string>(JS.basicGet, 900);
      return raw.length > 2e6 ? undefined : { state: JSON.parse(raw), slide: null };
    } catch { return undefined; } finally { this.polling = false; }
  }
  setVolume(v: number) {
    this.volume = v;
    if (this.gone) return;
    this.wc.setAudioMuted(v <= 0.001);
    if (!this.frozen) void this.run(JS.volume(v)).catch(() => {});
  }
  /**
   * Stops media, timers and games, so nothing moves on while guests can't see it. A deck with its own pause()
   * is left loaded and painted, so it comes back at once. Any other page is frozen by the browser.
   */
  /** `aside`: another item is on screen. Websites then keep running, silently, so what they show stays current. */
  async hold(aside = false) {
    if (this.frozen || this.gone) return;
    this.mute();
    const own = await this.run<boolean>(JS.pause, 400).catch(() => false);
    if (this.gone || own || (aside && this.item.type === 'web')) return;
    try {
      if (!this.wc.debugger.isAttached()) this.wc.debugger.attach('1.3');
      await within(this.wc.debugger.sendCommand('Page.setWebLifecycleState', { state: 'frozen' }), 1000);
      this.frozen = true;
    } catch { log('page.freeze.failed'); }
  }
  async release() {
    if (this.gone) return;
    if (this.frozen) { await within(this.wc.debugger.sendCommand('Page.setWebLifecycleState', { state: 'active' }), 1000).catch(() => {}); this.frozen = false; }
    await this.run(JS.resume, 800).catch(() => {});
    this.setVolume(this.volume);
  }
  destroy() { this.dead = true; if (this.wc && !this.wc.isDestroyed()) this.wc.close({ waitForBeforeUnload: false }); }
}
