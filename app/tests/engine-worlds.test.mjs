// 60 simulated worlds that live through several seasons. After every step every rule is checked by the database itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { World, RULES, AFTER_RENEWAL } from './engine-help.mjs';
import { ROOT } from '../../scripts/lib.mjs';
const rnd = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const tally = { worlds: 0, steps: 0, renewals: 0, highest: {}, moves: {} };

async function live(seed) {
  const r = rnd(seed), tall = seed % 6 === 0, small = tall || seed % 2 === 0, least = small ? 3 : 12, x = await World.make('wd_sim_' + seed, { least }), pick = (a) => a[Math.floor(r() * a.length)], crowd = tall ? 243 : small ? 90 : 70, steps = tall ? 160 : small ? 420 : 320; let high = 1, late = false;
  try {
    const all = await x.people(crowd, () => pick(['m', 'f', 'm', 'f', 'n', null])), idle = new Set(); let seasons = await x.q('select starts_at, ends_at from wd.season where ends_at > wd.now() order by starts_at limit 40'); const left = Math.ceil(steps / 5);
    const check = async (what) => { const bad = (await x.q(RULES)).filter((b) => !(late && b.bad === 'overdue clock')); assert.deepEqual(bad, [], `world ${seed}, after ${what}`); };
    const does = async (what, sql, v) => { const no = await x.no(sql, v); if (!no) tally.moves[what] = (tally.moves[what] || 0) + 1; return no; };
    // the biggest tribes draw more people, so that some grow past the minimum
    const tribes = (l) => x.q('select t.id, t.level, wd.present_in(t.id) as n from wd.tribe t where gone_at is null and not asleep and ($1::int is null or level = $1) order by 3 desc', [l]);
    if (tall) {                                                                              // a whole pyramid: 81 tribes of 3, then 27 above them, and so on up to one Planet tribe
      let up = all; for (let l = 1; l <= 6; l++) { const next = []; for (let i = 0; i < up.length; i += 3) { if (l === 6 && i) break; const t = await x.start(up[i], l, l === 1 ? pick(['m', 'f']) : null); if (l < 6) await x.join(up.slice(i + 1, i + 3), t); next.push(up[i]); } up = next; await check('building level ' + l); }
      high = await x.one('select max(level) from wd.tribe where gone_at is null'); assert.equal(high, 6);
    }
    for (let i = 0; i < steps; i++) {
      const me = pick(all), d = r(); let what;
      if (r() < 0.6) for (const q of all) if (!idle.has(q) && r() < 0.25) await x.q('select wd.seen($1)', [q]);
      if (d < 0.10) { what = 'start'; const l = 1 + Math.floor(r() * r() * 6); await does(what, `select wd.tribe_start($1, $2, 'T', '🌊', 1, 1, $3)`, [me, l, pick(['m', 'f'])]); }
      else if (d < 0.16) {                                                                   // whoever may go up, goes up
        what = 'climb'; for (const c of await x.q(`select s.member_id as who, t.level + 1 as l from wd.seat s join wd.tribe t on t.id = s.tribe_id where t.level < 6 and wd.present_in(t.id) >= wd.least() and not exists (select from wd.membership m where m.member_id = s.member_id and m.level = t.level + 1)`)) {
          const up = (await tribes(c.l))[0]; if (up && r() < 0.85) await does(what, 'select wd.lock_tribes(), wd.admit($1, $2)', [c.who, up.id]); else await does(what, `select wd.tribe_start($1, $2, 'Up', '🌊', 1, 1, null)`, [c.who, c.l]); await check(what); } }
      else if (d < 0.40) { what = 'join'; for (let j = 0; j < 4; j++) { const who = pick(all), t = (await tribes(r() < 0.7 ? 1 : null)).slice(0, small ? 9 : 4); if (!t.length) break; const go = pick(t); if (!(await does('apply', 'select wd.tribe_apply($1, $2)', [who, go.id]))) { const app = await x.one(`select id from wd.application where member_id = $1 and tribe_id = $2 and state = 'open'`, [who, go.id]); if (app) for (const y of await x.q('select member_id from wd.present where tribe_id = $1 order by random() limit 4', [go.id])) await does('yes', 'select wd.tribe_yes($1, $2)', [y.member_id, app]); } await check(what); } }
      else if (d < 0.46) { what = 'leave'; const t = await x.one('select tribe_id from wd.membership where member_id = $1 order by random() limit 1', [me]); if (t) await does(what, 'select wd.tribe_leave($1, $2)', [me, t]); }
      else if (d < 0.66) { what = 'vote'; for (let j = 0; j < 8; j++) { const v = (await x.q('select tribe_id, member_id from wd.present order by random() limit 1'))[0]; if (!v) break; const kind = pick(['m', 'f']), who = await x.one('select member_id from wd.present where tribe_id = $1 and leads_as = $2 order by random() limit 1', [v.tribe_id, kind]); if (who) await does(what, 'select wd.tribe_vote($1, $2, $3, $4)', [v.member_id, v.tribe_id, kind, r() < 0.1 ? null : who]); } }
      else if (d < 0.76) { what = 'remove'; const s = (await x.q('select tribe_id, member_id from wd.membership order by random() limit 1'))[0]; if (s) { for (const f of await x.q('select member_id from wd.present where tribe_id = $1 and member_id <> $2 order by random() limit 4', [s.tribe_id, s.member_id])) await does('flag', 'select wd.raise_concern($1, $2, $3)', [f.member_id, s.tribe_id, s.member_id]); for (const l of await x.seats(s.tribe_id)) await does(r() < 0.7 ? what : 'stay', 'select wd.decide_person($1, $2, $3, $4)', [l.who, s.tribe_id, s.member_id, r() < 0.3]); } }
      else if (d < 0.80) { what = 'choice'; await does(what, 'select wd.set_leading($1, $2)', [me, pick(['m', 'f', 'n'])]); }
      else if (d < 0.86) { what = 'go quiet'; if (idle.has(me)) { idle.delete(me); await x.q('select wd.seen($1)', [me]); tally.moves['come back'] = (tally.moves['come back'] || 0) + 1; } else if (idle.size < crowd / 4) idle.add(me); }
      else if (d < 0.89) { what = 'suspend'; const st = await x.one('select state from wd.member where id = $1', [me]); if (st === 'active') { await x.q(`update wd.member set state = 'suspended' where id = $1`, [me]); await x.q('select wd.lock_tribes(), wd.rebuild(wd.my_tribes($1))', [me]); } else if (st === 'suspended') { await x.q(`update wd.member set state = 'active' where id = $1`, [me]); await x.q('select wd.come_back($1)', [me]); } tally.moves[what] = (tally.moves[what] || 0) + 1; }
      else if (d < 0.905) { what = 'kick out'; await x.q('select wd.out_everywhere($1)', [me]); await x.q(`update wd.member set state = $2 where id = $1`, [me, pick(['kicked', 'banned', 'deleted'])]); all[all.indexOf(me)] = await x.person(pick(['m', 'f'])); idle.delete(me); tally.moves[what] = (tally.moves[what] || 0) + 1; }
      else { what = 'time'; await x.pass(6 + r() * 90, false); late = r() > 0.8; if (!late) await x.q('select wd.tick_tribes()'); }      // now and then the minute's work comes late
      if (what !== 'time') { await x.q('select wd.tick_tribes()'); late = false; } await check(what);
      high = Math.max(high, (await x.one('select max(level) from wd.tribe where gone_at is null')) || 1); tally.steps++;
      if (i % left === left - 1 || seasons.length && +seasons[0].ends_at < +x.t + 36e5) {                       // a whole renewal
        while (seasons.length && +seasons[0].ends_at < +x.t + 72e5) seasons.shift(); const s = seasons.shift(); if (+s.starts_at > +x.t) await x.to(+s.starts_at + 36e5); late = false; await x.q('select wd.tick_tribes()'); await check('the start of a renewal');
        for (const q of all) if (!idle.has(q)) { await x.q('select wd.seen($1)', [q]); if (r() < 0.85) await x.no('select wd.renew($1, $2, $3)', [q, r() < 0.9, r() < 0.9]); } await check('renewing');
        await x.to(+s.ends_at + 6e4); await check('the end of a renewal'); assert.deepEqual(await x.q(AFTER_RENEWAL), [], `world ${seed}: places above after a renewal`); tally.renewals++;
      }
    }
    tally.worlds++; tally.highest[high] = (tally.highest[high] || 0) + 1; return high;
  } finally { await x.end(); }
}
test('60 simulated worlds keep every rule at every step, and all six levels form', async () => {
  const from = Number(process.env.SEED || 1), many = Number(process.env.WORLDS || 60), queue = Array.from({ length: many }, (_, i) => from + i), highs = [];
  await (await import('./engine-help.mjs')).template(); await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) highs.push(await live(queue.shift())); }));
  console.log(JSON.stringify(tally)); assert.ok(Math.max(...highs) === 6 || many < 60, 'the highest level was ' + Math.max(...highs)); assert.ok(tally.worlds >= Math.min(50, many));
  if (many >= 50) { mkdirSync(join(ROOT, 'reports'), { recursive: true }); writeFileSync(join(ROOT, 'reports/engine-worlds.json'), JSON.stringify(tally, null, 1) + '\n'); }
});
