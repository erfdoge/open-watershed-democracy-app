// The rules engine, every single case that is about tribes.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { World, RULES, AFTER_RENEWAL } from './engine-help.mjs';
import { seasons } from '../scripts/seasons.mjs';
const open = []; let k = 0;
const make = async (o) => { const x = await World.make('wd_case_' + (++k), o); open.push(x); return x; };
const fine = async (x) => assert.deepEqual(await x.q(RULES), []);
after(async () => { for (const x of open) await x.end(); });
const settle = (x) => x.pass(24 * 8);                                                // everyone may vote after 7 days

test('the Equinoxes and Solstices fall on the right days', () => {
  const s = seasons(2027, 2028).map((x) => x.starts.slice(0, 10) + ' ' + x.word);
  assert.deepEqual(s, ['2027-03-20 Equinox', '2027-06-21 Solstice', '2027-09-23 Equinox', '2027-12-22 Solstice', '2028-03-20 Equinox', '2028-06-20 Solstice', '2028-09-22 Equinox', '2028-12-21 Solstice']);
});
test('3. one person alone starts a tribe, leads it and cannot open level 2', async () => {
  const x = await make(), a = await x.person(), t = await x.start(a);
  assert.deepEqual(await x.seats(t), [{ kind: 'f', who: a, neutral: false }]);
  assert.equal(await x.no(`select wd.tribe_start($1, 2, 'Up', '🌊', 1, 1, 'f')`, [a]), 'level_closed'); assert.equal(await x.no(`select wd.tribe_start($1, 7, 'Up', '🌊', 1, 1, 'f')`, [a]), 'level_closed'); await fine(x);
});
async function tower(x) {                                                             // one person who leads at levels 1, 2 and 3
  const boss = await x.person('m'), t1 = await x.start(boss, 1, 'm'), folk = await x.people(13, (i) => (i % 2 ? 'm' : 'f')); await x.join(folk, t1);
  const t2 = await x.start(boss, 2, 'm'); const leads = [];
  for (let i = 0; i < 12; i++) { const l = await x.person(i % 2 ? 'm' : 'f'), t = await x.start(l, 1, i % 2 ? 'm' : 'f'); await x.join(await x.people(11), t); await x.join(l, t2); leads.push([l, t]); }
  const t3 = await x.start(boss, 3, 'm'); return { boss, t1, t2, t3, folk, leads };
}
test('4. losing the level 1 seat takes every place above in the same moment', async () => {
  const x = await make(), { boss, t1, t2, t3, folk } = await tower(x); await settle(x); await fine(x);
  assert.equal(await x.leader(t2, 'm'), boss); assert.equal(await x.leader(t3, 'm'), boss);
  const rival = folk[1]; for (const v of folk.slice(0, 5)) assert.equal(await x.vote(v, t1, 'm', rival), null);
  await x.pass(71); assert.equal(await x.leader(t1, 'm'), boss); await x.pass(1.1); await fine(x);
  assert.equal(await x.leader(t1, 'm'), rival); assert.equal(await x.level(boss, 1), t1); assert.equal(await x.level(boss, 2), undefined); assert.equal(await x.level(boss, 3), undefined);
  assert.equal(await x.level(rival, 2), t2); assert.notEqual(await x.leader(t2, 'm'), rival); assert.equal(await x.level(rival, 3), undefined);
  assert.equal(await x.one('select gone_at is not null from wd.tribe where id = $1', [t3]), true);   // nobody else was in it
  for (const [t, who] of [[t2, boss], [t3, boss]]) assert.equal(await x.no('select wd.in_tribe($1, $2)', [who, t]), 'not_yours');
});
test('5. a challenger who ties after 71 hours changes nothing, and the clock starts again', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), p = await x.people(13, 'f'); await x.join(p, t); await settle(x);
  await x.vote(p[1], t, 'f', p[0]); await x.vote(p[2], t, 'f', p[0]); await x.vote(p[3], t, 'f', a); const said = await x.one(`select count(*)::int from wd.notice where member_id = $1 and kind = 'clock_started'`, [a]); assert.equal(said, 1);
  await x.pass(71); await x.vote(p[4], t, 'f', a); assert.equal(await x.one('select count(*)::int from wd.ahead'), 0); await x.pass(10); assert.equal(await x.leader(t, 'f'), a);
  await x.vote(p[5], t, 'f', p[0]); await x.pass(71); assert.equal(await x.leader(t, 'f'), a); await x.pass(1.1); assert.equal(await x.leader(t, 'f'), p[0]); await fine(x);
});
test('a lead that is already 72 hours old wins, even when someone votes against it a minute later', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), p = await x.people(13, 'f'); await x.join(p, t); await settle(x);
  await x.vote(p[1], t, 'f', p[0]); await x.pass(72.02, false); await x.vote(p[2], t, 'f', a); assert.equal(await x.leader(t, 'f'), p[0]); await fine(x);
});
test('6. one tap a season keeps a tribe awake; a season of silence puts it to sleep, and one sign of life wakes it', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), ends = await x.q(`select starts_at, ends_at from wd.season where ends_at > wd.now() order by starts_at limit 6`);
  for (const s of ends.slice(0, 3)) { await x.to(+s.starts_at + 36e5); await x.q('select wd.seen($1)', [a]); await x.q('select wd.renew($1, true, true)', [a]); await x.to(+s.ends_at + 6e4); assert.equal(await x.one('select asleep from wd.tribe where id = $1', [t]), false); assert.equal(await x.leader(t, 'f'), a); await fine(x); }
  await x.to(+ends[3].ends_at + 6e4); assert.equal(await x.one('select asleep from wd.tribe where id = $1', [t]), true); await fine(x);
  const b = await x.person(); assert.equal(await x.no('select wd.tribe_apply($1, $2)', [b, t]), 'tribe_gone');
  await x.to(+ends[4].ends_at + 6e4); assert.equal(await x.one('select away from wd.member where id = $1', [a]), true);
  await x.q('select wd.seen($1)', [a]); await x.q('select wd.life($1)', [t]); assert.equal(await x.one('select asleep from wd.tribe where id = $1', [t]), false); assert.equal(await x.leader(t, 'f'), a); await fine(x);
});
test('7. from 12 to 11 in the middle of a season: places above stay until the renewal ends', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), p = await x.people(11); await x.join(p, t); const up = await x.start(a, 2);
  await x.q('select wd.tribe_leave($1, $2)', [p[0], t]); assert.equal(await x.level(a, 2), up); const s = (await x.q('select starts_at, ends_at from wd.season where ends_at > wd.now() order by 1 limit 1'))[0];
  await x.to(+s.starts_at + 6e4); for (const m of [a, ...p.slice(1)]) { await x.q('select wd.seen($1)', [m]); } await x.q('select wd.renew($1, true, true)', [a]); assert.equal(await x.level(a, 2), up);
  await x.to(+s.ends_at + 6e4); assert.equal(await x.level(a, 2), undefined); assert.equal(await x.leader(t, 'f'), a); assert.deepEqual(await x.q(AFTER_RENEWAL), []); await fine(x);
});
const may = (x, l, t, who) => x.one('select wd.may_remove($1, $2, $3)', [l, t, who]);
const flag = (x, by, t, who) => x.no('select wd.raise_concern($1, $2, $3)', [by, t, who]);
const out = (x, l, t, who, stay = false) => x.no('select wd.decide_person($1, $2, $3, $4)', [l, t, who, stay]);
test('8. a leader flagged by 3 members is never asked to judge themselves', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), p = await x.people(13, (i) => (i ? null : 'm')); await x.join(p, t); await settle(x);
  for (const v of p.slice(1, 4)) await flag(x, v, t, a); assert.equal(await may(x, a, t, a), null); assert.equal(await out(x, a, t, a), 'not_yours_to_decide'); assert.equal(await x.one(`select count(*)::int from wd.notice where kind = 'can_they_stay'`), 0);
  for (const v of p.slice(1, 4)) await x.vote(v, t, 'm', p[0]); await x.pass(73); assert.equal(await x.leader(t, 'm'), p[0]);        // a second leader arrives and is asked
  assert.equal(await x.one(`select member_id from wd.notice where kind = 'can_they_stay'`), p[0]); assert.equal(await out(x, a, t, a), 'not_yours_to_decide'); assert.equal(await out(x, p[0], t, a), null); assert.equal(await x.level(a, 1), undefined); await fine(x);
});
test('19. a leader cannot let a tribe shrink to throw out a rival alone', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), p = await x.people(11, 'f'); await x.join(p, t); await settle(x);
  assert.equal(await out(x, a, t, p[0]), 'not_yours_to_decide'); await x.q('select wd.tribe_leave($1, $2)', [p[10], t]); assert.equal(await out(x, a, t, p[0]), 'not_yours_to_decide');
  await flag(x, a, t, p[0]); assert.equal(await out(x, a, t, p[0]), 'not_yours_to_decide');                                    // their own flag does not count
  await flag(x, p[1], t, p[0]); assert.equal(await out(x, a, t, p[0]), null); await fine(x);
});
test('19. a rival 10 hours into the 72 still wins on time when the tribe shrinks', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), p = await x.people(11, 'f'); await x.join(p, t); await settle(x);
  await x.vote(p[1], t, 'f', p[0]); await x.vote(p[2], t, 'f', p[0]); await x.pass(10); await x.q('select wd.tribe_leave($1, $2)', [p[10], t]);
  assert.equal(await x.vote(p[3], t, 'f', a), 'voting_closed'); await flag(x, p[4], t, p[0]); assert.equal(await out(x, a, t, p[0]), 'not_yours_to_decide');   // never about someone who is ahead
  await x.pass(61); assert.equal(await x.leader(t, 'f'), a); await x.pass(1.1); assert.equal(await x.leader(t, 'f'), p[0]); await fine(x);
});
test('19. someone who was put out comes back only with a leader\'s yes', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), [bad, pal, pal2] = await x.people(3); await x.join([bad, pal, pal2], t); assert.equal(await out(x, a, t, bad), null);
  await x.q('select wd.tribe_invite($1, $2, $3)', [pal, t, bad]); await x.q('update wd.tribe set open_door = true where id = $1', [t]);
  assert.equal(await x.one('select wd.tribe_apply($1, $2)', [bad, t]), 'waiting'); const app = await x.one(`select id from wd.application where state = 'open'`);
  for (const v of [pal, pal2]) assert.equal(await x.one('select wd.tribe_yes($1, $2)', [v, app]), false); assert.equal(await x.level(bad, 1), undefined);
  assert.equal(await x.one('select wd.tribe_yes($1, $2)', [a, app]), true); assert.equal(await x.level(bad, 1), t); await fine(x);
});
test('a question about someone who is ahead waits, but never more than 72 hours', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), p = await x.people(12, (i) => (i === 0 ? 'm' : null)); await x.join(p, t); await settle(x);
  await x.vote(p[1], t, 'm', p[0]); await x.pass(1); for (const v of p.slice(2, 5)) await flag(x, v, t, p[0]); assert.equal(await may(x, a, t, p[0]), null);
  await x.pass(20); await x.vote(p[1], t, 'm', null); await x.pass(1); assert.equal(await may(x, a, t, p[0]), 'asked'); assert.equal(await x.one(`select count(*)::int from wd.notice where kind = 'can_they_stay' and member_id = $1`, [a]), 1);
  assert.equal(await out(x, a, t, p[0], true), null); assert.equal(await may(x, a, t, p[0]), null); await x.pass(200); await fine(x);        // "they can stay" needs new flags to ask again
});
test('no answer within 7 days means they stay', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), p = await x.people(12); await x.join(p, t); for (const v of p.slice(1, 4)) await flag(x, v, t, p[0]);
  assert.equal(await may(x, a, t, p[0]), 'asked'); await x.pass(24 * 7 + 1); assert.equal(await may(x, a, t, p[0]), null); assert.equal(await x.level(p[0], 1), t);
});
test('20. at every size from 2 to 150, with some away, someone can always be removed', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a); await x.q('begin');
  let all = [a], stuck = [], checked = 0;
  for (let n = 2; n <= 150; n++) {
    const m = await x.person(); await x.join(m, t); all.push(m);
    for (const away of [0, Math.floor(n / 3), n - 2]) {
      const gone = all.slice(1, 1 + away), rest = all.filter((q) => !gone.includes(q)); await x.q('savepoint s'); if (away) { await x.q('update wd.member set away = true where id = any($1)', [gone]); await x.q('select wd.rebuild(array[$1::bigint])', [t]); }
      for (const who of [rest[rest.length - 1], gone[0]].filter(Boolean)) {                     // someone here, and someone who is away
        const lead = (await x.seats(t)).map((s) => s.who), one = lead.find((l) => l !== who); if (lead.includes(who)) continue;
        for (const by of rest.filter((q) => q !== who && q !== one).slice(0, 3)) await x.q('select wd.raise_concern($1, $2, $3)', [by, t, who]);
        checked++; if (!(await may(x, one, t, who))) stuck.push({ n, away });
      }
      await x.q('rollback to savepoint s');
    }
  }
  await x.q('rollback'); assert.deepEqual(stuck, []); assert.ok(checked > 700, 'checked ' + checked);
});
test('joining: one yes under 12, three from 12, and nothing after 48 hours', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), b = await x.person(); assert.equal(await x.one('select wd.tribe_apply($1, $2)', [b, t]), 'waiting');
  const app = () => x.one(`select id from wd.application where state = 'open' order by made_at desc limit 1`); assert.equal(await x.one('select wd.tribe_yes($1, $2)', [a, await app()]), true);
  const p = await x.people(10); await x.join(p, t); const c = await x.person(); await x.q('select wd.tribe_apply($1, $2)', [c, t]); const q = await app();
  assert.equal(await x.one('select wd.tribe_yes($1, $2)', [a, q]), false); assert.equal(await x.one('select wd.tribe_yes($1, $2)', [a, q]), false); assert.equal(await x.one('select wd.tribe_yes($1, $2)', [b, q]), false); assert.equal(await x.one('select wd.tribe_yes($1, $2)', [p[0], q]), true);
  const d = await x.person(); await x.q('select wd.tribe_apply($1, $2)', [d, t]); const r = await app(); await x.pass(48.1); assert.equal(await x.no('select wd.tribe_yes($1, $2)', [a, r]), 'application_over'); assert.equal(await x.no('select wd.tribe_apply($1, $2)', [d, t]), 'try_next_week');
  await x.pass(24 * 7 + 1); assert.equal(await x.one('select wd.tribe_apply($1, $2)', [d, t]), 'waiting'); const other = await x.start(await x.person('f')); assert.equal(await x.no('select wd.tribe_apply($1, $2)', [d, other]), 'one_application');
  await x.q('select wd.tribe_cancel($1, $2)', [d, t]); assert.equal(await x.one('select wd.tribe_apply($1, $2)', [d, other]), 'waiting'); await fine(x);
});
test('an invite counts as one yes, the open door needs none, and a full tribe takes nobody', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), b = await x.person(); await x.q('select wd.tribe_invite($1, $2, $3)', [a, t, b]); assert.equal(await x.level(b, 1), undefined); assert.equal(await x.one('select wd.tribe_apply($1, $2)', [b, t]), 'in');
  await x.q('update wd.tribe set open_door = true where id = $1', [t]); for (const m of await x.people(148)) assert.equal(await x.one('select wd.tribe_apply($1, $2)', [m, t]), 'in'); assert.equal(await x.no('select wd.tribe_apply($1, $2)', [await x.person(), t]), 'full'); await fine(x);
});
test('switching tribes moves the person, passes the seat on and gives the old votes away', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), p = await x.people(12, 'f'); await x.join(p, t); await settle(x); await x.vote(a, t, 'f', p[0]); await x.vote(p[0], t, 'f', a);
  const t2 = await x.start(a); assert.equal(await x.level(a, 1), t2); assert.equal(await x.one('select count(*)::int from wd.ballot'), 0); assert.equal((await x.seats(t))[0].who, p[0]); await fine(x);
});
test('a tribe where everyone would rather not lead still has a leader, shown simply as Leader', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), p = await x.people(3, 'n'); await x.join(p, t); await x.q('select wd.tribe_leave($1, $2)', [a, t]);
  assert.deepEqual(await x.seats(t), [{ kind: 'f', who: p[0], neutral: true }]); await x.q(`select wd.set_leading($1, 'm')`, [p[0]]); assert.deepEqual(await x.seats(t), [{ kind: 'm', who: p[0], neutral: false }]); await fine(x);
});
test('changing the leading choice gives up the seat and the votes for it', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), p = await x.people(12, (i) => (i % 2 ? 'm' : 'f')); await x.join(p, t); await settle(x); await x.vote(p[1], t, 'f', a); await x.vote(p[2], t, 'f', p[0]); await x.vote(p[3], t, 'f', p[0]);
  await x.q(`select wd.set_leading($1, 'n')`, [a]); assert.equal(await x.leader(t, 'f'), p[0]); assert.equal(await x.one('select count(*)::int from wd.ballot where candidate_id = $1', [a]), 0); await fine(x);
});
test('nobody votes before 7 days, or for someone who did not offer', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), p = await x.people(12, (i) => (i ? null : 'm')); await x.join(p, t); assert.equal(await x.vote(a, t, 'm', p[0]), 'vote_after'); await settle(x); assert.equal(await x.vote(a, t, 'm', p[1]), 'not_open_to_it'); assert.equal(await x.vote(a, t, 'f', p[0]), 'not_open_to_it'); assert.equal(await x.vote(await x.person(), t, 'm', p[0]), 'not_yours'); assert.equal(await x.vote(p[1], t, 'm', p[0]), null);
});
test('an empty seat above waits for the next leader below, and closes with the renewal', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), p = await x.people(13, (i) => (i === 0 ? 'm' : null)); await x.join(p, t); await settle(x); await x.vote(p[1], t, 'm', p[0]); await x.pass(73); assert.equal(await x.leader(t, 'm'), p[0]);
  const up = await x.start(a, 2), b = await x.person('f'), tb = await x.start(b); await x.join(await x.people(11), tb); await x.join([p[0], b], up); await x.q('select wd.tribe_leave($1, $2)', [a, t]); assert.equal(await x.level(a, 2), undefined); assert.equal(await x.one('select count(*)::int from wd.waiting_place'), 1);
  await x.q(`select wd.set_leading($1, 'f')`, [p[2]]); await x.vote(p[3], t, 'f', p[2]); await x.pass(73); assert.equal(await x.leader(t, 'f'), p[2]); assert.equal(await x.level(p[2], 2), up); assert.equal(await x.one('select count(*)::int from wd.waiting_place'), 0); await fine(x);
});
test('someone who comes back to a full tribe is told kindly', async () => {
  const x = await make(), a = await x.person('f'), t = await x.start(a), b = await x.person(); await x.join(b, t); await x.q('update wd.member set away = true where id = $1', [b]); await x.join(await x.people(149), t); assert.equal(await x.one('select wd.present_in($1)', [t]), 150);
  await x.q('select wd.seen($1)', [b]); assert.equal(await x.level(b, 1), undefined); assert.equal(await x.one(`select kind from wd.notice where member_id = $1`, [b]), 'full_while_away'); await fine(x);
});
