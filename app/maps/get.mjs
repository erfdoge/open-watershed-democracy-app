#!/usr/bin/env node
// Gets every open map file this app is made from. It picks up where it stopped.
//   node app/maps/get.mjs            what the stand in shapes need: Natural Earth and coarse heights
//   node app/maps/get.mjs --real     the real thing: HydroBASINS level 8 and HydroRIVERS from hydrosheds.org
import { existsSync, mkdirSync, renameSync, statSync, createWriteStream, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../.local/maps');
const REGIONS = ['af', 'ar', 'as', 'au', 'eu', 'gr', 'na', 'sa', 'si'];
const HYDRO = 'https://data.hydrosheds.org/file/', EARTH = 'https://naturalearth.s3.amazonaws.com/', HEIGHTS = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';
const real = process.argv.includes('--real');

async function get(url, file) {
  const to = join(OUT, file); if (existsSync(to)) return 'here';
  mkdirSync(dirname(to), { recursive: true }); const part = to + '.part';
  for (let i = 0; ; i++) {
    const have = existsSync(part) ? statSync(part).size : 0;
    try {
      const r = await fetch(url, have ? { headers: { range: `bytes=${have}-` } } : {});
      if (r.status === 416) break; if (r.status === 404 || r.status === 403) throw Object.assign(new Error(url + ' answered ' + r.status), { stop: true }); if (!r.ok) throw new Error('answered ' + r.status);
      await pipeline(Readable.fromWeb(r.body), createWriteStream(part, { flags: r.status === 206 ? 'a' : 'w' })); break;
    } catch (e) { if (e.stop || i >= 5) throw e; await new Promise((f) => setTimeout(f, 1000 * 2 ** i)); }
  }
  renameSync(part, to); return 'got';
}
async function many(jobs, n) { let i = 0, done = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < jobs.length) { const [u, f] = jobs[i++]; await get(u, f); if (++done % 200 === 0) console.log(`${done} of ${jobs.length}`); } })); }
const unzip = (file, dir, only = []) => { const to = join(OUT, dir); if (existsSync(to)) return; const r = spawnSync('unzip', ['-qo', join(OUT, file), ...only, '-d', to + '.part'], { stdio: 'inherit' }); if (r.status) throw new Error('could not unpack ' + file); renameSync(to + '.part', to); };

const earth = [['10m_physical', ['ne_10m_land', 'ne_10m_minor_islands', 'ne_10m_lakes', 'ne_10m_rivers_lake_centerlines', 'ne_10m_rivers_europe', 'ne_10m_rivers_north_america', 'ne_10m_rivers_australia']], ['10m_cultural', ['ne_10m_populated_places', 'ne_10m_roads']], ['50m_cultural', ['ne_50m_admin_0_countries']]].flatMap(([d, l]) => l.map((n) => [EARTH + d + '/' + n + '.zip', 'earth/' + n + '.zip']));
await many(earth, 4); for (const [, f] of earth) unzip(f, f.slice(0, -4));
if (real) {
  // about 4 GB together, three files at a time. Of the twelve levels only level 8 is unpacked
  const zip = (r) => `hybas_${r}_lev01-12_v1c.zip`, jobs = [['HydroRIVERS/', 'HydroRIVERS_v10_shp.zip'], ...REGIONS.map((r) => ['hydrobasins/standard/', zip(r)])];
  await many(jobs.map(([d, f]) => [HYDRO + d + f, 'hydro/' + f]), 3); for (const r of REGIONS) unzip('hydro/' + zip(r), 'hydro/hybas_' + r, ['*lev08*']);
  unzip('hydro/HydroRIVERS_v10_shp.zip', 'hydro/rivers');
} else {
  const z = 5, jobs = []; for (let x = 0; x < 2 ** z; x++) for (let y = 0; y < 2 ** z; y++) jobs.push([`${HEIGHTS}${z}/${x}/${y}.png`, `heights/${z}/${x}/${y}.png`]);
  await many(jobs, 16);
}
console.log('Every map file is here.');
