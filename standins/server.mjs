#!/usr/bin/env node
// Stand ins for every outside service, for this computer only:
//   /v1/...        a small fake Stripe        /brevo/v3/...   a mailbox that saves each email as a file
//   /turnstile/... the robot check            /bunny/...      a stand in video player with signed addresses
//   /push/...      phone notifications        /_test/...      buttons only the tests press
//   /terrain/...   the shape of the land       /planet/...     a base map
// Nothing here is ever part of the real version.
import http from 'node:http';
import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, openSync, readSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sign } from './sign.mjs';

const cfg = JSON.parse(process.env.STANDINS || '{}');
const { port, dir, secrets: S = {}, website, app } = cfg;
const MAIL = join(dir, 'mail'), STATE = join(dir, 'standins-state.json');
mkdirSync(MAIL, { recursive: true });

const id = (p) => p + '_' + randomBytes(12).toString('hex');
const now = () => Math.floor(Date.now() / 1000);
const empty = () => ({ intents: {}, sessions: {}, charges: {}, refunds: {}, disputes: {}, events: [], idem: {}, contacts: {}, pushes: [], mailSeq: 0 });
let db = empty();
if (existsSync(STATE)) try { db = { ...db, ...JSON.parse(readFileSync(STATE, 'utf8')) }; } catch {}
let saveT = 0;
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { writeFileSync(STATE, JSON.stringify(db)); } catch {} }, 300); };
const flags = { brevoDown: false, holdEvents: false, stripeDown: false, held: [], silentWebhooks: false };

/* ---------- Stripe ---------- */
const HOOKS = () => [
  { url: `http://127.0.0.1:${new URL(website).port}/api/stripe`, host: new URL(website).host, secret: S.STRIPE_WEBSITE_WEBHOOK },
  { url: `http://127.0.0.1:${new URL(app).port}/api/stripe`, host: new URL(app).host, secret: S.STRIPE_APP_WEBHOOK },
];

function post(hook, body, sig) {
  return new Promise((done) => {
    const u = new URL(hook.url), data = Buffer.from(body);
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', agent: false,
      headers: { host: hook.host, 'content-type': 'application/json; charset=utf-8', 'content-length': data.length, 'stripe-signature': sig, 'user-agent': 'Stripe/1.0' } },
    (res) => { res.resume(); res.on('end', () => done(res.statusCode)); });
    req.on('error', () => done(0));
    req.setTimeout(20000, () => { req.destroy(); done(0); });
    req.end(data);
  });
}
async function deliver(ev, tries = 0) {
  const body = JSON.stringify(ev);
  return Promise.all(HOOKS().map(async (h) => {
    const code = await post(h, body, sign(h.secret, body));
    if (!(code >= 200 && code < 300) && tries < 4) setTimeout(() => deliverOne(h, body, tries + 1), 800 * (tries + 1));
    return code;
  }));
}
async function deliverOne(h, body, tries) {
  const code = await post(h, body, sign(h.secret, body));
  if (!(code >= 200 && code < 300) && tries < 4) setTimeout(() => deliverOne(h, body, tries + 1), 800 * (tries + 1));
}
function emit(type, object) {
  const ev = { id: id('evt'), object: 'event', api_version: '2026-01-28', created: now(), livemode: false, pending_webhooks: 2, type, data: { object: JSON.parse(JSON.stringify(object)) } };
  db.events.push(ev); if (db.events.length > 5000) db.events.splice(0, 1000);
  save();
  if (flags.silentWebhooks) return ev;
  if (flags.holdEvents) flags.held.push(ev); else setTimeout(() => deliver(ev), 30);
  return ev;
}
const CARDS = {
  '4242424242424242': { ok: true, brand: 'visa' }, '5555555555554444': { ok: true, brand: 'mastercard' },
  '4000000000000002': { ok: false, code: 'card_declined', message: 'Your card was declined.' },
  '4000002500003155': { ok: true, brand: 'visa', check: true },
  '4000000000009995': { ok: false, code: 'card_declined', message: 'Your card has insufficient funds.' },
};
const fingerprint = (n) => createHash('sha256').update('card' + n).digest('hex').slice(0, 16);

