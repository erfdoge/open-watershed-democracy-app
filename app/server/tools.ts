// Small tools used everywhere: answers, cookies, fingerprints.
import type { Env, Settings } from './settings';
const te = new TextEncoder();
export const MIN = 60e3, HOUR = 36e5, DAY = 864e5;
export const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b as ArrayBuffer)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const token = (n = 32) => hex(crypto.getRandomValues(new Uint8Array(n)));
// A refusal: a short code that the app turns into one kind sentence, and the numbers that sentence needs.
export class No extends Error { constructor(public code: string, public info: Record<string, unknown> = {}, public status = 400) { super(code); } }
export function json(body: unknown, status = 200, headers: Record<string, string | string[]> = {}) {
  const h = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  for (const [k, v] of Object.entries(headers)) for (const x of ([] as string[]).concat(v)) h.append(k, x);
  return new Response(JSON.stringify(body), { status, headers: h });
}
const keys = new Map<string, Promise<CryptoKey>>();
const key = (k: string) => { let p = keys.get(k); if (!p) keys.set(k, p = crypto.subtle.importKey('raw', te.encode(k), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])); return p; };
export async function hmac(k: string, text: string) { return hex(await crypto.subtle.sign('HMAC', await key(k), te.encode(text))); }
// compares without telling, by its speed, how much was right
export function same(a: unknown, b: unknown) {
  const x = te.encode(String(a)), y = te.encode(String(b)); if (x.length !== y.length) return false;
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0;
}
export function sixDigits() { const a = new Uint32Array(1); do crypto.getRandomValues(a); while (a[0] >= 4294000000); return String(a[0] % 1e6).padStart(6, '0'); }
export function cookie(req: Request, name: string) {
  for (const p of (req.headers.get('cookie') || '').split(';')) { const i = p.indexOf('='); if (p.slice(0, i).trim() === name) return p.slice(i + 1).trim(); } return '';
}
// no Max-Age means: gone when the browser closes
export const setCookie = (name: string, value: string, seconds?: number) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax` + (seconds === undefined ? '' : `; Max-Age=${seconds}`);
export const SESSION = '__Host-wd', ASK = '__Host-wd-ask', PASS = '__Host-wd-map';
export const isToken = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
export async function sessionHash(env: Env, req: Request) { const t = cookie(req, SESSION); return isToken(t) ? hmac(env.HASH_KEY, 's:' + t) : ''; }
// A network address is only ever kept as a keyed fingerprint, and only as long as its limit needs it.
export async function network(env: Env, req: Request) { let ip = req.headers.get('cf-connecting-ip') || '0'; if (ip.includes(':')) ip = ip.split(':').slice(0, 4).join(':'); return (await hmac(env.HASH_KEY, 'net:' + ip)).slice(0, 24); }
export async function readText(req: Request, max: number) {
  if (+(req.headers.get('content-length') || 0) > max) throw new No('too_big', {}, 413); if (!req.body) return '';
  const r = req.body.getReader(), parts: Uint8Array[] = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > max) { await r.cancel(); throw new No('too_big', {}, 413); } parts.push(value); }
  const all = new Uint8Array(n); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return new TextDecoder().decode(all);
}
export type Body = Record<string, any>;
export async function readBody(req: Request, max: number): Promise<Body> {
  if (!/^application\/json\b/i.test(req.headers.get('content-type') || '')) throw new No('bad_request', {}, 415);
  const t = await readText(req, max); try { const o = JSON.parse(t); if (o && typeof o === 'object' && !Array.isArray(o)) return o; } catch {} throw new No('bad_request');
}
export function cleanEmail(v: unknown) {
  const e = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (e.length > 254 || !/^[^\s@<>"',;:()[\]\\\u0000-\u001f]{1,64}@(?:[a-z0-9\u00a1-\uffff](?:[a-z0-9\u00a1-\uffff-]{0,62})\.)+[a-z\u00a1-\uffff]{2,63}$/.test(e)) throw new No('bad_email'); return e;
}
export async function robotCheck(env: Env, S: Settings, answer: unknown, action: string, origin: string) {
  if (typeof answer !== 'string' || !answer || answer.length > 2048) throw new No('check_failed');
  let r: any; try { r = await (await fetch(S.turnstile, { method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: answer }), signal: AbortSignal.timeout(8000) })).json(); } catch { throw new No('try_again', {}, 503); }
  if (!r.success || r.action !== action || r.hostname !== new URL(origin).hostname) throw new No('check_failed');
}
// what a remembered device is called in Settings
export function device(req: Request) {
  const u = req.headers.get('user-agent') || '', os = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android phone' : /Mac OS/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows computer' : /CrOS/.test(u) ? 'Chromebook' : /Linux/.test(u) ? 'Linux computer' : 'A device';
  const b = /Instagram/.test(u) ? 'Instagram' : /Edg/.test(u) ? 'Edge' : /SamsungBrowser/.test(u) ? 'Samsung Internet' : /Firefox|FxiOS/.test(u) ? 'Firefox' : /Chrome|CriOS/.test(u) ? 'Chrome' : /Safari/.test(u) ? 'Safari' : ''; return b ? `${os}, ${b}` : os;
}
// keeps an authenticator key unreadable in the database
async function box(k: string) { return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', te.encode('box:' + k)), 'AES-GCM', false, ['encrypt', 'decrypt']); }
const unhex = (s: string) => new Uint8Array((s.match(/../g) || []).map((x) => parseInt(x, 16)));
export async function lock(k: string, text: string) { const iv = crypto.getRandomValues(new Uint8Array(12)); return hex(iv) + '.' + hex(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await box(k), te.encode(text))); }
export async function unlock(k: string, v: string) { const [iv, d] = v.split('.'); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unhex(iv) }, await box(k), unhex(d))); }
