import { createWriteStream, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, clipboard, dialog, net, powerMonitor, powerSaveBlocker, screen, session as sessions, shell, type WebContents } from 'electron';
import yazl from 'yazl';
import { bigOf, blocks, contentOf, slideCount, tagOf, type Content } from '../shared/content';
import { en } from '../shared/en';
import { itemAfter, liveContent, liveItem, mix, newEngine, newShow, reduce, type Action, type Effect } from '../shared/engine';
import { BROWSE, DEFAULT_KEYS, readKey, toAction, type Command } from '../shared/keys';
import type { Asset, CheckReport, Engine, HtmlItem, Item, LogoFit, MusicMode, Offline, Shape, Place, Project, ProjectSummary, Settings, ShowState, Slide, Snapshot, Tag, WebItem } from '../shared/types';
import { Canva } from './canva';
import { checkShow, fingerprint } from './check';
import { difference, fixPrompt, testDeck, type Shot } from './decktest';
import { EditView } from './edit';
import { exists, newId, safeJoin } from './files';
import { Ingest, IngestError, kindOf } from './ingest';
import { Jobs } from './jobs';
import { log, logDir } from './log';
import { Output, type Target } from './output';
import { exportPack, importPack, PackError } from './pack';
import { Page, partitionOf, preload } from './pages';
import { isShow, isProject, Projects } from './projects';
import { mediaUrl } from './protocol';
import { VersionedStore } from './store';
import { Updater } from './update';
import { sleep, within } from './util';
import { Tools } from './tools';

interface Prefs { zoom?: number; shape?: Shape; theme: 'light' | 'dark' | 'auto'; shortcuts: Record<string, string>; checks: Record<string, { fp: string; ok: boolean }> }
const isPrefs = (v: unknown): v is Prefs => !!v && typeof (v as Prefs).theme === 'string' && !!(v as Prefs).shortcuts;
const MAX_PAGES = 4;
/** Websites kept open and ready. Each one uses memory, so very long shows open the rest when they come near. */
const MAX_SITES = 8;
const ZOOMS = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5];
/** The smallest layout that still works, in CSS pixels. Zooming in stops there instead of cutting things off. */
const MIN_W = 900, MIN_H = 520;

/** Every value in a page's state by its path. Things that run by themselves, such as clocks, are left out by name. */
function flat(v: unknown, at = '', out = new Map<string, unknown>()) {
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (!/time|secs|second|elapsed|clock|savedAt/i.test(k)) flat(x, `${at}.${k}`, out); }
  else out.set(at, v);
  return out;
}
const changes = (a: Map<string, unknown>, b: Map<string, unknown>) => new Set([...a.keys(), ...b.keys()].filter((k) => a.get(k) !== b.get(k)));

interface MenuItem { id: string; label: string; enabled: boolean; checked?: boolean; key?: string; sub?: MenuItem[] }

export class ShowApp {
  op!: BrowserWindow;
  private projects: Projects;
  private prefs: Prefs = { theme: 'auto', shortcuts: { ...DEFAULT_KEYS }, checks: {} };
  private prefStore: VersionedStore<Prefs>;
  private list: ProjectSummary[] = [];
  private screen: Snapshot['screen'] = 'home';
  project: Project | null = null;
  engine: Engine | null = null;
  private undoStack: Project[] = [];
  private redoStack: Project[] = [];
  private lastEdit = { key: '', at: 0 };
  private ingest: Ingest | null = null;
  private tools = new Tools();
  updates = new Updater(() => this.running, () => this.push(), async () => { await this.shutdown(); this.closedDown = true; });
  /** Everything is saved and closed, so quitting needs no more steps. */
  closedDown = false;
  jobs: Jobs;
  output: Output;
  private canva: Canva;
  private audio!: BrowserWindow;
  private pages = new Map<string, Page>();
  private check: CheckReport | null = null;
  private checking = false;
  private toast: Snapshot['toast'] = null;
  private online = true;
  private stuck = false;
  /** The big screen is in use, whichever screen the operator is on. */
  get running() { return !!this.engine?.show.active && this.screen !== 'recover' && this.screen !== 'home'; }
  private typing = false;
  /** The large view of all slides is open on the laptop. */
  private browsing = false;
  private crashes = new Map<string, number[]>();
  private shown = '';
  private failedKey = '';
  private pumping = false;
  private outError: string | null = null;
  private duration = 0;
  private musicDuration = 0;
  private musicKey = '';
  private lastMix = '';
  private pageHeld = false;
  private ducked = false;
  private dwell = 0;
  private lastNext = 0;
  private crossedAt = 0;
  private blocker = -1;
  private pending = false;
  private quitting = false;
  private savedAt = 0;
  private streaming = false;
  private editView: EditView;
  private presses = 0;
  /** Only filled during automatic tests, which answer the menu themselves. */
  lastMenu: unknown = null;
  answer: ((m: MenuItem[]) => string | null) | null = null;

  constructor(private root: string, private dist: string) {
    this.projects = new Projects(root);
    this.prefStore = new VersionedStore(path.join(root, 'prefs'), 3);
    this.jobs = new Jobs(() => this.push(), (label) => this.say(en.err.generic(label), 'error'));
    this.output = new Output({
      time: (key, pos, duration) => { if (key !== this.shown || !this.engine) return; this.duration = duration; this.quiet({ t: 'tick', pos }); this.pushTick(); },
      ended: (key) => { if (key === this.shown) this.act({ t: 'ended' }); },
      failed: (key) => { if (key === this.shown) { this.outError = en.err.itemFailed(liveItem(this.engine!, this.project!)?.title ?? ''); this.push(); } },
      playerCrashed: () => this.recover(),
      status: () => { this.applyMix(); this.push(); },
      front: () => { this.streaming = false; if (this.op && !this.op.isDestroyed()) this.op.webContents.send('front', null); },
      reshaped: () => { for (const p of this.pages.values()) p.reshape(this.output.stretch); }
    });
    this.editView = new EditView(() => this.op, () => this.projects.dir(this.project!.id), (d) => this.op.webContents.send('edit:step', d), (n) => this.op.webContents.send('edit:slide', n), (at) => this.op.webContents.send('edit:menu', at));
    this.canva = new Canva(() => { this.shown = this.liveKind() === 'canva' ? '' : this.shown; this.failedKey = ''; void this.pump(); this.push(); }, (v) => this.output.detach(v), (w) => this.listen(w));
  }

