// The robot check: Cloudflare Turnstile. It loads only when a form needs it, and shows itself only when it has a question.
import { facts } from './api';
import { W } from './words';
declare global { interface Window { turnstile?: any } }
let loading: Promise<void> | null = null;
const load = () => loading ||= new Promise<void>((ok, no) => { if (window.turnstile) return ok(); const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true; s.onload = () => { const wait = () => window.turnstile ? ok() : setTimeout(wait, 30); wait(); }; s.onerror = () => { loading = null; s.remove(); no(new Error('blocked')); }; document.head.appendChild(s); });
/** early: get an answer ready before anyone taps. */
export function robot(el: HTMLElement, action: string, early: boolean) {
  // stale: the last answer was used, too old or a no, so the next get() starts over. asking: a person is looking at the box, so nobody hurries them.
  let id: string | null = null, token = '', stale = false, asking = false, ready: Promise<void> | null = null; const waiting: ((t: string) => void)[] = [];
  const line = document.createElement('p'), box = document.createElement('div'); line.textContent = W.door.robot; line.hidden = true; el.append(line, box);
  const got = (t: string) => { token = t; stale = !t; asking = false; line.hidden = true; waiting.splice(0).forEach((f) => f(t)); };
  const question = () => { asking = true; line.hidden = false; el.classList.add('asks'); if (waiting.length) el.scrollIntoView({ block: 'nearest' }); };
  const make = () => ready = Promise.all([facts(), load()]).then(([f]) => { id = window.turnstile.render(box, { sitekey: f.key, action, theme: 'dark', size: 'flexible', appearance: 'interaction-only', 'refresh-expired': 'manual', callback: got, 'before-interactive-callback': question, 'expired-callback': () => { token = ''; stale = true; }, 'error-callback': () => { got(''); return true; } }); }).catch(() => { ready = null; });      // if it could not load, the next tap tries again
  if (early) void make();
  return {
    async get() {
      await (ready || make()); if (id === null) return ''; if (stale) { stale = false; window.turnstile.reset(id); }
      const t = token || await new Promise<string>((f) => { waiting.push(f); if (asking) question(); const late = (): unknown => asking ? setTimeout(late, 1000) : f(''); setTimeout(late, 30000); }); token = ''; stale = true; return t;
    },
    remove() { try { if (id !== null) window.turnstile.remove(id); } catch { /* it is gone */ } },
  };
}
