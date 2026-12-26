// What the app remembers. Every screen opens at once with what was there, then refreshes quietly. Signing out clears all of it.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ask, onRefusal, signal, unsure, Refused } from './api';
type Kept = { v: any; at: number };
const mem = new Map<string, Kept>(), subs = new Map<string, Set<() => void>>(), DAY = 864e5;
const tell = (k: string) => subs.get(k)?.forEach((f) => f());
const on = (k: string, f: () => void) => { let s = subs.get(k); if (!s) subs.set(k, (s = new Set())); s.add(f); return () => { s!.delete(f); }; };

// the phone's own small database. If it is missing (a private window), the app still works from memory.
let db: IDBDatabase | null = null;
const box = (mode: IDBTransactionMode) => db!.transaction('kept', mode).objectStore('kept');
export async function openStore() {
  try {
    db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('watershed', 1); r.onupgradeneeded = () => r.result.createObjectStore('kept'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); setTimeout(no, 1500); });
    await new Promise<void>((ok) => { const c = box('readwrite').openCursor(), old = Date.now() - 21 * DAY; c.onsuccess = () => { const x = c.result; if (!x) return ok(); if (x.value.at < old) x.delete(); else mem.set(String(x.key), x.value); x.continue(); }; c.onerror = () => ok(); });
  } catch { db = null; }
}
const write = (k: string, v: Kept | null) => { if (db) try { v ? box('readwrite').put(v, k) : box('readwrite').delete(k); } catch { /* the next refresh writes it again */ } };
export const keptKeys = (start: string) => [...mem.keys()].filter((k) => k.startsWith(start));
export const peek = <T = any>(k: string): T | undefined => mem.get(k)?.v;
export function put(k: string, v: any, keep = true) { const x = { v, at: Date.now() }; mem.set(k, x); if (keep) write(k, x); tell(k); }
export function change<T = any>(k: string, f: (v: T) => T) { const x = mem.get(k); if (x) put(k, f(x.v)); }
const open_ = new Map<string, Set<() => void>>();      // the screens that are open right now, also the ones underneath, and how each asks again
/** Not true anymore. A screen that shows it keeps what it has and asks again right away. Everything else is forgotten. */
export function drop(start: string) {
  for (const k of new Set([...mem.keys(), ...open_.keys()])) if (k.startsWith(start)) {
    const ask_ = [...(open_.get(k) || [])][0], x = mem.get(k); if (!ask_) { mem.delete(k); write(k, null); tell(k); continue; }
    if (x) x.at = 0; const p = busy.get(k); p ? void p.catch(() => {}).finally(ask_) : ask_();      // an answer already on its way may be from before
  }
}
const lose = (k: string) => { mem.delete(k); write(k, null); tell(k); };
/** Not theirs to see anymore: gone at once, wherever it shows. A screen that is open asks again, so it says why instead of waiting for words that never come. */
function wipe(start: string) {
  for (const k of new Set([...mem.keys(), ...open_.keys()])) if (k === start || k.startsWith(start + ':') || k.startsWith(start + '/')) { lose(k); const ask_ = [...(open_.get(k) || [])][0], p = busy.get(k); if (ask_) p ? void p.catch(() => {}).finally(ask_) : ask_(); }
}
/** Someone was blocked, or a place was left: whatever still holds words of others looks again at who may see what. */
export const lookAgain = () => { for (const k of [...mem.keys()]) if (k.startsWith('talk:')) lose(k); const f = mem.get('find'); if (f) put('find', { t: f.v.t, old: true }, false); dispatchEvent(new Event('wd-look')); };
/** Words that only people of these tribes may read leave every screen at once, and every list this phone kept. */
const forgetTribes = (ids: string[]) => { for (const id of ids) for (const k of ['feed:t', 'tribe', 'voting', 'next:t', 'reviews']) wipe(k + ':' + id); dispatchEvent(new CustomEvent('wd-out', { detail: ids })); lookAgain(); };
export async function forgetAll() { mem.clear(); subs.forEach((s) => s.forEach((f) => f())); try { if (db) box('readwrite').clear(); } catch { /* nothing was kept */ } for (const k of Object.keys(localStorage)) if (k.startsWith('wd:')) localStorage.removeItem(k); try { for (const c of await caches.keys()) if (c.startsWith('mine')) await caches.delete(c); } catch { /* no saved pictures */ } }
export function useKept<T = any>(k: string): T | undefined { return useSyncExternalStore((f) => on(k, f), () => mem.get(k)?.v); }

// small things that must survive closing the app: drafts, choices, what still has to be sent
export const note = { get(k: string) { try { return localStorage.getItem('wd:' + k) || ''; } catch { return ''; } }, set(k: string, v: string) { try { v ? localStorage.setItem('wd:' + k, v) : localStorage.removeItem('wd:' + k); } catch { /* the phone is full */ } } };

