#!/usr/bin/env node
// Everything about the maps in one command, again and again with the same result.
//   node app/maps/build.mjs           from the stand in shapes
//   node app/maps/build.mjs --real    from the real HydroBASINS and HydroRIVERS (downloads them first)
import { existsSync, writeFileSync, mkdirSync, copyFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { python, tool, MAPS } from './tool.mjs';
import { getCurrency } from './currency.mjs';
const real = process.argv.includes('--real'), kind = real ? 'real' : 'standin', here = dirname(fileURLToPath(import.meta.url)), node = (f, ...a) => { const r = spawnSync(process.execPath, [join(here, f), ...a], { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } }); if (r.status) process.exit(r.status); };
mkdirSync(MAPS, { recursive: true }); node('get.mjs', ...(real ? ['--real'] : [])); if (real) node('get.mjs');
if (!real && !existsSync(join(MAPS, 'standin/rivers/HydroRIVERS_v10.shp'))) node('standin.mjs');
writeFileSync(join(MAPS, 'currency.json'), JSON.stringify(getCurrency()));
const out = join(MAPS, 'out-' + kind); python('build.py', MAPS, kind); python('rivers.py', out);
// zoom 0 to 5 is made lighter, so the world opens fast on a weak signal
tool('tippecanoe', ['-q', '-f', '-o', join(out, 'land-far.pmtiles'), '-Z0', '-z5', '-l', 'land', '--detect-shared-borders', '--no-tiny-polygon-reduction', '-D11', '-d11', '-S6', join(out, 'watersheds.geojsonl')]);
tool('tippecanoe', ['-q', '-f', '-o', join(out, 'land.pmtiles'), '-Z6', '-z9', '-l', 'land', '--detect-shared-borders', '--coalesce-densest-as-needed', '--no-tiny-polygon-reduction', '-S4', join(out, 'watersheds.geojsonl')]);
tool('tippecanoe', ['-q', '-f', '-o', join(out, 'rivers.pmtiles'), '-Z6', '-z11', '-l', 'rivers', '--drop-smallest-as-needed', '-S3', '-r1', '-M', '400000', join(out, 'rivers-near.geojsonl')]);
tool('tippecanoe', ['-q', '-f', '-o', join(out, 'rivers-far.pmtiles'), '-Z0', '-z5', '-l', 'rivers', '-D11', '-d11', '-S4', '-r1', '-M', '400000', join(out, 'rivers-far.geojsonl')]);
tool('tippecanoe', ['-q', '-f', '-o', join(out, 'towns.pmtiles'), '-Z3', '-z9', '-l', 'towns', '-r1', join(out, 'towns.geojsonl')]);
tool('tippecanoe', ['-q', '-f', '-o', join(out, 'lakes.pmtiles'), '-Z0', '-z9', '-l', 'lakes', '--no-tiny-polygon-reduction', '-S4', join(out, 'lakes.geojsonl')]);
tool('tile-join', ['-q', '-f', '-pk', '-o', join(out, 'watersheds.pmtiles'), join(out, 'land-far.pmtiles'), join(out, 'rivers-far.pmtiles'), join(out, 'land.pmtiles'), join(out, 'rivers.pmtiles'), join(out, 'towns.pmtiles'), join(out, 'lakes.pmtiles')]);
if (!existsSync(join(MAPS, 'base.pmtiles'))) node('base.mjs');
console.log('watersheds.pmtiles', Math.round(statSync(join(out, 'watersheds.pmtiles')).size / 1e6) + ' MB, from the ' + (real ? 'real data' : 'stand in shapes'));
