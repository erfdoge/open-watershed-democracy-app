// The server of Open Watershed. Every request is hostile until it proves otherwise.
import { settings, type Env, type Settings } from './settings';
import { No, type Body, hmac, isToken, json, network, readBody, readText, robotCheck, sessionHash, setCookie, PASS, SESSION, cookie, token } from './tools';
import { Db } from './db';
import { SHAPES, fits } from './shapes';
import { SPECIAL, checkout, mapPass, stripeMessage, type Ask } from './join';
import { ADMIN, sure } from './admin';
import { mapTile } from './maps';
import { phoneAddress, publicKey } from './push';
import { tick, work } from './clock';

// after these, something may be waiting: a phone to buzz or an email to send
const STIRS = new Set(['join_done', 'post', 'comment', 'message', 'tribe_start', 'tribe_apply', 'tribe_yes', 'tribe_leave', 'tribe_edit', 'leads_as', 'ballot', 'renew', 'concern', 'stay', 'invite', 'gather', 'going', 'gathering_edit', 'gathering_cancel', 'post_delete', 'flag', 'settings_save', 'group_new', 'group_edit', 'tribe_post_remove', 'admin_judge', 'admin_person', 'admin_set', 'item_end']);
// the pages of the app. Everything else is a file or does not exist.
const PAGES = /^\/(|market|messages|me|join|welcome|report|setup|admin|settings|notices|search|new|write|gather|sell|items|following|blocked|i|(post|u|tribe|item|chat|level|gathering|settings|admin|write)\/[\w-]{1,40}(\/[\w-]{1,24}){0,3})\/?$/;
const FREE: Record<string, string> = { '/terms': 'terms.html', '/privacy': 'privacy.html', '/rules': 'rules.html' };

function headers(S: Settings, path: string, r: Response, kind: 'page' | 'file' | 'api') {
  const h = new Headers(r.headers), bare = path.startsWith('/welcome'), robot = S.standIns || bare ? '' : ' https://challenges.cloudflare.com';
  h.set('x-content-type-options', 'nosniff'); h.set('referrer-policy', 'no-referrer'); h.set('strict-transport-security', 'max-age=31536000; includeSubDomains'); h.set('x-frame-options', 'DENY'); h.set('cross-origin-opener-policy', 'same-origin'); if (kind !== 'api') h.set('cross-origin-resource-policy', 'same-origin');
  if (S.stage !== 'real' || !(path === '/' || FREE[path])) h.set('x-robots-tag', 'noindex, nofollow');
  if (kind === 'page') {
    h.set('content-security-policy', `default-src 'none'; script-src 'self'${robot}; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'${robot ? `; frame-src${robot}` : ''}; form-action 'self'; base-uri 'none'; frame-ancestors 'none'` + (S.stage === 'local' ? '' : '; upgrade-insecure-requests'));
    h.set('permissions-policy', 'accelerometer=(), camera=(), geolocation=(self), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()'); h.set('cache-control', 'no-cache');
  }
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h, ...(h.has('content-encoding') ? { encodeBody: 'manual' } : {}) } as ResponseInit);
}
async function file(env: Env, name: string) { return env.ASSETS.fetch('http://files/' + name); }

