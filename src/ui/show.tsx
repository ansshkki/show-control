import { useEffect, useState, type PointerEvent } from 'react';
import { contentOf, slideInfo } from '../shared/content';
import { en } from '../shared/en';
import { itemAfter, itemBefore, liveItem } from '../shared/engine';
import type { Item, Place, Snapshot } from '../shared/types';
import { act, clock, Icon, IconButton, keyName, Pic, run, sharpOf, LogoPic, Slider, thumbOf, useKept, useTick } from './lib';
import { Hide, soundMenu, stateOf, Switch } from './live';
import { Mirror } from './mirror';
import { addMenu, liveFileMenu, liveSlideMenu, openMenu, volumeMenu, type Menu } from './menu';
import { Music } from './music';
import { FileList, Film, Split } from './parts';
import { AllSlides } from './slides';

function Notes({ text }: { text: string }) {
  const [size, setSize] = useKept('notes', 16), set = (d: number) => setSize(Math.max(12, Math.min(40, size + d)));
  return <>
    <div className="head"><span className="grow">Notes</span><button className="ic" title="Smaller notes" aria-label="Smaller notes" onClick={() => set(-1)} style={{ fontSize: 11 }}>A</button><button className="ic" title="Larger notes" aria-label="Larger notes" onClick={() => set(1)} style={{ fontSize: 16 }}>A</button></div>
    <div className="scroll grow" data-scroll data-testid="notes" dir="auto" style={{ padding: '0 14px 12px', fontSize: size, lineHeight: 1.5, whiteSpace: 'pre-wrap', unicodeBidi: 'plaintext', textAlign: 'start', userSelect: 'text' }}>{text || <span className="m" style={{ fontSize: 13 }}>No notes</span>}</div>
  </>;
}

const Clocks = () => {
  const t = useTick(), [now, set] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => set(new Date()), 1000); return () => clearInterval(i); }, []);
  return <><span className="m" title="Time in this show">Show {clock(t.show)}</span><span className="m" title="Time in this file">File {clock(t.item)}</span><span className="b" style={{ fontSize: 15 }}>{`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`}</span></>;
};
const VideoBar = () => {
  const t = useTick(), left = t.duration - t.pos, soon = left < 10 && t.duration > 0;
  return <><span className="m s" style={{ flex: 'none' }}>{clock(t.pos)}</span><Slider label="Position" value={t.pos} max={Math.max(0.1, t.duration)} step={0.1} onChange={(pos) => void act({ t: 'seek', pos })} /><span className={`b ${soon ? 't-bad' : ''}`} data-testid="left" style={{ flex: 'none', minWidth: 58, textAlign: 'end', fontSize: soon ? 20 : 13 }}>-{clock(Math.ceil(left))}</span></>;
};

