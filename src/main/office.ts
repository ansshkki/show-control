import { spawn } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import yauzl from 'yauzl';

export class NoOffice extends Error {}

// PowerPoint is asked for a picture of each slide, one after the other, so the first ones arrive within seconds.
// Paths travel as environment variables, so a file name can never become part of the script. Macros are off, the
// file opens read-only, and a PowerPoint the user already has open is left alone.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
function Say($t) { [Console]::Out.WriteLine($t); [Console]::Out.Flush() }
$running = @(Get-Process POWERPNT -ErrorAction SilentlyContinue).Count -gt 0
$app = New-Object -ComObject PowerPoint.Application
$deck = $null
try {
  $app.AutomationSecurity = 3
  $deck = $app.Presentations.Open($env:SC_IN, -1, 0, 0)
  $k = [Math]::Min([int]$env:SC_W / $deck.PageSetup.SlideWidth, [int]$env:SC_W * 9 / 16 / $deck.PageSetup.SlideHeight)
  $w = [int]($deck.PageSetup.SlideWidth * $k); $h = [int]($deck.PageSetup.SlideHeight * $k)
  $show = @($deck.Slides | Where-Object { -not $_.SlideShowTransition.Hidden })
  Say "COUNT $($show.Count)"
  foreach ($s in $show) { $f = Join-Path $env:SC_OUT "$($s.SlideIndex).jpg"; $s.Export($f, 'JPG', $w, $h); Say "SLIDE $($s.SlideIndex)" }
  Say 'DONE'
} finally {
  if ($deck) { $deck.Close() }
  if (-not $running -and $app.Presentations.Count -eq 0) { $app.Quit() }
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
}`;

function run(cmd: string, args: string[], env: NodeJS.ProcessEnv, ms: number, signal?: AbortSignal, onLine?: (l: string) => void) {
  return new Promise<{ code: number; log: string }>((res, rej) => {
    const c = spawn(cmd, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '', rest = '';
    c.stdout.setEncoding('utf8');
    c.stdout.on('data', (d: string) => { log += d; const l = (rest + d).split(/\r?\n/); rest = l.pop()!; l.forEach((x) => { t.refresh(); onLine?.(x); }); }); c.stderr.on('data', (d) => (log += d));
    // The limit counts from the last sign of life, not from the start.
    const stop = () => { c.kill(); }, t = setTimeout(stop, ms);
    signal?.addEventListener('abort', stop, { once: true });
    c.on('error', (e) => { clearTimeout(t); rej(e); });
    c.on('close', (code) => { clearTimeout(t); signal?.removeEventListener('abort', stop); res({ code: code ?? 1, log }); });
  });
}
const soffice = () => [
  'C:\\Program Files\\LibreOffice\\program\\soffice.exe', 'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
  '/Applications/LibreOffice.app/Contents/MacOS/soffice'
].find(existsSync);

/** A plain ASCII copy avoids trouble with long or unusual paths, and leaves the original untouched. */
async function workCopy(file: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'show-control-ppt-')), src = path.join(dir, `deck${path.extname(file).toLowerCase()}`);
  await fs.copyFile(file, src);
  return { dir, src };
}
const drop = (dir: string) => fs.rm(dir, { recursive: true, force: true }).catch(() => {});

/** Slides straight from PowerPoint. Returns false when PowerPoint isn't there to ask. `n` counts hidden slides too. */
export async function fromPowerPoint(file: string, width: number, onSlide: (picture: string, n: number, done: number, count: number) => Promise<void>, signal?: AbortSignal): Promise<boolean> {
  if (process.platform !== 'win32' || /\.odp$/i.test(file)) return false;
  const { dir, src } = await workCopy(file), ps = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  let count = 0, seen = 0, finished = false, chain: Promise<unknown> = Promise.resolve();
  try {
    const r = await run(ps, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], { ...process.env, SC_IN: src, SC_OUT: dir, SC_W: String(width) }, 180000, signal, (l) => {
      if (l.startsWith('COUNT ')) count = Number(l.slice(6));
      if (l === 'DONE') finished = true;
      if (l.startsWith('SLIDE ')) { const n = Number(l.slice(6)), k = ++seen; chain = chain.then(() => onSlide(path.join(dir, `${n}.jpg`), n, k, count)); }
    });
    await chain;
    signal?.throwIfAborted();
    if (finished) return true;
    if (/80040154|class not registered|Retrieving the COM class factory|InvalidComObject/i.test(r.log)) return false;
    throw new Error('convert');
  } finally { await chain.catch(() => {}); await drop(dir); }
}
/** The way without PowerPoint: LibreOffice makes a PDF. Returns the path of a temporary file. */
export async function toPdf(file: string, signal?: AbortSignal): Promise<string> {
  const lo = soffice();
  if (!lo) throw new NoOffice();
  const { dir, src } = await workCopy(file), out = path.join(dir, 'deck.pdf');
  await run(lo, ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', dir, src], process.env, 240000, signal);
  if (existsSync(out)) return out;
  await drop(dir);
  signal?.throwIfAborted();
  throw new Error('convert');
}
export const dropTemp = (pdf: string) => drop(path.dirname(pdf));

async function parts(file: string, want: (name: string) => boolean): Promise<Map<string, string>> {
  const zip = await new Promise<yauzl.ZipFile>((res, rej) => yauzl.open(file, { lazyEntries: true }, (e, z) => (e ? rej(e) : res(z!))));
  const out = new Map<string, string>();
  return new Promise((res, rej) => {
    zip.on('error', rej); zip.on('end', () => res(out));
    zip.on('entry', (e: yauzl.Entry) => {
      if (!want(e.fileName) || e.uncompressedSize > 20e6) return zip.readEntry();
      zip.openReadStream(e, (err, s) => { if (err) return rej(err); const c: Buffer[] = []; s!.on('data', (d) => c.push(d as Buffer)); s!.on('error', rej); s!.on('end', () => { out.set(e.fileName, Buffer.concat(c).toString('utf8')); zip.readEntry(); }); });
    });
    zip.readEntry();
  });
}
const plain = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
/** Text of the first shape whose placeholder is one of `types`, one line per paragraph. */
function shapeText(xml: string, types: string) {
  for (const sp of xml.match(/<p:sp>[\s\S]*?<\/p:sp>|<p:sp [\s\S]*?<\/p:sp>/g) ?? []) {
    if (!new RegExp(`<p:ph[^>]*type="(?:${types})"`).test(sp)) continue;
    return (sp.match(/<a:p>[\s\S]*?<\/a:p>|<a:p [\s\S]*?<\/a:p>/g) ?? []).map((p) => [...p.matchAll(/<a:t>([\s\S]*?)<\/a:t>|<a:br\s*\/?>/g)].map((m) => (m[1] === undefined ? '\n' : plain(m[1]))).join('')).join('\n').trim();
  }
  return '';
}
const rels = (xml = '') => new Map([...xml.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/\bId="([^"]+)"/.exec(m[0])?.[1] ?? '', { type: /\bType="([^"]+)"/.exec(m[0])?.[1] ?? '', target: /\bTarget="([^"]+)"/.exec(m[0])?.[1] ?? '' }]));

export interface PptSlide { title: string; notes: string; hidden: boolean; moving: boolean }
/** Titles and speaker notes, read straight from the file in slide order. Old .ppt files have none to read. */
export async function readPptx(file: string): Promise<PptSlide[]> {
  if (!/\.(pptx|pptm|ppsx|ppsm)$/i.test(file)) return [];
  const p = await parts(file, (n) => /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/|notesSlides\/)/.test(n) && /\.(xml|rels)$/.test(n)).catch(() => new Map<string, string>());
  const main = rels(p.get('ppt/_rels/presentation.xml.rels'));
  return [...(p.get('ppt/presentation.xml') ?? '').matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((m) => {
    const name = path.posix.normalize(path.posix.join('ppt', main.get(m[1])?.target ?? '')), xml = p.get(name) ?? '';
    const note = [...rels(p.get(name.replace('slides/', 'slides/_rels/') + '.rels')).values()].find((r) => r.type.endsWith('/notesSlide'));
    const nx = note ? p.get(path.posix.normalize(path.posix.join(path.posix.dirname(name), note.target))) ?? '' : '';
    return { title: shapeText(xml, 'title|ctrTitle').replace(/\s+/g, ' '), notes: shapeText(nx, 'body'), hidden: /<p:sld\b[^>]*\bshow="0"/.test(xml), moving: /<p:timing>[\s\S]*<p:(?:anim|set|cmd|video|audio)/.test(xml) };
  });
}
/** PowerPoint may leave hidden slides out of the PDF, so notes are matched by whichever count fits. */
export function matchNotes(info: PptSlide[], pages: number): PptSlide[] {
  if (info.length === pages) return info;
  const seen = info.filter((s) => !s.hidden);
  return seen.length === pages ? seen : [];
}
