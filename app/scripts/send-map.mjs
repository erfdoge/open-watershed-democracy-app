// Puts the finished map into R2 in pieces, because Cloudflare's tool takes at most 315 MB at a time. The short file now.json goes last, so a map that is only half there is never used.
import { createHash } from 'node:crypto'; import { closeSync, mkdtempSync, openSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs'; import { join, dirname } from 'node:path';
export const PIECE = 200 * 1024 * 1024;
// a map is called by what is in it, so the same map is never sent twice
export function mapId(map) {
  const fd = openSync(map, 'r'), h = createHash('sha256'), step = Buffer.alloc(8 * 1024 * 1024); try { for (let n; (n = readSync(fd, step, 0, step.length, null));) h.update(step.subarray(0, n)); return h.digest('hex').slice(0, 16); } finally { closeSync(fd); }
}
export function sendMap(map, put, piece = PIECE) {
  const id = mapId(map), size = statSync(map).size, fd = openSync(map, 'r'), dir = mkdtempSync(join(dirname(map), 'pieces-')), f = join(dir, 'piece');
  try {
    for (let i = 0; i * piece < size; i++) { const n = Math.min(piece, size - i * piece), b = Buffer.alloc(n); let got = 0; while (got < n) { const r = readSync(fd, b, got, n - got, i * piece + got); if (!r) throw new Error('The map file could not be read'); got += r; } writeFileSync(f, b); put(`maps/${id}/${i}`, f); }
    writeFileSync(f, JSON.stringify({ id, size, piece })); put('maps/now.json', f); return { id, size, piece };
  } finally { closeSync(fd); rmSync(dir, { recursive: true, force: true }); }
}
