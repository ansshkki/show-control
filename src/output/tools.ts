// Hidden helper page: turns PDF pages into sharp images and makes thumbnails.
import * as pdfjs from 'pdfjs-dist';
pdfjs.GlobalWorkerOptions.workerSrc = 'app://ui/pdf.worker.mjs';

const bytes = async (c: OffscreenCanvas, type: string, quality?: number) => new Uint8Array(await (await c.convertToBlob({ type, quality })).arrayBuffer());
async function thumbOf(src: CanvasImageSource, w: number, h: number) {
  const k = Math.min(480 / w, 480 / h, 1), c = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
  const g = c.getContext('2d')!; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
  return bytes(c, 'image/jpeg', 0.82);
}
const ops: Record<string, (a: any, id: number) => Promise<unknown>> = {
  async image({ url }) {
    const b = await createImageBitmap(await (await fetch(url)).blob());
    const r = { width: b.width, height: b.height, thumb: await thumbOf(b, b.width, b.height) };
    b.close(); return r;
  },
  async pdf({ url, width }, id) {
    const doc = await pdfjs.getDocument({ url, isEvalSupported: false, cMapUrl: 'app://ui/cmaps/', cMapPacked: true, standardFontDataUrl: 'app://ui/fonts/pdf/', wasmUrl: 'app://ui/wasm/' } as any).promise;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n), one = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(width / one.width, (width * 9) / 16 / one.height) });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      await page.render({ canvas: c, viewport: vp, background: '#fff' } as any).promise;
      // JPEG is many times faster to write than WebP. Plain slides are smaller, and perfectly sharp, as PNG.
      const as = (type: string, q?: number) => new Promise<Blob>((r) => c.toBlob((b) => r(b!), type, q)), [jpg, png] = await Promise.all([as('image/jpeg', 0.95), as('image/png')]), blob = png.size < jpg.size * 1.4 ? png : jpg;
      await window.bridge.call('tools:page', { id, n, count: doc.numPages, ratio: one.width / one.height, ext: blob === png ? 'png' : 'jpg', image: new Uint8Array(await blob.arrayBuffer()), thumb: await thumbOf(c, c.width, c.height) });
      c.width = c.height = 0; page.cleanup();
    }
    await doc.loadingTask.destroy();
    return { pages: doc.numPages };
  }
};
window.bridge.on('tools', async ({ id, op, args }: { id: number; op: string; args: unknown }) => {
  try { window.bridge.send('tools:reply', { id, ok: true, data: await ops[op](args, id) }); } catch (e) { window.bridge.send('tools:reply', { id, ok: false, error: String((e as Error)?.message ?? e).slice(0, 300) }); }
});
window.bridge.send('tools:hello');
