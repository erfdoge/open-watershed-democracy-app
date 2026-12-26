// Notifications to phones (RFC 8291 and RFC 8292). They say who, never what was written.
import type { Env, Settings } from './settings';
import type { Db } from './db';
import { No } from './tools';
const te = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const raw = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const join = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
export function publicKey(env: Env) { const k = JSON.parse(env.VAPID_PRIVATE_JWK); return b64(join(new Uint8Array([4]), raw(k.x), raw(k.y))); }
// only the real notification services of Apple, Google, Mozilla and Microsoft, so nobody can aim our server at another address
export function phoneAddress(S: Settings, v: unknown) {
  let u: URL; try { u = new URL(String(v)); } catch { throw new No('bad_request'); } if (S.standIns && u.origin === new URL(S.stripe).origin && u.pathname.startsWith('/push/')) return u.href;
  if (u.protocol !== 'https:' || u.port || u.username || !/^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/.test(u.hostname) || u.href.length > 700) throw new No('bad_request'); return u.href;
}
async function hkdf(salt: Uint8Array, key: Uint8Array, info: Uint8Array, n: number) { const k = await crypto.subtle.importKey('raw', key as BufferSource, 'HKDF', false, ['deriveBits']); return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info } as any, k, n * 8)); }
export async function seal(text: string, theirKey: string, auth: string) {
  const pub = raw(theirKey), mine = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair, me = new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey) as ArrayBuffer);
  const them = await crypto.subtle.importKey('raw', pub, { name: 'ECDH', namedCurve: 'P-256' }, false, []), both = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: them } as any, mine.privateKey, 256));
  const salt = crypto.getRandomValues(new Uint8Array(16)), ikm = await hkdf(raw(auth), both, join(te.encode('WebPush: info\0'), pub, me), 32);
  const key = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16), iv = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']), join(te.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, me.length]), me, c);
}
async function pass(env: Env, S: Settings, address: string) {
  const k = JSON.parse(env.VAPID_PRIVATE_JWK), key = await crypto.subtle.importKey('jwk', { kty: k.kty, crv: k.crv, x: k.x, y: k.y, d: k.d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const t = b64(te.encode('{"typ":"JWT","alg":"ES256"}')) + '.' + b64(te.encode(JSON.stringify({ aud: new URL(address).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:' + S.contact })));
  return `vapid t=${t}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(t)))}, k=${publicKey(env)}`;
}
// Up to 200 at once, six at a time, because Cloudflare opens no more than six connections and a phone that waits in line would run out of time. Says whether there were any.
export async function buzz(env: Env, S: Settings, db: Db): Promise<boolean> {
  const list: { kind: string; data: any; phones: { id: string; address: string; key: string; auth: string }[] }[] = await db.one('select wd.take_buzz()'), all = list.flatMap((n) => n.phones.map((p) => ({ n, p }))), gone: string[] = [];
  await Promise.all(Array.from({ length: 6 }, async () => { for (let x = all.pop(); x; x = all.pop()) { const { n, p } = x;
    try { const r = await fetch(p.address, { method: 'POST', headers: { 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', authorization: await pass(env, S, p.address) }, body: await seal(JSON.stringify({ kind: n.kind, data: n.data }), p.key, p.auth), signal: AbortSignal.timeout(8000), redirect: 'manual' }); void r.body?.cancel(); if (r.status === 404 || r.status === 410) gone.push(p.id); } catch {}
  } })); if (gone.length) await db.one('select wd.phones_gone($1::bigint[])', [gone]); return list.length > 0;
}
