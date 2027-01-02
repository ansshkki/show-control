import { useEffect, useRef, useState, type ReactNode } from 'react';
import { blocks, contentOf, slideInfo } from '../shared/content';
import { DEFAULT_KEYS, type Command } from '../shared/keys';
import type { CheckResult, DeckItem, HtmlItem, Item, Project, Snapshot } from '../shared/types';
import { Dialog, clock, LogoPic, Icon, IconButton, keyName, Pic, run, sharpOf, Slider, thumbOf, url, useDraft, useKept } from './lib';
import { LiveBar, stateOf, Switch } from './live';
import { addMenu, fileMenu, openMenu, slideMenu, trackMenu, type Point } from './menu';
import { Modes, trackName } from './music';
import { AllSlides } from './slides';
import { FileList, Film, Split, UpdateButton } from './parts';
import { slid, useSort } from './sort';

type Modal = 'end' | 'settings' | 'link' | 'export' | 'paste' | 'startAnyway' | null;
const set = (id: string, key: string) => (value: unknown) => void run('setItem', { id, key, value });

export function Header({ s, theme, mid, right }: { s: Snapshot; theme: string; mid?: ReactNode; right?: ReactNode }) {
  const name = useDraft(s.project!.name, (v) => void run('rename', { name: v }), s.project!.id);
  return <header>
    {s.engine?.show.active && <Switch s={s} />}
    <input type="text" aria-label="Show name" dir="auto" {...name} style={{ width: 210, border: '1px solid transparent', background: 'none', fontWeight: 600, paddingInline: 4, textAlign: 'left' }} />
    {mid}
    <div className="row" style={{ marginInlineStart: 'auto' }}>{right}<IconButton n={theme === 'dark' ? 'sun' : 'moon'} label={theme === 'dark' ? 'Light mode' : 'Dark mode'} onClick={() => run('theme', { value: theme === 'dark' ? 'light' : 'dark' })} /></div>
  </header>;
}

function MusicTab({ p, rename }: { p: Project; rename: (id: string) => void }) {
  const m = p.settings;
  const box = useRef<HTMLDivElement>(null), sort = useSort({ axis: 'y', pitch: 32, count: p.music.length, box, order: p.music.join(), move: (index, to) => void run('moveMusic', { index, to }) });
  return <div className="scroll grow" data-scroll ref={box} onContextMenu={(e) => void openMenu(e, [{ label: 'Add music…', run: () => run('chooseFiles') }])} style={{ padding: '0 10px 10px', display: 'flex', flexDirection: 'column' }}>
    {p.music.map((id, n) => { const a = p.assets[id]; return <div key={id + n} className="row" {...sort.bind(n)} onContextMenu={(e) => void openMenu(e, trackMenu(p, n, { rename: () => rename(id) }))} onDoubleClick={() => rename(id)} style={{ height: 32, flex: 'none', gap: 4, cursor: 'grab', background: 'var(--panel)', ...slid('y', sort.offset(n), sort.held === n, sort.active) }}><span className="m s" style={{ width: 16 }}>{n + 1}</span><span className="cut grow" dir="auto" style={{ textAlign: 'left' }}>{trackName(a?.name)}</span><span className="s m">{clock(a?.duration ?? 0)}</span><IconButton data-no-drag n="close" label={`Remove ${trackName(a?.name)}`} onClick={() => run('removeMusic', { index: n })} /></div>; })}
    {!p.music.length && <p className="m" style={{ padding: '6px 2px' }}>Drop music files here. They play behind the show.</p>}
    <div className="col" style={{ marginTop: 10, gap: 10 }}><Modes p={p} /><label className="f">Lower music by {m.duckAmount}% while a file has sound<Slider label="Lower music by" value={m.duckAmount} step={5} onChange={(value) => void run('setting', { key: 'duckAmount', value })} /></label></div>
  </div>;
}

