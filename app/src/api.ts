// The one way this app talks to its server. Everything goes to our own address, in the body, never in the web address.
export class Refused extends Error { constructor(public code: string, public info: any = {}, public status = 0) { super(code); } }
type Hear = (code: string, info: any) => void;
const heard = new Set<Hear>(); export const onRefusal = (f: Hear) => { heard.add(f); return () => { heard.delete(f); }; };

// is there a signal? What the last request found counts more than what the phone believes.
let off = typeof navigator !== 'undefined' && navigator.onLine === false; const watch = new Set<() => void>();
export const signal = { off: () => off, watch(f: () => void) { watch.add(f); return () => { watch.delete(f); }; } };
const set = (v: boolean) => { if (v !== off) { off = v; watch.forEach((f) => f()); } };
addEventListener('offline', () => set(true)); addEventListener('online', () => { set(false); });

export async function ask<T = any>(name: string, body: object = {}, ms = 20000): Promise<T> {
  let r: Response, d: any;
  try { r = await fetch('/api/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin', cache: 'no-store', signal: within(ms) }); d = await r.json(); set(false); }
  catch (e: any) { if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw new Refused('too_slow'); if (e instanceof SyntaxError) throw new Refused('try_again'); set(true); throw new Refused('offline'); }
  if (r.ok) return d; const no = new Refused(d?.error || 'try_again', d?.info || {}, r.status); if (['signed_out', 'stopped'].includes(no.code)) heard.forEach((f) => f(no.code, no.info)); throw no;
}
// what the door asks for before anyone types: the key of the robot check, and whether joining is open. Asked once.
let door: Promise<{ key: string; open: boolean }> | null = null; export const facts = () => door ||= ask('robot').catch((e) => { door = null; throw e; });
// phones that stop at iOS 15 do not know AbortSignal.timeout
export const within = (ms: number) => { if (AbortSignal.timeout) return AbortSignal.timeout(ms); const c = new AbortController(); setTimeout(() => c.abort(new DOMException('too slow', 'TimeoutError')), ms); return c.signal; };
export const nonce = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
// nothing was decided yet, so it is safe and right to try the same thing again
export const unsure = (e: any) => e instanceof Refused && (['offline', 'too_slow', 'try_again'].includes(e.code) || e.status >= 500);