export function Show({ s, theme }: { s: Snapshot; theme: 'light' | 'dark' }) {
  const p = s.project!, e = s.engine!, live = e.show.live, K = s.shortcuts;
  const [wl, setWl] = useKept('w-left', 236), [wr, setWr] = useKept('w-right', 300), [hs, setHs] = useKept('h-strip', 132), [direct, setDirect] = useKept('direct', false), [ending, setEnding] = useState(false), [all, setAll] = useState(false);
  useEffect(() => window.bridge.on('slides', () => setAll((x) => !x)), []);
  const item = liveItem(e, p), fb = (i?: Item) => !!i && !!e.show.fallback[i.id];
  const content = item ? contentOf(item, fb(item)) : null, slides = item ? slideInfo(item, fb(item)) : [];
  const pv = e.ui.preview, pvItem = pv ? p.items.find((i) => i.id === pv.itemId) : undefined, after = itemAfter(e, p), before = itemBefore(e, p);
  const following = item && live && live.slide < slides.length - 1 ? { i: item, slide: live.slide + 1 } : after ? { i: after, slide: 0 } : null;
  const side = pvItem ? { i: pvItem, slide: pv!.slide } : following;
  const logoMode = e.show.look === 'logo', silent = p.settings.panic.endsWith('silent'), lost = s.output.status === 'disconnected';
  const timed = content?.kind === 'deck' && !!content.interval, canPlay = content?.kind === 'video' || content?.kind === 'html' || timed;
  const [word, color] = !lost && !e.show.panic && canPlay && !e.show.playing ? ['PAUSED', 'var(--net)'] : stateOf(s);
  const film = pvItem ?? item, filmSlides = film ? slideInfo(film, fb(film)) : [];
  const canInteract = content?.kind === 'html' || content?.kind === 'web', interact = e.ui.interact;
  const canBack = item && ((item.type === 'web' && item.fallback) || (item.type === 'canva' && item.online && item.offline));
  const notesOf = (i: Item, n: number) => [slideInfo(i, fb(i))[n]?.notes, i.notes].filter(Boolean).join('\n\n');
  const point = (type: string) => (ev: PointerEvent<HTMLDivElement>) => { if (!interact) return; const r = ev.currentTarget.getBoundingClientRect(); window.bridge.send('op:pointer', { type, x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height, button: ev.button === 2 ? 'right' : 'left' }); };
  // While the next file opens or fails, say what guests are really looking at.
  const behind = s.output.itemId && s.output.itemId !== live?.itemId ? p.items.find((i) => i.id === s.output.itemId) : undefined;
  const key = (c: string) => keyName(K[c]), hint = e.ui.hint && en.hint[e.ui.hint].replace(/\{(\w+)\}/g, (_, c) => key(c));
  const label = interact ? `Your clicks and typing go to the big screen. Ctrl+Shift+${key('panic')} hides it.` : e.ui.digits ? `Go to slide ${e.ui.digits}, then Enter` : hint ? hint : `${lost || e.show.panic ? 'Held for you: ' : behind ? 'Still on the big screen: ' : s.output.loading ? 'Getting ready: ' : 'On the big screen: '}${(behind ?? item)?.title ?? ''}`;
  const jump = (at: Place) => void act({ t: 'jump', at });
  const browse = (i: Item) => void act({ t: 'preview', at: i.id === live?.itemId ? null : { itemId: i.id, slide: 0 } });
  const pick = (n: number) => { const at = { itemId: film!.id, slide: n }; if (direct) jump(at); else void act({ t: 'preview', at }); };
  const vol = (which: 'music' | 'item' | 'master') => (value: number) => void act({ t: 'volume', which, value });

  const hideMenu: Menu = [{ label: e.show.panic ? 'Bring back' : 'Black', run: () => act({ t: 'panic', look: e.show.panic ? e.show.look ?? 'black' : 'black' }) }, !e.show.panic && !!p.settings.logo && { label: 'Logo', run: () => act({ t: 'panic', look: 'logo' }) }];
  const stageMenu: Menu = [{ label: 'Next', run: () => act({ t: 'next' }) }, { label: 'Previous', run: () => act({ t: 'prev' }) }, canPlay && { label: e.show.playing ? 'Pause' : 'Play', run: () => act({ t: 'togglePlay' }) }, { label: 'Next file', off: !after, run: () => act({ t: 'nextItem' }) }, { label: 'Back to before the last jump', off: !e.show.history.length, run: () => act({ t: 'back' }) }, null, canInteract && { label: 'Interact', on: interact, run: () => act({ t: 'interact' }) }, canInteract && { label: 'Reload the page', run: () => run('reloadLive') }, ...hideMenu, null, ...soundMenu(s)];
  const screenMenu: Menu = [...s.displays.map((d) => ({ label: `${d.label}, ${d.width} × ${d.height}`, on: d.current, off: s.displays.length > 1 && d.primary && !d.current, run: () => run('display', { id: d.id }) })), null, { label: 'Look for the screen again', run: () => run('findScreen') }];

  return <div className={`app ${theme}`}>
    <header>
      <Switch s={s} /><h1 className="cut" dir="auto" style={{ maxWidth: 180 }}>{p.name}</h1>
      <span role="status" className="pill" data-testid="state" style={{ background: color, color: lost ? '#fff' : word === 'LIVE' ? 'var(--onlive)' : 'var(--bg)' }}>{word}</span>
      <span className="cut grow" dir="auto" data-testid="label" style={{ color: hint || interact || e.ui.digits ? 'var(--net)' : undefined }}>{label}</span>
      {!s.online && <span className="b t-bad">No internet</span>}
      <span className={lost ? 't-bad b' : 'm'} onContextMenu={(x) => void openMenu(x, screenMenu)} title={s.output.display ? `${s.output.display.label}, ${s.output.display.width} × ${s.output.display.height}` : undefined}>{s.output.status === 'connected' ? 'Big screen connected' : s.output.status === 'window' ? 'Rehearsal window' : 'No big screen'}</span>
      <Clocks />
      <IconButton n={theme === 'dark' ? 'sun' : 'moon'} label={theme === 'dark' ? 'Light mode' : 'Dark mode'} onClick={() => run('theme', { value: theme === 'dark' ? 'light' : 'dark' })} />
      <button className="sec" onClick={() => setEnding(true)}>End show</button>
    </header>
    <main>
      <section aria-label="Files" className="pane" style={{ width: wl }}>
        <div className="head"><span className="grow">Files</span><IconButton n="plus" label="Add files" onClick={() => run('chooseFiles')} /></div>
        <FileList s={s} live={live?.itemId} state={word} selected={pvItem?.id} onPick={browse} onLive={(i) => jump({ itemId: i.id, slide: 0 })} onMenu={(x, i) => void openMenu(x, liveFileMenu(p, i, live?.itemId))} onBlank={(x) => void openMenu(x, addMenu())} />
      </section>
      <Split dir="v" label="Width of the file list" size={wl} set={setWl} start={236} min={170} max={380} />
      <section aria-label="Live" className="mid" style={{ display: 'flex', flexDirection: 'column' }}>
        <div className="fitbox"><div className="stage" onContextMenu={(ev) => { if (interact) ev.preventDefault(); else void openMenu(ev, stageMenu); }} onPointerDown={point('mouseDown')} onPointerUp={point('mouseUp')} onPointerMove={point('mouseMove')} onWheel={(ev) => { if (!interact) return; const r = ev.currentTarget.getBoundingClientRect(); window.bridge.send('op:pointer', { type: 'wheel', x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height, dx: ev.deltaX, dy: ev.deltaY }); }} style={{ ['--ring' as string]: interact ? 'var(--net)' : color, cursor: interact ? 'crosshair' : undefined }}>
          <Mirror still={item && thumbOf(p, item, live?.slide, fb(item))} />
          {e.show.endedBlack && <div className="over"><b>Finished. The screen is black.</b></div>}
          {e.show.panic && <div className="over" style={logoMode ? { background: '#17324D' } : undefined}>{logoMode && <LogoPic p={p} faint />}<b style={{ position: 'relative' }}>{e.show.look === 'test' ? 'The test picture is on the big screen' : logoMode ? 'Your logo is on the big screen' : 'The big screen is black'}</b><span style={{ position: 'relative' }}>{silent ? 'Guests hear nothing.' : 'Music keeps playing.'} Your place is kept.</span></div>}
          {lost && <div className="over" style={{ background: '#2B1412' }}><b>No big screen connected</b><span>The show is holding here. It continues by itself when you plug the screen in.</span><div className="row" style={{ marginTop: 6 }}><button style={{ background: '#fff', color: '#14181D' }} onClick={() => run('findScreen')}>Look again</button><button style={{ border: '1px solid #fff8' }} onClick={() => run('useWindow')}>Rehearse in a window</button></div></div>}
          {(s.output.error || s.stuck || (!s.online && canBack && content?.kind !== 'video' && content?.kind !== 'deck')) && !e.show.panic && !lost && <div role="alert" className="row" style={{ position: 'absolute', insetInline: 8, bottom: 8, background: '#B3261E', borderRadius: 6, padding: '6px 6px 6px 12px' }}><span className="grow b">{s.output.error ?? (s.stuck ? 'This page has stopped responding. Guests still see the last picture.' : 'Internet lost. Guests still see the last picture.')}</span>
            {canBack ? <button style={{ background: '#fff', color: '#14181D', fontWeight: 600 }} onClick={() => act({ t: 'useFallback', itemId: item!.id, on: true })}>Use offline copy <kbd>{key('fallback')}</kbd></button> : canInteract ? <button style={{ background: '#fff', color: '#14181D' }} onClick={() => run('reloadLive')}>Reload the page</button> : null}</div>}
        </div></div>
        <div className="tools"><div className="row" style={{ padding: '0 12px 8px', height: 38 }}>
          <IconButton n="prev" label="Previous slide" k={key('prev')} disabled={content?.kind !== 'html' && !before && !live?.slide} onClick={() => act({ t: 'prev' })} />
          <span className="s" style={{ minWidth: 52, textAlign: 'center' }} data-testid="count">{live && slides.length ? `${live.slide + 1} / ${slides.length}` : ''}</span>
          <IconButton n="next" label="Next slide" k={`${key('next')} or Space`} disabled={content?.kind !== 'html' && !after && (!slides.length || live!.slide >= slides.length - 1)} onClick={() => act({ t: 'next' })} />
          {canPlay && <IconButton n={e.show.playing ? 'pause' : 'play'} label={e.show.playing ? 'Pause' : 'Play'} k={key('togglePlay')} onClick={() => act({ t: 'togglePlay' })} />}
          {content?.kind === 'video' ? <VideoBar /> : <span className="grow" />}
          <IconButton n="undo" label="Back to before the last jump" k={key('back')} disabled={!e.show.history.length} onClick={() => act({ t: 'back' })} />
          <button className="quiet" disabled={!after} title={`Next file${after ? `: ${after.title}` : ''} (${key('nextItem')})`} aria-label="Next file" onClick={() => act({ t: 'nextItem' })}><Icon n="skip" /><span className="lab">Next file</span></button>
          {canInteract && <button aria-pressed={interact} title="Click and type on the big screen from here" style={interact ? { background: '#E8C35A', color: '#241A00', fontWeight: 600 } : undefined} className={interact ? '' : 'quiet'} aria-label="Interact" onClick={() => act({ t: 'interact' })}><Icon n="hand" /><span className="lab">Interact</span></button>}
          {item?.type === 'canva' && content?.kind === 'canva' && <button className="sec" onClick={() => run(s.canva ? 'swapCanva' : 'openCanva', { id: item.id })}>{s.canva ? 'Swap Canva windows' : 'Open Canva'}</button>}
          <Hide s={s} />
        </div></div>
      </section>
      <Split dir="v" flip label="Width of the notes" size={wr} set={setWr} start={300} min={210} max={520} />
      <section aria-label="Next and notes" className="pane" style={{ width: wr }}>
        <div className="head" data-testid="side" style={pvItem ? { color: 'var(--pvtext)' } : undefined}><span style={{ flex: 'none' }}>{pvItem ? 'Preview' : side ? 'Next' : 'End of show'}</span><span className="cut m grow" dir="auto" style={{ fontWeight: 400 }}>{side ? `${side.i.title}${slideInfo(side.i, fb(side.i)).length ? `, ${side.slide + 1}` : ''}` : ''}</span>{pvItem && <IconButton n="close" label="Close preview" onClick={() => act({ t: 'preview', at: null })} />}</div>
        <div style={{ padding: '0 12px' }}><div className="stage" onContextMenu={(x) => { if (side) void openMenu(x, liveSlideMenu(side.i, side.slide, false)); }} style={{ borderRadius: 4, outline: pvItem ? '2px dashed var(--pv)' : undefined, outlineOffset: 2 }}>{side && <Pic key={`${side.i.id}${side.slide}`} src={sharpOf(p, side.i, side.slide, fb(side.i))} first={thumbOf(p, side.i, side.slide, fb(side.i))} title={slideInfo(side.i, fb(side.i))[side.slide]?.title || side.i.title} />}</div>
          {pvItem && <button className="pv" style={{ width: '100%', marginTop: 8 }} onClick={() => act({ t: 'goLive' })}>Show on the big screen <kbd>Enter</kbd></button>}</div>
        <Notes text={pvItem ? notesOf(pvItem, pv!.slide) : item && live ? notesOf(item, live.slide) : ''} />
      </section>
    </main>
    <><Split dir="h" flip label="Height of the slides" size={hs} set={setHs} start={132} min={104} max={280} />
      <section aria-label="Slides" className="pane" style={{ height: hs }}>
        <div className="head" style={{ height: 28, fontWeight: 400 }}><b className="cut" dir="auto" style={{ maxWidth: '40%' }}>{film?.title}</b><span className="m">{filmSlides.length ? `${filmSlides.length} slides` : ''}{film && film.id !== live?.itemId ? `${filmSlides.length ? ', ' : ''}not on the big screen` : ''}</span>{film && <button className="sec" style={{ height: 22, fontSize: 12 }} title={`See every slide large and choose one. Guests don't see it. (${key('slides')})`} onClick={() => setAll(true)}>All slides <kbd>{key('slides')}</kbd></button>}<span className="grow" /><span className="m s">Click a slide to</span><span className="seg" role="group" aria-label="What a click on a slide does"><button aria-pressed={!direct} onClick={() => setDirect(false)} title="Look at it privately. Double-click shows it.">Preview</button><button aria-pressed={direct} onClick={() => setDirect(true)} title="Show it on the big screen at once">Show it</button></span></div>
        {film && !!filmSlides.length ? <Film p={p} item={film} fallback={fb(film)} live={film.id === live?.itemId ? live.slide : undefined} preview={pvItem?.id === film.id ? pv!.slide : undefined} state={word} color={color} onPick={pick} onLive={(n) => jump({ itemId: film.id, slide: n })} onMenu={(x, n) => void openMenu(x, liveSlideMenu(film, n, film.id === live?.itemId && n === live.slide))} /> : <div className="m row grow" style={{ justifyContent: 'center' }}>{film ? 'This file has no slides. The arrows go to the file before or after it.' : 'Choose a file on the left.'}</div>}
      </section></>
    <footer>
      <Music s={s} /><span className="grow" />
      {([['music', 'Music'], ['item', 'This file'], ['master', 'Everything']] as const).map(([k, l]) => <label key={k} className="row m s" onContextMenu={(x) => void openMenu(x, volumeMenu(vol(k), e.show.vol[k]))} title={`${l}, ${e.show.vol[k]}%`}>{l}<span style={{ width: 84 }}><Slider label={l} value={e.show.vol[k]} onChange={vol(k)} /></span></label>)}
      <IconButton n={e.show.vol.muted ? 'mute' : 'sound'} label={e.show.vol.muted ? 'Sound is off. Turn it on' : 'Mute everything'} aria-pressed={e.show.vol.muted} style={e.show.vol.muted ? { background: '#B3261E', color: '#fff' } : undefined} onClick={() => act({ t: 'mute' })} />
    </footer>
    {all && film && <AllSlides p={p} item={film} fallback={fb(film)} live={film.id === live?.itemId ? live.slide : undefined} picked={pvItem?.id === film.id ? pv!.slide : undefined} state={word} color={color} where="on the big screen" hint="Only you see this. Double-click or Enter shows a slide." extra={<Hide s={s} />}
      onPick={(n) => void act({ t: 'preview', at: { itemId: film.id, slide: n } })} onShow={(n) => { jump({ itemId: film.id, slide: n }); setAll(false); }} onOpen={(n) => { if (film.id !== live?.itemId || n !== live.slide) jump({ itemId: film.id, slide: n }); setAll(false); }}
      onFile={browse} onMenu={(x, n) => void openMenu(x, liveSlideMenu(film, n, film.id === live?.itemId && n === live.slide))} close={() => setAll(false)} />}
    {ending && <div className="veil"><div className="dialog" style={{ width: 340 }}><h2>End the show?</h2><p className="m">The big screen goes away and the music stops.</p><div className="row" style={{ justifyContent: 'end' }}><button className="sec" autoFocus onClick={() => setEnding(false)}>Keep going</button><button className="pri" onClick={() => run('endShow')}>End the show</button></div></div></div>}
  </div>;
}