/** The large picture while preparing: the real file, not a small copy of it. Decks run live and videos can be played. */
function Stage({ p, i, n, covered }: { p: Project; i: Item; n: number; covered: boolean }) {
  const box = useRef<HTMLDivElement>(null), c = contentOf(i, true), html = i.type === 'html';
  useEffect(() => {
    if (!html) return;
    let last = '';
    // The deck is a separate layer over this window, so it is told where this frame is.
    const tell = () => { const r = box.current?.getBoundingClientRect(), hide = covered || !r || !!document.querySelector('.veil'), m = hide ? null : { id: i.id, slide: n, box: { x: r!.x, y: r!.y, width: r!.width, height: r!.height } }, k = JSON.stringify([m, i.report?.testedAt, i.type === 'html' && i.dir, innerWidth]); if (k !== last) { last = k; window.bridge.send('op:edit', m); } };
    tell(); const t = setInterval(tell, 120); addEventListener('resize', tell);
    return () => { clearInterval(t); removeEventListener('resize', tell); };
  }, [html, i, n, covered]);
  useEffect(() => () => window.bridge.send('op:edit', null), [i.id]);
  return <div className="stage" ref={box} data-testid="stage" style={{ borderRadius: html ? 0 : 5, width: 'min(100cqw, calc(100cqh * var(--ar, 16 / 9)))' }}>
    {c.kind === 'video' && !p.assets[c.asset]?.problem ? <video key={p.assets[c.asset]?.path} src={url(p, p.assets[c.asset]?.path)} poster={thumbOf(p, i, 0, true)} controls controlsList="nodownload nofullscreen noremoteplayback" disablePictureInPicture preload="auto" /> : <Pic src={sharpOf(p, i, n, true)} first={thumbOf(p, i, n, true)} title={i.title} />}</div>;
}
/** Slides that change by themselves. */
function AutoPlay({ i }: { i: DeckItem }) {
  const [secs, setSecs] = useState(String(i.interval ?? 5)), on = i.interval !== null, put = (v: number | null) => set(i.id, 'interval')(v);
  useEffect(() => { if (i.interval !== null) setSecs(String(i.interval)); }, [i.interval]);
  return <div className="row"><label className="row"><input type="checkbox" checked={on} onChange={(e) => put(e.target.checked ? Math.max(1, Number(secs) || 5) : null)} />Change by itself every</label><input type="number" aria-label="Seconds for each slide" min={1} max={3600} value={secs} disabled={!on} onChange={(e) => { setSecs(e.target.value); const v = Number(e.target.value); if (on && v >= 1 && v <= 3600) put(v); }} style={{ width: 58, height: 26, background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: 5, paddingInline: 6 }} /><span>seconds</span>{on && <span className="m">{i.end === 'loop' ? 'and start again at the end' : ''}</span>}</div>;
}

function Details({ p, i, n, pick: setSlide, step, ends, covered, menu, openDeck, openPaste, openAll, allKey }: { openAll: () => void; allKey: string; p: Project; i: Item; n: number; pick: (n: number) => void; step: (d: 1 | -1) => void; ends: { l: boolean; r: boolean }; covered: boolean; menu: (e: React.MouseEvent, slide: number) => void; openDeck: () => void; openPaste: () => void }) {
  const slides = slideInfo(i);
  const title = useDraft(i.title, set(i.id, 'title'), i.id);
  const notes = useDraft(slides.length ? slides[n].notes : i.notes, (v) => (slides.length ? void run('setSlide', { id: i.id, slide: n, key: 'notes', value: v }) : set(i.id, 'notes')(v)), `${i.id}:${n}`);
  const address = useDraft('url' in i ? i.url : '', (v) => { if (URL.canParse(v)) set(i.id, 'url')(v); }, i.id);
  const spare = i.type === 'canva' ? i.offline : i.type === 'web' ? i.fallback : null;
  return <>
    <div className="row"><input type="text" aria-label="Title" dir="auto" {...title} style={{ fontWeight: 600 }} />{slides.length > 1 && <button className="sec" title={`See every slide large (${allKey})`} onClick={openAll}>All slides <kbd>{allKey}</kbd></button>}<button className="danger" onClick={() => run('removeItem', { id: i.id })}>Remove</button></div>
    <div onContextMenu={(e) => menu(e, n)} style={{ flex: '1 1 0', minHeight: 90, containerType: 'size', display: 'flex', justifyContent: 'center' }}><Stage p={p} i={i} n={n} covered={covered} /></div>
    {/* Always the same height, so the picture above never changes size between files. */}
    <div className="col scroll" data-scroll data-testid="details" style={{ flex: 'none', height: 'clamp(190px, 54%, 336px)' }}>
    {(slides.length > 1 || i.type === 'deck') && <div className="pane" data-add={i.type === 'deck' ? i.id : undefined} style={{ height: 104, flex: 'none', borderRadius: 6 }}><Film p={p} item={i} preview={n} onPick={setSlide} edit={i.type === 'deck'} onStep={step} ends={ends} onMenu={menu} /></div>}
    {i.type === 'deck' && <div className="row" style={{ minHeight: 28 }}><AutoPlay key={i.id} i={i} /><span className="grow" /><span className="m s">{n + 1} of {slides.length}</span></div>}
    {i.type === 'html' && <div className="row" style={{ background: 'var(--panel)', borderRadius: 6, padding: '6px 8px 6px 12px' }}><span className="grow">{i.report?.presenter ? <><b className="t-ok">✓ Presenter ready</b> <span className="m">{i.report.exactResume ? 'Exact resume' : 'May restart after closing'}</span></> : <><b>Basic mode</b> <span className="m">Plays, without full presenter view</span></>}</span><button className="sec" onClick={openDeck}>Set up presenter view</button></div>}
    {(i.type === 'canva' || i.type === 'web') && <div className="row" style={{ background: 'var(--panel)', borderRadius: 6, padding: '6px 8px 6px 12px' }}><span className="grow">{spare ? <b>{i.type === 'canva' ? (i.online ? 'Playing online, offline copy ready' : 'Playing the offline copy') : 'Fallback ready'}</b> : <span className="m">{i.type === 'canva' ? 'Download it from Canva as MP4 or PDF, then add it here.' : 'Add a video or image for when the internet drops.'}</span>}</span>
      {i.type === 'canva' && spare && !i.stale && <button className="sec" onClick={() => set(i.id, 'stale')(true)}>I changed this design</button>}
      {i.type === 'canva' && spare && <button className="sec" onClick={() => set(i.id, 'online')(!i.online)}>{i.online ? 'Play offline' : 'Play online'}</button>}
      {i.type === 'canva' && <button className="sec" onClick={() => run('openCanva', { id: i.id })}>Open Canva</button>}
      <button className="sec" onClick={() => run('attach', { id: i.id })}>{spare ? 'Replace copy' : 'Add offline copy'}</button></div>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '6px 10px', alignItems: 'end' }}>
      <label className="f">When it ends<select value={i.end} onChange={(e) => set(i.id, 'end')(e.target.value)}><option value="hold">Hold</option><option value="black">Black</option><option value="loop">Loop</option><option value="next">Next item</option></select></label>
      <label className="f">Transition in<select value={i.transition} onChange={(e) => set(i.id, 'transition')(e.target.value)}><option value="fade">Fade</option><option value="cut">Cut</option><option value="black">Fade through black</option></select></label>
      {'fit' in i ? <label className="f">Picture<select value={i.fit} onChange={(e) => set(i.id, 'fit')(e.target.value)}><option value="contain">Show all</option><option value="cover">Fill screen</option></select></label> : <span />}
      {i.type !== 'deck' && <label className="f">Volume, {i.volume}%<Slider label="Volume" value={i.volume} onChange={set(i.id, 'volume')} /></label>}
    </div>
    {'url' in i && <label className="f">Address<input type="url" {...address} /></label>}
    <div className="row"><span className="m grow">{slides.length ? `Private notes for slide ${n + 1}` : 'Private notes'}</span>{slides.length > 1 && <button className="quiet" onClick={openPaste}>Paste notes for all slides</button>}{i.type !== 'deck' && <label className="row"><input type="checkbox" checked={i.duck} onChange={(e) => set(i.id, 'duck')(e.target.checked)} />Lower music here</label>}</div>
    <textarea aria-label="Private notes" dir="auto" {...notes} placeholder="Only you see these during the show" style={{ flex: '1 0 60px' }} />
    </div>
  </>;
}

