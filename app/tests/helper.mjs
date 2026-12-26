// Shared by every test of the Open Watershed server. The proof world is already running when these start (see scripts/proof.mjs).
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID, randomBytes, createHmac } from 'node:crypto';
import pg from 'pg';
import { world, secrets, request, ROOT, sleep } from '../../scripts/lib.mjs';
export { test, before, after, describe, assert, request, sleep, ROOT, randomUUID, randomBytes, createHmac, readFileSync, readdirSync, existsSync, join };
export const w = world(process.env.WORLD || 'proof'), s = secrets(w), SITE = w.website, APP = w.app, STAND = w.standins, CONTACT = JSON.parse(readFileSync(join(ROOT, 'places.json'), 'utf8')).contact;
export const save = (file, data) => { const p = join(ROOT, 'reports', file); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 1) + '\n'); };
export const db = new pg.Pool({ connectionString: w.database, max: 8 }); db.on('error', () => {});
after(() => db.end());
export const q = async (sql, ...v) => (await db.query(sql, v)).rows;
export const one = async (sql, ...v) => { const r = (await q(sql, ...v))[0]; return r && Object.values(r)[0]; };
// the tests' own way to turn the clock of the whole app
export const passTime = async (span) => { await q(`update wd.test_clock set shift = shift + $1::interval`, span); };
export const jumpTo = async (when) => { await q(`update wd.test_clock set shift = $1::timestamptz - clock_timestamp()`, when); };
// back to today, with every renewal that was only jumped past open again
export const resetTime = () => q(`update wd.test_clock set shift = '0'; update wd.season set done_at = null where ends_at > clock_timestamp(); delete from wd.job where kind = 'renewal_told'`);
export const tick = async () => { const r = await request(APP + '/__scheduled?cron=*+*+*+*+*'); assert.equal(r.status, 200, r.text); await sleep(300); };

