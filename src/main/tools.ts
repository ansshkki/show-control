import { BrowserWindow } from 'electron';
import { preload } from './pages';

export interface PdfPage { n: number; count: number; ratio: number; ext: string; image: Uint8Array; thumb: Uint8Array }
/** The hidden helper page. Started when first needed and restarted if a broken file crashes it. */
export class Tools {
  private win: Promise<BrowserWindow> | null = null;
  private seq = 0;
  private calls = new Map<number, { ok(v: unknown): void; no(e: Error): void; page?: (p: PdfPage) => Promise<void> }>();

  private start() {
    return (this.win ??= new Promise<BrowserWindow>((res, rej) => {
      const w = new BrowserWindow({ show: false, webPreferences: { preload: preload('bridge'), sandbox: true, contextIsolation: true, backgroundThrottling: false } });
      const wc = w.webContents;
      wc.ipc.on('tools:hello', () => res(w));
      wc.ipc.on('tools:reply', (_e, m: { id: number; ok: boolean; data: unknown; error: string }) => { const c = this.calls.get(m.id); this.calls.delete(m.id); if (m.ok) c?.ok(m.data); else c?.no(new Error(m.error)); });
      wc.ipc.handle('tools:page', async (_e, p: PdfPage & { id: number }) => { const c = this.calls.get(p.id); if (!c) throw new Error('cancelled'); await c.page?.(p); });
      wc.on('render-process-gone', () => { this.win = null; this.calls.forEach((c) => c.no(new Error('crashed'))); this.calls.clear(); w.destroy(); });
      w.loadURL('app://ui/tools.html').catch(rej);
    }));
  }
  private async call<T>(op: string, args: object, page?: (p: PdfPage) => Promise<void>, signal?: AbortSignal): Promise<T> {
    const w = await this.start(), id = ++this.seq;
    return new Promise<T>((ok, no) => {
      this.calls.set(id, { ok: ok as (v: unknown) => void, no, page });
      signal?.addEventListener('abort', () => { if (this.calls.delete(id)) no(new Error('cancelled')); }, { once: true });
      w.webContents.send('tools', { id, op, args });
    });
  }
  image(url: string) { return this.call<{ width: number; height: number; thumb: Uint8Array }>('image', { url }); }
  pdf(url: string, width: number, page: (p: PdfPage) => Promise<void>, signal?: AbortSignal) { return this.call<{ pages: number }>('pdf', { url, width }, page, signal); }
  close() { void this.win?.then((w) => { if (!w.isDestroyed()) w.destroy(); }); this.win = null; }
}