const LEVEL = { ok: 't-ok', warn: 't-old', net: 't-net', bad: 't-bad' } as const, MARK = { ok: '✓', warn: '!', net: '◌', bad: '✕' } as const;
const FIX = { convert: 'Convert', accept: 'Accept', addCopy: 'Add new copy', display: 'Choose screen', retest: 'Open', copyLocal: 'Copy' } as const;
function Check({ s, pick, open }: { s: Snapshot; pick: (id: string) => void; open: (m: Modal | 'deck') => void }) {
  const p = s.project!, r = s.check?.results ?? [], order = { bad: 0, net: 1, warn: 2, ok: 3 };
  // Something already accepted or fixed disappears at once, without waiting for another full check.
  const solved = (x: CheckResult) => { const i = p.items.find((y) => y.id === x.itemId); return !!x.itemId && (!i || (x.fix === 'accept' && !blocks(i, p)) || (x.fix === 'convert' && s.tags[i.id] !== 'bad') || (x.fix === 'addCopy' && s.tags[i.id] !== 'old')); };
  const list = r.filter((x) => x.level !== 'ok' && !solved(x)).sort((a, b) => order[a.level] - order[b.level]);
  const stop = list.filter((x) => x.level === 'bad' || x.level === 'net').length, passed = !!s.check && !s.checkStale && !stop;
  const fix = (x: CheckResult) => { if (x.itemId) pick(x.itemId); if (x.fix === 'convert' || x.fix === 'accept') void run(x.fix, { id: x.itemId }); if (x.fix === 'addCopy') void run('attach', { id: x.itemId }); if (x.fix === 'display') open('settings'); if (x.fix === 'retest') open('deck'); };
  const good = r.filter((x) => x.level === 'ok');
  return <>
    <div className="row"><h2 className="grow" data-testid="headline">{s.checking ? 'Checking every file' : !s.check ? 'Not checked yet' : stop ? `${stop} thing${stop > 1 ? 's' : ''} to fix` : s.checkStale ? 'Changed since the last check' : 'Ready for the show'}</h2><button className="sec" disabled={s.checking || !p.items.length || s.engine?.show.active} title={s.engine?.show.active ? 'Take the show off the big screen first' : undefined} onClick={() => run('check')}>{s.check ? 'Check again' : 'Check show'}</button></div>
    <div className="scroll grow col" data-scroll style={{ gap: 6 }}>
    {s.checking && <div className="bar"><i style={{ width: '40%' }} /></div>}
    {!s.check && !s.checking && <p className="m">Check show opens every file, plays parts of every video and tests the big screen and sound. It plays a short beep.</p>}
    {list.map((x) => <div key={x.id} className="row" style={{ background: 'var(--raise)', borderRadius: 6, padding: '8px 10px', gap: 10, flex: 'none' }}><div className="grow"><b className={`${LEVEL[x.level]}`} dir="auto">{MARK[x.level]} {x.title}</b><div className="m">{x.detail}</div></div>{x.fix && <button className="pri" onClick={() => fix(x)}>{FIX[x.fix]}</button>}</div>)}
    {!!good.length && <div className="m s" style={{ lineHeight: 1.5 }}>{good.map((g) => <div key={g.id} className="cut">✓ {g.title}{g.id === 'display:' ? `, ${g.detail}` : ''}</div>)}</div>}
    </div>
    <div className="row">
      <button className="sec" style={{ height: 34 }} disabled={!p.items.length} onClick={() => run('start', { window: true })}>Rehearse</button>
      <button className={`grow ${passed ? 'live' : 'sec'}`} disabled={!passed} style={{ height: 34, fontWeight: 600 }} onClick={() => run('start')}>Start show</button></div>
    {!passed && !!p.items.length && <button className="quiet" onClick={() => open('startAnyway')}>{stop ? `Start anyway with ${stop} unresolved` : 'Start without checking'}</button>}
  </>;
}