  // ---------- start-up and windows ----------
  async init() {
    this.prefs = { ...this.prefs, ...(await this.prefStore.load(isPrefs))?.value };
    this.prefs.shortcuts = { ...DEFAULT_KEYS, ...this.prefs.shortcuts };
    // Version 1.0 used Space for the next item. It now steps through slides, as in other presentation apps.
    if (this.prefs.shortcuts.nextItem === 'Space') this.prefs.shortcuts.nextItem = Object.values(this.prefs.shortcuts).includes('KeyN') ? 'KeyJ' : 'KeyN';
    this.output.shape = this.prefs.shape ?? 'normal';
    await this.sweep();
    this.createAudio();
    await this.refreshList();
    const crashed = this.list.find((p) => p.crashed);
    this.createOperator();
    this.output.onView = (w) => this.listen(w);
    this.output.operatorBounds = () => (this.op.isDestroyed() ? null : this.op.getBounds());
    if (crashed) {
      await this.open(crashed.id);
      this.screen = 'recover';
      log('app.recovering');
      void this.output.open(this.engine?.show.outputMode ?? 'screen'); // black, silent and paused
    }
    this.push();
    setInterval(() => this.tick(), 250);
    setInterval(() => this.second(), 1000);
    setInterval(() => void this.watchNet(), 3000);
    void this.updates.init();
    this.mirrorLoop();
    powerMonitor.on('resume', () => this.output.place());
  }
  /** Removes leftovers from an import that was cut off. */
  private async sweep() {
    const dir = path.join(this.root, 'projects');
    for (const n of await fs.readdir(dir).catch(() => [] as string[])) if (n.startsWith('.import-')) await fs.rm(path.join(dir, n), { recursive: true, force: true });
  }
  private createOperator() {
    const area = screen.getPrimaryDisplay().workArea;
    const w = (this.op = new BrowserWindow({ x: area.x, y: area.y, width: Math.min(1440, area.width), height: Math.min(840, area.height), minWidth: 760, minHeight: 460, show: false, title: en.app, backgroundColor: '#0E1013', autoHideMenuBar: true, webPreferences: { preload: preload('bridge'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false } }));
    if (!process.env.SC_TEST) w.maximize();
    const fit = () => this.fit();
    w.on('resize', fit);
    w.webContents.on('did-finish-load', () => { fit(); this.push(); });
    // Automatic tests can run out of sight, without taking the keyboard from whoever is using the computer.
    w.once('ready-to-show', () => { fit(); if (process.env.SC_QUIET) { w.setPosition(-4000, 0); w.showInactive(); } else w.show(); });
    w.on('close', (e) => { if (!this.allowQuit()) e.preventDefault(); });
    w.on('closed', () => app.quit());
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('zoom-changed', (_e, dir) => this.zoom(dir === 'in' ? 1 : -1));
    // The live picture is a stream of the page guests see. It needs no screen-recording permission.
    w.webContents.session.setDisplayMediaRequestHandler((_r, cb) => { const f = this.output.frame; try { cb(f ? { video: f } : {}); } catch { /* nothing on screen yet: the laptop asks again when something is */ } });
    w.webContents.ipc.on('op:nudge', () => void this.output.nudge());
    w.webContents.ipc.on('op:streaming', (_e, on: boolean) => { this.streaming = !!on; });
    // Text boxes and selected text get the usual menu.
    w.webContents.on('context-menu', (_e, m) => {
      if (!m.isEditable && !m.selectionText.trim()) return;
      const c = m.editFlags, t: Electron.MenuItemConstructorOptions[] = m.isEditable ? [{ role: 'undo', enabled: c.canUndo }, { role: 'redo', enabled: c.canRedo }, { type: 'separator' }, { role: 'cut', enabled: c.canCut }, { role: 'copy', enabled: c.canCopy }, { role: 'paste', enabled: c.canPaste }, { type: 'separator' }, { role: 'selectAll' }] : [{ role: 'copy' }];
      if (process.env.SC_TEST) { this.lastMenu = t; return; }
      const names: Record<string, [string, string]> = { undo: ['Undo', 'Z'], redo: ['Redo', 'Y'], cut: ['Cut', 'X'], copy: ['Copy', 'C'], paste: ['Paste', 'V'], selectAll: ['Select all', 'A'] }, mod = process.platform === 'darwin' ? '⌘' : 'Ctrl';
      w.webContents.send('menu:text', t.map((x) => (x.role ? { what: x.role, label: names[x.role][0], key: `${mod}+${names[x.role][1]}`, on: x.enabled !== false } : null)));
    });
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.on('render-process-gone', () => { log('operator.gone'); if (!this.quitting && !w.isDestroyed()) void w.loadURL('app://ui/operator.html'); });
    w.webContents.ipc.on('op:typing', (_e, on: boolean) => { this.typing = !!on; });
    w.webContents.ipc.on('op:editAside', (_e, on: boolean) => this.editView.aside(!!on));
    w.webContents.ipc.on('op:browsing', (_e, on: boolean) => { this.browsing = !!on; });
    w.webContents.on('did-start-loading', () => { this.browsing = false; this.editView.aside(false); });
    w.webContents.ipc.on('op:edit', (_e, m: { id: string; slide: number; box: { x: number; y: number; width: number; height: number } } | null) => {
      const i = m && this.screen === 'prepare' ? this.project?.items.find((x) => x.id === m.id) : null, z = w.webContents.getZoomFactor(), n = (v: unknown) => (Number(v) || 0) * z;
      this.editView.place(i?.type === 'html' ? i : null, Math.max(0, Math.trunc(Number(m?.slide)) || 0), m?.box ? { x: n(m.box.x), y: n(m.box.y), width: n(m.box.width), height: n(m.box.height) } : null);
    });
    w.webContents.ipc.on('op:pointer', (_e, m) => this.pointer(m));
    w.webContents.ipc.handle('op:do', (_e, m: { cmd: string; args?: Record<string, unknown> }) => this.command(String(m?.cmd), m?.args ?? {}));
    w.on('move', () => this.output.mode === 'screen' && this.output.place());
    this.listen(w.webContents);
    void w.loadURL('app://ui/operator.html');
  }
  private fit() {
    if (!this.op || this.op.isDestroyed()) return;
    const [w, h] = this.op.getContentSize();
    this.op.webContents.setZoomFactor(Math.max(0.4, Math.min(this.prefs.zoom ?? 1, w / MIN_W, h / MIN_H)));
  }
  /** Ctrl with plus, minus, zero or the wheel, as in browsers and code editors. */
  private zoom(step: number) {
    const now = this.op.webContents.getZoomFactor();
    this.prefs.zoom = step === 0 ? 1 : step > 0 ? ZOOMS.find((z) => z > now + 0.01) ?? ZOOMS.at(-1)! : [...ZOOMS].reverse().find((z) => z < now - 0.01) ?? ZOOMS[0];
    this.fit();
    this.prefs.zoom = Math.min(this.prefs.zoom, Math.max(1, this.op.webContents.getZoomFactor()));
    void this.prefStore.save(this.prefs); this.push();
    this.op.webContents.send('zoom', Math.round(this.op.webContents.getZoomFactor() * 100));
  }
  /** Asks once if a show is running. After a yes, the big screen no longer refuses to close. */
  allowQuit(): boolean {
    if (this.quitting) return true;
    if (!this.mayQuit()) return false;
    this.quitting = true;
    this.output.close(); this.canva.close();
    return true;
  }
  private mayQuit() {
    if (this.running && this.engine) {
      const r = dialog.showMessageBoxSync(this.op, { type: 'warning', title: en.quit.title, message: en.quit.title, detail: en.quit.text, buttons: [en.quit.stay, en.quit.quit], defaultId: 0, cancelId: 0, noLink: true });
      if (r === 0) return false;
      this.engine = { ...this.engine, show: { ...this.engine.show, active: false } };
      this.save(true);
    }
    return true;
  }
  async shutdown() {
    this.quitting = true;
    this.jobs.cancelAll();
    if (this.project) { await this.projects.store(this.project.id).flush(); await this.projects.show(this.project.id).flush(); }
    await this.prefStore.flush();
    this.output.close(); this.canva.close(); this.tools.close();
    this.pages.forEach((p) => p.destroy());
    if (!this.audio.isDestroyed()) this.audio.destroy();
  }
  private createAudio() {
    this.audio = new BrowserWindow({ show: false, webPreferences: { preload: preload('bridge'), sandbox: true, contextIsolation: true, backgroundThrottling: false } });
    const wc = this.audio.webContents;
    wc.ipc.on('audio:event', (_e, m: { op: string; key: string; pos: number; duration: number }) => {
      if (m.op === 'hello') { this.musicKey = ''; this.lastMix = ''; this.applyMix(); }
      if (!this.engine || m.key !== this.musicKey) return;
      if (m.op === 'time') { this.musicDuration = m.duration; this.quiet({ t: 'tick', musicPos: m.pos }); }
      if (m.op === 'ended' || m.op === 'error') this.act({ t: 'musicEnded' });
    });
    wc.on('render-process-gone', () => { log('audio.gone'); void wc.loadURL('app://ui/audio.html'); });
    void wc.loadURL('app://ui/audio.html');
  }
  private sendAudio(m: object) { if (!this.audio.isDestroyed()) this.audio.webContents.send('audio', m); }

  // ---------- keyboard ----------
  listen(wc: WebContents) {
    wc.on('before-input-event', (e, i) => {
      const isOp = wc === this.op.webContents;
      if (isOp && i.type === 'keyDown' && (i.control || i.meta) && !i.alt) {
        const z = { Equal: 1, NumpadAdd: 1, Minus: -1, NumpadSubtract: -1, Digit0: 0, Numpad0: 0 }[i.code];
        if (z !== undefined) { e.preventDefault(); return this.zoom(z); }
      }
      if (i.type !== 'keyDown' || !this.engine || !this.project) return;
      if (!isOp && [...this.pages.values()].some((x) => !x.dead && x.wc === wc && x.isEcho())) return;
      const interacting = this.engine.ui.interact && isOp;
      if (!this.running) return;
      // While editing, only hiding the big screen works from here; every other key belongs to the editor.
      const editing = isOp && this.screen === 'prepare', browsing = isOp && this.browsing && !this.typing;
      if (browsing && !i.control && !i.meta && !i.alt && BROWSE.test(i.code)) return;
      const captured = (this.engine.ui.interact && !browsing) || (!isOp && this.canva.open && wc !== this.output.player?.webContents && wc !== this.output.cover?.webContents);
      const k = readKey({ code: i.code, repeat: i.isAutoRepeat, ctrl: i.control, meta: i.meta, alt: i.alt, shift: i.shift }, this.prefs.shortcuts, { typing: isOp && this.typing, captured });
      if (editing && !(k && k !== 'swallow' && (k.cmd === 'panic' || k.cmd === 'logo'))) return;
      if (k === null) {
        const page = this.livePage();
        if (interacting && page && !this.typing) {
          e.preventDefault();
          const mods = [i.control && 'control', i.shift && 'shift', i.alt && 'alt', i.meta && 'meta'].filter(Boolean) as Electron.InputEvent['modifiers'];
          const named: Record<string, string> = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', ' ': 'Space' };
          page.used = true; page.wc.focus(); page.key(named[i.key] ?? i.key, mods);
        }
        return;
      }
      e.preventDefault();
      if (i.code === 'Escape') this.op.webContents.send('escape', null);
      if (k !== 'swallow') this.key(k.cmd, k.digit);
    });
  }
  private key(cmd: Command | 'digit', digit?: string) {
    // One extra press while a file is changing must not skip a second file.
    if ((cmd === 'next' || cmd === 'prev') && Date.now() - this.crossedAt < 400) return;
    if (cmd === 'nextItem') { const now = Date.now(); if (now - this.lastNext < 450) return; this.lastNext = now; }
    if (cmd === 'help' || cmd === 'slides') return this.op.webContents.send(cmd, null);
    if (cmd === 'musicUp' || cmd === 'musicDown') return this.act({ t: 'volume', which: 'music', value: this.engine!.show.vol.music + (cmd === 'musicUp' ? 5 : -5) });
    if (cmd === 'fallback') { const i = liveItem(this.engine!, this.project!); if (i && this.canFallBack(i)) this.act({ t: 'useFallback', itemId: i.id, on: !this.engine!.show.fallback[i.id] }); return; }
    const a = toAction(cmd, digit);
    if (a) this.act(a);
  }
  private canFallBack = (i: Item) => (i.type === 'web' ? !!i.fallback : i.type === 'canva' && i.online && !!i.offline);
  private pointer(m: { type: string; x: number; y: number; button?: string; dy?: number; dx?: number }) {
    const page = this.livePage();
    if (!page || !this.engine?.ui.interact || this.engine.show.panic) return;
    const b = page.view.getBounds(), x = Math.round(Math.min(1, Math.max(0, Number(m.x))) * b.width), y = Math.round(Math.min(1, Math.max(0, Number(m.y))) * b.height);
    page.used = true;
    if (m.type === 'wheel') { page.wheel(x, y, Number(m.dx) || 0, Number(m.dy) || 0); this.refresh(); }
    else if (m.type === 'mouseDown' || m.type === 'mouseUp' || m.type === 'mouseMove') { if (m.type === 'mouseDown') page.wc.focus(); page.mouse(m.type, x, y, m.button === 'right'); if (m.type === 'mouseUp') this.refresh(); }
  }

  // ---------- engine ----------
  act(a: Action) {
    if (!this.engine || !this.project) return;
    const before = this.engine;
    const r = reduce(this.engine, a, this.project);
    this.engine = r.e;
    if (a.t === 'panic' && (before.show.panic !== r.e.show.panic || before.show.look !== r.e.show.look)) this.applyPanic();
    for (const f of r.fx) void this.effect(f);
    if ((a.t === 'next' || a.t === 'prev' || a.t === 'atEnd') && before.show.live?.itemId !== r.e.show.live?.itemId) this.crossedAt = Date.now();
    if (a.t === 'htmlAt' && before.show.live !== r.e.show.live) this.refresh();
    if (before.show.live !== r.e.show.live || a.t === 'useFallback') { this.dwell = 0; this.stuck = false; if (this.keyOf(before) !== this.keyOf(r.e)) { this.outError = null; this.failedKey = ''; } }
    if (before.show.endedBlack !== r.e.show.endedBlack) void this.output.setDark('ended', r.e.show.endedBlack, 500);
    this.applyMix();
    void this.pump();
    if (before.show !== r.e.show) this.save();
    this.push();
  }
  /** Position updates several times a second: no redraw, no disk. */
  private quiet(a: Action) { if (this.engine && this.project) this.engine = reduce(this.engine, a, this.project).e; }
  private async effect(f: Effect) {
    if (f.t === 'seek') this.output.send({ op: 'seek', pos: f.pos });
    else if (f.t === 'musicSeek') this.sendAudio({ op: 'seek', pos: f.pos, hold: f.hold });
    else {
      const page = this.pages.get(f.itemId);
      if (!page || this.shown !== this.keyOf(this.engine!)) return; // still opening: it will open on the right slide
      if (f.op !== 'goTo' && page.kind !== 'deck') return this.basicStep(page, f.op, f.itemId);
      const at0 = this.engine!.show.live!.slide, edge = f.op === 'next' ? at0 >= slideCount(liveItem(this.engine!, this.project!)!) - 1 : f.op === 'prev' && at0 <= 0;
      // Another reading may be under way, so ask again until this one gets through.
      const look = async () => { for (let i = 0; i < 8; i++) { const r = await page.read(); if (r) return flat(r.state); await sleep(40); } return null; };
      // Two looks a moment apart show what moves without anyone pressing a key, such as a drifting background.
      const one = edge ? await look() : null;
      if (one) await sleep(90);
      const two = one && (await look()), drifting = one && two ? changes(one, two) : new Set<string>();
      const at = await page.step(f.op, f.slide);
      if (at !== null && at >= 0) this.act({ t: 'htmlAt', itemId: f.itemId, slide: at });
      if (!edge) return void this.readPage(page);
      // Only leave the file when nothing moved: the last slide can still have steps to reveal.
      const after = await look();
      if (two && after && this.engine?.show.live?.itemId === f.itemId && ![...changes(two, after)].some((k) => !drifting.has(k))) this.act({ t: 'atEnd', d: f.op === 'next' ? 1 : -1 });
    }
  }
  /** An ordinary page can't say where it is, so the picture tells: if a key changes nothing, the page is at its end. */
  private async basicStep(page: Page, op: 'next' | 'prev', itemId: string) {
    const mine = ++this.presses, shot = async () => within(page.wc.capturePage(), 800).catch(() => null);
    const before = page.kind === 'web' ? null : await shot();
    if (page.kind !== 'web') await page.step(op);
    if (page.kind !== 'web') await sleep(450);
    if (mine !== this.presses || this.engine?.show.live?.itemId !== itemId) return;
    const after = page.kind === 'web' ? null : await shot();
    if (page.kind === 'web' || (before && after && !before.isEmpty() && !after.isEmpty() && difference(before, after) < 0.0004)) return this.act({ t: 'atEnd', d: op === 'next' ? 1 : -1 });
    void this.readPage(page);
  }
  private save(force = false) {
    if (!this.engine || !this.project || (!this.engine.show.active && !force)) return;
    const s: ShowState = { ...this.engine.show, savedAt: Date.now(), outputMode: this.output.mode };
    this.savedAt = s.savedAt;
    const store = this.projects.show(this.project.id);
    void store.save(s).then(() => { if (store.lastError && this.toast?.text !== en.err.saveFailed) this.say(en.err.saveFailed, 'error'); });
  }
  private applyPanic() {
    const e = this.engine!, page = this.livePage();
    void this.output.panic(e.show.panic ? e.show.look ?? 'black' : 'none');
    this.lastMix = ''; this.applyMix();
    if (page) { if (e.show.panic) { this.pageHeld = true; void page.hold(); } else if (e.show.playing) { this.pageHeld = false; void page.release(); } }
  }
  private liveKind = (): Content['kind'] | null => (this.engine && this.project ? liveContent(this.engine, this.project)?.kind ?? null : null);
  private livePage() { const id = this.engine?.show.live?.itemId; return id && this.shown.startsWith(id) && ['html', 'web'].includes(this.liveKind() ?? '') ? this.pages.get(id) ?? null : null; }

  private applyMix() {
    const e = this.engine, p = this.project;
    if (!e || !p) return;
    const running = this.running;
    const item = liveItem(e, p), c = liveContent(e, p), page = this.livePage();
    const held = !this.output.visible; // the big screen is unplugged: wait for it
    const loud = c?.kind === 'video' ? p.assets[c.asset]?.hasAudio !== false && e.show.playing && this.shown === this.keyOf(e) : page ? page.audible : this.canva.audience && c?.kind === 'canva' ? this.canva.audience.webContents.isCurrentlyAudible() : false;
    const m = mix(e, p, loud && !held);
    this.ducked = !!loud && item?.duck !== false && !e.show.panic && m.musicPlaying && p.settings.duckAmount > 0;
    const track = p.music.length && running ? p.assets[p.music[e.show.music.index]] : undefined;
    const key = track ? `${e.show.music.index}:${track.id}` : '';
    if (key !== this.musicKey) {
      this.musicKey = key; this.musicDuration = track?.duration ?? 0;
      this.sendAudio(track ? { op: 'track', key, url: mediaUrl(p.id, track.path), db: track.gainDb ?? 0, pos: e.show.music.pos } : { op: 'none' });
    }
    const play = running && m.itemPlaying && !held;
    const now = JSON.stringify([m, play, running, item?.end, p.settings.music.fade, this.shown]);
    if (now === this.lastMix) return;
    this.lastMix = now;
    this.sendAudio({ op: 'state', playing: running && m.musicPlaying, volume: m.music, fade: p.settings.music.fade, quick: e.show.panic });
    this.output.setGain(running ? m.item : 0);
    this.output.send({ op: 'loop', on: item?.end === 'loop' });
    this.output.send({ op: 'play', on: play });
    if (page && !e.show.panic) { if (!play && !this.pageHeld) { this.pageHeld = true; void page.hold(); } else if (play && this.pageHeld) { this.pageHeld = false; void page.release(); } }
  }

  // ---------- what the big screen should show ----------
  private keyOf(e: Engine): string {
    const p = this.project!, l = e.show.live, item = liveItem(e, p);
    if (!l || !item) return '';
    const c = contentOf(item, e.show.fallback[item.id]);
    return this.contentKey(item, c, l.slide);
  }
  private contentKey(item: Item, c: Content, slide: number) {
    if (c.kind === 'video') return `${item.id}|video|${this.project!.assets[c.asset]?.path}`;
    if (c.kind === 'deck') return `${item.id}|deck|${c.slides[slide]?.asset}|${slide}`;
    return `${item.id}|${c.kind}`;
  }
  private targetFor(item: Item, slide: number): Target | null {
    const p = this.project!, e = this.engine!, c = contentOf(item, e.show.fallback[item.id]);
    const key = this.contentKey(item, c, slide), group = `${item.id}|${c.kind}`;
    const fit = 'fit' in item ? item.fit : 'contain';
    if (c.kind === 'video' || c.kind === 'deck') {
      const a = p.assets[c.kind === 'video' ? c.asset : c.slides[slide]?.asset];
      return a ? { type: 'local', key, group, media: c.kind === 'video' ? 'video' : 'image', url: mediaUrl(p.id, a.path), fit, db: a.gainDb ?? 0, loop: item.end === 'loop' } : null;
    }
    if (c.kind === 'html' || c.kind === 'web') return { type: 'page', key, group, page: this.pageFor(item as HtmlItem | WebItem), state: e.show.html[item.id], slide };
    if (c.kind === 'canva' && this.canva.audience) return { type: 'view', key, group, view: this.canva.audience };
    return null;
  }
  private pageFor(item: HtmlItem | WebItem) {
    let page = this.pages.get(item.id);
    if (page && !page.dead) return page;
    this.makeRoom(item.id);
    const p = this.project!;
    page = new Page(item, p.id, item.type === 'html' ? safeJoin(this.projects.dir(p.id), item.dir) : null, {
      changed: (x) => void this.readPage(x),
      crashed: (x) => { this.pages.delete(x.item.id); this.output.detach(x.view); if (this.shown.startsWith(x.item.id)) this.recover(); },
      stuck: (x, on) => { if (this.shown.startsWith(x.item.id)) { this.stuck = on; this.push(); } },
      audible: () => this.applyMix(),
      navigated: (x) => { if (this.output.current?.type === 'page' && this.output.current.page === x) { this.streaming = false; this.op.webContents.send('front', null); } }
    }, this.output.stretch);
    this.listen(page.wc);
    this.pages.set(item.id, page);
    return page;
  }
  /** Closes the page that loses least. A used page that can't be restored exactly is never closed quietly. */
  private makeRoom(incoming: string) {
    const live = this.engine?.show.live?.itemId;
    if (this.project?.items.find((i) => i.id === incoming)?.type === 'web') return; // counted separately
    const idle = [...this.pages.values()].filter((x) => x.item.type === 'html' && x.item.id !== live && x.item.id !== incoming);
    if (idle.length + 1 < MAX_PAGES) return;
    const exact = (x: Page) => x.item.type === 'html' && !!x.item.report?.exactResume;
    const pick = idle.find((x) => !x.used) ?? idle.find(exact);
    if (!pick) { this.say(en.err.memory(idle[0].item.title), 'info'); return; }
    this.dropPage(pick.item.id);
  }
  private sites = new Map<string, 'loading' | 'failed'>();
  private warmTimer: NodeJS.Timeout | null = null;
  private warmedAt = 0;
  /** Opens websites ahead of time, two at a time, so they are there the moment they are wanted. */
  private warm(ms = 800) {
    if (this.warmTimer) clearTimeout(this.warmTimer);
    this.warmTimer = setTimeout(() => void this.warmNow(), ms);
  }
  private async warmNow() {
    const p = this.project, e = this.engine;
    if (!p || !e || this.screen === 'home' || this.screen === 'recover' || !this.online) return;
    const at = Math.max(0, p.items.findIndex((i) => i.id === e.show.live?.itemId)), order = [...p.items.slice(at), ...p.items.slice(0, at)];
    const want = order.filter((i): i is WebItem => i.type === 'web' && contentOf(i, e.show.fallback[i.id]).kind === 'web').slice(0, MAX_SITES);
    // One that has waited a long time unseen is opened afresh, out of sight, so guests don't get old news.
    for (const i of want) { const x = this.pages.get(i.id); if (x?.ready && !x.used && Date.now() - x.loadedAt > 20 * 60000 && e.show.live?.itemId !== i.id) this.dropPage(i.id); }
    const again = Date.now() - this.warmedAt > 12000; if (again) this.warmedAt = Date.now();
    const todo = want.filter((i) => !this.pages.get(i.id) && this.sites.get(i.id) !== 'loading' && (this.sites.get(i.id) !== 'failed' || again)).slice(0, Math.max(0, 2 - [...this.sites.values()].filter((x) => x === 'loading').length));
    for (const i of todo) {
      const page = this.pageFor(i); this.sites.set(i.id, 'loading'); this.push();
      this.output.attach(page.view);
      void page.load().then(() => { this.sites.delete(i.id); if (!this.shown.startsWith(i.id) && !page.used) void page.hold(true); }, () => { this.sites.set(i.id, 'failed'); if (this.pages.get(i.id) === page && !(this.running && this.engine?.show.live?.itemId === i.id)) this.dropPage(i.id); })
        .finally(() => { this.push(); this.warm(300); });
    }
    if (!todo.length && want.some((i) => this.sites.get(i.id) === 'failed')) this.warm(15000);
  }
  private dropPage(id: string) { const x = this.pages.get(id); if (!x) return; this.pages.delete(id); this.output.detach(x.view); x.destroy(); }

  private async pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.running && this.engine && this.output.win) {
        const e: Engine = this.engine, p = this.project!, l = e.show.live, item = liveItem(e, p), key = this.keyOf(e);
        if (!l || !item || key === this.shown || key === this.failedKey) break;
        const t = this.targetFor(item, l.slide);
        if (!t) { this.fail(item, key, contentOf(item, e.show.fallback[item.id]).kind === 'canva' ? en.err.canvaFirst : en.err.itemFailed(item.title)); break; }
        this.push();
        const r = await this.output.show(t, { transition: item.transition, pos: e.show.pos, playing: e.show.playing && !e.show.panic });
        if (r === 'failed') {
          if (t.type === 'page') this.dropPage(item.id);
          if (this.engine && this.keyOf(this.engine) === key) { this.fail(item, key, this.canFallBack(item) ? en.err.itemOffline(item.title) : en.err.itemFailed(item.title)); break; }
          continue;
        }
        if (r === 'ok') {
          this.shown = key; this.outError = null; this.duration = t.type === 'local' && t.media === 'video' ? p.assets[(contentOf(item, e.show.fallback[item.id]) as { asset: string }).asset]?.duration ?? 0 : 0;
          this.pageHeld = false; this.lastMix = '';
          // The operator may have moved on to another slide while this deck was opening.
          const now = this.engine?.show.live;
          if (t.type === 'page' && t.page.kind === 'deck' && now?.itemId === item.id && now.slide !== t.slide) void this.effect({ t: 'html', op: 'goTo', itemId: item.id, slide: now.slide });
          if (this.engine?.show.panic) this.applyPanic();
          this.applyMix(); this.push();
          this.preloadAround();
          this.refresh();
        }
      }
    } finally { this.pumping = false; }
  }
  private fail(item: Item, key: string, text: string) { this.failedKey = key; this.outError = text; log('item.failed', { type: item.type }); this.push(); }

  private preloadAround() {
    const e = this.engine, p = this.project;
    if (!e || !p || !e.show.live) return;
    const item = liveItem(e, p), next = itemAfter(e, p), want: Target[] = [];
    const add = (i: Item | undefined, s: number) => { if (!i || s < 0) return; const n = slideCount(i, e.show.fallback[i.id]); if (n && s >= n) return; const k = contentOf(i, e.show.fallback[i.id]).kind; if (k === 'canva' || k === 'none') return; const t = this.targetFor(i, s); if (t) want.push(t); };
    if (item && this.liveKind() === 'deck') { add(item, e.show.live.slide + 1); add(item, e.show.live.slide - 1); add(item, e.show.live.slide + 2); }
    const h = e.show.history.at(-1);
    if (h) { const hi = p.items.find((i) => i.id === h.itemId); if (hi && this.contentKey(hi, contentOf(hi, e.show.fallback[hi.id]), h.slide).includes('|deck|')) add(hi, h.slide); }
    add(next, 0);
    this.output.forget([this.shown, ...want.filter((t) => t.type === 'local').map((t) => t.key)]);
    for (const t of want) void this.output.prepare(t).then((ok) => { if (t.type !== 'page' || this.shown === t.key) return; if (ok && !t.page.used) void t.page.hold(true); if (!ok && this.pages.get(t.page.item.id) === t.page && this.engine?.show.live?.itemId !== t.page.item.id) this.dropPage(t.page.item.id); });
    this.warm();
  }

  /** Reopens whatever crashed. Twice within a minute means the item itself is the problem. */
  private recover() {
    const id = this.engine?.show.live?.itemId, item = this.engine && this.project ? liveItem(this.engine, this.project) : null;
    void this.output.setDark('crash', true, 0);
    this.shown = ''; this.lastMix = '';
    if (!id || !item) return;
    const now = Date.now(), recent = [...(this.crashes.get(id) ?? []).filter((t) => now - t < 60000), now];
    this.crashes.set(id, recent);
    log('item.crashed', { type: item.type, count: recent.length });
    if (recent.length >= 2) return this.fail(item, this.keyOf(this.engine!), en.err.crashTwice(item.title));
    this.say(en.err.crashed(item.title), 'info');
    void this.pump();
  }
  private async readPage(page: Page) {
    const r = await page.read();
    if (!r || !this.engine || !this.pages.has(page.item.id)) return;
    const old = this.engine.show.html[page.item.id];
    if (JSON.stringify(old) === JSON.stringify(r.state)) return;
    if (this.shown.startsWith(page.item.id) && ![...changes(flat(old), flat(r.state))].every((k) => /background/.test(k))) this.refresh();
    this.quiet({ t: 'htmlState', itemId: page.item.id, state: r.state });
    if (r.slide !== null && this.engine.show.live?.itemId === page.item.id && this.shown.startsWith(page.item.id) && r.slide !== this.engine.show.live.slide) this.act({ t: 'htmlAt', itemId: page.item.id, slide: r.slide });
    else this.save();
  }

  // ---------- clocks ----------
  private lastTick = Date.now();
  private tick() {
    const now = Date.now(), dt = Math.min(2, (now - this.lastTick) / 1000);
    this.lastTick = now;
    const e = this.engine, p = this.project;
    if (!e || !p || !this.running) return;
    this.quiet({ t: 'tick', dt });
    const c = liveContent(e, p);
    if (c?.kind === 'deck' && c.interval && e.show.playing && !e.show.panic && this.output.visible && this.shown === this.keyOf(e)) {
      this.dwell += dt;
      if (this.dwell >= c.interval) { this.dwell = 0; this.act({ t: 'autoAdvance' }); }
    }
    this.pushTick();
  }
  private second() {
    if (!this.running) return;
    const page = this.livePage();
    if (page && !page.frozen && page.item.type === 'html') void this.readPage(page);
    if (Date.now() - this.savedAt > 900) this.save();
    this.applyMix();
  }
  private async watchNet() { const on = net.isOnline(); if (on !== this.online) { this.online = on; this.warmedAt = 0; this.warm(); this.push(); } if (Date.now() % 60000 < 3000) this.warm(); }
  private again: NodeJS.Timeout[] = [];
  /** A still picture is drawn once, and the laptop's stream can miss that one time. Ask for it again after every change. */
  private refresh() { this.again.forEach(clearTimeout); this.again = [150, 500, 1200].map((ms) => setTimeout(() => { if (this.running && this.streaming) void this.output.nudge(); }, ms)); }
  private mirrorLoop() {
    const step = async () => {
      let wait = 250;
      // Only used if the stream could not start.
      if (!this.streaming && this.running && this.engine && !this.engine.show.panic && this.output.visible && !this.op.isDestroyed() && !this.op.isMinimized()) {
        const t = Date.now(), jpg = await this.output.mirror(Math.round(700 * Math.min(2, this.op.webContents.getZoomFactor()))).catch(() => null);
        if (jpg && !this.op.isDestroyed()) this.op.webContents.send('mirror', { jpg, key: this.shown });
        const moving = this.engine?.show.playing && this.liveKind() !== 'deck';
        wait = Math.max(20, (moving ? 100 : 250) - (Date.now() - t));
      }
      if (!this.quitting) setTimeout(step, wait);
    };
    void step();
  }

  // ---------- telling the operator window ----------
  say(text: string, kind: 'info' | 'error' = 'info') { this.toast = { text, kind, at: Date.now() }; this.push(); }
  push() { if (this.pending) return; this.pending = true; setImmediate(() => { this.pending = false; if (this.op && !this.op.isDestroyed()) this.op.webContents.send('snapshot', this.snapshot()); }); }
  private pushTick() { const s = this.engine?.show; if (s && !this.op.isDestroyed()) this.op.webContents.send('tick', { pos: s.pos, music: s.music.pos, show: s.showElapsed, item: s.itemElapsed, duration: this.duration, musicDuration: this.musicDuration }); }
  snapshot(): Snapshot {
    const p = this.project, d = this.output.target(this.op && !this.op.isDestroyed() ? this.op.getBounds() : null);
    const displays = Output.displays(d?.id);
    return {
      screen: this.screen, projects: this.list, project: p, engine: this.engine, tags: p ? (Object.fromEntries(p.items.map((i) => [i.id, tagOf(i, p)])) as Record<string, Tag>) : {},
      output: { status: this.output.status, display: displays.find((x) => x.current) ?? null, loading: this.running && !!p && !!this.engine?.show.live && this.keyOf(this.engine) !== this.shown && !this.outError, error: this.outError, itemId: this.shown.split('|')[0] || null },
      version: app.getVersion(), update: this.updates.state, displays, check: this.check, checkStale: !!p && !!this.check && this.check.fingerprint !== fingerprint(p), checking: this.checking, jobs: this.jobs.all, canUndo: !!this.undoStack.length, canRedo: !!this.redoStack.length,
      duration: this.duration, musicDuration: this.musicDuration, ducked: this.ducked, online: this.online, stuck: this.stuck, sites: Object.fromEntries([...[...this.pages].filter(([, x]) => x.ready && !x.dead).map(([id]) => [id, 'ready'] as const), ...this.sites]), canva: this.canva.open ? { open: true, windows: this.canva.count } : null, shortcuts: this.prefs.shortcuts, shape: this.prefs.shape ?? 'normal', zoom: this.op && !this.op.isDestroyed() ? this.op.webContents.getZoomFactor() : 1, theme: this.prefs.theme, toast: this.toast
    };
  }

  // ---------- projects ----------
  private async refreshList() { this.list = await this.projects.list(Object.fromEntries(Object.entries(this.prefs.checks).map(([k, v]) => [k, v.ok ? 'ready' : 'issues']))); }
  async open(id: string) {
    await this.closeProject();
    const r = await this.projects.store(id).load(isProject);
    if (!r) throw new Error('missing');
    this.project = { ...r.value, id, openedAt: Date.now() };
    await this.projects.tidy(this.project);
    const s = await this.projects.show(id).load(isShow);
    this.engine = newEngine(s ? { ...newShow(id), ...s.value } : newShow(id));
    this.engine = reduce(this.engine, { t: 'projectChanged' }, this.project).e;
    this.ingest = new Ingest(this.projects.dir(id), id, this.tools);
    this.undoStack = []; this.redoStack = []; this.check = null;
    this.output.setDisplay(this.project.settings.display); this.sendLogo();
    if (r.recovered || s?.recovered) this.say(en.err.recovered);
    this.screen = 'prepare'; this.sites.clear(); this.warm(1500);
    this.persist();
    for (const a of Object.values(this.project.assets)) this.level(a);
    // Shows from before 1.2 only have small pictures of their decks.
    if (this.screen === 'prepare') for (const i of this.project.items) if (i.type === 'html' && !i.sharp) void this.testItem(i.id);
  }
  private async closeProject() {
    if (!this.project) return;
    this.jobs.cancelAll(); this.output.close(); this.canva.close(); this.editView.close();
    this.pages.forEach((_x, k) => this.dropPage(k));
    await this.projects.store(this.project.id).flush(); await this.projects.show(this.project.id).flush();
    this.project = null; this.engine = null; this.ingest = null; this.check = null; this.shown = ''; this.musicKey = ''; this.sendAudio({ op: 'none' });
  }
  private persist() { if (this.project) { const s = this.projects.store(this.project.id); void s.save(this.project).then(() => { if (s.lastError) this.say(en.err.saveFailed, 'error'); }); } }
  private sendLogo() { const p = this.project, a = p?.settings.logo ? p.assets[p.settings.logo] : null; this.output.setLogo({ url: a ? mediaUrl(p!.id, a.path) : null, fit: p?.settings.logoFit ?? 'cover', video: a?.kind === 'video' }); }

  /** Shows a menu the interface described and tells it which entry was chosen. */
  private menu(items: (MenuItem | null)[]): Promise<string | null> {
    if (process.env.SC_TEST && this.answer) { this.lastMenu = items; return Promise.resolve(this.answer(items.filter((x): x is MenuItem => !!x))); }
    return Promise.resolve(null);
  }
  /** Changes the music list and keeps the track that is playing right where it is. */
  private editMusic(order: number[]) {
    if (!this.engine || !this.project) return;
    const at = this.engine.show.music.index, to = order.indexOf(at), playing = !!this.musicKey && to >= 0;
    if (to >= 0) this.engine = { ...this.engine, show: { ...this.engine.show, music: { ...this.engine.show.music, index: to } } };
    else this.engine = { ...this.engine, show: { ...this.engine.show, music: { index: Math.min(at, Math.max(0, order.length - 1)), pos: 0, playing: false } } };
    if (playing) { this.musicKey = `${to}:${this.project.music[at]}`; this.sendAudio({ op: 'rekey', key: this.musicKey }); }
    this.edit((p) => { const old = p.music; p.music = order.map((n) => old[n]); }, `live:music${newId()}`);
    this.save();
  }
  /** Every edit goes through here: undo, saving, and keeping a running show pointed at something real. */
  edit(fn: (p: Project) => void, key = '') {
    if (!this.project || !this.engine) return;
    if (this.engine.show.active && this.screen === 'show' && !this.engine.ui.unlocked && !key.startsWith('live:')) { this.say(en.err.editLocked, 'error'); return; }
    const now = Date.now(), next = structuredClone(this.project);
    fn(next);
    // Typing in one field is a single undo step.
    if (!key || key !== this.lastEdit.key || now - this.lastEdit.at > 1500) { this.undoStack = [...this.undoStack, this.project].slice(-100); }
    this.lastEdit = { key, at: now }; this.redoStack = [];
    this.replace(next);
  }
  private replace(next: Project) {
    // Slides may have moved: guests keep seeing the same picture, wherever it is in the list now.
    const l = this.engine!.show.live, was = l && this.project!.items.find((i) => i.id === l.itemId), is = l && next.items.find((i) => i.id === l.itemId);
    if (l && was && is) {
      const fb = this.engine!.show.fallback[l.itemId], a = contentOf(was, fb), b = contentOf(is, fb);
      if (a.kind === 'deck' && b.kind === 'deck' && b.slides[l.slide]?.asset !== a.slides[l.slide]?.asset) {
        const found = b.slides.map((x, n) => ({ n, hit: x.asset === a.slides[l.slide]?.asset })).filter((x) => x.hit).sort((x, y) => Math.abs(x.n - l.slide) - Math.abs(y.n - l.slide))[0];
        if (found) { this.engine = { ...this.engine!, show: { ...this.engine!.show, live: { ...l, slide: found.n } } }; }
      }
    }
    this.project = next;
    this.engine = reduce(this.engine!, { t: 'projectChanged' }, next).e;
    const now = liveItem(this.engine, next), key = this.keyOf(this.engine), at = this.engine.show.live;
    // The same picture under a new number needs no transition.
    if (this.running && now && at && key !== this.shown && this.output.current?.type === 'local' && this.output.current.group === `${now.id}|deck` && this.shown.split('|')[2] === key.split('|')[2]) { this.output.current = { ...this.output.current, key }; this.output.rename(this.shown, key); this.shown = key; }
    if (this.running && now && at) { const t = this.targetFor(now, at.slide); if (t?.type === 'local' && t.key === this.shown) void this.output.prepare(t); }
    if (this.running && key !== this.shown) void this.pump();
    for (const [id, page] of this.pages) { const i = next.items.find((x) => x.id === id); if (!i || (i.type === 'html' && page.item.type === 'html' && i.dir !== page.item.dir) || (i.type === 'web' && 'url' in page.item && i.url !== page.item.url) || (i.type === 'html' && page.item.type === 'html' && !!i.report?.presenter !== !!page.item.report?.presenter && !this.shown.startsWith(id))) { if (this.shown.startsWith(id)) this.shown = ''; this.dropPage(id); } }
    this.sendLogo(); this.lastMix = ''; this.applyMix(); this.persist(); this.push(); this.warm(1500);
  }
  private travel(from: Project[], to: Project[]) {
    const p = from.pop();
    const l = this.running ? this.engine?.show.live?.itemId : null;
    if (p && l && !p.items.some((i) => i.id === l)) { from.push(p); return this.say(en.err.onScreen(liveItem(this.engine!, this.project!)?.title ?? ''), 'error'); }
    if (!p || !this.project || (this.running && this.screen === 'show')) return;
    to.push(this.project); this.lastEdit = { key: '', at: 0 };
    this.replace({ ...p, assets: { ...p.assets, ...this.project.assets } }); // background work on files is kept
  }
  private patchAsset(id: string, x: Partial<Asset>) { if (!this.project?.assets[id]) return; this.project = { ...this.project, assets: { ...this.project.assets, [id]: { ...this.project.assets[id], ...x } } }; this.persist(); this.lastMix = ''; this.push(); }
  private patchItem(id: string, x: Partial<HtmlItem>) { if (!this.project) return; this.replace({ ...this.project, items: this.project.items.map((i) => (i.id === id ? ({ ...i, ...x } as Item) : i)) }); }

  private level(a: Asset) {
    if (a.gainDb !== undefined || a.problem || !(a.kind === 'audio' || (a.kind === 'video' && a.hasAudio))) return;
    const ing = this.ingest!, pid = this.project!.id;
    void this.jobs.add(en.jobs.level(a.name), async (_p, sig) => { const g = await ing.gain(a, sig); if (this.project?.id === pid) this.patchAsset(a.id, { gainDb: g ?? 0 }); }, { heavy: true });
  }
  private explain(e: unknown, file = '') {
    if (e instanceof IngestError) { const t = en.err[e.code]; return typeof t === 'function' ? t(e.detail || path.basename(file)) : t; }
    if (e instanceof PackError) { if (e.code === 'cancelled') return null; const t = en.err[e.code]; return typeof t === 'function' ? t(e.detail) : t; }
    return en.err.generic(path.basename(file) || en.app);
  }

  /** Accepts anything dropped on the window and turns it into items, music or an opened show. */
  async addFiles(files: string[], where: 'items' | 'music' = 'items') {
    const open = await Promise.all(files.map(async (f) => { if (!this.ingest || (await kindOf(f)) !== 'folder') return [f]; const d = await this.ingest.folder(f); return d.whole || !d.files.length ? [f] : d.files; }));
    const kinds = await Promise.all(open.flat().map(async (f) => ({ f, k: await kindOf(f) })));
    const pack = kinds.find((x) => x.k === 'pack');
    if (pack) return this.importFile(pack.f);
    const ing = this.ingest, pid = this.project?.id;
    if (!ing || !pid) return;
    const collator = new Intl.Collator(undefined, { numeric: true });
    const images = kinds.filter((x) => x.k === 'image').map((x) => x.f).sort(collator.compare);
    const put = (assets: Asset[], fn: (p: Project) => void) => { if (this.project?.id !== pid) return; this.edit((p) => { for (const a of assets) p.assets[a.id] = a; fn(p); }, `live:add${newId()}`); assets.forEach((a) => this.level(a)); };
    const job = (file: string, run: (p: (f: number, note?: string) => void, s: AbortSignal) => Promise<void>, row?: { title: string; kind: string }) => this.jobs.add(en.jobs.add(path.basename(file)), async (p, s) => { try { await run(p, s); } catch (e) { if (s.aborted) throw e; const m = this.explain(e, file); if (m) this.say(m, 'error'); } }, { row });
    const work: Promise<void>[] = [];
    // Listed at once under its own name, long before it is ready.
    const row = (f: string, kind: string) => ({ title: ing.titleOf(f), kind });
    if (images.length) work.push(job(images[0], async (prog, s) => {
      const got = await this.addImages(images, prog, s);
      if (got.length) put(got, (p) => p.items.push(ing.deckItem(got.length === 1 ? ing.titleOf(got[0].name) : path.basename(path.dirname(images[0])) || 'Photos', 'photos', ing.slides(got, true))));
    }, { title: images.length === 1 ? ing.titleOf(images[0]) : path.basename(path.dirname(images[0])) || 'Photos', kind: en.kind.photos }));
    for (const { f, k } of kinds) {
      if (k === 'video') work.push(job(f, async (pr, s) => { const a = await ing.video(f, pr, s); if (a.problem === 'unreadable') throw new IngestError('unreadable', a.name); put([a], (p) => p.items.push(ing.videoItem(a))); }, row(f, en.kind.video)));
      if (k === 'audio') work.push(job(f, async (_p, s) => { const a = await ing.audio(f, s); if (a.problem) throw new IngestError('unreadable', a.name); put([a], (p) => p.music.push(a.id)); }));
      if (k === 'pdf') work.push(job(f, async (pr, s) => { const r = await ing.pdf(f, pr, s); put([r.pdf, ...r.pages], (p) => p.items.push(ing.deckItem(ing.titleOf(f), 'pdf', ing.slides(r.pages), r.pdf.id))); }, row(f, en.kind.pdf)));
      if (k === 'ppt') work.push(job(f, async (pr, s) => { const r = await ing.ppt(f, pr, s); put(r.assets, (p) => p.items.push(ing.deckItem(ing.titleOf(f), 'ppt', r.slides, r.pdf))); if (r.moving) this.say(en.ok.pptMoving(path.basename(f), r.moving)); }, row(f, en.kind.ppt)));
      if (k === 'html' || k === 'folder') work.push(job(f, async () => { const h = await ing.html(f), i = ing.htmlItem(f, h); put([], (p) => p.items.push(i)); void this.testItem(i.id); }, row(f, en.kind.html)));
      if (k === 'unknown') this.say(en.err.kind(path.basename(f)), 'error');
    }
    const had = this.project?.music.length ?? 0;
    void where;
    await Promise.all(work);
    const more = (this.project?.id === pid ? this.project.music.length : had) - had;
    if (more > 0) this.say(en.ok.musicAdded(more));
  }

  /** A few pictures at a time, in their own order. One that can't be opened is reported and left out. */
  private async addImages(files: string[], progress: (f: number, note?: string) => void, signal: AbortSignal): Promise<Asset[]> {
    const ing = this.ingest!, out: (Asset | null)[] = files.map(() => null); let next = 0, done = 0;
    await Promise.all(Array.from({ length: Math.min(4, files.length) }, async () => {
      while (next < files.length) { const n = next++; signal.throwIfAborted(); try { out[n] = await ing.image(files[n]); } catch (e) { const m = this.explain(e, files[n]); if (m) this.say(m, 'error'); } progress(++done / files.length, files.length > 1 ? `${done} of ${files.length}` : undefined); }
    }));
    return out.filter((a): a is Asset => !!a);
  }
  /** A picture, or a video that plays over and over. The old logo stays until the new one is ready. */
  private async addLogo(file: string) {
    const ing = this.ingest, pid = this.project?.id, kind = await kindOf(file);
    if (!ing || !pid) return;
    if (kind !== 'image' && kind !== 'video') return this.say(en.err.kind(path.basename(file)), 'error');
    const use = (x: Asset) => { if (this.project?.id === pid) this.edit((p) => { p.assets[x.id] = x; p.settings.logo = x.id; }, `live:logo${newId()}`); };
    const guard = async (run: () => Promise<void>, s: AbortSignal) => { try { await run(); } catch (e) { if (s.aborted) throw e; this.say(this.explain(e, file)!, 'error'); } };
    await this.jobs.add(en.jobs.add(path.basename(file)), (pr, s) => guard(async () => {
      const x = kind === 'video' ? await ing.video(file, pr, s) : await ing.image(file);
      if (x.problem === 'unreadable') throw new IngestError('unreadable', x.name);
      if (!x.problem) return use(x);
      if (this.running) this.say(en.ok.logoLater);
      void this.jobs.add(en.jobs.convert(x.name), (p2, s2) => guard(async () => use({ ...x, ...(await ing.convert(x, p2, s2)) }), s2), { itemId: 'logo', heavy: true });
    }, s), { itemId: 'logo' });
  }
  /** Adds pictures to a slideshow or deck that already exists. */
  private async addSlides(id: string, files: string[], at: number) {
    const ing = this.ingest, pid = this.project?.id;
    if (!ing || !pid || !files.length) return;
    const kinds = await Promise.all(files.map(kindOf)), images = files.filter((_f, n) => kinds[n] === 'image').sort(new Intl.Collator(undefined, { numeric: true }).compare), rest = files.filter((_f, n) => kinds[n] !== 'image');
    if (rest.length) void this.addFiles(rest);
    if (images.length) await this.jobs.add(en.jobs.add(path.basename(images[0])), async (pr, s) => {
      const got = await this.addImages(images, pr, s);
      if (got.length && this.project?.id === pid) this.edit((p) => { const i = p.items.find((x) => x.id === id); if (i?.type !== 'deck') return; for (const a of got) p.assets[a.id] = a; i.slides.splice(Math.max(0, Math.min(i.slides.length, at)), 0, ...ing.slides(got, true)); }, `live:slides${newId()}`);
    }, { itemId: id });
  }
  private async saveThumbs(shots: Shot[]) {
    const dir = this.projects.dir(this.project!.id), out: string[] = [];
    await fs.mkdir(path.join(dir, 'media'), { recursive: true });
    for (const b of shots) { if (!b.small.length) { out.push(''); continue; } const rel = `media/${newId()}.thumb.jpg`; await fs.writeFile(path.join(dir, rel), b.small); await fs.writeFile(path.join(dir, bigOf(rel)), b.big); out.push(rel); }
    return out;
  }
  async testItem(id: string) {
    const item = this.project?.items.find((i) => i.id === id), pid = this.project?.id;
    if (item?.type !== 'html' || !pid) return;
    const old = !!item.report; // a deck added during a show is tested at once; a repeat can wait
    await this.jobs.add(en.jobs.test(item.title), async (pr, s) => {
      const r = await testDeck(item, this.projects.dir(pid), pr, s);
      if (this.project?.id !== pid) return;
      this.patchItem(id, { report: r.report, slides: r.slides.map((x, i) => ({ title: x.title, notes: item.slides[i]?.notes || x.notes })), thumbs: await this.saveThumbs(r.thumbs), sharp: true, external: [...new Set([...item.external, ...r.report.external])] });
    }, { itemId: id, heavy: old, back: true });
  }
  /** A converted deck is tested on the side. It takes over only if it passes. */
  private async replaceDeck(id: string, file: string) {
    const item = this.project?.items.find((i) => i.id === id), pid = this.project?.id, ing = this.ingest;
    if (item?.type !== 'html' || !ing || !pid) return;
    await this.jobs.add(en.jobs.test(path.basename(file)), async (pr, s) => {
      let h; try { h = await ing.html(file); } catch (e) { const m = this.explain(e, file); if (m) this.say(m, 'error'); return; }
      const r = await testDeck({ ...item, ...h }, this.projects.dir(pid), pr, s);
      if (this.project?.id !== pid) return;
      if (!r.report.presenter) { await fs.rm(path.join(this.projects.dir(pid), h.dir), { recursive: true, force: true }); this.patchItem(id, { attempt: r.report }); return this.say(en.ok.deckFailed, 'error'); }
      const thumbs = await this.saveThumbs(r.thumbs);
      this.edit((p) => {
        const i = p.items.find((x) => x.id === id) as HtmlItem;
        i.backup ??= { dir: i.dir, entry: i.entry, notes: i.slides, report: i.report, thumbs: i.thumbs, sharp: i.sharp };
        Object.assign(i, h, { report: r.report, attempt: undefined, slides: r.slides, thumbs, sharp: true, external: [...new Set([...h.external, ...r.report.external])] });
      });
      this.say(en.ok.deckPassed);
    }, { itemId: id, heavy: true });
  }
  private async convertItem(id: string) {
    const p = this.project, ing = this.ingest, item = p?.items.find((i) => i.id === id);
    if (!p || !ing || !item) return;
    const ids = item.type === 'video' ? [item.asset] : item.type === 'canva' && item.offline?.kind === 'video' ? [item.offline.asset] : item.type === 'web' && item.fallback?.kind === 'video' ? [item.fallback.asset] : [];
    for (const a of ids.map((x) => p.assets[x])) if (a) void this.jobs.add(en.jobs.convert(a.name), async (pr, s) => { const x = await ing.convert(a, pr, s); this.patchAsset(a.id, { ...x, gainDb: undefined }); this.level(this.project!.assets[a.id]); }, { itemId: id, heavy: true });
  }
  /** Attaches the offline copy of a Canva design, or the fallback of a website. */
  private async attach(id: string, files: string[]) {
    const ing = this.ingest, pid = this.project?.id;
    if (!ing || !pid || !files.length) return;
    await this.jobs.add(en.jobs.add(path.basename(files[0])), async (pr, s) => {
      try {
        const kinds = await Promise.all(files.map(kindOf));
        let assets: Asset[], off: Offline;
        if (kinds[0] === 'video') { const a = await ing.video(files[0], pr, s); if (a.problem === 'unreadable') throw new IngestError('unreadable', a.name); assets = [a]; off = { kind: 'video', asset: a.id }; }
        else if (kinds[0] === 'ppt') { const r = await ing.ppt(files[0], pr, s); assets = r.assets; off = { kind: 'deck', slides: r.slides, pdf: r.pdf }; }
        else if (kinds[0] === 'pdf') { const r = await ing.pdf(files[0], pr, s); assets = [r.pdf, ...r.pages]; off = { kind: 'deck', slides: ing.slides(r.pages), pdf: r.pdf.id }; }
        else if (kinds.every((k) => k === 'image')) { assets = []; for (const f of [...files].sort(new Intl.Collator(undefined, { numeric: true }).compare)) assets.push(await ing.image(f)); off = { kind: 'deck', slides: ing.slides(assets) }; }
        else throw new IngestError('kind', path.basename(files[0]));
        if (this.project?.id !== pid) return;
        this.edit((p) => {
          for (const a of assets) p.assets[a.id] = a;
          const i = p.items.find((x) => x.id === id);
          const keep = (old?: Offline) => { if (old?.kind === 'deck' && off.kind === 'deck') off.slides.forEach((x, n) => { x.notes = old.slides[n]?.notes ?? ''; }); };
          if (i?.type === 'canva') { keep(i.offline); i.offline = off; i.stale = false; i.online = false; }
          if (i?.type === 'web') i.fallback = off;
        });
        assets.forEach((a) => this.level(a));
      } catch (e) { if (s.aborted) throw e; const m = this.explain(e, files[0]); if (m) this.say(m, 'error'); }
    }, { itemId: id });
  }

  private async exportFile(target: string, position: boolean) {
    const p = this.project!;
    await this.jobs.add(en.jobs.export, async (pr, s) => {
      try { await exportPack(this.projects.dir(p.id), this.project!, target, { show: position ? this.engine?.show : null, onProgress: pr, signal: s }); this.say(en.ok.exported); }
      catch (e) { const m = this.explain(e); if (m) this.say(m, 'error'); }
    });
  }
  async importFile(file: string) {
    if (this.engine?.show.active) return;
    await this.jobs.add(en.jobs.import, async (pr, s) => {
      try {
        const r = await importPack(file, path.join(this.root, 'projects'), pr, s);
        if (r.position) await this.projects.show(r.project.id).save(r.position);
        await this.refreshList(); this.say(en.ok.imported);
        setImmediate(() => void this.open(r.project.id).then(() => this.push()));
      } catch (e) { const m = this.explain(e); if (m) this.say(m, 'error'); }
    });
  }

  // ---------- check and start ----------
  async runCheck() {
    if (this.checking || !this.project || !this.ingest || this.engine?.show.active) return;
    this.checking = true; this.push();
    const p = this.project, fp = fingerprint(p);
    try {
      const d = this.output.target(this.op.getBounds()), info = Output.displays().find((x) => x.id === d?.id);
      const results = await checkShow(p, this.projects.dir(p.id), this.ingest, info ? `${info.label}, ${info.width} × ${info.height}` : null, () => this.sendAudio({ op: 'beep' }), () => {});
      this.check = { at: Date.now(), fingerprint: fp, results };
      this.prefs.checks[p.id] = { fp, ok: !this.blockers().length }; void this.prefStore.save(this.prefs);
    } finally { this.checking = false; this.push(); }
  }
  private blockers() {
    const p = this.project;
    // An online item stops blocking the moment it is accepted, without another full check.
    const accepted = (id?: string) => { const i = p?.items.find((x) => x.id === id); return !!i && !blocks(i, p!); };
    return this.check?.results.filter((r) => r.level === 'bad' || (r.level === 'net' && !accepted(r.itemId))) ?? [];
  }
  private async start(mode: 'screen' | 'window', override: boolean, from?: Place) {
    const p = this.project;
    if (!p?.items.length) return this.say(en.check.emptyFix, 'error');
    const passed = this.check && this.check.fingerprint === fingerprint(p) && !this.blockers().length;
    if (mode === 'screen' && !passed && !override) return this.say(en.err.locked, 'error');
    this.jobs.setLive(true); this.updates.pause();
    await this.output.open(mode);
    this.enterShow(); this.act({ t: 'start', from });
    log('show.start', { mode, override });
  }
  private enterShow(screen: 'show' | 'prepare' = 'show') {
    if (screen === 'show') this.editView.close();
    this.toast = null; this.screen = screen; this.shown = ''; this.failedKey = ''; this.lastMix = ''; this.musicKey = ''; this.outError = null; this.crashes.clear(); this.typing = false;
    this.jobs.setLive(true); this.updates.pause();
    for (const x of this.pages.values()) this.output.attach(x.view);
    this.warm(50);
    if (this.blocker < 0) this.blocker = powerSaveBlocker.start('prevent-display-sleep');
  }
  private leaveShow() {
    if (this.blocker >= 0) { powerSaveBlocker.stop(this.blocker); this.blocker = -1; }
    // Websites nobody touched stay open for next time.
    this.output.close(); for (const [k, x] of [...this.pages]) if (x.item.type !== 'web' || x.used || !x.ready) this.dropPage(k); this.canva.close(); this.warm();
    this.sendAudio({ op: 'none' }); this.sendAudio({ op: 'state', playing: false, volume: 0, fade: 0.3 });
    this.shown = ''; this.musicKey = ''; this.jobs.setLive(false); this.updates.resume();
  }

  // ---------- commands from the operator window; every argument is checked ----------
  async command(cmd: string, a: Record<string, unknown>): Promise<unknown> {
    const str = (k: string, max = 20000) => { const v = a[k]; if (typeof v !== 'string') throw new Error(`bad ${k}`); return v.slice(0, max); };
    const num = (k: string) => { const v = Number(a[k]); if (!Number.isFinite(v)) throw new Error(`bad ${k}`); return v; };
    const paths = () => { const v = a.files; if (!Array.isArray(v) || !v.every((x) => typeof x === 'string' && path.isAbsolute(x))) throw new Error('bad files'); return v as string[]; };
    const editItem = (fn: (i: Item, p: Project) => void, key = '') => { const id = str('id'); this.edit((p) => { const i = p.items.find((x) => x.id === id); if (i) fn(i, p); }, key && `${key}:${id}`); };
    const choose = async (o: Electron.OpenDialogOptions) => (process.env.SC_TEST ? [] : (await dialog.showOpenDialog(this.op, o)).filePaths);
    switch (cmd) {
      case 'snapshot': return this.snapshot();
      case 'act': {
        const x = a.action as Action;
        const allowed = ['nextItem', 'next', 'prev', 'preview', 'goLive', 'jump', 'enter', 'back', 'togglePlay', 'seek', 'panic', 'useFallback', 'interact', 'unlock', 'musicToggle', 'musicGo', 'musicSeek', 'volume', 'mute', 'clearDigits'];
        if (!x || !allowed.includes(x.t) || !this.running) return;
        if (x.t === 'preview' && x.at) x.at = { itemId: String(x.at.itemId), slide: Math.max(0, Math.trunc(Number(x.at.slide)) || 0) };
        if (x.t === 'jump') x.at = { itemId: String(x.at?.itemId), slide: Math.max(0, Math.trunc(Number(x.at?.slide)) || 0) };
        return this.act(x);
      }
      // projects
      case 'newProject': { const p = await this.projects.create(str('name', 200).trim() || en.newShow); await this.open(p.id); return this.push(); }
      case 'openProject': await this.open(str('id')); return this.push();
      case 'home': if (this.running) return; await this.closeProject(); await this.refreshList(); this.screen = 'home'; return this.push();
      case 'renameProject': { const id = str('id'), name = str('name', 200).trim(), store = this.projects.store(id), p = name && this.list.some((x) => x.id === id) ? (await store.load(isProject))?.value : null; if (p) { await store.save({ ...p, name }); await this.refreshList(); } return this.push(); }
      case 'duplicate': await this.projects.duplicate(str('id'), en.copy); await this.refreshList(); return this.push();
      case 'deleteProject': {
        const id = str('id'); if (id === this.project?.id || !this.list.some((p) => p.id === id)) return;
        const p = (await this.projects.store(id).load(isProject))?.value;
        await this.projects.remove(id);
        for (const i of p?.items ?? []) if (i.type === 'html' || i.type === 'web') void sessions.fromPartition(partitionOf(id, i.id)).clearStorageData();
        await this.refreshList(); return this.push();
      }
      case 'import': { const f = a.file ? str('file') : (await choose({ filters: [{ name: 'Show file', extensions: ['showpack'] }], properties: ['openFile'] }))[0]; if (f) await this.importFile(f); return; }
      case 'export': {
        const base = this.project!.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').trim() || 'Show';
        const f = a.file ? str('file') : (await dialog.showSaveDialog(this.op, { defaultPath: `${base}.showpack`, filters: [{ name: 'Show file', extensions: ['showpack'] }] })).filePath;
        if (f) await this.exportFile(f.endsWith('.showpack') ? f : `${f}.showpack`, a.position === true); return;
      }
      // editing
      case 'rename': return this.edit((p) => { p.name = str('name', 200) || p.name; }, 'name');
      case 'addFiles': return this.addFiles(paths());
      case 'chooseFiles': { const f = await choose({ properties: ['openFile', 'multiSelections'] }); if (f.length) await this.addFiles(f); return; }
      case 'chooseFolder': { const f = await choose({ properties: ['openDirectory'] }); if (f.length) await this.addFiles(f); return; }
      case 'addLink': { let u = str('url', 4000).trim(); if (!/^https?:\/\//i.test(u)) u = `https://${u}`; if (!URL.canParse(u) || !new URL(u).hostname.includes('.')) return this.say(en.err.address, 'error'); const i = this.ingest!.linkItem(u); return this.edit((p) => { p.items.push(i); }); }
      case 'removeItem': {
        const id = str('id'), live = this.screen === 'show' && this.running, item = this.project?.items.find((i) => i.id === id);
        // During a show only the menu can remove a file, and never the one guests are looking at.
        if (live && a.sure === true && item && this.engine!.show.live?.itemId !== id) { this.edit((p) => { p.items = p.items.filter((i) => i.id !== id); }, `live:remove${newId()}`); return this.say(en.ok.removedLive(item.title)); }
        if (this.running && item && this.engine!.show.live?.itemId === id) return this.say(en.err.onScreen(item.title), 'error');
        return this.edit((p) => { p.items = p.items.filter((i) => i.id !== id); });
      }
      case 'duplicateItem': { const id = str('id'); return this.edit((p) => { const n = p.items.findIndex((i) => i.id === id); if (n >= 0) p.items.splice(n + 1, 0, { ...structuredClone(p.items[n]), id: newId(), title: `${p.items[n].title} ${en.copy}` }); }); }
      case 'duplicateSlide': { const n = num('slide'); return editItem((i) => { if (i.type === 'deck' && i.slides[n]) i.slides.splice(n + 1, 0, { ...i.slides[n] }); }); }
      case 'menu': return Array.isArray(a.items) ? this.menu(a.items as (MenuItem | null)[]) : null;
      case 'moveItem': { const id = str('id'), to = num('to'); return this.edit((p) => { const i = p.items.findIndex((x) => x.id === id); if (i < 0) return; const [x] = p.items.splice(i, 1); p.items.splice(Math.max(0, Math.min(p.items.length, to)), 0, x); }, `live:move${newId()}`); }
      case 'setItem': {
        const k = str('key'), v = a.value;
        const rules: Record<string, (v: unknown) => boolean> = { title: (x) => typeof x === 'string', notes: (x) => typeof x === 'string', transition: (x) => ['cut', 'fade', 'black'].includes(x as string), end: (x) => ['hold', 'black', 'loop', 'next'].includes(x as string), volume: (x) => typeof x === 'number' && x >= 0 && x <= 100, duck: (x) => typeof x === 'boolean', accepted: (x) => typeof x === 'boolean', fit: (x) => x === 'contain' || x === 'cover', interval: (x) => x === null || (typeof x === 'number' && x >= 1 && x <= 3600), stale: (x) => typeof x === 'boolean', online: (x) => typeof x === 'boolean', url: (x) => typeof x === 'string' && URL.canParse(x) && /^https?:/.test(x) };
        if (!rules[k]?.(v)) throw new Error('bad value');
        return editItem((i) => { (i as unknown as Record<string, unknown>)[k] = v; }, k === 'notes' ? 'live:notes' : k);
      }
      case 'setSlide': { const n = num('slide'), k = str('key'), v = str('value'); if (k !== 'notes' && k !== 'title') return; return editItem((i) => { const s = this.slidesOf(i)?.[n]; if (s) s[k] = v; }, `live:slide${n}${k}`); }
      case 'pasteNotes': { const parts = str('text', 400000).split(/^\s*(?:-{3,}|(?:slide|page|شريحة|الشريحة)\s*[\d٠-٩]+\s*[:.\-]?)\s*$/im).map((s) => s.trim()); if (parts[0] === '') parts.shift(); return editItem((i) => this.slidesOf(i)?.forEach((s, n) => { if (parts[n] !== undefined) s.notes = parts[n]; })); }
      case 'moveSlide': { const from = num('from'), to = num('to'); return editItem((i) => { const s = this.slidesOf(i); if (!s || i.type === 'html' || !s[from]) return; const [x] = s.splice(from, 1); s.splice(Math.max(0, Math.min(s.length, to)), 0, x as Slide & { title: string }); }); }
      case 'removeSlide': { const n = num('slide'); return editItem((i) => { const s = this.slidesOf(i); if (s && i.type !== 'html' && s.length > 1) s.splice(n, 1); }); }
      case 'addSlides': { const f = a.files ? paths() : await choose({ filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp', 'heic', 'heif', 'tif', 'tiff'] }], properties: ['openFile', 'multiSelections'] }); return this.addSlides(str('id'), f, a.at === undefined ? Infinity : num('at')); }
      case 'removeMusic': { const n = num('index'); return this.editMusic(this.project!.music.map((_m, k) => k).filter((k) => k !== n)); }
      case 'renameTrack': { const id = str('id'), name = str('name', 200).trim(); if (name) this.patchAsset(id, { name }); return; }
      case 'moveMusic': { const n = num('index'), list = this.project!.music.map((_m, k) => k); if (!(n in list)) return; list.splice(n, 1); list.splice(Math.max(0, Math.min(list.length, num('to'))), 0, n); return this.editMusic(list); }
      case 'setting': {
        const k = str('key'), v = a.value;
        return this.edit((p) => {
          if (k === 'panic' && ['black-silent', 'black-music', 'logo-silent', 'logo-music'].includes(v as string)) p.settings.panic = v as Settings['panic'];
          if (k === 'duckAmount' && typeof v === 'number') p.settings.duckAmount = Math.max(0, Math.min(100, v));
          if (k === 'musicMode' && ['all', 'list', 'one', 'single'].includes(v as string)) { p.settings.music.mode = v as MusicMode; p.settings.music.loop = v === 'all' || v === 'one'; }
          if (k === 'fade' && typeof v === 'number') p.settings.music.fade = Math.max(0, Math.min(10, v));
          if (k === 'logoFit' && ['cover', 'contain', 'small'].includes(v as string)) p.settings.logoFit = v as LogoFit;
          if (k === 'removeLogo') delete p.settings.logo;
        }, k === 'musicMode' || k === 'panic' || k === 'logoFit' ? `live:${k}` : k);
      }
      case 'logo': { const f = a.file ? str('file') : (await choose({ filters: [{ name: 'Picture or video', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'heic', 'heif', 'mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'wmv'] }], properties: ['openFile'] }))[0]; if (f) await this.addLogo(f); return; }
      case 'display': { const d = Output.displays().find((x) => x.id === num('id')); if (!d) return; const s = { id: d.id, label: d.label, width: d.width, height: d.height }; this.project = { ...this.project!, settings: { ...this.project!.settings, display: s } }; this.persist(); this.output.setDisplay(s); if (this.check) this.check = { ...this.check, results: this.check.results.map((r) => (r.id === 'display:' ? { ...r, level: 'ok', title: en.check.display, detail: `${d.label}, ${d.width} × ${d.height}`, fix: undefined } : r)) }; return this.push(); }
      case 'undo': return this.travel(this.undoStack, this.redoStack);
      case 'redo': return this.travel(this.redoStack, this.undoStack);
      case 'cancelJob': return this.jobs.cancel(str('id'));
      // html, canva and websites
      case 'convert': return this.convertItem(str('id'));
      case 'retest': return this.testItem(str('id'));
      case 'copyPrompt': { const i = this.project?.items.find((x) => x.id === str('id')), dir = path.join(this.dist, 'prompts'); if (i?.type !== 'html') return; clipboard.writeText(i.attempt ? await fixPrompt(dir, i.attempt) : (await fs.readFile(path.join(dir, 'convert-v1.txt'), 'utf8'))); return true; }
      case 'showDeckFile': { const i = this.project?.items.find((x) => x.id === str('id')); if (i?.type === 'html') { const b = i.backup ?? i, f = path.join(this.projects.dir(this.project!.id), b.dir, b.entry); if (await exists(f)) shell.showItemInFolder(f); } return; }
      case 'replaceDeck': { const f = a.file ? str('file') : (await choose({ filters: [{ name: 'HTML', extensions: ['html', 'htm'] }], properties: ['openFile'] }))[0]; if (f) await this.replaceDeck(str('id'), f); return; }
      case 'originalDeck': return editItem((i) => { if (i.type === 'html' && i.backup) { const b = i.backup; Object.assign(i, { dir: b.dir, entry: b.entry, slides: b.notes, report: b.report, thumbs: b.thumbs, sharp: b.sharp, backup: undefined, attempt: undefined, digest: undefined }); } });
      case 'attach': { const f = a.files ? paths() : await choose({ properties: ['openFile', 'multiSelections'] }); return this.attach(str('id'), f); }
      case 'openCanva': { const i = this.project?.items.find((x) => x.id === str('id')); if (i?.type === 'canva' && i.url) this.canva.start(i.url); return; }
      case 'swapCanva': this.canva.swap(); return;
      case 'reloadLive': { const i = this.engine && this.project ? liveItem(this.engine, this.project) : null; if (!i) return; void this.output.setDark('crash', true, 0); this.dropPage(i.id); this.shown = ''; this.failedKey = ''; this.outError = null; this.stuck = false; this.push(); return this.pump(); }
      // running
      case 'check': return this.runCheck();
      case 'accept': return editItem((i) => { i.accepted = true; });
      case 'start': return this.start(a.window === true ? 'window' : 'screen', a.override === true, a.from ? { itemId: String((a.from as Place).itemId), slide: Math.max(0, Math.trunc(Number((a.from as Place).slide)) || 0) } : undefined);
      // Puts something on the big screen without leaving the editor. Without a second screen it uses a window.
      case 'present': {
        const f = a.from as Place | undefined, from = f ? { itemId: String(f.itemId), slide: Math.max(0, Math.trunc(Number(f.slide)) || 0) } : null, look = a.look === 'logo' || a.look === 'black' || a.look === 'test' ? a.look : null;
        if (!this.project || this.screen !== 'prepare' || (!from && !look)) return;
        if (!this.running) {
          this.jobs.setLive(true); this.updates.pause();
          await this.output.open(this.output.target(this.op.getBounds()) ? 'screen' : 'window');
          this.enterShow('prepare'); this.act({ t: 'start', from }); log('show.present');
          if (look) this.act({ t: 'panic', look });
          return;
        }
        if (from) {
          this.act({ t: 'jump', at: from });
          // Uncover only when the new picture is up, so the old one doesn't flash by.
          for (let i = 0; i < 80 && this.running && this.shown !== this.keyOf(this.engine!) && !this.outError; i++) await sleep(50);
          if (this.running && this.engine!.show.panic) this.act({ t: 'panic', look: this.engine!.show.look ?? 'black' });
          return;
        }
        return this.act({ t: 'panic', look: look! });
      }
      case 'view': {
        const to = str('to'); if (!this.running || (to !== 'prepare' && to !== 'show')) return;
        if (this.engine!.ui.interact) this.act({ t: 'interact' }); this.act({ t: 'preview', at: null }); this.editView.close(); this.typing = false; this.screen = to; return this.push();
      }
      case 'useWindow': if (this.engine?.show.active) { this.output.close(); await this.output.open('window'); this.shown = ''; this.lastMix = ''; await this.pump(); this.applyMix(); } return;
      case 'findScreen': return this.output.place();
      case 'resume': if (this.screen !== 'recover') return; await this.output.open(this.engine?.show.outputMode ?? 'screen'); this.enterShow(); return this.act({ t: 'resume' });
      case 'elsewhere': if (this.screen !== 'recover' || !this.engine) return; this.engine = { ...this.engine, show: { ...this.engine.show, active: false } }; this.save(true); this.output.close(); this.screen = 'prepare'; return this.push();
      case 'endShow': if (!this.engine?.show.active) return; this.act({ t: 'stop' }); this.save(true); this.leaveShow(); this.screen = 'prepare'; log('show.end'); return this.push();
      // app
      case 'theme': { const v = str('value'); if (v === 'light' || v === 'dark' || v === 'auto') { this.prefs.theme = v; void this.prefStore.save(this.prefs); } return this.push(); }
      case 'shortcut': { const c = str('cmd'), code = str('code', 40); if (!(c in DEFAULT_KEYS) || /^(Digit|Numpad\d|Escape|Control|Shift|Alt|Meta)/.test(code)) return false; const clash = Object.entries(this.prefs.shortcuts).find(([k, v]) => v === code && k !== c); if (clash) this.prefs.shortcuts[clash[0]] = this.prefs.shortcuts[c]; this.prefs.shortcuts[c] = code; void this.prefStore.save(this.prefs); this.push(); return true; }
      case 'resetShortcuts': this.prefs.shortcuts = { ...DEFAULT_KEYS }; void this.prefStore.save(this.prefs); return this.push();
      case 'diagnostics': { const f = a.file ? str('file') : (await dialog.showSaveDialog(this.op, { defaultPath: 'show-control-diagnostics.zip' })).filePath; if (f) { await this.diagnostics(f); this.say(en.ok.diagnostics); } return; }
      case 'textAction': { const w = this.op.webContents, go: Record<string, () => void> = { undo: () => w.undo(), redo: () => w.redo(), cut: () => w.cut(), copy: () => w.copy(), paste: () => w.paste(), selectAll: () => w.selectAll() }; return go[str('what')]?.(); }
      case 'pixels': return this.output.pixels;
      case 'lookForUpdate': return this.updates.look(true);
      case 'installUpdate': if (this.updates.state.kind === 'ready' && this.jobs.all.length) return this.say('Files are still being added. Update when they are done.'); return this.updates.install();
      case 'shape': {
        const v = str('value'); if ((v !== 'normal' && v !== 'squeezed') || v === this.output.shape) return;
        this.prefs.shape = v; void this.prefStore.save(this.prefs); this.output.setShape(v);
        // Pages are laid out anew for the other shape, from where they are now.
        const live = this.livePage(); if (live) { await this.readPage(live); void this.output.setDark('crash', true, 0); this.shown = ''; }
        for (const id of [...this.pages.keys()]) this.dropPage(id);
        this.failedKey = ''; this.push(); this.warm(); return this.pump();
      }
      case 'zoom': return this.zoom(Math.sign(num('step')));
      case 'dismiss': this.toast = null; return this.push();
      default: throw new Error('unknown command');
    }
  }
  private slidesOf(i: Item): { title: string; notes: string }[] | null {
    if (i.type === 'deck' || i.type === 'html') return i.slides;
    if (i.type === 'canva' && i.offline?.kind === 'deck') return i.offline.slides;
    return i.type === 'web' && i.fallback?.kind === 'deck' ? i.fallback.slides : null;
  }
  private async diagnostics(file: string) {
    const z = new yazl.ZipFile();
    z.addBuffer(Buffer.from(JSON.stringify({ app: app.getVersion(), electron: process.versions.electron, os: `${os.type()} ${os.release()} ${os.arch()}`, memoryGB: Math.round(os.totalmem() / 1e9), displays: Output.displays().map(({ width, height, primary }) => ({ width, height, primary })), gpu: app.getGPUFeatureStatus(), items: this.project?.items.map((i) => ({ type: i.type, tag: tagOf(i, this.project!) })) ?? [] }, null, 1)), 'system.json');
    for (const f of await fs.readdir(logDir()).catch(() => [] as string[])) z.addFile(path.join(logDir(), f), `logs/${f}`);
    z.end();
    await new Promise<void>((r, j) => z.outputStream.pipe(createWriteStream(file)).on('close', r).on('error', j));
  }
}
