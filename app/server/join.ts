// Money people choose to give, PINs, joining, signing in and the owner's own account
import type { Env, Settings } from './settings';
import type { Db } from './db';
import { ASK, PASS, SESSION, No, type Body, cleanEmail, cookie, device, hmac, isToken, json, lock, robotCheck, same, setCookie, sixDigits, token } from './tools';
import { letters, send } from './mail';
import { house, throwaway } from './walls';
import { codes, newKey, rightCode } from './codes';

export type Ask = { env: Env; S: Settings; db: Db; req: Request; ctx: ExecutionContext; net: string; session: string; body: Body };
const dollars = (c: number) => '$' + (c % 100 ? (c / 100).toFixed(2) : (c / 100).toLocaleString('en-US'));
export async function stripe(env: Env, S: Settings, method: string, path: string, form?: Record<string, string>, idem?: string): Promise<any> {
  const r = await fetch(S.stripe + path, { method, signal: AbortSignal.timeout(20000), headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'stripe-version': '2024-06-20', ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...(idem ? { 'idempotency-key': idem } : {}) }, body: form && new URLSearchParams(form) });
  const j: any = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error('Stripe answered ' + r.status), { status: r.status, code: j.error?.code }); return j;
}

/* ---------- the website asks: is joining open, and please start a payment ---------- */
const again = 'Nothing was charged. Please try again.';
const refusal = (error: string, message: string, status = 400) => ({ error, message, status });
export async function checkout({ env, S, db, req, net }: Omit<Ask, 'body' | 'session'>, text: string): Promise<{ body: unknown; status?: number }> {
  const c = await db.one('select wd.checkout_open(), $1::text as fresh', [crypto.randomUUID()]);
  if (req.method === 'GET') return { body: { open: c.open, currency: S.currency, minCents: c.min, maxCents: c.max, turnstileSiteKey: env.TURNSTILE_SITE_KEY } };
  const bad = (r: ReturnType<typeof refusal>) => ({ body: { error: r.error, message: r.message }, status: r.status });
  if (!c.open) return bad(refusal('closed', 'Open Watershed is opening soon.', 403));
  let b: Body = {}; try { b = JSON.parse(text); } catch {} if (!b || typeof b !== 'object') b = {};
  const amount = b.amountCents, attempt = String(b.attemptId ?? '');
  if (!Number.isInteger(amount) || amount <= 0) return bad(refusal('amount_not_valid', 'Please type an amount, like 40 or 12.50.'));
  if (amount < c.min) return bad(refusal('amount_too_small', `The smallest amount is ${dollars(c.min)}.`));
  if (amount > c.max) return bad(refusal('amount_too_big', `The largest amount is ${dollars(c.max)}.`));
  if (typeof b.attemptId !== 'string' || !/^[\w-]{16,64}$/.test(attempt)) return bad(refusal('try_again', again));
  try { await db.one('select wd.slow($1, $2)', ['pay-net', net]); } catch (e) { if (e instanceof No && e.code === 'slow_down') return bad(refusal('slow_down', 'That was a lot of tries. Please wait a little and try again.', 429)); throw e; }
  const begun = (secret: string) => ({ body: { clientSecret: secret, publishableKey: env.STRIPE_PUBLISHABLE_KEY, returnUrl: S.app + '/welcome', notice: S.notice, termsUrl: S.app + '/terms' } });
  // the same attempt always gives back the same payment
  const known = async () => {
    const k = await db.one('select wd.pay_start($1, $2), $3::text as fresh', [attempt, amount, crypto.randomUUID()]); if (k.new) return null; if (k.error) return bad(refusal('try_again', again, 409));
    let pi; try { pi = await stripe(env, S, 'GET', '/v1/payment_intents/' + k.id); } catch { return bad(refusal('try_again', again, 503)); } return pi.status === 'canceled' || pi.amount !== amount ? bad(refusal('try_again', again, 409)) : begun(pi.client_secret);
  };
  const k = await known(); if (k) return k;
  try { await robotCheck(env, S, b.turnstileToken, 'join', S.site); } catch (e: any) {
    // a double tap shares one robot check: give the first tap a moment, then hand back its payment
    if (e.code === 'check_failed') for (let i = 0; i < 8; i++) { const r = await known(); if (r) return r; await new Promise((f) => setTimeout(f, 150)); }
    return bad(e.code === 'check_failed' ? refusal('check_failed', 'We could not check that you are a person. Please try again.') : refusal('try_again', again, 503));
  }
  let pi: any; try {
    const form: Record<string, string> = { amount: String(amount), currency: S.currency, 'metadata[product]': S.product, statement_descriptor_suffix: S.statement, description: 'Open Watershed' };
    S.payTypes.forEach((t, i) => { form[`payment_method_types[${i}]`] = t; }); pi = await stripe(env, S, 'POST', '/v1/payment_intents', form, `wd-${attempt}-${amount}`);
  } catch { return bad(refusal('try_again', again, 503)); }
  if (!await db.one('select wd.pay_save($1, $2, $3, $4)', [pi.id, attempt, amount, S.terms])) {                          // saved before anything is answered
    const now = await db.one('select wd.checkout_open(), $1::text as fresh', [crypto.randomUUID()]); if (!now.open) { try { await stripe(env, S, 'POST', `/v1/payment_intents/${pi.id}/cancel`, {}); } catch {} return bad(refusal('closed', 'Open Watershed is opening soon.', 403)); } return bad(refusal('try_again', again, 409)); }
  return begun(pi.client_secret);
}

