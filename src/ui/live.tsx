import { slideInfo } from '../shared/content';
import { liveItem } from '../shared/engine';
import type { Item, Snapshot } from '../shared/types';
import { act, Icon, keyName, run, thumbOf } from './lib';
import { openMenu, type Menu } from './menu';
import { Mirror } from './mirror';
import { Music } from './music';

export function stateOf(s: Snapshot): [string, string] {
  const e = s.engine!;
  if (s.output.status === 'disconnected') return ['NO SCREEN', '#B3261E'];
  if (e.show.panic) return [{ logo: 'LOGO', test: 'TEST', black: 'BLACK' }[e.show.look ?? 'black'], 'var(--text)'];
  return ['LIVE', 'var(--live)'];
}
export const soundMenu = (s: Snapshot): Menu => { const p = s.project!, quiet = p.settings.panic.endsWith('silent'), set = (value: string) => () => run('setting', { key: 'panic', value }); return [{ label: 'Silent while hidden', on: quiet, run: set('black-silent') }, { label: 'Music continues while hidden', on: !quiet, run: set('black-music') }]; };
const FITS = [['cover', 'Fill the screen'], ['contain', 'Show all of it'], ['small', 'Small, in the middle']] as const;
export const logoMenu = (s: Snapshot): Menu => [...FITS.map(([v, label]) => ({ label, on: (s.project!.settings.logoFit ?? 'cover') === v, run: () => run('setting', { key: 'logoFit', value: v }) })), null, { label: 'Change logo…', run: () => run('logo') }];

/** Plain black, and the logo beside it. The same button brings the show back. Before a show they open the big screen. */
export function Hide({ s, short }: { s: Snapshot; short?: boolean }) {
  const e = s.engine!, on = e.show.active && e.show.panic ? e.show.look ?? 'black' : null, K = s.shortcuts, pre = e.ui.interact ? 'Ctrl+Shift+' : '';
  const go = (look: 'black' | 'logo') => () => (e.show.active ? act({ t: 'panic', look }) : run('present', { look }));
  const b = (look: 'black' | 'logo', name: string, icon: string, menu: Menu) => <button data-testid={look === 'black' ? 'panic' : 'logo'} data-inside aria-pressed={on === look} aria-label={on === look ? 'Bring back' : name} title={`${on === look ? 'Bring the show back' : look === 'black' ? 'Make the big screen plain black' : 'Show the logo on the big screen'} (${pre}${keyName(look === 'black' ? K.panic : K.logo)})`} className={on === look ? 'pri' : 'sec b'} onClick={go(look)} onContextMenu={(x) => void openMenu(x, menu)}><Icon n={on === look ? 'eye' : icon} /><span className={short ? '' : 'keep'}>{on === look ? 'Bring back' : name}</span></button>;
  return <div className="row" style={{ gap: 4 }}>{b('black', 'Black', 'dark', [{ label: on === 'black' ? 'Bring back' : 'Hide the big screen', run: go('black') }, null, ...soundMenu(s)])}{s.project!.settings.logo && b('logo', 'Logo', 'badge', [{ label: on === 'logo' ? 'Bring back' : 'Show the logo', run: go('logo') }, null, ...logoMenu(s), null, ...soundMenu(s)])}</div>;
}
/** Moves between working on the show and running it. The big screen doesn't notice. */
export const Switch = ({ s }: { s: Snapshot }) => <span className="seg" role="group" aria-label="Edit or run the show">{(['prepare', 'show'] as const).map((v) => <button key={v} aria-pressed={s.screen === v} onClick={() => run('view', { to: v })}>{v === 'prepare' ? 'Edit' : 'Show'}</button>)}</span>;

/** The bottom of the editor: what guests see right now, and the few controls needed while working on something else. */
export function LiveBar({ s, sel, slide, end }: { s: Snapshot; sel?: Item; slide: number; end: () => void }) {
  const p = s.project!, e = s.engine!, on = e.show.active, item = on ? liveItem(e, p) : undefined, n = item ? slideInfo(item, e.show.fallback[item.id]).length : 0, [word, color] = stateOf(s), where = s.output.display ? 'on the big screen' : 'in a window', same = item?.id === sel?.id && !e.show.panic && (!n || e.show.live?.slide === slide);
  return <footer data-testid="livebar" style={{ height: 52, gap: 10 }}>
    {on && <div className="stage" style={{ height: 40, borderRadius: 3, flex: 'none', outline: `2px solid ${color}` }}><Mirror still={item && thumbOf(p, item, e.show.live?.slide)} />{(e.show.panic || !item) && <div className="over" style={{ padding: 0, fontSize: 10, background: e.show.look === 'logo' && e.show.panic ? '#17324D' : '#000' }}>{e.show.panic && e.show.look !== 'black' ? (e.show.look === 'logo' ? 'Logo' : 'Test') : ''}</div>}</div>}
    <div style={{ minWidth: 0, flex: '0 1 230px' }}>{on ? <><div className="row"><span className="pill" style={{ background: color, color: word === 'LIVE' ? 'var(--onlive)' : word === 'NO SCREEN' ? '#fff' : 'var(--bg)' }}>{word}</span><span className="m s cut">{s.output.status === 'window' ? 'in a window' : s.output.status === 'connected' ? 'on the big screen' : 'screen not connected'}</span></div><div className="cut" dir="auto" style={{ textAlign: 'left' }}>{s.output.error ?? (item ? `${item.title}${n ? `, ${e.show.live!.slide + 1} of ${n}` : ''}` : 'Nothing yet')}</div></> : <span className="m">Nothing on the big screen</span>}</div>
    <button className="pv" disabled={!sel || same} title={`Show the selected ${n ? 'slide' : 'file'} ${where}, and keep editing`} onClick={() => run('present', { from: { itemId: sel!.id, slide } })}><Icon n="play" />{s.output.display || on ? 'Show this' : 'Show this in a window'}</button>
    <Hide s={s} short />
    <span className="grow" />
    {on && <><Music s={s} /><button className="sec" onClick={end}>Take off screen</button></>}
  </footer>;
}