async function api(req: Request, env: Env, S: Settings, ctx: ExecutionContext, name: string): Promise<Response> {
  const db = new Db(env); try {
    const net = await network(env, req);
    if (name === 'checkout') {                        // the one address another website may use, and only ours
      const from = req.headers.get('origin'), cors = { 'access-control-allow-origin': S.site, 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '600', vary: 'Origin' };
      if (from !== S.site) return json({ error: 'try_again', message: 'Nothing was charged. Please try again.' }, 403, { vary: 'Origin' }); if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors }); if (req.method !== 'GET' && req.method !== 'POST') return json({ error: 'try_again', message: 'Nothing was charged. Please try again.' }, 405, cors);
      if (!(await env.KNOCKS.limit({ key: 'c' + net })).success) return json({ error: 'slow_down', message: 'That was a lot of tries. Please wait a little and try again.' }, 429, cors);
      try { const r = await checkout({ env, S, db, req, net, ctx }, req.method === 'POST' ? await readText(req, 8192) : ''); return json(r.body, r.status || 200, cors); } catch { return json({ error: 'try_again', message: 'Nothing was charged. Please try again.' }, 503, cors); }
    }
    if (name === 'stripe') { if (req.method !== 'POST') return json({}, 405); try { const st = await stripeMessage(env, S, db, req, await readText(req, 500000)); if (st === 200) ctx.waitUntil(work(env, S)); return json({}, st); } catch (e: any) { return json({}, e instanceof No && e.status === 413 ? 413 : 500); } }
    if (req.method !== 'POST') throw new No('no_such_thing', {}, 405); if (req.headers.get('origin') !== S.app) throw new No('bad_request', {}, 403);
    const session = await sessionHash(env, req); if (!(await env.KNOCKS.limit({ key: session ? 's' + session.slice(0, 32) : 'n' + net })).success) throw new No('slow_down', { seconds: 60 }, 429);
    let body: Body = await readBody(req, 90000); const a: Ask = { env, S, db, req, ctx, net, session, body };
    if (Object.hasOwn(SPECIAL, name)) return await SPECIAL[name](a); if (Object.hasOwn(ADMIN, name)) return await ADMIN[name](a);
    if (name === 'report') { await db.one('select wd.slow($1, $2)', ['report', net]); await robotCheck(env, S, body.turnstileToken, 'report', S.app); const { kind, body: text, place, email } = body; if (!['intimate', 'illegal', 'under18', 'other'].includes(kind) || [text, place, email].some((v) => typeof v !== 'string' || v.length > 9000)) throw new No('bad_request'); await db.one('select wd.report($1::jsonb)', [JSON.stringify({ kind, body: text, place, email })]); ctx.waitUntil(work(env, S)); return json({}); }
    if (name === 'link_look' || name === 'link_use') { if (!isToken(body.token)) throw new No('link_over'); body = { hash: await hmac(env.HASH_KEY, 'i:' + body.token) }; return json(await db.call(name, session, net, body)); }
    if (name === 'link_make') { if (!/^\d{1,16}$/.test(String(body.tribe))) throw new No('bad_request'); const t = token(); const r = await db.call(name, session, net, { tribe: String(body.tribe), hash: await hmac(env.HASH_KEY, 'i:' + t) }); return json({ ...r, link: `${S.app}/i#${t}` }); }
    if (name === 'phone_on') { const address = phoneAddress(S, body.address), { key, auth } = body; if (!/^[\w-]{80,100}$/.test(String(key)) || !/^[\w-]{16,40}$/.test(String(auth))) throw new No('bad_request'); return json(await db.call(name, session, net, { address, key, auth })); }
    if ((name === 'admin_judge' || name === 'admin_person') && ['kick', 'ban', 'minor'].includes(body.do)) { const { code, ...rest } = body; body = fits(SHAPES[name], rest); await sure(a, code); } else { if (!Object.hasOwn(SHAPES, name)) throw new No('no_such_thing', {}, 404); body = fits(SHAPES[name], body); }
    const r = await db.call(name, session, net, body); if (STIRS.has(name)) ctx.waitUntil(work(env, S));
    if (name === 'me' || name === 'joining') { r.key = publicKey(env); r.site = S.site; const left = +cookie(req, PASS).split('.')[0] - Date.now() / 1000; if (!(left > S.mapPassHours * 1800)) return json(r, 200, { 'set-cookie': setCookie(PASS, await mapPass(env, S), S.mapPassHours * 3600) }); }
    return json(r);
  } catch (e: any) {
    if (e instanceof No) return json({ error: e.code, info: e.info }, e.status, e.code === 'signed_out' && cookie(req, SESSION) ? { 'set-cookie': [setCookie(SESSION, '', 0), setCookie(PASS, '', 0)] } : {});
    console.error('server', String(e?.name || 'unknown')); return json({ error: 'try_again', info: {} }, 500);                     // never what was asked
  } finally { ctx.waitUntil(db.end()); }
}
export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const S = settings(env), url = new URL(req.url), path = url.pathname;
    // there is one address, and it is the secure one. Whoever comes without https is taken there. Any other name is not ours
    if (S.stage !== 'local' && url.origin !== S.app) return url.hostname === new URL(S.app).hostname ? Response.redirect(S.app + path + url.search, 301) : new Response(null, { status: 404 });
    if (path.startsWith('/api/')) return headers(S, path, await api(req, env, S, ctx, path.slice(5)), 'api');
    if (req.method !== 'GET' && req.method !== 'HEAD') return headers(S, path, new Response(null, { status: 405 }), 'api');
    if (path.startsWith('/map/')) return headers(S, path, await mapTile(env, S, req, path), 'file');
    if (FREE[path]) return headers(S, path, await file(env, FREE[path]), 'page');
    if (path === '/' || PAGES.test(path)) return headers(S, path, await file(env, 'index.html'), 'page');
    if (path === '/robots.txt') return new Response(S.stage === 'real' ? 'User-agent: *\nAllow: /$\nAllow: /terms\nAllow: /privacy\nAllow: /rules\nDisallow: /\n' : 'User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain' } });
    const f = path.endsWith('.html') ? new Response(null, { status: 404 }) : await env.ASSETS.fetch(new Request('http://files' + path, { headers: req.headers }));
    if (f.status === 404) { const r = await file(env, 'index.html'); return headers(S, path, new Response(r.body, { status: 404, headers: r.headers }), 'page'); }
    const h = new Response(f.body, f); h.headers.set('cache-control', /^\/(made|e|fonts)\//.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache'); return headers(S, path, h, 'file');
  },
  async scheduled(e: ScheduledController, env: Env, ctx: ExecutionContext) { ctx.waitUntil(tick(env, settings(env), e.cron)); },
};
