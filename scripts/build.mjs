import { build } from 'esbuild';
import { cp, mkdir, rm, readdir } from 'node:fs/promises';
import path from 'node:path';
const dist = 'dist', ui = `${dist}/ui`;
await rm(dist, { recursive: true, force: true });
await mkdir(`${ui}/fonts/pdf`, { recursive: true });
const common = { bundle: true, minify: !process.env.DEV, sourcemap: false, logLevel: 'warning', legalComments: 'none' };
await Promise.all([
  build({ ...common, entryPoints: { index: 'src/main/index.ts', heic: 'src/main/heic.ts' }, outdir: `${dist}/main`, platform: 'node', target: 'node22', format: 'cjs', outExtension: { '.js': '.cjs' }, external: ['electron'] }),
  build({ ...common, entryPoints: { bridge: 'src/preload/bridge.ts', deck: 'src/preload/deck.ts' }, outdir: `${dist}/preload`, platform: 'node', format: 'cjs', outExtension: { '.js': '.cjs' }, external: ['electron'] }),
  build({ ...common, entryPoints: { player: 'src/output/player.ts', cover: 'src/output/cover.ts', audio: 'src/output/audio.ts', tools: 'src/output/tools.ts', operator: 'src/ui/index.tsx' }, outdir: ui, platform: 'browser', target: 'chrome130', format: 'esm', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.woff2': 'file', '.woff': 'empty' }, assetNames: 'fonts/[name]' })
]);
for (const f of await readdir('src/html')) await cp(`src/html/${f}`, `${ui}/${f}`);
const pdf = 'node_modules/pdfjs-dist';
await cp(`${pdf}/build/pdf.worker.min.mjs`, `${ui}/pdf.worker.mjs`);
await cp(`${pdf}/cmaps`, `${ui}/cmaps`, { recursive: true });
await cp(`${pdf}/standard_fonts`, `${ui}/fonts/pdf`, { recursive: true });
await cp(`${pdf}/wasm`, `${ui}/wasm`, { recursive: true }).catch(() => {});
await cp('resources/prompts', `${dist}/prompts`, { recursive: true });
console.log('built', path.resolve(dist));