const CHECKS: Record<string, [string, string]> = { ready: ['The file has the app controls', 'The app controls were not found or never became ready'], members: ['Slides and notes are listed', 'Some of the controls or the slide list are missing'], slides: ['Every slide opens correctly', 'does not open correctly'], steps: ['Next and previous work', 'Next or previous does not work'], json: ['Its position can be saved', 'Its position can\'t be saved'], quiet: ['Private preview is silent', 'Private preview makes sound or contacts a server'], resume: ['It returns to the same place after closing', 'It does not return to the same place after closing'] };
export function DeckSetup({ s, i, theme, back }: { s: Snapshot; i: HtmlItem; theme: 'light' | 'dark'; back: () => void }) {
  const [copied, setCopied] = useState(false), r = i.attempt ?? i.report, failed = !!i.attempt, testing = s.jobs.find((j) => j.itemId === i.id), basic = !failed && !i.report?.presenter;
  useEffect(() => setCopied(false), [i.attempt]);
  const rows = (r?.checks ?? []).filter((c, n, all) => all.findIndex((x) => x.id === c.id) === n || (c.id === 'slides' && !c.ok)).slice(0, 8), more = (r?.checks.filter((c) => !c.ok).length ?? 0) - rows.filter((c) => !c.ok).length;
  const step = (n: number, t: string, d: string, b: ReactNode) => <li className="row" style={{ background: 'var(--panel)', borderRadius: 8, padding: 14, gap: 14 }}><span aria-hidden="true" className="m b" style={{ fontSize: 20, width: 16 }}>{n}</span><div className="grow"><b style={{ fontSize: 14 }}>{t}</b><div className="m">{d}</div></div>{b}</li>;
  const W = { width: 130 };
  return <div className={`app ${theme}`} data-deck={i.id}><Header s={s} theme={theme} mid={<button className="sec" onClick={back}>Back to show order</button>} />
    <main style={{ gap: 18, padding: 18 }}>
      <section className="col grow" style={{ gap: 14 }}>
        <h2 style={{ fontSize: 19 }} dir="auto">Set up presenter view for {i.title}</h2>
        <p className="m">It plays already. These steps add slide thumbnails, notes and jumping. Your original file is always kept.</p>
        <ol className="col" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {step(1, failed ? 'Copy the fix prompt' : 'Copy the prompt', failed ? 'It explains every problem that was found.' : 'It tells the AI exactly what to add and what to leave alone.', <button className="pri" style={W} onClick={async () => { if (await run('copyPrompt', { id: i.id })) setCopied(true); }}>{copied ? 'Copied' : failed ? 'Copy fix prompt' : 'Copy prompt'}</button>)}
          {step(2, 'Paste it into any AI', 'Attach this HTML file, then save the complete file it gives back.', <button className="sec" style={W} onClick={() => run('showDeckFile', { id: i.id })}>Show my file</button>)}
          {step(3, 'Drop the new file here', 'It is tested in private before it replaces anything.', <button className="sec" style={W} onClick={() => run('replaceDeck', { id: i.id })}>Choose new file</button>)}
        </ol></section>
      <section role="status" className="pane scroll" data-scroll style={{ width: 360, padding: 16, gap: 10, borderRadius: 8 }}>
        {testing ? <><h2>Testing in private</h2><div className="bar"><i style={{ width: `${testing.progress * 100}%` }} /></div></> : <>
          <b className={failed ? 't-bad' : basic ? 't-net' : 't-ok'} style={{}}>{failed ? 'Not ready yet' : basic ? 'Basic mode' : 'Presenter ready'}</b>
          <h2>{failed ? 'The new file has problems' : basic ? 'Plays, without full presenter view' : i.report!.exactResume ? 'Everything works, and it resumes exactly' : 'Everything works, but it may restart after closing'}</h2>
          {!basic && <ul className="col" style={{ listStyle: 'none', gap: 6 }}>{rows.map((c, n) => <li key={n} className="row" style={{ alignItems: 'start' }}><b className={c.ok ? 't-ok' : 't-bad'}>{c.ok ? '✓' : '✕'}</b><span>{c.ok ? CHECKS[c.id][0] : c.id === 'slides' ? `Slide ${c.slide} ${CHECKS.slides[1]}` : CHECKS[c.id][1]}</span></li>)}{more > 0 && <li className="m">and {more} more</li>}</ul>}
          {!!i.external.length && <p className="t-net">◌ It loads {i.external.length} file{i.external.length > 1 ? 's' : ''} from the internet, so it needs a connection.</p>}
          <p className="m" style={{ marginTop: 'auto' }}>{failed ? 'The show still uses the working file.' : basic ? 'You can type notes in the app and run it as it is.' : 'The test can\'t check every part of a game. Play it once in rehearsal.'}</p>
          <div className="row"><button className="sec grow" onClick={() => run('retest', { id: i.id })}>Test again</button>{i.backup && <button className="sec grow" onClick={() => run('originalDeck', { id: i.id })}>Use the original file</button>}</div></>}
      </section></main></div>;
}