function pub(pi, expand) {
  const o = { ...pi };
  delete o._; if (!expand && o.latest_charge && typeof o.latest_charge === 'object') o.latest_charge = o.latest_charge.id;
  if (expand && typeof o.latest_charge === 'string') o.latest_charge = db.charges[o.latest_charge];
  return o;
}
function pay(pi, card, email) {
  const ch = { id: id('ch'), object: 'charge', amount: pi.amount, amount_refunded: 0, refunded: false, disputed: false, currency: pi.currency, payment_intent: pi.id, metadata: pi.metadata, paid: true, status: 'succeeded',
    billing_details: { email: email || pi.receipt_email || null }, receipt_email: pi.receipt_email, payment_method_details: { type: 'card', card: { brand: CARDS[card].brand, last4: card.slice(-4), fingerprint: fingerprint(card) } }, created: now() };
  db.charges[ch.id] = ch;
  Object.assign(pi, { status: 'succeeded', amount_received: pi.amount, latest_charge: ch.id, next_action: null });
  emit('payment_intent.succeeded', pub(pi)); emit('charge.succeeded', ch);
}
const err = (status, code, message, type = 'invalid_request_error') => ({ status, body: { error: { type, code, message } } });

function form(text) {
  const out = {};
  for (const [k, v] of new URLSearchParams(text)) {
    const path = k.replace(/\]/g, '').split('[');
    let o = out;
    path.forEach((p, i) => { if (i === path.length - 1) { if (p === '') { o.push ? o.push(v) : 0; } else o[p] = v; } else { const next = path[i + 1]; o[p] = o[p] || (next === '' ? [] : {}); o = o[p]; } });
  }
  return out;
}
/* ---------- Checkout Sessions: the price is held here, the way Stripe does it ---------- */
// what the server sees: an open one still tells its secret, one that is over does not
const seen = (cs, expand) => { const o = { ...cs, payment_intent: cs.payment_intent && expand ? pub(db.intents[cs.payment_intent], true) : cs.payment_intent }; delete o._; if (cs.status !== 'open') delete o.client_secret; return o; };
// what the browser sees
const shown = (cs) => ({ status: cs.status, total: cs.amount_total, asks: cs.payment_intent ? db.intents[cs.payment_intent].status === 'requires_action' : false });
function finish(cs) {
  const pi = db.intents[cs.payment_intent]; pay(pi, pi._.card, pi._.email);
  Object.assign(cs, { status: 'complete', payment_status: 'paid', customer_details: { email: pi._.email } }); emit('checkout.session.completed', seen(cs));
}
function sessions(path, m, body, q, auth, text, key) {
  // the browser: the public key and the session's own secret
  let r = path.match(/^\/v1\/payment_pages\/(cs_\w+)(?:\/(confirm|check))?$/);
  if (r) {
    const cs = db.sessions[r[1]], no = (code, message, type) => { const e = err(400, code, message, type); e.body.session = shown(cs); return e; };
    if (auth !== S.STRIPE_PUBLIC_KEY || !cs || body.client_secret !== cs.client_secret) return err(401, 'not_allowed', 'No such session.');
    if (r[2] && cs.status === 'complete') return no('done', 'Your payment has already been processed.');
    if (r[2] && cs.status !== 'open') return no('over', 'The checkout session is no longer active, please try again.');
    if (r[2] === 'confirm') {
      const card = String(body.card || '').replace(/\D/g, ''), c = CARDS[card], pi = db.intents[cs.payment_intent] || (db.intents[cs.payment_intent = id('pi')] = { id: cs.payment_intent, object: 'payment_intent', ...cs._.intent, amount_received: 0, currency: cs.currency, latest_charge: null, next_action: null, receipt_email: null, livemode: false, created: now(), _: {} });
      Object.assign(pi, { amount: cs.amount_total, status: 'requires_payment_method', _: { card, email: body.email } });
      if (!c || !c.ok) { pi.last_payment_error = { code: 'card_declined' }; emit('payment_intent.payment_failed', pub(pi)); save(); const e = err(402, 'card_declined', c ? c.message : 'Your card was declined.', 'card_error'); e.body.session = shown(cs); return e; }
      if (c.check) { pi.status = 'requires_action'; pi.next_action = { type: 'use_stripe_sdk' }; } else finish(cs);
    }
    if (r[2] === 'check') finish(cs);
    save(); return { status: 200, body: { session: shown(cs) } };
  }
  if (auth !== S.STRIPE_WEBSITE_KEY) return null;                     // the app's key may not touch these
  if (path === '/v1/checkout/sessions' && m === 'POST') {
    if (body.payment_method_types) return err(400, 'parameter_unknown', 'Received unknown parameter: payment_method_types');
    const item = body.line_items?.[0], p = item?.price_data;
    if (body.mode !== 'payment' || body.ui_mode !== 'elements' || !body.return_url || item?.quantity !== '1' || p?.product !== S.STRIPE_PRODUCT || !(+p.unit_amount >= 50) || !p.currency) return err(400, 'parameter_invalid', 'Something in this session is not right');
    const sum = createHash('sha256').update(text).digest('hex'); if (key && db.idem[key]) return db.idem[key].sum === sum ? { status: 200, body: seen(db.sessions[db.idem[key].id]) } : err(400, 'idempotency_error', 'Keys for idempotent requests can only be used with the same parameters they were first used with.', 'idempotency_error');
    const cs = { id: id('cs_test'), object: 'checkout.session', status: 'open', payment_status: 'unpaid', mode: 'payment', ui_mode: 'elements', amount_subtotal: +p.unit_amount, amount_total: +p.unit_amount, total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: 0 }, currency: p.currency, metadata: body.metadata || {}, payment_intent: null, customer_details: null, return_url: body.return_url, livemode: false, created: now(), expires_at: now() + 86400,
      _: { intent: { metadata: body.payment_intent_data?.metadata || {}, description: body.payment_intent_data?.description || null, statement_descriptor_suffix: body.payment_intent_data?.statement_descriptor_suffix || null } } };
    cs.client_secret = cs.id + '_secret_' + randomBytes(12).toString('hex'); db.sessions[cs.id] = cs; if (key) db.idem[key] = { sum, id: cs.id };
    save(); return { status: 200, body: seen(cs) };
  }
  r = path.match(/^\/v1\/checkout\/sessions\/(cs_\w+)(\/expire)?$/);
  if (r) {
    const cs = db.sessions[r[1]]; if (!cs) return err(404, 'resource_missing', 'No such checkout.session');
    if (r[2]) { if (cs.status !== 'open') return err(400, 'session_not_open', 'Only Checkout Sessions with a status in ["open"] can be expired.'); cs.status = 'expired'; const pi = db.intents[cs.payment_intent]; if (pi) pi.status = 'canceled'; emit('checkout.session.expired', seen(cs)); save(); }
    return { status: 200, body: seen(cs, q.getAll('expand[]').includes('payment_intent.latest_charge')) };
  }
  return null;
}
const broken = new Set();                // Stripe repeats its answer for the same key, also when that answer was an error
function stripe(req, path, q, text) {
  const again = path === '/v1/checkout/sessions' && req.headers['idempotency-key'];
  if (flags.stripeDown || broken.has(again)) { if (again) broken.add(again); return err(503, 'down', 'Stripe is down', 'api_error'); }
  const auth = (req.headers.authorization || '').replace(/^Bearer /, '');
  const secretKey = auth === S.STRIPE_WEBSITE_KEY || auth === S.STRIPE_APP_KEY;
  const body = form(text), m = req.method;
  const expand = q.getAll('expand[]').includes('latest_charge') || (body.expand || []).includes?.('latest_charge');
  const cs = sessions(path, m, body, q, auth, text, req.headers['idempotency-key'] && auth.slice(-6) + ':' + req.headers['idempotency-key']); if (cs) return cs;
  // the browser's own calls: the public key plus the payment's secret
  let r = path.match(/^\/v1\/payment_intents\/(pi_\w+)$/);
  if (r && m === 'GET' && auth === S.STRIPE_PUBLIC_KEY) { const pi = db.intents[r[1]]; return pi && q.get('client_secret') === pi.client_secret ? { status: 200, body: pub(pi) } : err(401, 'not_allowed', 'No such payment.'); }
  r = path.match(/^\/v1\/payment_intents\/(pi_\w+)\/(confirm|check)$/);
  if (r && m === 'POST') {
    const pi = db.intents[r[1]];
    if (auth !== S.STRIPE_PUBLIC_KEY || !pi || body.client_secret !== pi.client_secret) return err(401, 'not_allowed', 'No such payment.');
    if (pi.status === 'succeeded') return err(400, 'payment_intent_unexpected_state', 'You cannot confirm this PaymentIntent because it has already succeeded.');
    if (pi.status === 'canceled') return err(400, 'payment_intent_unexpected_state', 'This payment was canceled.');
    if (r[2] === 'check') { pay(pi, pi._.card, pi._.email); save(); return { status: 200, body: pub(pi) }; }
    const card = String(body.card || '').replace(/\D/g, ''), c = CARDS[card];
    const email = body.email || pi.receipt_email;
    if (!c || !c.ok) {
      const e = { code: c && !c.ok ? c.code : 'card_declined', message: c && !c.ok ? c.message : 'Your card was declined.' };
      pi.status = 'requires_payment_method'; pi.last_payment_error = e;
      emit('payment_intent.payment_failed', pub(pi)); save();
      return err(402, e.code, e.message, 'card_error');
    }
    pi._ = { card, email };
    if (c.check) { pi.status = 'requires_action'; pi.next_action = { type: 'use_stripe_sdk' }; save(); return { status: 200, body: pub(pi) }; }
    pay(pi, card, email); save();
    return { status: 200, body: pub(pi) };
  }
  if (!secretKey) return err(401, 'api_key', 'Invalid API Key provided', 'authentication_error');
  if (path === '/v1/balance' && m === 'GET') return { status: 200, body: { object: 'balance', livemode: false } };
  if (path === '/v1/payment_intents' && m === 'POST') {
    const key = req.headers['idempotency-key'] && auth.slice(-6) + ':' + req.headers['idempotency-key'], sum = createHash('sha256').update(text).digest('hex');
    if (key && db.idem[key]) return db.idem[key].sum === sum ? { status: 200, body: pub(db.intents[db.idem[key].id]) } : err(400, 'idempotency_error', 'Keys for idempotent requests can only be used with the same parameters they were first used with.', 'idempotency_error');
    const amount = +body.amount;
    if (!Number.isInteger(amount) || amount < 50) return err(400, 'amount_too_small', 'Amount must be at least $0.50 usd');
    const pi = { id: id('pi'), object: 'payment_intent', amount, amount_received: 0, currency: body.currency, metadata: body.metadata || {}, status: 'requires_payment_method', receipt_email: body.receipt_email || null, latest_charge: null, next_action: null,
      payment_method_types: body.payment_method_types || ['card'], statement_descriptor_suffix: body.statement_descriptor_suffix || null, livemode: false, created: now(), _: {} };
    pi.client_secret = pi.id + '_secret_' + randomBytes(12).toString('hex');
    db.intents[pi.id] = pi; if (key) db.idem[key] = { sum, id: pi.id };
    save(); return { status: 200, body: pub(pi) };
  }
  r = path.match(/^\/v1\/payment_intents\/(pi_\w+)(\/cancel)?$/);
  if (r) {
    const pi = db.intents[r[1]];
    if (!pi) return err(404, 'resource_missing', 'No such payment_intent');
    if (r[2]) {
      if (pi.status === 'succeeded') return err(400, 'payment_intent_unexpected_state', 'You cannot cancel this PaymentIntent because it has a status of succeeded.');
      if (pi.status !== 'canceled') { pi.status = 'canceled'; emit('payment_intent.canceled', pub(pi)); }
      save();
    }
    return { status: 200, body: pub(pi, expand) };
  }
  if (path === '/v1/disputes' && m === 'GET') return { status: 200, body: { object: 'list', data: Object.values(db.disputes).filter((d) => d.payment_intent === q.get('payment_intent')).reverse() } };
  return err(404, 'unknown', 'Unrecognized request URL');
}
const piOf = (x) => String(x).startsWith('cs_') ? db.sessions[x].payment_intent : x;
function refund(piId, amount) {
  piId = piOf(piId); const pi = db.intents[piId], ch = pi && db.charges[pi.latest_charge];
  if (!ch) return err(404, 'resource_missing', 'No such payment');
  const left = ch.amount - ch.amount_refunded, n = Math.min(amount || left, left);
  if (n <= 0) return err(400, 'charge_already_refunded', 'Charge has already been refunded.');
  ch.amount_refunded += n; ch.refunded = ch.amount_refunded === ch.amount;
  const re = { id: id('re'), object: 'refund', amount: n, charge: ch.id, payment_intent: piId, status: 'succeeded' };
  db.refunds[re.id] = re; emit('charge.refunded', ch); save();
  return { status: 200, body: re };
}

