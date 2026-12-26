// Moving between screens. Every step is one step in the phone's own history, so its back button always goes back exactly one screen.
import { useSyncExternalStore, type ReactNode } from 'react';
export const TABS = ['/', '/market', '/messages', '/me'];
type State = { stack: string[]; sheet?: number; guard?: boolean };
let now: State = { stack: ['/'] }, sheet: { id: number; node: ReactNode } | null = null, n = 0, toastAt = 0, leaving: (() => void) | null = null; const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f()), here = (s: State) => s.stack[s.stack.length - 1];
export const tabFor = (p: string) => /^\/(market|item|sell|items)/.test(p) ? '/market' : /^\/(messages|chat|new)/.test(p) ? '/messages' : /^\/(me|settings|following|blocked)/.test(p) ? '/me' : '/';
export const useStack = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => now.stack);
export const useSheet = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => sheet);
export const path = () => here(now), stack = () => now.stack;
const save = (s: State, how: 'pushState' | 'replaceState') => { now = s; history[how](s, '', here(s)); tell(); };
/** Opens a screen on top. Opening the same one twice opens it once. */
export function go(p: string) { if (sheet) { sheet = null; if (here(now) === p) return history.back(); return save({ stack: [...now.stack, p] }, 'replaceState'); } if (here(now) !== p) save({ stack: [...now.stack, p] }, 'pushState'); }
/** Takes the place of this screen, so back does not return to a finished form. */
export function swap(p: string) { sheet = null; save({ stack: TABS.includes(p) ? [p] : [...now.stack.slice(0, -1), p] }, 'replaceState'); }
export function tab(p: string) { if (sheet) { sheet = null; return save({ stack: [p] }, 'replaceState'); } if (now.stack.length === 1 && here(now) === p) { dispatchEvent(new CustomEvent('wd-again', { detail: p })); return; } save({ stack: [p] }, 'pushState'); }
export function back() { if (now.stack.length > 1 || sheet) history.back(); else tab('/'); }
let after: (() => void) | null = null;
export function open(node: ReactNode) { const id = ++n; const had = sheet; sheet = { id, node }; now = { ...now, sheet: id }; history[had ? 'replaceState' : 'pushState'](now, ''); tell(); }
/** Closes the sheet, then does what comes next once it is really gone. A second tap while it closes does nothing. */
export function shut(then?: () => void) { if (!sheet) return then?.(); if (after) return; after = then || (() => {}); history.back(); }
const closed = () => { tell(); const f = after; after = null; f?.(); };
// from the first screen on, also while somebody is still joining
addEventListener('popstate', (e) => {
  const s = e.state as State | null; if (!s?.stack) { if (sheet) { sheet = null; now = { stack: now.stack }; closed(); } return; }        // before the app has started, the page under a sheet holds no state of ours
  if (s.guard) { if (Date.now() - toastAt < 2600) return void history.back(); toastAt = Date.now(); history.pushState({ stack: now.stack.slice(0, 1) }, '', now.stack[0]); now = { stack: now.stack.slice(0, 1) }; sheet = null; tell(); return leaving?.(); }
  if (s.sheet && (!sheet || sheet.id !== s.sheet)) { now = { stack: s.stack }; sheet = null; tell(); return void history.back(); }        // a menu that is already gone is skipped
  now = s; sheet = s.sheet ? sheet : null; closed();
});
export function start(p: string, onLeaving: () => void) {
  leaving = onLeaving; const root = tabFor(p.split('?')[0]), st = TABS.includes(p) ? [p] : [root, p]; history.replaceState({ stack: [root], guard: true }, '', root);
  history.pushState({ stack: [root] }, '', root); now = { stack: [root] }; if (st.length > 1) { history.pushState({ stack: st }, '', p); now = { stack: st }; } tell();
}
// a place inside Home: the map, or the tab of a level
let wanted = ''; export const want = (t: string) => { wanted = t; dispatchEvent(new Event('wd-want')); }, wants = () => { const t = wanted; wanted = ''; return t; };
/** Goes wherever a line in the bell points to. */
export function visit(p: string) { if (p === '/' || p.startsWith('/#')) { if (now.stack.length > 1 || here(now) !== '/') tab('/'); if (p.length > 2) want(p.slice(2)); } else go(p); }
