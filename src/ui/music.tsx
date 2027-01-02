import { useEffect, useRef, useState } from 'react';
import { musicMode } from '../shared/engine';
import type { MusicMode, Project, Snapshot } from '../shared/types';
import { MODES, openMenu, trackMenu } from './menu';
import { slid, useSort } from './sort';
import { act, clock, Icon, IconButton, run, Slider, useTick } from './lib';

const HELP: Record<MusicMode, string> = { all: 'Goes from one track to the next, then starts again', list: 'Goes from one track to the next, then stops', one: 'Plays the chosen track again and again', single: 'Plays the chosen track, then stops' };
export const trackName = (n?: string) => n?.replace(/\.\w+$/, '') ?? '';
export function Modes({ p }: { p: Project }) {
  const now = musicMode(p);
  return <div role="radiogroup" aria-label="How music plays" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>{MODES.map(([m, t]) => <button key={m} role="radio" aria-checked={now === m} title={HELP[m]} className={now === m ? 'pri' : 'sec'} onClick={() => run('setting', { key: 'musicMode', value: m })}>{t}</button>)}</div>;
}
function Seek() {
  const t = useTick();
  return <div className="row s m"><span style={{ width: 34 }}>{clock(t.music)}</span><Slider label="Position in the track" value={t.music} max={Math.max(0.1, t.musicDuration)} step={0.1} onChange={(pos) => void act({ t: 'musicSeek', pos })} /><span style={{ width: 34, textAlign: 'end' }}>{clock(t.musicDuration)}</span></div>;
}
const Left = () => { const t = useTick(); return <>{clock(t.musicDuration - t.music)}</>; };

/** The music corner: play and pause, and a quick list that opens above it. */
export function Music({ s }: { s: Snapshot }) {
  const p = s.project!, e = s.engine!, [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null), m = e.show.music, track = p.assets[p.music[m.index]], silent = e.show.panic && p.settings.panic.endsWith('silent'), list = useRef<HTMLDivElement>(null);
  const sort = useSort({ axis: 'y', pitch: 32, count: p.music.length, box: list, order: p.music.join(), move: (index, to) => void run('moveMusic', { index, to }) });
  const menu = (x: React.MouseEvent, n: number) => void openMenu(x, trackMenu(p, n, { live: { index: m.index, playing: m.playing } }));
  useEffect(() => {
    if (!open) return;
    const out = (x: PointerEvent) => { if (!box.current?.contains(x.target as Node)) setOpen(false); }, off = window.bridge.on('escape', () => setOpen(false));
    addEventListener('pointerdown', out); return () => { removeEventListener('pointerdown', out); off(); };
  }, [open]);
  return <div className="row" ref={box} style={{ position: 'relative', gap: 2 }}>
    <IconButton n={m.playing ? 'pause' : 'play'} label={m.playing ? 'Pause music' : 'Play music'} k={s.shortcuts.music.replace('Key', '')} disabled={!p.music.length} onClick={() => act({ t: 'musicToggle' })} />
    <button aria-expanded={open} aria-haspopup="dialog" data-testid="music" title="Choose music" onContextMenu={(x) => { if (track) menu(x, m.index); }} onClick={() => setOpen(!open)} style={{ width: 230, justifyContent: 'flex-start', background: open ? 'var(--raise)' : undefined }}>
      {m.playing && !silent ? <span className="bars"><i /><i /><i /></span> : <Icon n="note" />}
      <span className="cut grow" dir="auto" style={{ textAlign: 'left' }}>{track ? trackName(track.name) : 'Music'}</span>
      <span className="m s">{!track ? '' : silent ? 'silent' : s.ducked ? 'lowered' : m.playing ? <Left /> : 'paused'}</span><Icon n="fold" />
    </button>
    {open && <div className="pop" role="dialog" aria-label="Music" style={{ bottom: 38, left: 0, width: 340, maxHeight: 'min(440px, 70vh)' }}>
      <div className="head"><span className="grow">Music</span><button className="quiet" onClick={() => run('chooseFiles')}><Icon n="plus" />Add music</button></div>
      <div className="scroll" data-scroll ref={list} style={{ padding: '0 6px', flex: '0 1 auto' }}>
        {p.music.map((id, n) => { const on = n === m.index; return <button key={id + n} className="track" {...sort.bind(n)} onContextMenu={(x) => menu(x, n)} style={slid('y', sort.offset(n), sort.held === n, sort.active)} aria-current={on || undefined} onClick={() => (on && m.playing ? act({ t: 'musicToggle' }) : on && m.pos > 0.5 ? act({ t: 'musicToggle' }) : act({ t: 'musicGo', index: n }))}>
          {on ? <span className={`bars ${m.playing ? '' : 'off'}`}><i /><i /><i /></span> : <span className="m s" style={{ width: 14, textAlign: 'center' }}>{n + 1}</span>}
          <span className="cut grow" dir="auto" style={{ textAlign: 'left' }}>{trackName(p.assets[id]?.name)}</span><span className="m s">{clock(p.assets[id]?.duration ?? 0)}</span></button>; })}
        {!p.music.length && <p className="m" style={{ padding: '4px 8px 12px' }}>No music yet. Click Add music, or drop files here or anywhere in the window.</p>}
      </div>
      {!!p.music.length && <div className="col" style={{ padding: 12, borderTop: '1px solid var(--line)', gap: 10 }}><Seek /><Modes p={p} /></div>}
    </div>}
  </div>;
}
