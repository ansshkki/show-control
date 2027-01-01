import { promises as fs } from 'node:fs';
import path from 'node:path';
import { walk } from './files';

const REF = /(?:\b(?:src|poster|data)\s*=\s*["']?|<link\b[^>]*?\bhref\s*=\s*["']?|url\(\s*["']?|@import\s+["']|\bimport\s*(?:[\w${},*\s]+from\s*)?["']|\bfetch\(\s*["'`])((?:https?:)?\/\/[^"'`)\s>]+)/gi;

/** Finds files a page loads from the internet. Ordinary links the audience could click don't count. */
export function externalRefs(text: string): string[] {
  const clean = text.replace(/<!--[\s\S]*?-->/g, '');
  const out = new Set<string>();
  for (const m of clean.matchAll(REF)) {
    if (/<link\b[^>]*\brel\s*=\s*["']?(?:canonical|alternate|author|license|help|preconnect|dns-prefetch)\b/i.test(m[0])) continue;
    out.add(m[1].startsWith('//') ? 'https:' + m[1] : m[1]);
  }
  return [...out].filter((u) => !/^https?:\/\/(www\.)?w3\.org\//.test(u));
}
export async function scanFolder(dir: string): Promise<string[]> {
  const found = new Set<string>();
  for (const f of await walk(dir)) {
    if (!/\.(html?|css|js|mjs|svg)$/i.test(f.rel) || f.size > 20e6) continue;
    externalRefs(await fs.readFile(path.join(dir, f.rel), 'utf8')).forEach((u) => found.add(u));
  }
  return [...found].slice(0, 100);
}
