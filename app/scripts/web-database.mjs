// The way to Supabase from a computer in the cloud, which can only open web addresses and never a database directly.
// Every question is one web request to Supabase's own address. Nothing is remembered in between, so each request must be whole by itself: Postgres does all of it or nothing.
import { setTimeout as sleep } from 'node:timers/promises';
export const SUPABASE = 'https://api.supabase.com';
export function supabase({ base = SUPABASE, token = 'from-the-proxy', wait = 1500 } = {}) {
  const ask = async (method, path, body) => {
    for (let go = 1; ; go++) {
      let r, text = ''; try { r = await fetch(base + path, { method, signal: AbortSignal.timeout(120000), headers: { authorization: 'Bearer ' + token, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }); text = await r.text(); } catch (e) { if (go < 5) { await sleep(wait * go); continue; } throw new Error('Supabase did not answer: ' + (e.cause?.code || e.name)); }
      // too many at once, or a short hiccup on their side
      if ((r.status === 429 || r.status >= 500 && !/ERROR/.test(text)) && go < 6) { await sleep(Math.min(60000, Math.max(wait * go, 1000 * (+r.headers.get('retry-after') || 0)))); continue; }
      let j; try { j = JSON.parse(text); } catch { j = null; } if (r.ok) return j; const e = new Error(`Supabase said ${r.status}: ${String(j?.message || text).slice(0, 300)}`); e.status = r.status; throw e;
    }
  };
  return {
    pooler: async (ref) => { const l = [].concat(await ask('GET', `/v1/projects/${ref}/config/database/pooler`)); return l.find((x) => x.database_type === 'PRIMARY') || l[0]; },
    // Supabase's own public door to the tables. The app never uses it, so it stays shut
    shut: (ref) => ask('PATCH', `/v1/projects/${ref}/postgrest`, { db_schema: '' }),
    // looks enough like the usual connection for app/scripts/migrate.mjs
    database: (ref) => ({ web: true, end: async () => {}, query: async (query, parameters) => { const rows = await ask('POST', `/v1/projects/${ref}/database/query`, { query, ...(parameters?.length ? { parameters } : {}) }); return { rows: Array.isArray(rows) ? rows : [] }; } }),
  };
}
// a newer map takes the place of the older one. Names may change places without clashing, a name that the owner chose stays, and nobody loses the watershed they live in
export const takeOver = (load) => `update wd.watershed set name = name || chr(8203) || id::text where not own_name;
  insert into wd.watershed (id, key, name, color, area, lng, lat, box) select s.id, s.key, case when exists (select from wd.watershed o where o.own_name and o.name = s.name and o.id <> s.id) then s.name || ' ' || s.id else s.name end, s.color, s.area, s.lng, s.lat, s.box from ${load} s
    on conflict (id) do update set key = excluded.key, name = case when wd.watershed.own_name then wd.watershed.name else excluded.name end, color = excluded.color, area = excluded.area, lng = excluded.lng, lat = excluded.lat, box = excluded.box;
  delete from wd.watershed_part; delete from wd.watershed where id not in (select id from ${load}) and not exists (select from wd.member);
  update wd.watershed w set name = split_part(name, chr(8203), 1) || case when exists (select from wd.watershed o where o.name = split_part(w.name, chr(8203), 1)) then ' ' || id else '' end where position(chr(8203) in name) > 0;`;
const text = (v) => v === null || v === undefined ? 'null' : "'" + String(v).replaceAll("'", "''") + "'", BOX = (v) => v ? "'{" + v.join(',') + "}'::float8[]" : 'null';
// copies the finished watersheds from the database on this computer, where the slow work is already done. `mark` is the last step, so a copy that was cut short simply starts again
export async function copyMap(web, here, mark, say = () => {}, most = 700000) {
  const sheds = (await here.query('select id, key, name, color, area, lng, lat, box from wd.watershed order by id')).rows;
  await web.query('drop table if exists public.wd_load, public.wd_load_part, public.wd_load_country; create table public.wd_load (like wd.watershed including defaults); create table public.wd_load_part (watershed_id int, geom geometry(Geometry, 4326)); create table public.wd_load_country (code text, currency text, geom geometry(Geometry, 4326)); alter table public.wd_load enable row level security; alter table public.wd_load_part enable row level security; alter table public.wd_load_country enable row level security');
  const send = async (head, rows) => { let some = [], long = 0; const go = async () => { if (some.length) await web.query(head + some.join(',')); some = []; long = 0; }; for await (const r of rows) { if (long + r.length > most) await go(); some.push(r); long += r.length; } await go(); };
  await send('insert into public.wd_load (id, key, name, color, area, lng, lat, box) values ', sheds.map((s) => `(${s.id},${text(s.key)},${text(s.name)},${s.color},${s.area},${s.lng},${s.lat},${BOX(s.box)})`));
  let sent = 0, said = 0; async function* parts() { for (const s of sheds) for (const p of (await here.query("select encode(st_asbinary(geom), 'base64') g from wd.watershed_part where watershed_id = $1", [s.id])).rows) { sent++; if (sent - said >= 20000) { said = sent; say(`${sent} pieces of the map are there.`); } yield `(${s.id},st_geomfromwkb(decode('${p.g.replaceAll('\n', '')}','base64'),4326))`; } }
  await send('insert into public.wd_load_part values ', parts());
  await send('insert into public.wd_load_country values ', (await here.query("select code, currency, encode(st_asbinary(geom), 'base64') g from wd.country")).rows.map((c) => `(${text(c.code)},${text(c.currency)},st_geomfromwkb(decode('${c.g.replaceAll('\n', '')}','base64'),4326))`));
  const n = (await web.query('select (select count(*)::int from public.wd_load) s, (select count(*)::int from public.wd_load_part) p')).rows[0]; if (n?.s !== sheds.length || n?.p !== sent) throw new Error(`Only ${n?.p} of ${sent} pieces arrived. Start it again.`);
  // everything changes places in one step, so nobody ever sees half a map
  await web.query(`${takeOver('public.wd_load')} insert into wd.watershed_part (watershed_id, geom) select watershed_id, geom from public.wd_load_part;
    delete from wd.country; insert into wd.country (code, currency, geom) select code, currency, geom from public.wd_load_country; drop table public.wd_load, public.wd_load_part, public.wd_load_country; ${mark}`);
  await web.query('analyze wd.watershed_part'); await web.query('analyze wd.country'); return { watersheds: sheds.length, pieces: sent };
}