const busy = new Map<string, Promise<any>>();
/** Ask once even if two screens want the same thing. A refusal takes away what this phone still remembered. */
export function load<T>(k: string, get: () => Promise<T>, keep = true): Promise<T> {
  let p = busy.get(k); if (p) return p; p = get().then((v) => { put(k, v, keep); return v; }, (e) => { if (e instanceof Refused && !unsure(e) && e.code !== 'slow_down') lose(k); throw e; }).finally(() => busy.delete(k)); busy.set(k, p); return p;
}
export function useLoad<T = any>(k: string | null, name: string, body: object = {}, { every = 0, keep = true, fresh = 4000 } = {}) {
  const v = useKept<T>(k ?? ''), [error, fail] = useState<Refused | null>(null), last = useRef(''); const text = JSON.stringify(body);
  const again = () => k ? load<T>(k, () => ask(name, JSON.parse(text)), keep).then((x) => { fail(null); return x; }, (e) => { fail(e); return undefined; }) : Promise.resolve(undefined);
  useEffect(() => { if (!k) return; fail(null); last.current = k; const me_ = () => void again(), s = open_.get(k) || new Set(); s.add(me_); open_.set(k, s); if (Date.now() - (mem.get(k)?.at || 0) > fresh) void again(); const t = every ? setInterval(() => { if (!document.hidden && !signal.off()) void again(); }, every) : 0, back = () => { if (!document.hidden && Date.now() - (mem.get(k)?.at || 0) > 15000) void again(); }; document.addEventListener('visibilitychange', back); const un = signal.watch(() => { if (!signal.off()) void again(); }); return () => { s.delete(me_); if (!s.size) open_.delete(k); clearInterval(t); document.removeEventListener('visibilitychange', back); un(); }; }, [k, text, every]);
  return { data: k ? v : undefined, error, again };
}
export const useSignal = () => useSyncExternalStore(signal.watch, signal.off);

// me, on every screen
export type Who = { id: string; name: string; emoji: string; gone?: boolean };
export type Shed = { id: number; name: string; color: number; box: [number, number, number, number]; at: [number, number] };
export type MyTribe = { id: string; name: string | null; emoji: string | null; level: number; shed: string; lead: boolean; neutral: boolean; taken: string[]; at: [number, number]; waiting: number; todo: number };
export type Me = Who & { founding: boolean; step: string; shed: Shed; leads: string; wrote: boolean; admin: boolean; owner: boolean; tribes: MyTribe[]; levels: number[]; renewal: { word: string; ends: string; votes: number; seats: number } | null; bell: boolean; unread: number; following: boolean; posting: boolean; market: boolean; items: boolean; key: string; site: string };
export const useMe = () => useKept<Me>('me')!, me = () => peek<Me>('me')!;
export async function refreshMe() {
  const old = peek<Me>('me'), m = await load<Me>('me', () => ask('me')); if (old && old.id !== m.id) { const keep = m; await forgetAll(); put('me', keep); }
  const out_ = (old?.tribes || []).filter((t) => !m.tribes.some((x) => x.id === t.id)); if (out_.length) forgetTribes(out_.map((t) => t.id)); return m;       // out of a tribe means out of its words, on this phone too
}

// what is written while there is no signal waits here and is sent once, never twice
export type Waiting = { nonce: string; name: string; body: any; for: string; at: number; no?: string };
const read = (): Waiting[] => { try { return JSON.parse(note.get('out') || '[]'); } catch { return []; } }; let out: Waiting[] = read(); const outs = new Set<() => void>(), keepOut = (l: Waiting[]) => { out = l; note.set('out', l.length ? JSON.stringify(l) : ''); outs.forEach((f) => f()); };
export const outbox = { all: () => out, watch: (f: () => void) => { outs.add(f); return () => { outs.delete(f); }; }, add: (w: Waiting) => keepOut([...out, w]), remove: (n: string) => keepOut(out.filter((x) => x.nonce !== n)), mark: (n: string, no?: string) => keepOut(out.map((x) => x.nonce === n ? { ...x, no } : x)), clear: () => keepOut([]) };
export const useOutbox = () => useSyncExternalStore(outbox.watch, outbox.all);
const done = new Map<string, (r: any) => void>(); export const whenSent = (n: string, f: (r: any) => void) => { done.set(n, f); };
const sending = new Set<string>();
/** Sends one waiting thing. True when it arrived. It throws only when the server said no for good. */
export async function sendOne(w: Waiting): Promise<any> {
  if (sending.has(w.nonce)) return null; sending.add(w.nonce);
  try { const r = await ask(w.name, { ...w.body, nonce: w.nonce }); outbox.remove(w.nonce); done.get(w.nonce)?.(r); done.delete(w.nonce); return r; }
  catch (e) { if (unsure(e)) { outbox.mark(w.nonce); return null; } throw e; } finally { sending.delete(w.nonce); }
}
export const isSending = (n: string) => sending.has(n);
async function sendWaiting() { for (const w of [...out]) if (!w.no && !sending.has(w.nonce)) try { await sendOne(w); } catch (e: any) { outbox.mark(w.nonce, e.code); } }
signal.watch(() => { if (!signal.off()) void sendWaiting(); }); setInterval(() => { if (out.some((w) => !w.no && Date.now() - w.at > 8000)) void sendWaiting(); }, 15000);
onRefusal((code) => { if (code === 'signed_out') { out = []; outs.forEach((f) => f()); } });