/* ---------- mail ---------- */
function brevo(req, path, text) {
  if (flags.brevoDown) return { status: 503, body: { code: 'down', message: 'down' } };
  const key = req.headers['api-key'];
  if (key !== S.BREVO_WEBSITE_KEY && key !== S.BREVO_APP_KEY) return { status: 401, body: { code: 'unauthorized', message: 'Key not found' } };
  const b = text ? JSON.parse(text) : {}, m = req.method;
  if (path === '/v3/account') return { status: 200, body: { email: 'local@example.com' } };
  if (path === '/v3/smtp/email' && m === 'POST') {
    if (!b.sender?.email || !b.to?.length || !b.subject || !(b.htmlContent || b.textContent)) return { status: 400, body: { code: 'missing_parameter' } };
    const n = String(++db.mailSeq).padStart(6, '0');
    writeFileSync(join(MAIL, `${n}.json`), JSON.stringify({ n: +n, at: Date.now(), from: b.sender, to: b.to.map((x) => x.email), replyTo: b.replyTo, subject: b.subject, text: b.textContent, html: b.htmlContent, headers: b.headers, tags: b.tags }, null, 1));
    save(); return { status: 201, body: { messageId: `<${n}@local>` } };
  }
  if (path === '/v3/contacts' && m === 'POST') {
    const e = b.email.toLowerCase(), c = db.contacts[e] = db.contacts[e] || { lists: [] };
    c.lists = [...new Set([...c.lists, ...(b.listIds || [])])].filter((l) => !(b.unlinkListIds || []).includes(l));
    save(); return { status: 201, body: { id: 1 } };
  }
  const r = path.match(/^\/v3\/contacts\/([^/]+)$/);
  if (r) {
    const e = decodeURIComponent(r[1]).toLowerCase();
    if (m === 'DELETE') { const had = db.contacts[e]; delete db.contacts[e]; save(); return { status: had ? 204 : 404, body: had ? undefined : { code: 'document_not_found' } }; }
    if (m === 'PUT') { const c = db.contacts[e]; if (!c) return { status: 404, body: { code: 'document_not_found' } }; c.lists = c.lists.filter((l) => !(b.unlinkListIds || []).includes(l)).concat(b.listIds || []); save(); return { status: 204 }; }
  }
  return { status: 404, body: { code: 'not_found' } };
}

