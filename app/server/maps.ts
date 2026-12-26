// Every piece of every map comes through our own address, so no map company sees who is looking where. Nothing here is ever written down.
import { PMTiles, type RangeResponse, type Source } from 'pmtiles';
import type { Env, Settings } from './settings';
import { PASS, cookie, hmac, same } from './tools';
// the map lies in R2 in pieces (app/scripts/send-map.mjs), and now.json says which map is in use
class Bucket implements Source {
  constructor(private b: R2Bucket, private m: { id: string; size: number; piece: number }) {} getKey() { return this.m.id; }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const { id, size, piece } = this.m, end = Math.min(offset + length, size), parts: Promise<ArrayBuffer>[] = [];
    for (let at = offset; at < end;) { const i = Math.floor(at / piece), n = Math.min(end, (i + 1) * piece) - at, range = { offset: at - i * piece, length: n }; parts.push(this.b.get(`maps/${id}/${i}`, { range }).then((o) => { if (!o) throw new Error('no map'); return o.arrayBuffer(); })); at += n; }
    const got = await Promise.all(parts); return { data: got.length === 1 ? got[0] : await new Blob(got).arrayBuffer(), etag: id };
  }
}
export const openWorld = async (b: R2Bucket) => { const o = await b.get('maps/now.json'); if (!o) throw new Error('no map'); return new PMTiles(new Bucket(b, await o.json())); };
let world: Promise<PMTiles> | null = null, base: { at: number; url: string } | null = null;
const none = (s = 204) => new Response(null, { status: s, headers: { 'cache-control': s === 204 ? 'private, max-age=3600' : 'no-store' } });
const pack = async (b: ArrayBuffer) => new Response(new Response(b).body!.pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
export async function mapTile(env: Env, S: Settings, req: Request, path: string): Promise<Response> {
  const [end, who, sign] = cookie(req, PASS).split('.'); if (!sign || +end < Date.now() / 1000 || !same(sign, await hmac(env.HASH_KEY, `map:${end}.${who}`))) return none(403);
  if (!(await env.TILES.limit({ key: who })).success) return none(429);
  const m = path.match(/^\/map\/(w|t|b)\/(\d{1,2})\/(\d{1,6})\/(\d{1,6})$/); if (!m) return none(404); const [kind, z, x, y] = [m[1], +m[2], +m[3], +m[4]]; if (z > 15 || x >= 2 ** z || y >= 2 ** z) return none(404);
  const keep = { 'cache-control': 'private, max-age=604800', 'x-content-type-options': 'nosniff' }, tile = 'application/vnd.mapbox-vector-tile';
  if (kind === 'w') {
    let r; try { r = await (await (world ||= openWorld(env.MAPS))).getZxy(z, x, y); } catch { world = null; return none(503); } if (!r) return none();
    return new Response(await pack(r.data), { headers: { ...keep, 'content-type': tile, 'content-encoding': 'gzip' }, encodeBody: 'manual' } as ResponseInit);
  }
  try {
    let url: string; if (kind === 't') url = `${S.terrain}/${z}/${x}/${y}.png`;
    else { if (!base || Date.now() - base.at > 6 * 36e5) { const j: any = await (await fetch(S.baseMap, { signal: AbortSignal.timeout(8000) })).json(); base = { at: Date.now(), url: j.tiles[0] }; } url = base.url.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)); }
    const r = await fetch(url, { signal: AbortSignal.timeout(10000), cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 2592000, '404': 86400, '500-599': 0 } } } as RequestInit); if (!r.ok) return none(r.status === 404 ? 204 : 503);
    return new Response(r.body, { headers: { ...keep, 'content-type': kind === 't' ? 'image/png' : tile } });
  } catch { base = null; return none(503); }
}
