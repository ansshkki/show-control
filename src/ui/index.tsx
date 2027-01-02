import './operator.css';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { slideInfo } from '../shared/content';
import { liveItem } from '../shared/engine';
import type { Snapshot } from '../shared/types';
import { UpdateButton } from './parts';
import { clock, Dialog, IconButton, Pic, run, thumbOf, useSnapshot } from './lib';
import { openMenu } from './menu';
import { Menus } from './menus';
import { Help, Prepare } from './prepare';
import { Show } from './show';

function Home({ s, theme }: { s: Snapshot; theme: string }) {
  const [ren, setRen] = useState<{ id: string; name: string } | null>(null), [name, setName] = useState<string | null>(null), [gone, setGone] = useState<string | null>(null), dead = s.projects.find((p) => p.id === gone);
  return <div className={`app ${theme}`}>
    <header><h1 className="grow">Show Control</h1><IconButton n={theme === 'dark' ? 'sun' : 'moon'} label={theme === 'dark' ? 'Light mode' : 'Dark mode'} onClick={() => run('theme', { value: theme === 'dark' ? 'light' : 'dark' })} /></header>
    <div className="col grow" style={{ width: '100%', maxWidth: 760, margin: '0 auto', padding: '28px 20px 20px', gap: 14, minHeight: 0 }}>
      <div className="row"><h2 className="grow" style={{ fontSize: 20 }}>Your shows</h2><UpdateButton s={s} /><button className="sec" onClick={() => run('import')}>Open a show file</button><button className="pri" onClick={() => setName('')}>New show</button></div>
      <div className="scroll" data-scroll style={{ flex: '0 1 auto' }}>{s.projects.map((p) => <div key={p.id} onContextMenu={(e) => void openMenu(e, [{ label: 'Open', run: () => run('openProject', { id: p.id }) }, null, { label: 'Rename…', run: () => setRen({ id: p.id, name: p.name }) }, { label: 'Duplicate', run: () => run('duplicate', { id: p.id }) }, null, { label: 'Delete…', run: () => setGone(p.id) }])} className="row file" style={{ margin: 0, gap: 0 }}>
        <button style={{ flex: 1, minWidth: 0, height: 54 }} onClick={() => run('openProject', { id: p.id })}><span className="tiny" style={{ width: 68 }}>{p.thumb && <img src={`media://${p.id}/${p.thumb}`} alt="" />}</span><span className="grow"><b className="cut" dir="auto" style={{ display: 'block', textAlign: 'left' }}>{p.name}</b><span className="m s">{p.items} file{p.items === 1 ? '' : 's'}, opened {new Date(p.openedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</span></span><span className={`s ${p.check === 'issues' ? 't-net' : p.check === 'ready' ? 't-ok' : 'm'}`}>{p.check === 'issues' ? 'Something to fix' : p.check === 'ready' ? 'Ready when last checked' : 'Not checked yet'}</span></button>
        <button className="quiet" onClick={() => run('duplicate', { id: p.id })}>Duplicate</button><button className="quiet" onClick={() => setGone(p.id)}>Delete</button></div>)}</div>
      <div className="drop" style={{ flex: '1 0 90px', maxHeight: 220 }}><span>{s.projects.length ? 'Drop a .showpack file here' : 'Make a new show, or drop a .showpack file here'}</span><span className="s">The show is checked and copied to this computer. It never plays from a USB drive.</span>{s.jobs[0] && <><b>{s.jobs[0].label}, {Math.round(s.jobs[0].progress * 100)}%</b><button className="sec" onClick={() => run('cancelJob', { id: s.jobs[0].id })}>Cancel</button></>}</div>
    </div>
    {name !== null && <Dialog title="New show" onClose={() => setName(null)}><form className="col" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); void run('newProject', { name }); setName(null); }}><input type="text" dir="auto" aria-label="Name" placeholder="Name of the event" value={name} onChange={(e) => setName(e.target.value)} /><div className="row" style={{ justifyContent: 'end' }}><button type="button" className="sec" onClick={() => setName(null)}>Cancel</button><button className="pri">Create</button></div></form></Dialog>}
    {ren && <Dialog title="Rename the show" onClose={() => setRen(null)}><form className="col" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); void run('renameProject', ren); setRen(null); }}><input type="text" dir="auto" aria-label="New name" value={ren.name} onFocus={(e) => e.target.select()} onChange={(e) => setRen({ ...ren, name: e.target.value })} /><div className="row" style={{ justifyContent: 'end' }}><button type="button" className="sec" onClick={() => setRen(null)}>Cancel</button><button className="pri" disabled={!ren.name.trim()}>Rename</button></div></form></Dialog>}
    {dead && <Dialog title={`Delete ${dead.name}?`} onClose={() => setGone(null)}><p>The show and its copied files are removed from this computer. This can't be undone. Your original files stay where they are.</p><div className="row"><button className="pri grow" onClick={() => setGone(null)}>Keep it</button><button className="sec danger grow" onClick={() => { void run('deleteProject', { id: dead.id }); setGone(null); }}>Delete the show</button></div></Dialog>}
  </div>;
}
function Recover({ s, theme }: { s: Snapshot; theme: string }) {
  const p = s.project!, e = s.engine!, item = liveItem(e, p), live = e.show.live, slides = item ? slideInfo(item, e.show.fallback[item.id]) : [];
  useEffect(() => { const k = (x: KeyboardEvent) => { if (x.code === 'Enter' && !x.repeat) { x.preventDefault(); void run('resume'); } }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  const where = slides.length ? `slide ${live!.slide + 1} of ${slides.length}` : clock(e.show.pos), track = p.assets[p.music[e.show.music.index]];
  return <div className={`app ${theme}`} style={{ alignItems: 'center', justifyContent: 'center' }}><div style={{ width: 760, maxWidth: '92%', display: 'flex', gap: 32, alignItems: 'center' }}>
    <div className="col grow" style={{ gap: 12 }}><h1 style={{ fontSize: 22 }}>Your place was saved</h1><p className="m">The app closed unexpectedly. The big screen is black and silent, and nothing will play until you choose.</p>
      <button className="live" style={{ height: 38, fontSize: 14 }} onClick={() => run('resume')}>Resume from {slides.length ? `slide ${live!.slide + 1}` : where} <kbd>Enter</kbd></button><button className="sec" style={{ height: 32 }} onClick={() => run('elsewhere')}>Start elsewhere</button></div>
    <div className="col" style={{ width: 340 }}><div className="stage" style={{ borderRadius: 8 }}>{item && <Pic src={thumbOf(p, item, live?.slide, e.show.fallback[item.id])} title={item.title} />}</div><b dir="auto">{item?.title}, {where}</b><span className="m">Saved at {new Date(e.show.savedAt).toLocaleTimeString()}.{e.show.music.playing && track ? ` ${track.name.replace(/\.\w+$/, '')} will continue.` : ''}</span>{item?.type === 'html' && !item.report?.exactResume && <span className="t-net b">This page may restart from the beginning.</span>}</div>
  </div></div>;
}

function App() {
  const adding = useRef<HTMLElement | null>(null);
  const s = useSnapshot(), [help, setHelp] = useState(false), [over, setOver] = useState(false), [zoom, setZoom] = useState(0), [seen, setSeen] = useState(0), [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => { const m = matchMedia('(prefers-color-scheme: dark)'), f = () => setDark(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  useEffect(() => { let t = 0; const off = window.bridge.on('zoom', (z: number) => { setZoom(z); clearTimeout(t); t = window.setTimeout(() => setZoom(0), 1200); }); return () => { off(); clearTimeout(t); }; }, []);
  useEffect(() => window.bridge.on('help', () => setHelp((h) => !h)), []);
  // Shortcuts pause while a text box or a dialog is open. Ctrl+Shift+B always works.
  useEffect(() => { const tell = () => { const a = document.activeElement; window.bridge.send('op:typing', !!document.querySelector('.veil') || (a instanceof HTMLInputElement && !['range', 'checkbox'].includes(a.type)) || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement); }; const o = new MutationObserver(tell); o.observe(document.body, { childList: true, subtree: true }); addEventListener('focusin', tell); addEventListener('focusout', tell); tell(); return () => { o.disconnect(); removeEventListener('focusin', tell); removeEventListener('focusout', tell); }; }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (s?.screen !== 'prepare') return; const typing = document.activeElement?.matches('input[type=text],input[type=url],textarea'); if ((e.ctrlKey || e.metaKey) && !typing && (e.code === 'KeyZ' || e.code === 'KeyY')) { e.preventDefault(); void run(e.code === 'KeyY' || e.shiftKey ? 'redo' : 'undo'); } if (e.code === s.shortcuts.help) { e.preventDefault(); setHelp((h) => !h); } }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [s?.screen, s?.shortcuts]);
  const toast = s?.toast && s.toast.at !== seen ? s.toast : null;
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setSeen(toast.at), toast.kind === 'error' ? 12000 : 5000); return () => clearTimeout(t); }, [toast?.at]);
  if (!s) return null;
  const canDrop = s.screen !== 'recover';
  const theme = s.theme === 'auto' ? (s.screen === 'show' || dark ? 'dark' : 'light') : s.theme;
  const files = (e: DragEvent) => e.dataTransfer.types.includes('Files');
  return <div style={{ height: '100%', position: 'relative' }} className={`${over ? 'dropping' : ''} ${s.shape === 'squeezed' ? 'squeezed' : ''}`} onDragOver={(e) => { if (!files(e)) return; e.preventDefault(); const t = canDrop ? (e.target as HTMLElement).closest<HTMLElement>('[data-add]') : null; if (adding.current !== t) { adding.current?.classList.remove('adding'); t?.classList.add('adding'); adding.current = t; } setOver(canDrop && !t); }} onDragLeave={(e) => { if (e.relatedTarget) return; setOver(false); adding.current?.classList.remove('adding'); adding.current = null; }} onDrop={(e) => { if (!files(e)) return; e.preventDefault(); setOver(false); const group = adding.current?.dataset.add; adding.current?.classList.remove('adding'); adding.current = null; if (!canDrop) return; const list = [...e.dataTransfer.files].map((f) => window.bridge.pathOf(f)).filter(Boolean); const deck = document.querySelector<HTMLElement>('[data-deck]')?.dataset.deck; if (list.length) void (deck ? run('replaceDeck', { id: deck, file: list[0] }) : group ? run('addSlides', { id: group, files: list }) : run('addFiles', { files: list })); }}>
    {s.screen === 'home' && <Home s={s} theme={theme} />}{s.screen === 'recover' && <Recover s={s} theme={theme} />}{s.screen === 'prepare' && s.project && <Prepare s={s} theme={theme} />}{s.screen === 'show' && s.project && s.engine && <Show s={s} theme={theme} />}
    <Menus theme={theme} />
    {help && <div className={theme}><Help s={s} close={() => setHelp(false)} /></div>}
    {!!zoom && !toast && <div className={theme}><div className="toast" role="status" style={{ paddingInlineEnd: 14 }}>{zoom}%</div></div>}
    {toast && <div className={theme}><div className={`toast ${toast.kind}`} role="alert"><span>{toast.text}</span><button onClick={() => setSeen(toast.at)}>Close</button></div></div>}
  </div>;
}
createRoot(document.getElementById('root')!).render(<App />);
