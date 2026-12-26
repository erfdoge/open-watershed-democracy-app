// Runs one of the map tools that live in .tools, with the settings they need.
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..'), ENV = join(ROOT, '.tools/env'), MAPS = join(ROOT, '.local/maps');
export const env = { ...process.env, PATH: join(ENV, 'bin') + ':' + process.env.PATH, PROJ_DATA: join(ENV, 'share/proj'), GDAL_DATA: join(ENV, 'share/gdal') };
export function tool(name, args, o = {}) { const r = spawnSync(join(ENV, 'bin', name), args.map(String), { stdio: 'inherit', env, maxBuffer: 1 << 30, ...o }); if (r.error || r.status) throw new Error(name + ' did not finish'); return r.stdout; }
export const python = (file, ...args) => tool('python3', ['-I', join(dirname(fileURLToPath(import.meta.url)), file), ...args]);