export const hash = (t) => createHmac('sha256', s.APP_HASH_KEY).update('s:' + t).digest('hex');
export const newIp = () => `10.${(Math.random() * 255) | 0}.${(Math.random() * 255) | 0}.${1 + ((Math.random() * 250) | 0)}`;
// one person's phone, without a browser: it keeps its cookies
export class Person {
  constructor() { this.jar = new Map(); this.ip = newIp(); }
  async go(path, o = {}) {
    const url = path.startsWith('http') ? path : APP + path, r = await request(url, { ...o, headers: { ...(this.jar.size ? { cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}), 'cf-connecting-ip': this.ip, ...o.headers } });
    for (const c of r.cookies) { const [kv] = c.split(';'), i = kv.indexOf('='), k = kv.slice(0, i), v = kv.slice(i + 1); if (!v || /max-age=0/i.test(c)) this.jar.delete(k); else this.jar.set(k, v); }
    r.data = null; try { r.data = JSON.parse(r.text); } catch {} return r;
  }
  ask(name, body = {}, headers = {}) { return this.go('/api/' + name, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', origin: APP, ...headers } }); }
  // must work, and gives back the answer
  async do(name, body) { const r = await this.ask(name, body); assert.equal(r.status, 200, `${name} ${JSON.stringify(body)?.slice(0, 200)} → ${r.status} ${r.text}`); return r.data; }
  // must be refused, and gives back why
  async no(name, body, code) { const r = await this.ask(name, body); assert.notEqual(r.status, 200, `${name} should be refused: ${r.text.slice(0, 200)}`); if (code) assert.equal(r.data?.error, code, `${name} → ${r.text}`); return r.data?.error; }
}
export const DENVER = [39.7392, -104.9903], VIENNA = [48.2082, 16.3738], CAIRO = [30.0444, 31.2357];
export const shedAt = ([lat, lng]) => one('select wd.watershed_at($1, $2)', lat, lng);
let n = 0; const tag = randomBytes(3).toString('hex');
// a finished member, made straight in the database so tests can have hundreds of people
export async function member({ at = DENVER, name, leads = null, founding = false, bio = '' } = {}) {
  const p = new Person(); n++; p.name = name || `t${tag}${n}`; p.email = `${p.name}@example.com`.toLowerCase(); p.shed = await shedAt(at);
  p.id = String(await one(`insert into wd.member (state, email, username, emoji, watershed_id, leads_as, founding, letter_seen, bio, last_seen, joined_at, made_at) values ('active', $1, $2, '🌊', $3, $4, $5, true, $6, wd.now(), wd.now(), wd.now()) returning id`, p.email, p.name, p.shed, leads, founding, bio));
  await signIn(p); return p;
}
export async function signIn(p) { const t = randomBytes(32).toString('hex'); await q(`insert into wd.session (hash, member_id, made_at, seen_at, ends_at, device) values ($1, $2, wd.now(), wd.now(), wd.now() + interval '180 days', 'Test phone')`, hash(t), p.id); p.jar.set('__Host-wd', t); return p; }
export const people = async (count, o = {}) => { const r = []; for (let i = 0; i < count; i++) r.push(await member(typeof o === 'function' ? o(i) : o)); return r; };
// a tribe with these people in it, the way yeses would make it, but quickly
export async function tribe(leader, others = [], { level = 1, name = 'Creek ' + randomBytes(2).toString('hex'), at = DENVER, seat = 'f', since } = {}) {
  const { id } = await leader.do('tribe_start', { level, name, emoji: '🦆', lat: at[0], lng: at[1], seat });
  for (const o of others) await q(`select wd.lock_tribes(), wd.admit($1, $2)`, o.id, id);
  if (since) await q(`update wd.membership set joined_at = wd.now() - $2::interval where tribe_id = $1`, id, since);
  return id;
}
export const setting = (key, value) => q('update wd.config set value = $2::jsonb where key = $1', key, JSON.stringify(value));
export const nonce = () => randomUUID(), robot = (action, host = 'app.openwatershed.localhost') => `STANDIN.${action}.${host}.${randomUUID()}`;
export const post = async (p, text, places = [{ kind: 'g' }]) => (await p.do('post', { text, places, nonce: nonce() })).post;
export const stand = async (path, body) => { const r = await request(STAND + path, body === undefined ? {} : { method: 'POST', body }); try { return JSON.parse(r.text); } catch { return r.text; } };
export const poll = async (f, seconds = 10) => { for (let i = 0; i < seconds * 10; i++) { const v = await f(); if (v) return v; await sleep(100); } return null; };
const mails = () => (existsSync(join(w.dir, 'mail')) ? readdirSync(join(w.dir, 'mail')).filter((f) => f.endsWith('.json')).sort().reverse() : []);
export async function mailTo(to, subject, { seconds = 12, not } = {}) {
  return poll(async () => { for (const f of mails()) { let m; try { m = JSON.parse(readFileSync(join(w.dir, 'mail', f), 'utf8')); } catch { continue; } if (JSON.stringify(m.to || '').includes(to) && (!subject || String(m.subject).includes(subject)) && f !== not) return { ...m, file: f }; } return null; }, seconds);
}
export const countMail = (to, subject) => mails().filter((f) => { const m = JSON.parse(readFileSync(join(w.dir, 'mail', f), 'utf8')); return JSON.stringify(m.to || '').includes(to) && (!subject || String(m.subject).includes(subject)); }).length;
// the page for the main account sends its link only to the owner
export async function setupKey() { await new Person().do('owner_link'); return (await mailTo(CONTACT, 'main account')).text.match(/\/setup#(\S+)/)[1]; }
export const pinIn = (m) => (String(m.text).match(/\b(\d{6})\b/) || [])[1];

/* ---------- giving on the website and joining, the way people do ---------- */
export const openDoors = () => setting('joining', true);
export async function checkout(amount = 4000, more = {}, headers = {}) {
  const r = await request(APP + '/api/checkout', { method: 'POST', body: JSON.stringify({ amountCents: amount, attemptId: randomUUID(), turnstileToken: robot('join', 'openwatershed.localhost'), ...more }), headers: { 'content-type': 'application/json', origin: SITE, 'cf-connecting-ip': newIp(), ...headers } });
  let data = null; try { data = JSON.parse(r.text); } catch {} return { ...r, data };
}
export const piOf = (r) => r.data.clientSecret.split('_secret_')[0];
export async function payFor(r, { card = '4242424242424242', email } = {}) {
  return request(`${STAND}/v1/payment_intents/${piOf(r)}/confirm`, { method: 'POST', headers: { authorization: 'Bearer ' + s.STRIPE_PUBLIC_KEY, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_secret: r.data.clientSecret, card, ...(email ? { email } : {}) }).toString() });
}
// every made up person has a mail server of their own, because one small server may only bring ten new people a day
export const newEmail = (n = 'sam') => `${n}@${randomBytes(4).toString('hex')}.example`;
// someone who gave money: what the thank you page knows
export async function gave({ email = newEmail(), amount = 4000, card } = {}) {
  const r = await checkout(amount); assert.equal(r.status, 200, r.text); const c = await payFor(r, { email, card }); assert.equal(c.status, 200, c.text);
  const p = new Person(); p.email = email; p.pi = piOf(r); p.secret = r.data.clientSecret; return p;
}
export const thanked = (p) => poll(async () => { const r = await p.ask('paid', { id: p.pi, secret: p.secret }); return r.data?.state === 'wait' ? null : r; });
export async function pinFor(p, use = 'in') { const before = mails().length, r = await p.ask('pin', { use, ...(use === 'in' ? { text: p.email, turnstileToken: robot('pin') } : {}) }); assert.equal(r.status, 200, r.text); const m = await poll(async () => { const all = mails(); for (const f of all.slice(0, all.length - before)) { const x = JSON.parse(readFileSync(join(w.dir, 'mail', f), 'utf8')); if (JSON.stringify(x.to).includes(p.email) && /PIN/.test(x.subject)) return x; } return null; }); return pinIn(m); }
// through the door with an email and its PIN, for someone new as well as for a member
export async function enter(p, more = {}) { return p.ask('pin_try', { use: 'in', code: await pinFor(p), ...more }); }
// someone new who has only proven their email so far
export async function newcomer(email = newEmail()) { const p = new Person(); p.email = email; const r = await enter(p); assert.equal(r.data.step, 'name', r.text); p.id = String(await one('select id from wd.member where inbox = wd.inbox($1)', email)); return p; }
// all the way in: email, PIN, name, watershed
export async function joinFully({ email, name = 'j' + randomBytes(5).toString('hex'), at = DENVER } = {}) {
  const p = await newcomer(email); p.name = name; await p.do('join_name', { name, emoji: '🌻' }); const w = await p.do('where', { lat: at[0], lng: at[1] }); p.step = (await p.do('join_done', { watershed: w.id })).step; return p;
}