/* ---------- robot check, the way Cloudflare's public test keys answer ---------- */
const spent = new Set();
function turnstile(text) {
  const p = new URLSearchParams(text), secret = p.get('secret'), token = p.get('response') || '';
  if (secret === '2x0000000000000000000000000000000AA') return { success: false, 'error-codes': ['invalid-input-response'] };
  if (secret !== '1x0000000000000000000000000000000AA') return { success: false, 'error-codes': ['invalid-input-secret'] };
  const m = token.match(/^STANDIN\.([^.]*)\.(.+)\.([0-9a-f-]{8,})$/);          // action, host, random: made by the stand in box
  if (!m) return { success: false, 'error-codes': ['invalid-input-response'] };
  if (spent.has(token)) return { success: false, 'error-codes': ['timeout-or-duplicate'] };
  spent.add(token);
  return { success: true, action: m[1], hostname: m[2], challenge_ts: new Date().toISOString(), 'error-codes': [] };
}

/* ---------- video: only a signed address that has not run out shows the player ---------- */
function bunny(path, q) {
  const m = path.match(/^\/bunny\/embed\/(\d+)\/([0-9a-f-]{36})$/);
  const want = m && createHash('sha256').update(S.BUNNY_TOKEN_KEY + m[2] + q.get('expires')).digest('hex');
  const got = q.get('token') || '';
  const ok = m && want.length === got.length && timingSafeEqual(Buffer.from(want), Buffer.from(got)) && +q.get('expires') > now();
  return { status: ok ? 200 : 403, html: `<!doctype html><meta charset="utf-8"><title>Stand in player</title><body style="margin:0;background:#06141a;color:#a3b3b6;font:600 15px sans-serif;display:grid;place-items:center;height:100vh"><p id="p">${ok ? 'Stand in player. Your video plays here.' : 'Locked'}</p>` };
}

