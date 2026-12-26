// Stand in shapes, step 2 of 3: where does the rain go? Water runs downhill from every spot on Earth until it
// meets the sea or a closed lake. Everything that ends in the same place is one basin.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAPS } from './tool.mjs';
const N = 8192, dir = join(MAPS, 'standin'), buf = (f) => { const b = readFileSync(join(dir, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const high = new Float32Array(buf('heights.bin')), kind = new Uint8Array(buf('kinds.bin')), T = N * N;
const LEVELS = 24000, bed = new Uint16Array(T);
for (let i = 0; i < T; i++) { let h = high[i]; if (kind[i] & 4) h = Math.min(h - 220, h * 0.9); bed[i] = Math.max(0, Math.min(LEVELS - 1, Math.round((h + 1000) * 2))); }
const near = [-1, 1, -N, N, -N - 1, -N + 1, N - 1, N + 1];

function flood(sinks) {
  const fill = new Uint16Array(T), to = new Int32Array(T).fill(-2), head = new Int32Array(LEVELS).fill(-1), tail = new Int32Array(LEVELS).fill(-1), next = new Int32Array(T).fill(-1);
  const push = (i, l) => { if (tail[l] < 0) head[l] = i; else next[tail[l]] = i; tail[l] = i; };
  const order = new Int32Array(T); let n = 0;
  for (let i = 0; i < T; i++) if (kind[i] & 1) { const c = i % N; let coast = false; if (!(kind[i] & 2) && !sinks.has(i)) { for (const d of near) { const j = i + d; if (j < 0 || j >= T) { coast = true; break; } if (Math.abs((j % N) - c) > 1) continue; if (!(kind[j] & 1)) { coast = true; break; } } if (!coast) continue; } to[i] = -1; fill[i] = bed[i]; push(i, bed[i]); }
  for (let l = 0; l < LEVELS; l++) while (head[l] >= 0) {
    const i = head[l]; head[l] = next[i]; if (head[l] < 0) tail[l] = -1; next[i] = -1; order[n++] = i; const c = i % N;
    for (const d of near) { let j = i + d; if (j < 0 || j >= T) continue; if (Math.abs((j % N) - c) > 1) continue; if (to[j] !== -2 || !(kind[j] & 1)) continue; to[j] = i; const f = Math.max(l, bed[j]); fill[j] = f; push(j, f); }
  }
  return { fill, to, order: order.subarray(0, n) };
}
let r = flood(new Set());
// deep hollows that no river leaves are closed basins of their own
{
  const seen = new Uint8Array(T), stack = []; const sinks = new Set();
  for (let s = 0; s < T; s++) { if (seen[s] || r.to[s] === -2 || r.fill[s] - bed[s] < 60) continue; let deep = 0, low = s, size = 0, wet = false; seen[s] = 1; stack.push(s); while (stack.length) { const i = stack.pop(); size++; if (kind[i] & 4) wet = true; const d = r.fill[i] - bed[i]; if (d > deep) { deep = d; low = i; } const c = i % N; for (const q of near) { const j = i + q; if (j < 0 || j >= T || Math.abs((j % N) - c) > 1 || seen[j] || r.to[j] === -2 || r.fill[j] - bed[j] < 60) continue; seen[j] = 1; stack.push(j); } } if (deep >= 160 && size >= 40 && !wet) sinks.add(low); }
  console.log('hollows without a river that keep their own rain:', sinks.size); r = flood(sinks);
}
const { to, order } = r, basin = new Int32Array(T), up = new Float32Array(T), area = new Float32Array(N);
for (let y = 0; y < N; y++) { const lat = 2 * Math.atan(Math.exp(Math.PI * (1 - 2 * (y + 0.5) / N))) - Math.PI / 2; area[y] = (40075.017 / N * Math.cos(lat)) ** 2; }
for (const i of order) { basin[i] = to[i] === -1 ? i + 1 : basin[to[i]]; up[i] = area[(i / N) | 0]; }
// closed lakes: every cell of one lake is the same end
{ const seen = new Uint8Array(T), stack = [], same = new Map(); for (let s = 0; s < T; s++) { if (!(kind[s] & 2) || seen[s]) continue; seen[s] = 1; stack.push(s); while (stack.length) { const i = stack.pop(); same.set(i + 1, s + 1); const c = i % N; for (const d of near) { const j = i + d; if (j < 0 || j >= T || seen[j] || !(kind[j] & 2) || Math.abs((j % N) - c) > 1) continue; seen[j] = 1; stack.push(j); } } } for (let i = 0; i < T; i++) if (basin[i] && same.has(basin[i])) basin[i] = same.get(basin[i]); }
for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (to[i] >= 0) up[to[i]] += up[i]; }
for (const [f, a] of [['to.bin', to], ['basin.bin', basin], ['up.bin', up]]) writeFileSync(join(dir, f), Buffer.from(a.buffer, a.byteOffset, a.byteLength));
const size = new Map(); for (let i = 0; i < T; i++) if (basin[i]) size.set(basin[i], (size.get(basin[i]) || 0) + area[(i / N) | 0]);
const at = (lon, lat) => { const x = Math.floor((lon + 180) / 360 * N), y = Math.floor((1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2 * N); return y * N + x; };
for (const [name, lon, lat] of [['Denver', -104.99, 39.74], ['New Orleans', -90.07, 29.95], ['Grand Junction', -108.55, 39.06], ['Salt Lake City', -111.89, 40.76], ['San Diego', -117.16, 32.72], ['Tijuana', -117.04, 32.51], ['Boquete', -82.44, 8.78], ['Bocas del Toro', -82.25, 9.34], ['Manaus', -60.02, -3.1], ['Cairo', 31.24, 30.04], ['Khartoum', 32.55, 15.6], ['Vienna', 16.37, 48.21], ['Bucharest', 26.1, 44.43], ['New Delhi', 77.21, 28.61], ['Varanasi', 82.97, 25.32], ['Honolulu', -157.86, 21.31], ['Auckland', 174.76, -36.85], ['Reykjavik', -21.94, 64.15], ['Basel', 7.59, 47.56], ['Lyon', 4.84, 45.76], ['Orleans', 1.9, 47.9], ['Kinshasa', 15.3, -4.3], ['Astrakhan', 48.05, 46.35], ['Moscow', 37.6, 55.75]]) { const b = basin[at(lon, lat)]; console.log(name.padEnd(16), b, Math.round((size.get(b) || 0) / 1000) + ' thousand km2'); }