function Settings({ s, close }: { s: Snapshot; close: () => void }) {
  const p = s.project!, logo = p.settings.logo ? p.assets[p.settings.logo] : null, coming = s.jobs.find((j) => j.itemId === 'logo');
  return <Dialog title="Show settings" onClose={close} width={440}>
    <label className="f">Big screen<select value={s.output.display?.id ?? ''} onChange={(e) => run('display', { id: Number(e.target.value) })}>{!s.output.display && <option value="">No second screen connected</option>}{s.displays.map((d) => <option key={d.id} value={d.id} disabled={s.displays.length > 1 && d.primary && !d.current}>{d.label}, {d.width} × {d.height}{d.primary ? ', this laptop' : ''}</option>)}</select></label>
    <label className="f">Shape of the big screen<select aria-label="Shape of the big screen" value={s.shape} onChange={(e) => run('shape', { value: e.target.value })}><option value="normal">Normal</option><option value="squeezed">4:3 screen that squeezes a wide picture</option></select></label>
    <div className="row"><span className="m s grow">{s.shape === 'squeezed' ? 'Everything is stretched on purpose, in the rehearsal window too, so the 4:3 screen shows it in its true proportions. This is kept for every show on this computer.' : 'Choose 4:3 only if pictures look pressed together on the big screen.'}</span><button className="sec" onClick={() => run('present', { look: 'test' })}>{s.engine?.show.active && s.engine.show.panic && s.engine.show.look === 'test' ? 'Hide test picture' : 'Show test picture'}</button></div>
    <label className="f">While the big screen is hidden<select value={p.settings.panic.endsWith('silent') ? 'black-silent' : 'black-music'} onChange={(e) => run('setting', { key: 'panic', value: e.target.value })}><option value="black-silent">Everything is silent</option><option value="black-music">Music continues</option></select></label>
    <div className="row" style={{ alignItems: 'end' }}><div className="stage" style={{ width: 150, borderRadius: 5, flex: 'none' }}>{logo ? <LogoPic p={p} /> : <div className="over s">No logo yet</div>}</div><div className="col grow" style={{ gap: 6 }}>{logo && <label className="f">Logo size<select value={p.settings.logoFit ?? 'cover'} onChange={(e) => run('setting', { key: 'logoFit', value: e.target.value })}><option value="cover">Fill the screen</option><option value="contain">Show all of it</option><option value="small">Small, in the middle</option></select></label>}<div className="row"><button className="sec" disabled={!!coming} title="A picture, or a video that plays over and over without sound" onClick={() => run('logo')}>{coming ? (coming.progress || !s.engine?.show.active ? `Getting ready, ${Math.round(coming.progress * 100)}%` : 'Waiting for the show to end') : logo ? 'Change logo' : 'Choose picture or video'}</button>{logo && <button className="quiet" onClick={() => run('setting', { key: 'removeLogo' })}>Remove</button>}</div></div></div>
    <p className="m s">{keyName(s.shortcuts.panic)} always makes the screen plain black. {keyName(s.shortcuts.logo)} shows the logo.</p>
    <label className="f">Music fades over {p.settings.music.fade} seconds<Slider label="Music fade" value={p.settings.music.fade} max={6} step={0.5} onChange={(value) => void run('setting', { key: 'fade', value })} /></label>
    <div className="row"><span className="m s grow">Version {s.version}. {{ idle: '', looking: 'Looking for a newer one…', latest: 'This is the newest.', failed: 'Could not look for a newer one. Check the internet.', loading: 'A newer one is on its way.', ready: 'A newer one is ready.', page: 'There is a newer one.' }[s.update.kind]}</span>{'version' in s.update ? <UpdateButton s={s} /> : <button className="sec" disabled={s.update.kind === 'looking' || s.engine?.show.active} onClick={() => run('lookForUpdate')}>Check for updates</button>}</div>
    <div className="row"><button className="quiet grow" onClick={() => run('diagnostics')}>Export diagnostics</button><button className="pri" onClick={close}>Done</button></div>
  </Dialog>;
}
const NAMES: Record<Command, string> = { nextItem: 'Next file', next: 'Next slide or step, also Space', prev: 'Previous slide or step', togglePlay: 'Play or pause', panic: 'Black on the big screen', logo: 'Logo on the big screen', enter: 'Send the preview live, or confirm a number', back: 'Return to before the last jump', music: 'Play or pause music', musicDown: 'Music down', musicUp: 'Music up', fallback: 'Use the offline copy', help: 'This list', slides: 'See all slides, large' };
export function Help({ s, close }: { s: Snapshot; close: () => void }) {
  const [edit, setEdit] = useState<string | null>(null), live = s.screen === 'show';
  useEffect(() => { if (!edit) return; const k = async (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); if (e.code !== 'Escape') await run('shortcut', { cmd: edit, code: e.code }); setEdit(null); }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true); }, [edit]);
  return <Dialog title="Keyboard" onClose={() => !edit && close()} width={600}>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 24px' }}>{(Object.keys(DEFAULT_KEYS) as Command[]).map((c) => <div key={c} className="row"><span className="grow">{NAMES[c]}</span><button className="sec" disabled={live} style={{ minWidth: 74 }} onClick={() => setEdit(c)}>{edit === c ? 'Press a key' : keyName(s.shortcuts[c])}</button></div>)}<div className="row"><span className="grow">Make everything larger, smaller, normal</span><b>Ctrl + - 0</b></div><div className="row"><span className="grow">Type a slide number</span><b>0 to 9</b></div><div className="row"><span className="grow">Hide the screen from anywhere</span><b>Ctrl Shift {keyName(s.shortcuts.panic)} or {keyName(s.shortcuts.logo)}</b></div></div>
    <p className="m">{live ? 'You can change keys when no show is running.' : 'Click a key to change it. Keys work by position, so they are the same on an Arabic keyboard.'}</p>
    <div className="row"><button className="quiet grow" disabled={live} onClick={() => run('resetShortcuts')}>Reset all keys</button><button className="pri" onClick={close}>Done</button></div></Dialog>;
}

