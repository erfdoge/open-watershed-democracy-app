// Brings a database up to date, on this computer or for real. Running it twice changes nothing.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, readdirSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { seasons } from './seasons.mjs'; import { copyMap, takeOver } from './web-database.mjs';
const here = join(dirname(fileURLToPath(import.meta.url)), '..'), root = join(here, '..');
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 24);
// the real map data wins over the stand in as soon as it is there
export const mapFolder = () => ['real', 'standin'].map((k) => join(root, '.local/maps/out-' + k)).find((d) => existsSync(join(d, 'watersheds.pmtiles')));

// `from` is only needed when db is the way over the web: a finished database on this computer, from which the map is copied
export async function prepare(db, { password, maps = mapFolder(), say = () => {}, from = null } = {}) {
  if (!db.web) await db.query('set statement_timeout = 0');                    // the map takes longer than the two minutes that Supabase allows by itself
  await db.query('create table if not exists public.wd_done (file text primary key, hash text not null, at timestamptz not null default now()); alter table public.wd_done enable row level security; revoke all on public.wd_done from public');
  const done = new Map((await db.query('select file, hash from public.wd_done')).rows.map((r) => [r.file, r.hash]));
  const mark = (f, h) => db.query('insert into public.wd_done (file, hash) values ($1, $2) on conflict (file) do update set hash = excluded.hash, at = now()', [f, h]);
  const files = readdirSync(join(here, 'db')).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    const sql = readFileSync(join(here, 'db', f), 'utf8'), h = hash(sql), once = f.startsWith('0') && f < '010';
    if (once ? done.has(f) : done.get(f) === h) continue;            // tables are made once, functions are renewed whenever they change
    say('database: ' + f); if (db.web) { await db.query(`${sql}\n;insert into public.wd_done (file, hash) values ('${f}', '${h}') on conflict (file) do update set hash = excluded.hash, at = now()`); continue; }
    await db.query('begin'); try { await db.query(sql); await mark(f, h); await db.query('commit'); } catch (e) { await db.query('rollback'); throw new Error(`${f}: ${e.message}${e.position ? ' near: ' + sql.slice(Math.max(0, e.position - 120), +e.position + 60) : ''}${e.where ? '\n' + e.where : ''}`); }
  }
  // the server's own name, with the smallest rights that work
  await db.query('revoke execute on all functions in schema wd from public; grant usage on schema wd to wd_server; grant execute on all functions in schema wd to wd_server; grant select, insert, update, delete on all tables in schema wd to wd_server; revoke insert, update, delete, truncate on wd.admin_log from wd_server; grant insert on wd.admin_log to wd_server; grant usage, select on all sequences in schema wd to wd_server');
  if (password) { if (!/^[a-zA-Z0-9]{20,}$/.test(password)) throw new Error('the database password must be long and plain'); await db.query(`alter role wd_server login password '${password}'`); }
  await db.query("insert into wd.season (id, word, starts_at, ends_at) select (x->>'id')::int, x->>'word', (x->>'starts')::timestamptz, (x->>'ends')::timestamptz from jsonb_array_elements($1::jsonb) x on conflict (id) do nothing", [JSON.stringify(seasons())]);
  await db.query('update wd.season set done_at = ends_at where done_at is null and ends_at < now() and not exists (select from wd.member)');
  if (maps) {
    const f = join(maps, 'watersheds.jsonl'), h = hash(readFileSync(join(maps, 'watersheds.pmtiles')).subarray(0, 1 << 20)) + maps.slice(-4);
    if (done.get('maps') !== h && db.web) { say('Sending the map. This takes a few minutes.'); await copyMap(db, from, `insert into public.wd_done (file, hash) values ('maps', '${h}') on conflict (file) do update set hash = excluded.hash, at = now()`, say); }
    else if (done.get('maps') !== h) {
      say('database: watersheds'); await db.query('begin; create temp table w (j jsonb) on commit drop');
      let some = [], long = 0; const put = async () => { if (some.length) await db.query('insert into w select jsonb_array_elements($1::jsonb)', ['[' + some.join(',') + ']']); some = []; long = 0; };
      for await (const line of createInterface({ input: createReadStream(f) })) { some.push(line); long += line.length; if (long > 8e6) await put(); } await put();
      await db.query(`create temp table wd_load (like wd.watershed including defaults) on commit drop; insert into wd_load (id, key, name, color, area, lng, lat, box) select (j->>'id')::int, j->>'key', j->>'name', (j->>'color')::int, (j->>'area')::int, (j->'at'->>0)::float8, (j->'at'->>1)::float8, array(select v::float8 from jsonb_array_elements_text(j->'box') v) from w; ${takeOver('wd_load')}`);
      await db.query("insert into wd.watershed_part select (j->>'id')::int, st_subdivide(st_makevalid(st_setsrid((j->>'geom')::geometry, 4326)), 128) from w; commit");
      const c = join(maps, 'countries.jsonl');
      await db.query('delete from wd.country'); await db.query("insert into wd.country select j->>'code', j->>'currency', st_subdivide(st_makevalid(st_setsrid((j->>'geom')::geometry, 4326)), 128) from jsonb_array_elements($1::jsonb) j", ['[' + readFileSync(c, 'utf8').trim().split('\n').join(',') + ']']);
      await db.query('analyze wd.watershed_part; analyze wd.country'); await mark('maps', h);
    }
  }
}
export async function migrate(w, s, opt = {}) {
  const db = new pg.Client({ connectionString: opt.database || w.database }); await db.connect();
  try { await prepare(db, { password: s && s.DATABASE_PASSWORD, ...opt }); } finally { await db.end(); }
}
