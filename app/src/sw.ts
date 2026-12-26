/// <reference lib="webworker" />
// Opens the app with no signal and shows a line when the phone buzzes. It never keeps a private answer.
import { W } from './words';
import { to } from './to';
declare const self: ServiceWorkerGlobalScope; declare const __FILES__: string[], __LATER__: string[], __VERSION__: string;
const APP = 'app-' + __VERSION__, PICTURES = 'pictures';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(APP).then(async (c) => { const old = await caches.keys(); for (const f of __FILES__) { let hit: Response | undefined; if (/^\/(made|fonts)\//.test(f)) for (const k of old) hit ||= await (await caches.open(k)).match(f); if (hit) await c.put(f, hit); else { const r = await fetch(f, { cache: f.startsWith('/made') || f.startsWith('/fonts') ? 'default' : 'reload', credentials: 'omit' }); if (!r.ok) throw new Error(f); await c.put(f, r); } } })); });
self.addEventListener('activate', (e) => { e.waitUntil((async () => { for (const k of await caches.keys()) if (k !== APP && k !== PICTURES) await caches.delete(k); await self.clients.claim(); void caches.open(APP).then(async (c) => { for (const f of __LATER__) if (!(await c.match(f))) await c.add(f).catch(() => {}); }); })()); });
self.addEventListener('message', (e) => { if (e.data === 'take over') void self.skipWaiting(); });
const OUTSIDE = /^\/(welcome|setup|terms|privacy|rules|api|map|version\.json|robots\.txt|sw\.js)(\/|$)/;
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || OUTSIDE.test(u.pathname)) return;
  if (e.request.mode === 'navigate') { e.respondWith(caches.open(APP).then((c) => c.match('/')).then((r) => r || fetch(e.request))); return; }
  if (u.pathname.startsWith('/e/')) { e.respondWith(caches.open(PICTURES).then(async (c) => { const hit = await c.match(e.request); if (hit) return hit; const r = await fetch(e.request); if (r.ok) void c.put(e.request, r.clone()); return r; })); return; }
  if (/^\/(made|fonts|icons|manifest)/.test(u.pathname)) e.respondWith(caches.open(APP).then((c) => c.match(u.pathname)).then((r) => r || fetch(e.request)));
});
self.addEventListener('push', (e) => { let d: any = {}; try { d = e.data!.json(); } catch { /* an empty one */ } const kind = String(d.kind || ''), x = d.data || {}; e.waitUntil(self.registration.showNotification(W.app, { body: W.notice(kind, x), icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', tag: kind.includes('message') ? 'chat' + x.chat : kind + (x.post || x.tribe || x.level || ''), data: to(kind, x), renotify: true } as NotificationOptions)); });
self.addEventListener('notificationclick', (e) => { e.notification.close(); const p = String(e.notification.data || '/notices'); e.waitUntil((async () => { const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }); if (all[0]) { await all[0].focus(); all[0].postMessage({ go: p }); } else await self.clients.openWindow(p); })()); });