/* ---------- the tests' own buttons ---------- */
async function test(path, b) {
  if (b.pi) b.pi = piOf(b.pi);
  const pi = b.pi && db.intents[b.pi], ch = pi && db.charges[pi.latest_charge];
  switch (path) {
    case '/_test/flags': Object.assign(flags, b); return flags;
    case '/_test/release': { const held = flags.held.splice(0); if (b.reverse) held.reverse(); flags.holdEvents = false; for (const e of held) await deliver(e); return { sent: held.length }; }
    case '/_test/drop': { const n = flags.held.length; flags.held = []; flags.holdEvents = false; return { dropped: n }; }
    case '/_test/refund': return refund(b.pi, b.amount).body;
    case '/_test/dispute': { const d = { id: id('dp'), object: 'dispute', charge: ch.id, payment_intent: pi.id, amount: ch.amount, status: 'needs_response', metadata: {} }; db.disputes[d.id] = d; ch.disputed = true; emit('charge.dispute.created', d); save(); return d; }
    case '/_test/dispute-close': { const d = db.disputes[b.id]; d.status = b.won ? 'won' : 'lost'; emit('charge.dispute.closed', d); save(); return d; }
    case '/_test/pay': { const p2 = b.pi && db.intents[b.pi]; pay(p2, b.card || '4242424242424242', b.email); save(); return pub(p2); }
    case '/_test/other-product': { const p3 = { id: id('pi'), object: 'payment_intent', amount: b.amount, currency: b.currency || 'usd', metadata: b.metadata || { product: 'something_else' }, status: 'requires_payment_method', receipt_email: b.email || null, client_secret: '', livemode: false, created: now(), _: {} }; p3.client_secret = p3.id + '_secret_' + randomBytes(12).toString('hex'); db.intents[p3.id] = p3; pay(p3, '4242424242424242', b.email); save(); return pub(p3); }
    case '/_test/sessions': return Object.values(db.sessions).map((x) => seen(x));
    case '/_test/change': { Object.assign(db.sessions[b.id], b.change); save(); return { ok: true }; }
    case '/_test/events': return db.events.filter((e) => !b.pi || e.data.object.id === b.pi || e.data.object.payment_intent === b.pi);
    case '/_test/resend': { const e = db.events.find((x) => x.id === b.id); return deliver(e, 9); }
    case '/_test/intents': return Object.values(db.intents).map((x) => pub(x));
    case '/_test/contacts': return db.contacts;
    case '/_test/pushes': return db.pushes;
    case '/_test/reset': rmSync(MAIL, { recursive: true, force: true }); mkdirSync(MAIL, { recursive: true }); db = empty(); save(); return { ok: true };
    case '/_test/mail': { const all = readdirSync(MAIL).sort().map((f) => JSON.parse(readFileSync(join(MAIL, f), 'utf8'))); return b.to ? all.filter((x) => x.to.some((t) => t.toLowerCase() === b.to.toLowerCase())) : all; }
  }
  return null;
}

