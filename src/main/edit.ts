import path from 'node:path';
import { screen, session as sessions, WebContentsView, type BrowserWindow } from 'electron';
import type { HtmlItem } from '../shared/types';
import { JS } from './deckscript';
import { deckUrl, lockDown, preload } from './pages';
import { handleDeck } from './protocol';
import { sleep, within } from './util';

export interface Box { x: number; y: number; width: number; height: number }
/**
 * The deck itself, running silently inside the Prepare screen, so it is as sharp and as lively as on the big
 * screen. It uses its own storage and preview mode, so nothing done here reaches the show.
 */
export class EditView {
  private view: WebContentsView | null = null;
  private key = '';
  private slide = -1;
  private turn = 0;
  constructor(private win: () => BrowserWindow, private dir: () => string, private step: (d: 1 | -1) => void, private moved: (slide: number) => void, private menu: (at: { x: number; y: number }) => void) {}

  place(item: HtmlItem | null, slide: number, box: Box | null) {
    if (!item || !box || box.width < 40) return this.close();
    const key = `${item.id}|${item.dir}|${item.report?.testedAt ?? 0}`;
    if (key !== this.key) { this.close(); this.key = key; this.open(item, slide); }
    const v = this.view!;
    v.setBounds({ x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) });
    // Lay the page out as a full HD screen would, then shrink it to fit.
    v.webContents.setZoomFactor(Math.max(0.25, box.height / 1080));
    if (item.report?.presenter && slide !== this.slide) { this.slide = slide; void this.go(slide); }
  }
  private open(item: HtmlItem, slide: number) {
    const s = sessions.fromPartition(`edit-${item.id}`);
    lockDown(s, { testing: true }); handleDeck(s, item.id, () => path.join(this.dir(), item.dir));
    const v = (this.view = new WebContentsView({ webPreferences: { session: s, preload: preload('deck'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false } })), wc = v.webContents;
    v.setBackgroundColor('#000000'); wc.setAudioMuted(true);
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => { if (!e.url.startsWith(`showdeck://${item.id}/`)) e.preventDefault(); });
    wc.on('context-menu', () => { const w = this.win(), p = screen.getCursorScreenPoint(), b = w.getContentBounds(), z = w.webContents.getZoomFactor(); w.webContents.focus(); this.menu({ x: (p.x - b.x) / z, y: (p.y - b.y) / z }); });
    wc.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && !i.control && !i.alt && (i.code === 'ArrowRight' || i.code === 'ArrowLeft') && item.report?.presenter) { e.preventDefault(); this.step(i.code === 'ArrowRight' ? 1 : -1); } });
    wc.ipc.on('deck:event', async () => { const at = await this.run<number>(JS.current).catch(() => -1); if (this.view === v && Number.isInteger(at) && at >= 0 && at !== this.slide) { this.slide = at; this.moved(at); } });
    this.slide = slide; v.setVisible(!this.hidden); this.win().contentView.addChildView(v);
    void wc.loadURL(deckUrl(item, '?showdeck=preview')).then(() => { if (this.view === v && item.report?.presenter) void this.go(this.slide); }).catch(() => {});
  }
  /** Out of sight for a moment, but left running, so nothing in the deck starts over. */
  aside(on: boolean) { this.hidden = on; this.view?.setVisible(!on); }
  private hidden = false;
  private run<T>(code: string, ms = 2000) { const v = this.view; return v && !v.webContents.isDestroyed() ? within(v.webContents.executeJavaScript(code, true) as Promise<T>, ms) : Promise.reject(new Error('closed')); }
  private async go(slide: number) {
    const mine = ++this.turn;
    for (let i = 0; i < 60 && mine === this.turn && !(await this.run<boolean>(JS.isReady).catch(() => false)); i++) await sleep(80);
    if (mine === this.turn) await this.run(JS.goTo(slide), 5000).catch(() => {});
  }
  close() { const v = this.view; this.view = null; this.key = ''; this.slide = -1; this.turn++; if (!v) return; const w = this.win(); if (!w.isDestroyed()) w.contentView.removeChildView(v); if (!v.webContents.isDestroyed()) v.webContents.close(); }
}
