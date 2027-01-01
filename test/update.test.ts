import { beforeEach, describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ app: { isPackaged: true, getPath: () => '/none', quit: vi.fn() }, up: { on: vi.fn(), checkForUpdates: vi.fn(), downloadUpdate: vi.fn(), quitAndInstall: vi.fn(), setFeedURL: vi.fn() } as Record<string, ReturnType<typeof vi.fn>>, open: vi.fn() }));
vi.mock('electron', () => ({ app: h.app, net: {}, shell: { openExternal: h.open } }));
vi.mock('../src/main/log', () => ({ log: () => {} }));
vi.mock('electron-updater', () => ({ autoUpdater: h.up, CancellationToken: class { cancelled = false; f = () => {}; cancel() { this.cancelled = true; this.f(); } } }));
const { Updater } = await import('../src/main/update');

describe('updates', () => {
  let busy = false; const closed = vi.fn(async () => {}), make = (way = 'installer') => { const u = new Updater(() => busy, () => {}, closed); (u as unknown as { way: string }).way = way; return u; };
  beforeEach(() => { busy = false; vi.clearAllMocks(); h.up.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '1.0.1' } }); h.up.downloadUpdate.mockResolvedValue([]); });
  it('fetches a new version and waits to be told', async () => { const u = make(); await u.look(); expect(u.state).toEqual({ kind: 'ready', version: '1.0.1' }); expect(h.up.quitAndInstall).not.toHaveBeenCalled(); await u.install(); expect(closed).toHaveBeenCalled(); expect(h.up.quitAndInstall).toHaveBeenCalledWith(true, true); });
  it('does nothing during a show', async () => { const u = make(); busy = true; await u.look(true); expect(h.up.checkForUpdates).not.toHaveBeenCalled(); busy = false; await u.look(); busy = true; await u.install(); expect(h.up.quitAndInstall).not.toHaveBeenCalled(); });
  it('stops fetching when a show begins, and can start again', async () => { const u = make(); h.up.downloadUpdate.mockImplementationOnce((t: { f: () => void }) => new Promise((_r, no) => { t.f = () => no(new Error('cancelled')); })); const p = u.look(); await vi.waitFor(() => expect(u.state.kind).toBe('loading')); u.pause(); await p; expect(u.state.kind).toBe('idle'); await u.look(); expect(u.state.kind).toBe('ready'); });
  it('does not fetch when a show began during the question', async () => { const u = make(); h.up.checkForUpdates.mockImplementationOnce(async () => { busy = true; return { isUpdateAvailable: true, updateInfo: { version: '1.0.1' } }; }); await u.look(); expect(h.up.downloadUpdate).not.toHaveBeenCalled(); });
  it('sends a copy that cannot replace itself to the page', async () => { const u = make('hand'); await u.look(); expect(u.state).toEqual({ kind: 'page', version: '1.0.1' }); expect(h.up.downloadUpdate).not.toHaveBeenCalled(); await u.install(); expect(h.open).toHaveBeenCalledOnce(); expect(closed).not.toHaveBeenCalled(); });
  it('only speaks up about failures when asked', async () => { const u = make(); h.up.checkForUpdates.mockRejectedValue(new Error('offline')); await u.look(); expect(u.state.kind).toBe('idle'); await u.look(true); expect(u.state.kind).toBe('failed'); h.up.checkForUpdates.mockResolvedValue({ isUpdateAvailable: false }); await u.look(true); expect(u.state.kind).toBe('latest'); });
});