/* ---------- Stripe is always asked for the truth, so a repeated, late or out of order message changes nothing it should not ---------- */
export async function settle(env: Env, S: Settings, db: Db, id: string, pi?: any): Promise<'paid' | 'failed' | 'wait'> {
  pi ||= await stripe(env, S, 'GET', `/v1/payment_intents/${id}?expand[]=latest_charge`); if (pi.id !== id || pi.metadata?.product !== S.product) return 'failed';
  if (pi.status !== 'succeeded' && pi.status !== 'canceled') return pi.status === 'requires_payment_method' ? 'failed' : 'wait';
  const ch = pi.latest_charge || {}; let is = pi.status === 'canceled' ? 'canceled' : ch.refunded ? 'refunded' : 'paid';
  if (is === 'paid' && ch.disputed) { const all = (await stripe(env, S, 'GET', '/v1/disputes?limit=10&payment_intent=' + id)).data as { status: string }[]; is = all.some((x) => x.status === 'lost') ? 'lost' : all.length && all.every((x) => x.status === 'won' || x.status === 'warning_closed') ? 'paid' : 'disputed'; }
  await db.one('select wd.pay_is($1, $2)', [id, is]); return is === 'canceled' ? 'failed' : 'paid';
}
export async function stripeMessage(env: Env, S: Settings, db: Db, req: Request, text: string): Promise<number> {
  let t = 0; const v1: string[] = []; for (const part of (req.headers.get('stripe-signature') || '').split(',')) { const i = part.indexOf('='), k = part.slice(0, i), v = part.slice(i + 1); if (k === 'v1') v1.push(v); else if (k === 't') t = +v; }
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return 400; const want = await hmac(env.STRIPE_WEBHOOK_SECRET, `${t}.${text}`); let ok = false; for (const v of v1.slice(0, 5)) if (same(v, want)) ok = true; if (!ok) return 400;
  const ev = JSON.parse(text), o = ev.data?.object || {}, id = o.object === 'payment_intent' ? o.id : o.payment_intent;
  if (typeof id !== 'string' || !/^pi_\w+$/.test(id) || await db.one('select wd.stripe_seen($1), $2::text as fresh', [String(ev.id), crypto.randomUUID()])) return 200;
  if (!await db.one('select wd.pay_known($1), $2::text as fresh', [id, crypto.randomUUID()])) return 200;                  // the other project's, or something else the owner sells
  if (ev.type === 'payment_intent.payment_failed') await db.one('select wd.pay_failed()'); else await settle(env, S, db, id);
  await db.one('select wd.stripe_done($1)', [String(ev.id)]); return 200;
}

