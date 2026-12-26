// Open Watershed starts here: what was there last time shows at once, then the server says what is true now.
import './made/fonts.css';
import './look.css';
import { createRoot } from 'react-dom/client';
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { W } from './words';
import { ask, onRefusal, unsure, type Refused } from './api';
import { openStore, forgetAll, note, peek, refreshMe, useKept, me, type Me } from './store';
import { TABS, go, start as startNav, tab, open, shut, path, want } from './nav';
import { Btn, Safe, Sheets, Toasts, Wait, sure, toast } from './ui';
import { Door, HomeScreen, Invited, Join, Letter, Report, SignIn, Stopped, Thanks, isHome, type Joining } from './door';
import { loadMaps } from './chart';
import { startUpdates } from './update';
// the first visit loads only the door. Everything behind it follows as soon as the door stands, and stays on the phone from then on
const inside = () => import('./inside'), Inside = lazy(() => inside().then((m) => ({ default: m.Inside }))), Setup = lazy(() => import('./admin').then((m) => ({ default: m.Setup })));

type View = { v: 'wait' | 'signin' | 'join' | 'home' | 'letter' | 'in' | 'stopped' | 'thanks' | 'invited' | 'report' | 'setup' | 'trouble'; d?: any };
let first = { path: location.pathname, search: location.search, hash: location.hash }, began = false;
// a private link opened in a tab that already shows its page changes only the part after the #, so start over
addEventListener('hashchange', () => { if (location.hash && ['/setup', '/i'].includes(location.pathname)) location.reload(); });
function App() {
  const [s, set] = useState<View>({ v: 'wait' }), at_ = useRef(s.v), m = useKept<Me>('me'), look = useRef(0);
  const enter = (at = '/') => { if (!began) { began = true; startNav(at, () => toast(W.pressAgain)); } else if (path() !== at) tab(TABS.includes(at) ? at : '/'); set({ v: 'in' }); loadSoon(); void invite(); };
  // what comes next is always the server's word
  const next = async () => {
    const halt = note.get('stopped'); if (halt) { let d = {}; try { d = JSON.parse(halt); } catch { /* the page has words for that too */ } return set({ v: 'stopped', d }); }
    const n = ++look.current; try { const x = await refreshMe(); if (n !== look.current) return; if (note.get('home') && !isHome) return set({ v: 'home' }); note.set('home', ''); if (x.step === 'letter') return set({ v: 'letter', d: await ask('letter') }); enter(began ? path() : inApp(first.path) ? first.path : '/'); }
    catch (e: any) {
      if (n !== look.current) return; if (e.code === 'joining') try { const j = await ask<Joining>('joining'); return set({ v: 'join', d: j }); } catch (x) { e = x; }
      if (e.code === 'signed_out') { await forget(); return set({ v: 'signin' }); } if (e.code === 'stopped') return set({ v: 'stopped', d: e.info });
      if (peek<Me>('me')) return enter(inApp(first.path) ? first.path : '/'); set({ v: 'trouble', d: e });
    }
  };
  useEffect(() => {
    const off = onRefusal((c, i) => { if (c === 'signed_out' && ['join', 'home', 'letter'].includes(at_.current)) { at_.current = 'wait'; void forget().then(() => set({ v: 'signin', d: W.no('signed_out') })); return; } if (c === 'signed_out' && began) void forget().then(() => { began = false; location.replace('/'); }); if (c === 'stopped' && (began || ['join', 'home', 'letter'].includes(at_.current))) { at_.current = 'stopped'; void forget().then(() => set({ v: 'stopped', d: i })); } }), again = () => { first = { path: '/', search: '', hash: '' }; void next(); }; addEventListener('wd-start', again);
    void (async () => {
      await openStore(); const { path: p, search, hash } = first; if (p === '/' && /^#(map|level[2-6])$/.test(hash)) { want(hash.slice(1)); history.replaceState(null, '', '/'); } const q = new URLSearchParams(search);
      if (p === '/welcome') { const id = q.get('payment_intent') || '', secret = q.get('payment_intent_client_secret') || ''; history.replaceState(null, '', '/welcome'); return id ? set({ v: 'thanks', d: { id, secret } }) : location.replace('/join'); }
      if (p === '/setup') { history.replaceState(null, '', '/setup'); return set({ v: 'setup', d: hash.slice(1) }); }
      if (p === '/i' && hash.length > 20) { note.set('invite', hash.slice(1)); history.replaceState(null, '', '/i'); }
      const old = peek<Me>('me'); if (old && old.step !== 'letter' && !note.get('home')) { enter(inApp(p) ? p : '/'); void refreshMe().catch((e: Refused) => { if (!unsure(e) && e.code === 'joining') void next(); }); return; }
      if (p === '/report') { try { await refreshMe(); } catch { return set({ v: 'report' }); } } if (p === '/i') { try { await refreshMe(); first.path = '/'; } catch (e: any) { if (!unsure(e) && e.code === 'signed_out') return set({ v: 'invited', d: note.get('invite') }); } } void next();
    })();
    return () => { off(); removeEventListener('wd-start', again); };
  }, []);
  // the numbers on the bar, and anything only the server knows: a new tribe, a lost seat, a renewal
  useEffect(() => { if (s.v !== 'in') return; const f = () => { if (!document.hidden) void refreshMe().catch(() => {}); }, t = setInterval(f, 40000); document.addEventListener('visibilitychange', f); return () => { clearInterval(t); document.removeEventListener('visibilitychange', f); }; }, [s.v]);
  useEffect(() => { document.title = m?.unread && s.v === 'in' ? `(${m.unread}) ${W.app}` : W.app; }, [m?.unread, s.v]);
  at_.current = s.v; const asked = useRef(false); useEffect(() => { const t = s.v === 'in' && m?.tribes.find((x) => x.neutral); if (t && !asked.current) { asked.current = true; open(<div className="ask"><h2>{W.tribe.neutral}</h2><p>{W.tribe.neutralText}</p><div className="two">{(['f', 'm'] as const).map((k) => <Btn key={k} kind="mint" onClick={() => { const pick = () => { void ask('leads_as', { leads: k }).then(refreshMe, (e) => toast(W.no(e.code, e.info))); }; shut(t.taken.includes(k) ? () => sure(W.tribe.taken, W.tribe.takenText, W.tribe.takenYes, pick) : pick); }}>{W.start.seats[k]}</Btn>)}</div></div>); } }, [s.v, m]);
  const x = s.v === 'in' ? (m ? <Suspense fallback={<Wait />}><Inside /></Suspense> : <Wait />) : s.v === 'signin' ? <SignIn say={s.d} fresh={first.path === '/join'} /> : s.v === 'join' ? <Join j={s.d} key={s.d.step} other={() => { note.set('who', ''); set({ v: 'signin' }); }} /> : s.v === 'home' ? <HomeScreen done={() => { note.set('home', ''); void next(); }} /> : s.v === 'letter' ? <Letter text={s.d.letter} done={async () => { await ask('letter_seen'); await next(); }} /> : s.v === 'stopped' ? <Stopped {...s.d} /> : s.v === 'thanks' ? <Thanks {...s.d} /> : s.v === 'invited' ? <Invited token={s.d} /> : s.v === 'report' ? <Report /> : s.v === 'setup' ? <Suspense fallback={<Wait />}><Setup secret={s.d} /></Suspense> : s.v === 'trouble' ? <Door title={W.app} sub={W.no(s.d.code, s.d.info)}><div className="wide"><Btn big onClick={() => { set({ v: 'wait' }); void next(); }}>{W.again}</Btn></div></Door> : <Wait />;
  return <><Safe>{x}</Safe><Sheets /><Toasts /></>;
}
const inApp = (p: string) => /^\/(market|messages|me|post|u|tribe|item|sell|items|chat|new|write|gather|gathering|settings|following|blocked|notices|search|report|admin)(\/|$)/.test(p);
// someone who was in leaves nothing of theirs behind, also when they were signed out from another phone
const forget = async () => { const keep = (peek<Me>('me') ? ['invite'] : ['who', 'pin', 'pinAt', 'invite']).map((k) => [k, note.get(k)]); await forgetAll(); for (const [k, v] of keep) if (v) note.set(k, v); };
const loadSoon = () => { setTimeout(loadMaps, 2500); };
// an invite from a friend waits on this phone until its owner is in
async function invite() { const t = note.get('invite'); if (!t) return; try { const r = await ask('link_use', { token: t }); note.set('invite', ''); if (!me()?.tribes.some((x) => x.id === r.id)) go('/tribe/' + r.id); } catch (e: any) { if (!unsure(e)) { note.set('invite', ''); toast(W.no(e.code, e.info)); } } }

// the phone's keyboard makes the screen smaller, and the box someone types in stays above it
const vv = window.visualViewport; if (vv) { const fit = () => { const keys = innerHeight - vv.height > 90 || (matchMedia('(pointer: coarse)').matches && /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '') && !/checkbox|radio/.test((document.activeElement as any).type) && vv.height < screen.height * 0.72); document.documentElement.style.setProperty('--h', innerHeight - vv.height > 90 ? `${vv.height}px` : ''); document.body.classList.toggle('keys', keys); if (keys && document.activeElement?.matches('input,textarea')) document.activeElement.scrollIntoView({ block: 'nearest' }); if (innerHeight - vv.height > 90) scrollTo(0, 0); }; vv.addEventListener('resize', fit); document.addEventListener('focusout', () => setTimeout(fit, 60)); }
// on an iPhone, words grow with the size chosen in the phone's settings
try { const d = document.createElement('div'); d.style.font = '-apple-system-body'; if (d.style.font) { document.body.append(d); const n = parseFloat(getComputedStyle(d).fontSize); d.remove(); if (n > 17.5 && /iPhone|iPad/.test(navigator.userAgent)) document.documentElement.style.fontSize = Math.min(28, (n / 17) * 16) + 'px'; } } catch { /* the usual size */ }
// few letters fit in a line: a small phone with large words. Then things go under each other instead of side by side.
const fits = () => document.documentElement.classList.toggle('bigt', innerWidth / parseFloat(getComputedStyle(document.documentElement).fontSize) < 17); fits(); addEventListener('resize', fits); { const one = document.createElement('i'); one.className = 'onerem'; document.body.append(one); new ResizeObserver(fits).observe(one); }
startUpdates(); createRoot(document.getElementById('app')!).render(<App />); setTimeout(() => void inside().catch(() => {}), 1500);
