// The database and the map tools, unpacked inside this folder (.tools), without an administrator password.
import { existsSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { ROOT, WIN, run } from './lib.mjs';

const T = join(ROOT, '.tools'), ENV = join(T, 'env');
// The official micromamba packages from conda-forge, each with its checked fingerprint.
const SUBDIR = { 'linux-x64': 'linux-64', 'linux-arm64': 'linux-aarch64', 'darwin-x64': 'osx-64', 'darwin-arm64': 'osx-arm64', 'win32-x64': 'win-64' }[process.platform + '-' + process.arch];
export const pgBin = (n) => WIN ? join(ENV, 'Library/bin', n + '.exe') : join(ENV, 'bin', n);

export async function getTools(say = console.log) {
  if (existsSync(pgBin('postgres'))) return;
  if (!SUBDIR) throw new Error('This kind of computer is not supported: ' + process.platform);
  mkdirSync(join(T, 'mamba'), { recursive: true });
  say('Getting the database tools. This happens once and takes a few minutes ...');
  const mm = WIN ? join(T, 'mamba/Library/bin/micromamba.exe') : join(T, 'mamba/bin/micromamba');
  if (!existsSync(mm)) {
    const base = 'https://conda.anaconda.org/conda-forge/' + SUBDIR + '/';
    const list = await (await fetch(base + 'current_repodata.json')).json();
    const best = Object.entries(list.packages || {}).filter(([, p]) => p.name === 'micromamba').sort((a, b) => b[1].timestamp - a[1].timestamp)[0];
    const buf = Buffer.from(await (await fetch(base + best[0])).arrayBuffer());
    if (createHash('sha256').update(buf).digest('hex') !== best[1].sha256) throw new Error('The download did not match its fingerprint.');
    writeFileSync(join(T, 'mamba.tar.bz2'), buf);
    run('tar', ['-xjf', join(T, 'mamba.tar.bz2'), '-C', join(T, 'mamba')]);
  }
  // The exact packages everything here was tested with. Any other kind of computer gets the newest that fit together.
  const exact = join(ROOT, 'scripts', 'tools-' + SUBDIR + '.txt'), opt = { env: { ...process.env, MAMBA_ROOT_PREFIX: join(T, 'mamba-root') } };
  if (existsSync(exact) && run(mm, ['create', '-y', '-q', '-p', ENV, '-f', exact], { ...opt, allowFail: true }).status === 0 && existsSync(pgBin('postgres'))) return;
  rmSync(ENV, { recursive: true, force: true });
  run(mm, ['create', '-y', '-q', '-p', ENV, '--override-channels', '-c', 'conda-forge', 'postgresql=17', 'postgis', 'gdal', ...(WIN ? [] : ['tippecanoe']), 'python=3.12', 'shapely', 'numpy', 'scipy', 'pyshp', 'pillow', 'ffmpeg'], opt);
}
