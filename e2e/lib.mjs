import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { _electron } from 'playwright-core';

export const root = path.resolve('.');
export const media = (n) => path.join(root, 'samples/media', n);
export const deck = (n) => path.join(root, 'samples/decks', n);
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const results = [];
export function check(name, ok, detail = '') { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`); }
export async function until(fn, what, ms = 20000) { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error(`timed out: ${what}`); await wait(50); } }

export class App {
  constructor(name, exe = process.env.SC_EXE) { this.data = path.join(root, '.e2e', name); this.shots = path.join(root, '.e2e', 'shots'); this.exe = exe; mkdirSync(this.shots, { recursive: true }); }
  fresh() { rmSync(this.data, { recursive: true, force: true }); return this; }
  async launch() {
    const env = { ...process.env, SC_DATA: this.data, SC_TEST: '1' }; delete env.ELECTRON_RUN_AS_NODE;
    this.app = await _electron.launch(this.exe ? { executablePath: this.exe, env } : { args: ['.'], cwd: root, env });
    this.app.process().stderr?.on('data', (d) => { if (process.env.VERBOSE) process.stderr.write(d); });
    this.page = await until(async () => { for (const w of this.app.windows()) if (w.url().includes('operator')) return w; return null; }, 'operator window');
    this.page.on('pageerror', (e) => check(`no interface error: ${e.message}`, false));
    this.page.on('console', (m) => { if (m.type() === 'error') console.log('  console:', m.text().slice(0, 200)); });
    await this.page.waitForSelector('.app');
    await until(() => this.app.evaluate(() => !!globalThis.show), 'ready');
    return this;
  }
  /** Runs code in the main process with the controller as its first argument. */
  main(fn, arg) { return this.app.evaluate(new Function('e', 'arg', `return (${fn.toString()})(globalThis.show, arg, e)`), arg); }
  do(cmd, args = {}) { return this.page.evaluate(([cmd, args]) => window.bridge.call('op:do', { cmd, args }), [cmd, args]); }
  snap() { return this.do('snapshot'); }
  live() { return this.main((s) => ({ ...s.engine?.show, shown: s.shown, screen: s.screen, status: s.output.status, preview: s.engine?.ui.preview, digits: s.engine?.ui.digits, hint: s.engine?.ui.hint, error: s.outError })); }
  async idle(ms = 60000) { await wait(50); await until(async () => !(await this.snap()).jobs.length, 'background work', ms); }
  async shown(fn, what) { return until(async () => { const l = await this.live(); return l.shown && fn(l) ? l : null; }, what); }
  /** A real key press through the browser engine. `key` can be what an Arabic layout would type. */
  async key(code, key = code, target = 'operator') {
    await this.app.evaluate(({ webContents }, [code, key, target]) => {
      const w = webContents.getAllWebContents().find((x) => x.getURL().includes(target)), d = w.debugger; if (!d.isAttached()) d.attach();
      const vk = { Space: 32, Enter: 13, Backspace: 8, ArrowLeft: 37, ArrowRight: 39, Minus: 189, Equal: 187, Escape: 27, F1: 112, PageDown: 34, PageUp: 33 }[code] ?? (/^(Key|Digit)/.test(code) ? code.slice(-1).charCodeAt(0) : 0);
      const e = { code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
      return d.sendCommand('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...e }).then(() => d.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', ...e }));
    }, [code, key, target]);
    await wait(40);
  }
  /** Presses a key with Ctrl held. */
  async ctrl(k) { await this.main((s, k) => { for (const type of ['keyDown', 'keyUp']) s.op.webContents.sendInputEvent({ type, keyCode: k, modifiers: ['control'] }); }, k); await wait(150); }
  async kill() { const pid = this.app.process().pid; try { if (process.platform === 'win32') execSync(`taskkill /F /T /PID ${pid}`, { stdio: 'ignore' }); else process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } await wait(400); }
  async close() { await this.main((s) => { if (s.engine) s.engine.show.active = false; }).catch(() => {}); await this.app.close().catch(() => {}); }
  async shot(n) { const b = await this.main(async (s) => (await s.op.webContents.capturePage().catch(() => new Promise((r) => setTimeout(r, 400)).then(() => s.op.webContents.capturePage()))).resize({ width: 1280 }).toPNG().toString('base64')); (await import('node:fs')).writeFileSync(path.join(this.shots, `${n}.png`), Buffer.from(b, 'base64')); }
  /** What the big screen's own window shows, cover included. */
  async output(n) { const id = await this.main((s) => s.output.win.getMediaSourceId()); const b = await this.app.evaluate(async ({ desktopCapturer }, id) => { const x = (await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 960, height: 540 } })).find((x) => x.id.split(':')[1] === id.split(':')[1]); return x ? x.thumbnail.toPNG().toString('base64') : null; }, id); if (b && n) (await import('node:fs')).writeFileSync(path.join(this.shots, `${n}.png`), Buffer.from(b, 'base64')); return b; }
  /** No list, panel or page may need scrolling or run off the window. */
  overflow() {
    return this.page.evaluate(() => { const W = innerWidth, H = innerHeight, bad = []; if (document.documentElement.scrollHeight > H + 1 || document.documentElement.scrollWidth > W + 1) bad.push('page');
      for (const e of document.querySelectorAll('.app *')) { if (e.closest('[data-scroll] *, .mark') || e.tagName === 'OPTION') continue; const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; if (r.right > W + 1 || r.bottom > H + 1 || r.left < -1 || r.top < -1) bad.push(`${e.tagName}.${e.className} "${(e.textContent || '').slice(0, 30)}" ${Math.round(r.right)}x${Math.round(r.bottom)}`);
        if (e.matches('[data-inside]')) { const q = e.closest('section,footer').getBoundingClientRect(); if (r.right > q.right + 1 || r.left < q.left) bad.push(`cut off: ${e.textContent}`); }
        const p = e.parentElement?.getBoundingClientRect(); if (p && e.matches('section>*,.panel>*,.dialog>*') && (r.bottom > p.bottom + 1.5 || r.right > p.right + 1.5)) bad.push(`past box: ${e.tagName}.${e.className} "${(e.textContent || '').slice(0, 30)}"`); }
      return [...new Set(bad)].slice(0, 6); });
  }
  async size(w, h) { await this.main((s, [w, h]) => { s.op.unmaximize(); s.op.setContentSize(w, h); }, [w, h]); await wait(250); }
}
export function finish(name) { const bad = results.filter((r) => !r.ok); console.log(`\n${name}: ${results.length - bad.length} of ${results.length} passed`); process.exit(bad.length ? 1 : 0); }
export async function guard(app, fn) { try { await fn(); } catch (e) { check(`finished without stopping`, false, e.message.split('\n')[0]); console.log(e.stack); await app.shot('failure').catch(() => {}); console.log(JSON.stringify(await app.live().catch(() => null))); } finally { await app.close().catch(() => {}); } }