/* ---------- maps: real hills through this computer (kept once fetched), and a base map made from Natural Earth ---------- */
const MAPS = join(dirname(fileURLToPath(import.meta.url)), '../.local/maps');
let baseMap = null, hills = true;
async function mapPiece(path) {
  if (path === '/planet') return { status: 200, body: JSON.stringify({ tiles: [`http://127.0.0.1:${port}/planet/{z}/{x}/{y}.pbf`], maxzoom: 14 }) };
  const m = path.match(/^\/(terrain|planet)\/(\d+)\/(\d+)\/(\d+)\.(png|pbf)$/); if (!m || flags.noMaps) return { status: 404 };
  const [z, x, y] = [+m[2], +m[3], +m[4]];
  if (m[1] === 'planet') {
    const file = join(MAPS, 'base.pmtiles'); if (!existsSync(file)) return { status: 404 };
    if (!baseMap) { const { PMTiles } = await import(pathToFileURL(join(MAPS, '../../app/node_modules/pmtiles/dist/esm/index.js'))), fd = openSync(file, 'r'); baseMap = new PMTiles({ getKey: () => 'base', getBytes: async (o, n) => { const b = Buffer.alloc(n), got = readSync(fd, b, 0, n, o); return { data: b.buffer.slice(b.byteOffset, b.byteOffset + got) }; } }); }
    const r = await baseMap.getZxy(z, x, y); return r ? { status: 200, type: 'application/x-protobuf', body: Buffer.from(r.data) } : { status: 404 };
  }
  const file = join(MAPS, 'terrain', String(z), String(x), y + '.png'); if (existsSync(file)) return { status: 200, type: 'image/png', body: readFileSync(file) }; if (!hills) return { status: 503 };
  try { const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`, { signal: AbortSignal.timeout(9000) }); if (!r.ok) return { status: r.status }; const b = Buffer.from(await r.arrayBuffer()); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, b); return { status: 200, type: 'image/png', body: b }; } catch { return { status: 503 }; }
}

function mailPage(q) {
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const all = readdirSync(MAIL).sort().reverse().slice(0, 40).map((f) => JSON.parse(readFileSync(join(MAIL, f), 'utf8')));
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pretend mailbox</title><meta http-equiv="refresh" content="4">
<style>body{margin:0;background:#071116;color:#f1eee6;font:16px/1.5 system-ui;padding:24px;max-width:720px;margin:auto}h1{font:600 28px Georgia,serif}article{background:#0c1a21;border:1px solid rgb(241 238 230/.12);border-radius:18px;padding:16px 20px;margin:0 0 12px}b{color:#7ce8d8}pre{white-space:pre-wrap;font:inherit;color:#a3b3b6;overflow-wrap:anywhere}</style>
<h1>Pretend mailbox</h1><p>Every email the two apps would send lands here. Nothing leaves this computer.</p>` +
    all.map((m) => `<article><b>${esc(m.subject)}</b><br>to ${esc(m.to.join(', '))}<pre>${esc(m.text)}</pre></article>`).join('');
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), path = u.pathname, parts = [];
  req.on('data', (d) => parts.push(d));
  req.on('end', async () => {
    const buf = Buffer.concat(parts), text = buf.toString('utf8');
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'cache-control': 'no-store' };
    const send = (status, body, type = 'application/json') => { res.writeHead(status, { ...cors, 'content-type': type }); res.end(body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body)); };
    try {
      if (req.method === 'OPTIONS') return send(204);
      if (path.startsWith('/v1/')) { const r = stripe(req, path, u.searchParams, text); return send(r.status, r.body); }
      if (path.startsWith('/brevo/')) { const r = brevo(req, path.slice(6), text); return send(r.status, r.body); }
      if (path === '/turnstile/v0/siteverify') return send(200, turnstile(text));
      if (path.startsWith('/bunny/')) { const r = bunny(path, u.searchParams); return send(r.status, r.html, 'text/html; charset=utf-8'); }
      if (path.startsWith('/push/')) { db.pushes.push({ to: path.slice(6), at: Date.now(), size: buf.length, encoding: req.headers['content-encoding'], auth: !!req.headers.authorization }); save(); return send(201); }
      if (path.startsWith('/terrain/') || path.startsWith('/planet')) { const r = await mapPiece(path); res.writeHead(r.status, { ...cors, 'content-type': r.type || 'application/json', ...(r.gzip ? { 'content-encoding': 'gzip' } : {}) }); return res.end(r.body); }
      if (path.startsWith('/_test/')) { const r = await test(path, text ? JSON.parse(text) : {}); return send(r === null ? 404 : 200, r ?? {}); }
      if (path === '/' || path === '/mail') return send(200, mailPage(u.searchParams), 'text/html; charset=utf-8');
      send(404, { error: 'nothing here' });
    } catch (e) { send(500, { error: String(e.message) }); }
  });
}).listen(port, '127.0.0.1', () => console.log('stand ins ready on ' + port));
