// Runs beside untrusted HTML. It can only say "something changed"; it offers the page nothing.
import { ipcRenderer } from 'electron';
for (const name of ['change', 'ready']) window.addEventListener(`showdeck:${name}`, () => ipcRenderer.send('deck:event', name));