/* ---------- arriving ---------- */
export async function mapPass(env: Env, S: Settings) { const end = Math.floor(Date.now() / 1000) + S.mapPassHours * 3600, who = token(6); return `${end}.${who}.${await hmac(env.HASH_KEY, `map:${end}.${who}`)}`; }
const good = (r: any) => { if (r?.error) throw new No(r.error, r.info || { left: r.left }, r.error === 'stopped' ? 403 : 400); return r; };

export const SPECIAL: Record<string, (a: Ask) => Promise<Response>> = {
  // what the door needs before anyone types: the key that draws the robot check (public by design), and whether somebody new may come in
  async robot(a) { return json({ key: a.env.TURNSTILE_SITE_KEY, open: (await a.db.one('select wd.checkout_open(), $1::text as fresh', [crypto.randomUUID()])).open }); },
  // The address Stripe sent them to carries the payment's number and its secret. All it opens is a thank you.
  async paid(a) {
    const { env, S, db, body: b } = a, id = String(b.id); if (!/^pi_\w{6,80}$/.test(id) || typeof b.secret !== 'string' || b.secret.length > 300) throw new No('no_payment'); await db.one('select wd.slow($1, $2)', ['paid', a.net]);
    if (!await db.one('select wd.pay_known($1), $2::text as fresh', [id, crypto.randomUUID()])) throw new No('no_payment');
    let pi; try { pi = await stripe(env, S, 'GET', `/v1/payment_intents/${id}?expand[]=latest_charge`); } catch { return json({ state: 'wait' }); }
    if (!same(pi.client_secret, b.secret)) throw new No('no_payment'); const state = await settle(env, S, db, id, pi); if (state === 'paid') a.ctx.waitUntil(import('./clock').then((c) => c.work(env, S))); return json({ state });
  },

  // One door for everybody: whoever is new and types their email joins, everyone else signs in. The answer is the same, and just as fast, whether or not the account exists.
  async pin(a) {
    const { env, S, db, body: b } = a, use = b.use; let member: string | null = null, fresh: string | null = null, text = '', typed: string;
    if (use === 'in') {
      text = typeof b.text === 'string' ? b.text.trim().slice(0, 254) : ''; if (text.length < 3) throw new No('who_empty'); if (text.includes('@', 1)) fresh = cleanEmail(text);
      await db.one('select wd.slow($1, $2)', ['pin-net', a.net]); await robotCheck(env, S, b.turnstileToken, 'pin', S.app); typed = 't:' + await hmac(env.HASH_KEY, 'typed:' + text.toLowerCase().replace(/^@/, ''));
    } else if (use === 'delete') { member = await db.one('select wd.enter($1, $2)::text', [a.session, 'in']); typed = 'delete:' + member; } else throw new No('bad_request');
    let ask = cookie(a.req, ASK); if (!isToken(ask)) ask = token(); const browser = await hmac(env.HASH_KEY, 'ask:' + ask), code = sixDigits();
    const r = good(await db.one('select wd.pin_start($1, $2, $3, $4, $5, $6, $7, $8)', [use, text, typed, member, fresh, !!fresh && throwaway(fresh), browser, await hmac(env.HASH_KEY, `pin:${browser}:${code}`)]));
    if (r.email) a.ctx.waitUntil(send(env, S, r.email, letters.pin(S, code, use)).catch(() => {})); return json({}, 200, { 'set-cookie': setCookie(ASK, ask, 3600) });
  },
  async pin_try(a) {
    const { env, S, db, body: b } = a, use = b.use, ask = cookie(a.req, ASK); if (!/^\d{6}$/.test(String(b.code)) || !['in', 'delete'].includes(use)) throw new No('pin_shape'); if (!isToken(ask)) throw new No('pin_old'); await db.one('select wd.slow($1, $2)', ['try-net', a.net]);
    const browser = await hmac(env.HASH_KEY, 'ask:' + ask), member = use === 'in' ? null : await db.one('select wd.enter($1, $2)::text', [a.session, 'in']);
    const r = good(await db.one('select wd.pin_try($1, $2, $3, $4)', [browser, use, await hmac(env.HASH_KEY, `pin:${browser}:${b.code}`), member])), gone = setCookie(ASK, '', 0);
    if (use === 'delete') { await db.one('select wd.farewell($1, $2)', [r.member, 'deleted']); a.ctx.waitUntil(import('./clock').then((c) => c.work(env, S))); return json({ deleted: true }, 200, { 'set-cookie': [setCookie(SESSION, '', 0), setCookie(PASS, '', 0), gone], 'clear-site-data': '"cache", "storage"' }); }
    const t = token(), keep = b.keep !== false, me = [await hmac(env.HASH_KEY, 's:' + t), device(a.req), keep];
    const s = good(r.member ? await db.one('select wd.sign_in($1, $2, $3, $4)', [r.member, ...me]) : await db.one('select wd.join($1, $2, $3, $4, $5, $6, $7)', [r.email, house(r.email), a.net, S.terms, ...me]));
    return json({ step: s.step }, 200, { 'set-cookie': [setCookie(SESSION, t, keep ? S.sessionDays * 86400 : undefined), setCookie(PASS, await mapPass(env, S), S.mapPassHours * 3600), gone] });
  },
  async out(a) { if (a.session) try { await a.db.call('out', a.session, a.net, {}); } catch {} return json({}, 200, { 'set-cookie': [setCookie(SESSION, '', 0), setCookie(PASS, '', 0)], 'clear-site-data': '"cache", "storage"' }); },

  // The owner's own account: made once. The link to that page only ever goes to the owner's mailbox, works for an hour, and is worth nothing as soon as the account is there.
  async owner_link(a) { const { env, S, db } = a, until = String(Date.now() + 3600000); await unmade(a); await db.one('select wd.slow($1, $2)', ['owner-link', '']); a.ctx.waitUntil(send(env, S, S.contact, letters.setup(S, `${S.app}/setup#${until}.${await linkMark(env, until)}`)).catch(() => {})); return json({}); },
  async owner_start(a) { await owner(a); return json({ key: await ownerKey(a) }, 200, { 'set-cookie': setCookie(PASS, await mapPass(a.env, a.S), a.S.mapPassHours * 3600) }); },
  async owner_make(a) {
    const { env, S, db, body: b } = a; await owner(a); const key = await ownerKey(a); if (typeof b.name !== 'string') throw new No('name_shape'); if (typeof b.lat !== 'number' || typeof b.lng !== 'number' || Math.abs(b.lat) > 90 || Math.abs(b.lng) > 180) throw new No('bad_request');
    if (await rightCode(key, String(b.code), 0) === null) throw new No('code_wrong'); const paper = codes(), shed = await db.one('select wd.watershed_at($1, $2)', [b.lat, b.lng]); if (!shed) throw new No('in_the_sea');
    await db.one('select wd.owner_make($1, $2, $3, $4, $5, $6)', [S.contact, b.name, '🌊', shed, await lock(env.HASH_KEY, key), await Promise.all(paper.map((c) => hmac(env.HASH_KEY, 'paper:' + c)))]); return json({ paper });
  },
};
const linkMark = (env: Env, until: string) => hmac(env.HASH_KEY, 'owner-link:' + until);
async function unmade(a: Ask) { await a.db.one('select wd.slow($1, $2)', ['owner', a.net]); if (await a.db.one('select wd.owner_there(), $1::text as fresh', [crypto.randomUUID()])) throw new No('setup_over', {}, 403); }
async function owner(a: Ask) { await unmade(a); const [until, mark] = String(a.body.secret).split('.'); if (!(+until > Date.now()) || !same(mark, await linkMark(a.env, until))) throw new No('link_old', {}, 403); }
const ownerKey = async (a: Ask) => newKey(await hmac(a.env.HASH_KEY, 'owner-key:' + a.body.secret));