export function Prepare({ s, theme }: { s: Snapshot; theme: 'light' | 'dark' }) {
  const p = s.project!, [selId, pick] = useState<string | null>(null), [tab, setTab] = useState<'items' | 'music'>('items'), [modal, open] = useState<Modal | 'deck'>(null), [text, setText] = useState(''), count = useRef(p.items.length), known = useRef(new Set(p.items.map((i) => i.id)));
  const sel = p.items.find((i) => i.id === selId) ?? p.items[0];
  useEffect(() => { if (p.items.length > count.current) { const fresh = p.items.find((i) => !known.current.has(i.id)) ?? p.items[p.items.length - 1]; pick(fresh.id); setTab('items'); } count.current = p.items.length; known.current = new Set(p.items.map((i) => i.id)); }, [p.items.length]);
  const [place, setPlace] = useState({ id: '', slide: 0 }), slides = sel ? slideInfo(sel).length : 0, n = sel && place.id === sel.id ? Math.min(place.slide, Math.max(0, slides - 1)) : 0, at = sel ? p.items.indexOf(sel) : -1;
  const show = (i: Item | undefined, slide: number) => { if (!i) return; pick(i.id); setPlace({ id: i.id, slide }); setTab('items'); };
  // Past the last slide comes the next file, and before the first one the end of the previous file.
  const step = (d: 1 | -1) => { if (sel && slides && n + d >= 0 && n + d < slides) return show(sel, n + d); const to = p.items[at + d]; if (to) show(to, d > 0 ? 0 : Math.max(0, slideInfo(to).length - 1)); };
  const go = useRef({ step, show }); go.current = { step, show };
  const ends = { l: n > 0 || at > 0, r: n < slides - 1 || at < p.items.length - 1 };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || document.querySelector('.veil,.all,.menus') || t.matches?.('input:not([type=checkbox]),textarea,select,video,[role=separator]')) return;
      if (e.code === 'ArrowRight' || e.code === 'ArrowLeft' || e.code === 'PageDown' || e.code === 'PageUp') { e.preventDefault(); go.current.step(e.code === 'ArrowRight' || e.code === 'PageDown' ? 1 : -1); }
      if (e.code === 'ArrowDown' || e.code === 'ArrowUp') { e.preventDefault(); const q = now.current; go.current.show(q.items[q.at + (e.code === 'ArrowDown' ? 1 : -1)], 0); }
    };
    addEventListener('keydown', k); const offs = [window.bridge.on('edit:step', (d) => go.current.step(d)), window.bridge.on('edit:slide', (s) => { const q = now.current; go.current.show(q.items[q.at], s); })];
    return () => { removeEventListener('keydown', k); offs.forEach((f) => f()); };
  }, []);
  const [track, setTrack] = useState<string | null>(null);
  const rename = () => setTimeout(() => { const t = document.querySelector<HTMLInputElement>('[aria-label="Title"]'); t?.focus(); t?.select(); }, 60);
  const forFile = (i: Item) => fileMenu(p, i, s, { rename, deck: () => { pick(i.id); open('deck'); } });
  const menu = (e: React.MouseEvent | Point, slide: number) => { if (!sel) return; if (slide !== n) show(sel, slide); void openMenu(e, slides || sel.type === 'deck' ? slideMenu(sel, slide, { file: forFile(sel), running: s.engine?.show.active }) : forFile(sel)); };
  const menuRef = useRef(menu); menuRef.current = menu; const nRef = useRef(n); nRef.current = n;
  useEffect(() => window.bridge.on('edit:menu', (at) => menuRef.current(at as Point, nRef.current)), []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.code === 'F2' && !document.querySelector('.veil,.all,.menus')) { e.preventDefault(); rename(); } }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  const now = useRef({ items: p.items, at }); now.current = { items: p.items, at };
  const [wl, setWl] = useKept('w-left', 236), [wr, setWr] = useKept('w-check', 300);
  const close = () => { open(null); setText(''); };
  const [all, setAll] = useState(false), slidesKey = s.shortcuts.slides;
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.code !== slidesKey || e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.veil') || (e.target as HTMLElement).matches?.('input:not([type=checkbox]):not([type=range]),textarea,select')) return; e.preventDefault(); setAll((x) => !x); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [slidesKey]);
  // Files on their way are listed in the file list itself; this line is for everything else.
  const job = s.jobs.find((j) => !j.row && (!j.itemId || j.itemId === 'logo'));
  if (modal === 'deck' && sel?.type === 'html') return <DeckSetup s={s} i={sel} theme={theme} back={close} />;
  return <div className={`app ${theme}`}>
    <Header s={s} theme={theme} mid={<span className="m cut" style={{ maxWidth: 380 }}>{job ? `${job.label}, ${Math.round(job.progress * 100)}%` : 'All changes saved'}{job?.cancellable && <button className="quiet" onClick={() => run('cancelJob', { id: job.id })}>Cancel</button>}</span>}
      right={<><UpdateButton s={s} /><button className="quiet" disabled={s.engine?.show.active} onClick={() => run('home')}>All shows</button><button className="quiet" disabled={!s.canUndo} onClick={() => run('undo')}>Undo</button><button className="quiet" disabled={!s.canRedo} onClick={() => run('redo')}>Redo</button><button className="quiet" onClick={() => open('settings')}>Settings</button><button className="sec" onClick={() => open('export')}>Export</button></>} />
    <main>
      <section aria-label="Files" className="pane" style={{ width: wl }}>
        <div className="head" style={{ paddingInlineStart: 6 }}><button className="tab" aria-current={tab === 'items' || undefined} onClick={() => setTab('items')}>Files</button><button className="tab" aria-current={tab === 'music' || undefined} onClick={() => setTab('music')}>Music{p.music.length ? ` ${p.music.length}` : ''}</button><span className="grow" /><IconButton n="plus" label="Add files" onClick={() => run('chooseFiles')} /></div>
        {tab === 'items' ? <FileList s={s} selected={sel?.id} onPick={(i) => { if (i.id !== sel?.id) show(i, 0); }} onMenu={(e, i) => { if (i.id !== sel?.id) show(i, 0); void openMenu(e, forFile(i)); }} onBlank={(e) => void openMenu(e, addMenu(() => open('link')))} /> : <MusicTab p={p} rename={(id) => { setTrack(id); setText(trackName(p.assets[id]?.name)); }} />}
        <div className="row" style={{ padding: 8, gap: 4, borderTop: '1px solid var(--line)' }}><button className="quiet grow" title="Adds every file in a folder. A folder with an index page is added as one website." onClick={() => run('chooseFolder')}>Add folder</button><button className="quiet grow" onClick={() => open('link')}>Add link</button></div>
      </section>
      <Split dir="v" label="Width of the file list" size={wl} set={setWl} start={236} min={190} max={380} />
      <section aria-label="Selected file" className="col grow" style={{ padding: 12, gap: 8 }}>{sel ? <Details key={sel.id} p={p} i={sel} n={n} pick={(x) => show(sel, x)} step={step} ends={ends} covered={!!modal || !!track || all} openAll={() => setAll(true)} allKey={keyName(slidesKey)} menu={menu} openDeck={() => open('deck')} openPaste={() => open('paste')} /> : s.jobs.some((j) => j.row) ? <div className="drop grow"><i className="spin" /><span>Adding your first files</span></div> : <button className="drop grow" style={{ height: 'auto', whiteSpace: 'normal' }} onClick={() => run('chooseFiles')}><b style={{ fontSize: 16, color: 'var(--text)' }}>Drop your files here</b><span style={{ maxWidth: 360 }}>Video, photos, PowerPoint, PDF, HTML or music. Photos dropped together become one slideshow. You can drop a whole folder too.</span></button>}</section>
      <Split dir="v" flip label="Width of the check panel" size={wr} set={setWr} start={300} min={250} max={460} />
      <section aria-label="Check show" className="pane" style={{ width: wr, padding: 12, gap: 8 }}><Check s={s} pick={pick} open={open} /></section>
    </main>
    <LiveBar s={s} sel={sel} slide={n} end={() => open('end')} />
    {all && sel && <AllSlides p={p} item={sel} live={s.engine?.show.active && s.engine.show.live?.itemId === sel.id ? s.engine.show.live.slide : undefined} picked={n} state={stateOf(s)[0]} color={stateOf(s)[1]} where={s.output.display || s.engine?.show.active ? 'on the big screen' : 'in a window'} hint="Double-click or Enter opens a slide for editing."
      onPick={(x) => show(sel, x)} onOpen={(x) => { show(sel, x); setAll(false); }} onShow={(x) => { show(sel, x); void run('present', { from: { itemId: sel.id, slide: x } }); setAll(false); }} onFile={(i) => show(i, 0)} onMenu={menu} close={() => setAll(false)} />}
    {modal === 'end' && <Dialog title="Take the show off the big screen?" onClose={close} width={340}><p className="m">The big screen goes away and the music stops. Your edits stay.</p><div className="row" style={{ justifyContent: 'end' }}><button className="sec" onClick={close}>Keep it on</button><button className="pri" onClick={() => { void run('endShow'); close(); }}>Take it off</button></div></Dialog>}
    {track && <Dialog title="Rename the track" onClose={() => { setTrack(null); setText(''); }}><form className="col" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); void run('renameTrack', { id: track, name: `${text.trim()}${/\.\w+$/.exec(p.assets[track]?.name ?? '')?.[0] ?? '.mp3'}` }); setTrack(null); setText(''); }}><input type="text" dir="auto" aria-label="Track name" value={text} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} /><div className="row" style={{ justifyContent: 'end' }}><button type="button" className="sec" onClick={() => { setTrack(null); setText(''); }}>Cancel</button><button className="pri" disabled={!text.trim()}>Rename</button></div></form></Dialog>}
    {modal === 'settings' && <Settings s={s} close={close} />}
    {modal === 'link' && <Dialog title="Add a website or Canva design" onClose={close}><form className="col" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); void run('addLink', { url: text }); close(); }}><input type="text" aria-label="Address" placeholder="https://" value={text} onChange={(e) => setText(e.target.value)} /><p className="m">Websites and online designs need internet. You can add an offline copy afterwards.</p><div className="row" style={{ justifyContent: 'end' }}><button type="button" className="sec" onClick={close}>Cancel</button><button className="pri" disabled={!text.trim()}>Add</button></div></form></Dialog>}
    {modal === 'paste' && sel && <Dialog title="Paste notes for all slides" onClose={close} width={680}><p className="m">Put a line with only --- between slides, or a heading such as "Slide 2".</p><textarea dir="auto" style={{ height: 260 }} value={text} onChange={(e) => setText(e.target.value)} /><div className="row" style={{ justifyContent: 'end' }}><button className="sec" onClick={close}>Cancel</button><button className="pri" disabled={!text.trim()} onClick={() => { void run('pasteNotes', { id: sel.id, text }); close(); }}>Use these notes</button></div></Dialog>}
    {modal === 'export' && <Dialog title="Export as one file" onClose={close}><p>The file holds everything that plays offline, with your notes and settings. You can open it on Windows or Mac.</p>{p.items.some((i) => s.tags[i.id] === 'net') && <p className="t-net b">◌ These still need internet: {p.items.filter((i) => s.tags[i.id] === 'net').map((i) => i.title).join(', ')}</p>}<label className="row"><input type="checkbox" checked={text === 'pos'} onChange={(e) => setText(e.target.checked ? 'pos' : '')} />Include the current place in the show</label><div className="row" style={{ justifyContent: 'end' }}><button className="sec" onClick={close}>Cancel</button><button className="pri" onClick={() => { void run('export', { position: text === 'pos' }); close(); }}>Choose where to save</button></div></Dialog>}
    {modal === 'startAnyway' && <Dialog title={s.check ? 'Start with these unresolved?' : 'Start without checking?'} onClose={close}>{s.check ? <ul className="col" style={{ listStyle: 'none' }}>{s.check.results.filter((r) => r.level === 'bad' || r.level === 'net').slice(0, 6).map((r) => <li key={r.id}><b className={LEVEL[r.level]}>{MARK[r.level]} {r.title}</b><div className="m">{r.detail}</div></li>)}{s.checkStale && <li className="m">The show has changed since this check.</li>}</ul> : <p>Nothing has been tested, so a file could fail in front of guests.</p>}<div className="row"><button className="pri grow" onClick={close}>Go back</button><button className="sec grow" onClick={() => { void run('start', { override: true }); close(); }}>Start anyway</button></div></Dialog>}
  </div>;
}
