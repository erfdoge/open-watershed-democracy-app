// The helper that opens the app with no signal and brings in new versions by itself, never while someone is typing.
import { visit } from './nav';
const typing = () => { const a = document.activeElement as HTMLElement | null; return !!a && /^(INPUT|TEXTAREA)$/.test(a.tagName); };
export function startUpdates() {
  if (!('serviceWorker' in navigator)) return; const s = navigator.serviceWorker, had = !!s.controller; let fresh: ServiceWorker | null = null, reloading = false;
  const take = () => { if (fresh && !typing() && !document.querySelector('.sheet')) { fresh.postMessage('take over'); fresh = null; } };
  const wait = (w: ServiceWorker) => { const f = () => { if (w.state === 'installed' && s.controller) { fresh = w; if (document.hidden) take(); } }; f(); w.addEventListener('statechange', f); };
  s.addEventListener('controllerchange', () => { if (had && !reloading) { reloading = true; location.reload(); } });
  s.addEventListener('message', (e) => { if (e.data?.go && typeof e.data.go === 'string' && e.data.go.startsWith('/')) visit(e.data.go); });
  void s.register('/sw.js', { scope: '/' }).then((r) => { if (!r) return; if (r.waiting && s.controller) { fresh = r.waiting; setTimeout(take, 1500); } r.addEventListener('updatefound', () => { if (r.installing) wait(r.installing); }); const look = () => { if (navigator.onLine !== false) r.update().catch(() => {}); }; setInterval(look, 30 * 60000); document.addEventListener('visibilitychange', () => { if (document.hidden) take(); else look(); }); }, () => { /* the app works without it */ });
}
