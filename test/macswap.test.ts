import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundleOf, fetchMac, fileFor, SWAP } from '../src/main/macswap';

const sh = process.platform === 'win32' ? 'C:/Program Files/Git/bin/sh.exe' : '/bin/sh';
describe('replacing the app on a Mac', () => {
  it('knows which copies can be replaced', async () => {
    const ok = async () => {}, no = async () => { throw new Error('read-only'); }, exe = '/Show Control.app/Contents/MacOS/Show Control';
    expect(await bundleOf(`/Applications${exe}`, ok)).toBe('/Applications/Show Control.app');
    expect(await bundleOf(`/Applications${exe}`, no)).toBeNull();
    expect(await bundleOf(`/Volumes/Show Control 1.0.0${exe}`, ok)).toBeNull();
    expect(await bundleOf(`/private/var/folders/x/AppTranslocation/1/d${exe}`, ok)).toBeNull();
  });
  it('takes the file for this kind of Mac', () => { const f = ['a-Mac-x64.dmg', 'a-Mac-x64.zip', 'a-Mac-arm64.zip'].map((url) => ({ url, sha512: '' })); expect(fileFor(f, 'arm64')!.url).toBe('a-Mac-arm64.zip'); expect(fileFor(f, 'x64')!.url).toBe('a-Mac-x64.zip'); expect(fileFor([], 'x64')).toBeNull(); });
  it('refuses a damaged download', async () => { const d = mkdtempSync(path.join(tmpdir(), 'up-')); await expect(fetchMac({ url: 'a.zip', sha512: 'other' }, 'http://x', d, new AbortController().signal, () => {}, async () => new Response('bad'))).rejects.toThrow('damaged'); expect(existsSync(path.join(d, 'new.zip'))).toBe(false); });
  describe.skipIf(!existsSync(sh))('the swap', () => {
    const setup = () => { const d = mkdtempSync(path.join(tmpdir(), 'swap it-')).replaceAll('\\', '/'), app = `${d}/Apps/Show Control.app`, dir = `${d}/update`, fresh = `${dir}/new/Show Control.app`; mkdirSync(app, { recursive: true }); mkdirSync(fresh, { recursive: true }); writeFileSync(`${app}/v`, 'old'); writeFileSync(`${fresh}/v`, 'new'); return { d, app, dir, fresh, run: (pid: string) => execFileSync(sh, ['-c', SWAP, 'swap', pid, app, fresh, dir, 'echo'], { encoding: 'utf8' }).trim() }; };
    it('puts the new one in place, opens it and tidies up', () => { const s = setup(); expect(s.run('999999')).toBe(s.app); expect(readFileSync(`${s.app}/v`, 'utf8')).toBe('new'); expect(existsSync(s.dir)).toBe(false); });
    it('brings the old one back when the new one is missing', () => { const s = setup(); rmSync(s.fresh, { recursive: true }); expect(s.run('999999')).toBe(s.app); expect(readFileSync(`${s.app}/v`, 'utf8')).toBe('old'); });
    it.skipIf(process.platform === 'win32')('waits until the app has closed', () => { const s = setup(), p = spawn('sleep', ['1']), t = Date.now(); p.unref(); const r = execFileSync(sh, ['-c', `sleep 1 & ${SWAP.replace('pid="$1"', 'pid=$!')}`, 'swap', '0', s.app, s.fresh, s.dir, 'echo'], { encoding: 'utf8' }).trim(); expect(r).toBe(s.app); expect(Date.now() - t).toBeGreaterThan(900); });
  });
});
