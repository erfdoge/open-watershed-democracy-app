#!/usr/bin/env node
// Turns the sources into the finished app: smaller, with versioned names, and with this stage's addresses.
// node scripts/build.mjs --stage local | testing | real
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeLists, makePictures } from './emoji.mjs';
import { policy } from '../../scripts/policies.mjs';
const here = join(dirname(fileURLToPath(import.meta.url)), '..'), at = (...p) => join(here, ...p), i = process.argv.indexOf('--stage'), stage = i > 0 ? process.argv[i + 1] : 'local', local = stage === 'local';
if (!['local', 'testing', 'real'].includes(stage)) { console.error('Choose a stage: local, testing or real'); process.exit(1); }
const { contact: CONTACT, source: SOURCE, [stage]: places } = JSON.parse(readFileSync(at('../places.json'), 'utf8')), SITE = process.env.SITE_ORIGIN || places.site, APP = process.env.APP_ORIGIN || places.app, out = at(process.env.BUILD_OUT || 'dist', 'client');
const hash = (b) => createHash('sha256').update(b).digest('hex').slice(0, 10), swap = (t) => t.replaceAll('{{SITE}}', SITE).replaceAll('{{APP}}', APP).replaceAll('{{CONTACT}}', CONTACT);
rmSync(out, { recursive: true, force: true }); mkdirSync(join(out, 'made'), { recursive: true }); makeLists();

// 1. fonts, the same files as the website, so a font changes in one place
mkdirSync(join(out, 'fonts')); const font = {}; let fonts = readFileSync(at('../shared/fonts.css'), 'utf8');
for (const f of readdirSync(at('../shared/fonts'))) { const b = readFileSync(at('../shared/fonts', f)), n = f.replace(/\.(\w+)$/, `.${hash(b)}.$1`); writeFileSync(join(out, 'fonts', n), b); font[f] = '/fonts/' + n; fonts = fonts.replaceAll('fonts/' + f, '/fonts/' + n); }

// 2. the two helpers of the map that run beside the page
const put = (name, text) => { const n = name.replace(/\.(\w+)$/, `.${hash(text)}.$1`); writeFileSync(join(out, 'made', n), text); return '/made/' + n; };
const ml = readFileSync(at('node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs'), 'utf8').replace(/\n\/\/# sourceMappingURL.*$/, ''), mapWorker = put('map-worker.mjs', ml);
const read = (f) => readFileSync(at('node_modules/maplibre-contour/dist/staging', f), 'utf8').replace(/^define\(\[[^\]]*\],\s*/, '').replace(/\);?\s*(\/\/# sourceMappingURL.*)?\s*$/, ''), contourWorker = put('contour-worker.js', `var sharedChunk = {}; (${read('shared.js')})(sharedChunk); (${read('worker.js')})(sharedChunk);`);

// 3. the app itself. Only a build for this computer can ever hold a stand in.
const define = { __APP__: JSON.stringify(APP), __SITE__: JSON.stringify(SITE), __MAP_WORKER__: JSON.stringify(mapWorker), __CONTOUR_WORKER__: JSON.stringify(contourWorker), __LOCAL__: String(local), 'process.env.NODE_ENV': '"production"' };
const alias = { '#robot': at('src', local ? 'robot-standin.ts' : 'robot-real.ts') };
writeFileSync(at('src/made/fonts.css'), fonts);
await build({ root: at(), configFile: false, logLevel: 'warn', publicDir: false, plugins: [react()], define, resolve: { alias }, css: { transformer: 'postcss' },
  build: { outDir: out, emptyOutDir: false, assetsDir: 'made', target: ['safari15.4', 'chrome105', 'firefox105'], modulePreload: { polyfill: false }, assetsInlineLimit: 0, reportCompressedSize: false, chunkSizeWarningLimit: 2000, rollupOptions: { external: [/^\/fonts\//] } } });

// 4. icons, the free pages, pictures of emoji
const open = SOURCE ? `<p><b>The code is open source.</b> Anyone may use it to make their own app or to improve this one. <a href="${SOURCE}">See the code</a>. These terms are for the app we run ourselves, and not for what other people make with the code.</p>` : '';     // only once the code is public
cpSync(at('../logo/water'), join(out, 'icons'), { recursive: true });
writeFileSync(join(out, 'manifest.webmanifest'), readFileSync(at('manifest.webmanifest')));
const css = put('free.css', fonts + readFileSync(at('pages/free.css'), 'utf8')), frame = readFileSync(at('pages/frame.html'), 'utf8');
for (const p of ['terms', 'privacy', 'rules']) { const t = policy(p, readFileSync(at('pages', p + '.html'), 'utf8')).replace('{{SOURCE}}', open), title = t.match(/<h1>([^<]+)/)[1]; writeFileSync(join(out, p + '.html'), swap(frame.replaceAll('{{TITLE}}', title).replace('{{CSS}}', css).replace('{{BODY}}', t))); }
makePictures(join(out, 'e'));

// 5. the helper that opens the app with no signal. It keeps the app's own files and never a private answer.
const files = readdirSync(join(out, 'made')).filter((f) => !f.endsWith('.map')).map((f) => '/made/' + f).concat(Object.values(font), ['/', '/manifest.webmanifest', '/icons/mark.svg', '/icons/icon-192.png']);
const version = hash(files.join() + files.filter((f) => f.startsWith('/made')).map((f) => hash(readFileSync(join(out, f)))).join() + hash(readFileSync(join(out, 'index.html'))));
const first = files.filter((f) => !/map-worker|contour-worker|maps|admin|emoji-names/.test(f));
await build({ root: at(), configFile: false, logLevel: 'warn', publicDir: false, define: { ...define, __FILES__: JSON.stringify(first), __LATER__: JSON.stringify(files.filter((f) => !first.includes(f))), __VERSION__: JSON.stringify(version) }, build: { outDir: out, emptyOutDir: false, target: 'safari15.4', reportCompressedSize: false, lib: { entry: at('src/sw.ts'), formats: ['iife'], name: 'sw', fileName: () => 'sw.js' } } });
writeFileSync(join(out, 'version.json'), JSON.stringify({ version }));
if (!process.argv.includes('--quiet')) { const size = (d) => readdirSync(d).reduce((n, f) => n + statSync(join(d, f)).size, 0); console.log(`The app is ready (${stage}). Its own files: ${Math.round(size(join(out, 'made')) / 1024)} KB.`); }
