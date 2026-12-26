// Fresh copies of the real database for the rules engine's tests, with a clock the tests can turn.
import pg from 'pg';
import { world, secrets } from '../../scripts/lib.mjs';
import { startPostgres, psql } from '../../scripts/start.mjs';
import { getTools } from '../../scripts/tools.mjs';
import { prepare } from '../scripts/migrate.mjs';
export const w = world('proof');
let ready;
const TEMPLATE = 'wd_engine';
export const at = (name) => `postgres://wd_owner@127.0.0.1:${w.ports.postgres}/${name}`;
export async function template() {
  return ready ||= (async () => {
    await getTools(() => {}); startPostgres(w); psql(w, 'postgres', `drop database if exists ${TEMPLATE} with (force)`); psql(w, 'postgres', `create database ${TEMPLATE}`);
    const db = new pg.Client({ connectionString: at(TEMPLATE) }); await db.connect(); await prepare(db, { maps: null });
    await db.query(`create or replace function wd.now() returns timestamptz language sql stable as $$ select coalesce(nullif(current_setting('wd.now', true), '')::timestamptz, clock_timestamp()) $$`);
    // one simple square of land for everyone, because these tests are about people
    await db.query(`insert into wd.watershed values (1, 'T1', 'Test River', 0, 1, 0, 0, '{-90,-45,90,45}'); insert into wd.watershed_part values (1, st_makeenvelope(-90, -45, 90, 45, 4326)); alter table wd.member alter column watershed_id set default 1`);
    await db.end();
  })();
}
export class World {
  static async make(name, { least = 12, start = '2027-01-10T12:00:00Z' } = {}) {
    await template(); const x = new World(); x.name = name;
    psql(w, 'postgres', `drop database if exists ${name} with (force)`); psql(w, 'postgres', `create database ${name} template ${TEMPLATE}`);
    x.db = new pg.Client({ connectionString: at(name) }); x.db.on('error', () => {}); await x.db.connect(); x.t = new Date(start); x.n = 0;
    await x.q(`update wd.config set value = $1::jsonb where key = 'least'`, [String(least)]); await x.clock();
    await x.q('update wd.season set done_at = ends_at where ends_at < wd.now()'); return x;
  }
  async end() { await this.db.end(); psql(w, 'postgres', `drop database if exists ${this.name} with (force)`); }
  async q(sql, v) { return (await this.db.query(sql, v)).rows; }
  async one(sql, v) { const r = (await this.q(sql, v))[0]; return r && Object.values(r)[0]; }
  async clock() { await this.q(`select set_config('wd.now', $1, false)`, [this.t.toISOString()]); }
  async pass(hours, tick = true) { this.t = new Date(+this.t + hours * 36e5); await this.clock(); if (tick) await this.q('select wd.tick_tribes()'); }
  async to(date, tick = true) { this.t = new Date(date); await this.clock(); if (tick) await this.q('select wd.tick_tribes()'); }
  async person(leading = null) { const i = ++this.n; return this.one(`insert into wd.member (state, email, username, emoji, watershed_id, leads_as, last_seen, joined_at) values ('active', $1, $2, '🌊', 1, $3, wd.now(), wd.now()) returning id`, [`p${i}@example.test`, 'user' + i, leading]); }
  people(n, leading = null) { return (async () => { const r = []; for (let i = 0; i < n; i++) r.push(await this.person(typeof leading === 'function' ? leading(i) : leading)); return r; })(); }
  start(me, level = 1, seat = 'f') { return this.one('select wd.tribe_start($1, $2, $3, $4, 1, 1, $5)', [me, level, 'Tribe ' + (++this.n), '🌊', seat]); }
  // straight in, the way three yeses would, without the paperwork
  async join(who, t) { for (const x of [].concat(who)) { this.t = new Date(+this.t + 1000); await this.clock(); await this.q('select wd.lock_tribes(), wd.admit($1, $2)', [x, t]); } }
  // answers with the refusal's code, or null when it was allowed
  async no(sql, v) { try { await this.db.query(sql, v); return null; } catch (e) { if (e.code !== 'WD000') throw e; return e.message; } }
  seats(t) { return this.q('select kind, member_id as who, neutral from wd.seat where tribe_id = $1 order by kind', [t]); }
  async leader(t, kind) { return this.one('select member_id from wd.seat where tribe_id = $1 and kind = $2', [t, kind]); }
  level(who, l) { return this.one('select tribe_id from wd.membership where member_id = $1 and level = $2', [who, l]); }
  vote(me, t, kind, who) { return this.no('select wd.tribe_vote($1, $2, $3, $4)', [me, t, kind, who]); }
}
// everything that must be true after every single step
export const RULES = `
  select 'no leader' as bad, t.id::text as what from wd.tribe t where t.gone_at is null and exists (select from wd.present where tribe_id = t.id) and not exists (select from wd.seat where tribe_id = t.id)
  union all select 'leader is not a present member', s.tribe_id::text from wd.seat s where not exists (select from wd.present p where p.tribe_id = s.tribe_id and p.member_id = s.member_id)
  union all select 'two tribes at one level', member_id::text from wd.membership group by member_id, level having count(*) > 1
  union all select 'two seats in one tribe', member_id::text from wd.seat group by tribe_id, member_id having count(*) > 1
  union all select 'higher place without a seat below', m.member_id::text from wd.membership m where m.level > 1 and not exists (select from wd.seat s join wd.tribe t on t.id = s.tribe_id where s.member_id = m.member_id and t.level = m.level - 1)
  union all select 'more than 150', tribe_id::text from wd.present group by tribe_id having count(*) > 150
  union all select 'bad level', id::text from wd.tribe where level not between 1 and 6
  union all select 'level does not match', m.member_id::text from wd.membership m join wd.tribe t on t.id = m.tribe_id where t.level <> m.level or t.gone_at is not null
  union all select 'empty tribe left behind', t.id::text from wd.tribe t where t.gone_at is null and not exists (select from wd.membership where tribe_id = t.id)
  union all select 'seat not chosen by its holder', s.member_id::text from wd.seat s join wd.member m on m.id = s.member_id where not s.neutral and m.leads_as is distinct from s.kind
  union all select 'vote from or for an outsider', b.tribe_id::text from wd.ballot b where not exists (select from wd.membership where tribe_id = b.tribe_id and member_id = b.voter_id) or not exists (select from wd.membership where tribe_id = b.tribe_id and member_id = b.candidate_id)
  union all select 'overdue clock', a.tribe_id::text from wd.ahead a where a.since <= wd.now() - interval '72 hours'
  union all select 'clock runs for someone who is not ahead', a.tribe_id::text from wd.ahead a where not exists (select from wd.counted c where c.tribe_id = a.tribe_id and c.kind = a.kind and c.member_id = a.member_id and c.n > coalesce((select max(n) from wd.counted o where o.tribe_id = c.tribe_id and o.kind = c.kind and o.member_id <> c.member_id), 0))
  union all select 'someone gone still holds a place', m.member_id::text from wd.membership m join wd.member p on p.id = m.member_id where p.state in ('kicked', 'banned', 'deleted')
  union all select 'two open applications at one level', member_id::text from wd.application where state = 'open' group by member_id, level having count(*) > 1`;
export const AFTER_RENEWAL = `select m.member_id::text as what from wd.membership m where m.level > 1 and not exists (select from wd.seat s join wd.tribe t on t.id = s.tribe_id where s.member_id = m.member_id and t.level = m.level - 1 and not t.asleep and wd.present_in(t.id) >= wd.least())`;
