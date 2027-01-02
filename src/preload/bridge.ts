// Used only by the app's own pages. Exposes named channels, never ipcRenderer itself.
import { contextBridge, ipcRenderer, webUtils } from 'electron';
const OUT = /^(op|player|cover|audio|tools):[a-zA-Z]+$/;
contextBridge.exposeInMainWorld('bridge', {
  send: (ch: string, data?: unknown) => { if (OUT.test(ch)) ipcRenderer.send(ch, data); },
  call: (ch: string, data?: unknown) => (OUT.test(ch) ? ipcRenderer.invoke(ch, data) : Promise.reject(new Error('channel'))),
  on: (ch: string, fn: (data: unknown) => void) => {
    const h = (_: unknown, d: unknown) => fn(d);
    ipcRenderer.on(ch, h);
    return () => ipcRenderer.off(ch, h);
  },
  testing: !!process.env.SC_TEST,
  pathOf: (f: File) => webUtils.getPathForFile(f)
});
