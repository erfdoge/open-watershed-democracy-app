// The small pieces every screen is made of.
import { Component, Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes, type CSSProperties, type RefObject } from 'react';
import SET from './made/emoji-set.json';
import { W } from './words';
import { Refused, signal } from './api';
import { back, go, open, shut, useSheet, path, useStack } from './nav';
import { note, useSignal, type Who } from './store';

// ---- pictures
const P: Record<string, ReactNode> = {
  me_: <><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="1.5" fill="currentColor" /><path d="M12 2.5V6M12 18v3.5M2.500 12H6M18 12h3.500" /></>, locate: <><circle cx="12" cy="12" r="6" /><path d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5" /></>,
  map: <path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5L15 20l-6-2.5L3 20zM9 4v13.5M15 6.5V20" />, posts: <path d="M4 6h16M4 12h16M4 18h10" />, bell: <><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 21h4" /></>, search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>,
  up: <path d="M12 4l8 9h-4.5v7h-7v-7H4z" />, down: <path d="M12 20l-8-9h4.5V4h7v7H20z" />, home: <path d="M4 11l8-7 8 7v9h-5.5v-6h-5v6H4z" />, market: <path d="M4 10v9.5h16V10M3 9.5L5 4.500h14l2 5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM10 19.500v-5h4v5" />, plus: <path d="M12 5v14M5 12h14" />, chat: <path d="M4 5h16v11.5H11L6.5 20v-3.5H4z" />, person: <><circle cx="12" cy="8.5" r="4" /><path d="M4.500 20c1-4 4-5.500 7.500-5.500s6.500 1.500 7.500 5.500" /></>,
  flag: <path d="M6 21V4M6 5c4-2 7 2 12 0v9c-5 2-8-2-12 0" />, block: <><circle cx="12" cy="12" r="8.500" /><path d="M6 6l12 12" /></>, leave: <path d="M14 4H5v16h9M10 12h10M17 8.500l3.500 3.500-3.500 3.500" />, link: <path d="M10 14l4-4M8.500 11L6 13.500a3.200 3.200 0 0 0 4.500 4.500L13 15.500M11 8.500L13.500 6a3.200 3.200 0 0 1 4.500 4.500L15.500 13" />,
  gear: <><circle cx="12" cy="12" r="3.2" /><path d="M19.300 14.200a1.500 1.500 0 0 0 .300 1.650l.050.050a1.820 1.820 0 1 1-2.570 2.570l-.050-.050a1.500 1.500 0 0 0-2.540 1.060v.150a1.820 1.820 0 1 1-3.640 0v-.080a1.500 1.500 0 0 0-2.590-1.060l-.050.050a1.820 1.820 0 1 1-2.570-2.570l.050-.050a1.500 1.500 0 0 0-1.060-2.540H4.480a1.820 1.820 0 1 1 0-3.640h.080a1.500 1.500 0 0 0 1.060-2.590l-.050-.050a1.820 1.820 0 1 1 2.570-2.570l.050.050a1.500 1.500 0 0 0 1.650.300h.070a1.500 1.500 0 0 0 .910-1.370v-.150a1.820 1.820 0 1 1 3.640 0v.080a1.500 1.500 0 0 0 2.540 1.060l.050-.050a1.820 1.820 0 1 1 2.570 2.570l-.050.050a1.500 1.500 0 0 0-.300 1.650v.070a1.500 1.500 0 0 0 1.370.910h.150a1.820 1.820 0 1 1 0 3.640h-.080a1.500 1.500 0 0 0-1.370.910z" /></>, star: <path d="M12 3.500l2.700 5.500 6 .9-4.350 4.250 1.030 6L12 17.300l-5.380 2.850 1.030-6L3.300 9.900l6-.9z" />,
  back: <path d="M15 5l-7 7 7 7" />, right: <path d="M9 5l7 7-7 7" />, go: <path d="M5 12h14M13 6l6 6-6 6" />, send: <path d="M12 19V5M6 11l6-6 6 6" />, dots: <g fill="currentColor" stroke="none"><circle cx="5.5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="18.5" cy="12" r="1.7" /></g>, pen: <><path d="M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19z" /><path d="M13.500 7l3.500 3.500" /></>, check: <path d="M5 12.500l4.500 4.500L19 7.500" />, x: <path d="M6 6l12 12M18 6L6 18" />, mute: <path d="M6 16V11a6 6 0 0 1 9-5.200M18 11v5l1.500 2h-13M4 4l16 16" />, share: <><path d="M12 15V4M8 7.500L12 3.500l4 4" /><path d="M7 11H5v9h14v-9h-2" /></>,
};
export const Icon = ({ n, s = 22, w = 1.7, fill }: { n: string; s?: number; w?: number; fill?: boolean }) => <svg width={s} height={s} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[n]}</svg>;
export const Logo = ({ s }: { s: number }) => <img className="mark" src="/icons/mark.svg" width={s} height={s} alt="" />;

// ---- emoji: one picture set that we host, the same on every phone
const have = new Set((SET as unknown as string).split(' '));
const hex = (e: string) => { const c = [...e].map((x) => x.codePointAt(0)!.toString(16).padStart(4, '0')), a = c.join('-'); if (have.has(a)) return a; const b = c.filter((x) => x !== 'fe0f').join('-'); if (have.has(b)) return b; const d = c.filter((x) => x !== 'fe0f' && !/^1f3f[b-f]$/.test(x)).join('-').replace(/^200d-|-200d$/g, ''); return have.has(d) ? d : ''; };
export const picture = (e: string) => { const h = hex(e); return h && `/e/${h}.svg`; };
export function Emo({ e, s = 22, alt = '' }: { e: string | null | undefined; s?: number; alt?: string }) { const src = e ? picture(e) : ''; return src ? <img className="emo" src={src} width={s} height={s} alt={alt} draggable={false} decoding="async" /> : <span aria-hidden={!alt} style={{ fontSize: s * 0.9 }}>{e || ''}</span>; }
const EMO = /\p{RI}\p{RI}|\p{Emoji}(?:\p{EMod}|\uFE0F\u20E3?|[\u{E0020}-\u{E007E}]+\u{E007F})?(?:\u200D\p{Emoji}(?:\p{EMod}|\uFE0F)?)*/gu;
/** What people wrote, always as plain text. Emoji become our own pictures. Addresses stay words that cannot be tapped. */
export function Say({ t }: { t: string }) {
  const out: ReactNode[] = []; let last = 0; for (const m of t.matchAll(EMO)) { const src = /^[\d#*]$/.test(m[0]) || /^[©®™]$/.test(m[0]) ? '' : picture(m[0]); if (!src) continue; if (m.index > last) out.push(t.slice(last, m.index)); out.push(<img key={m.index} className="emo in" src={src} alt={m[0]} draggable={false} decoding="async" />); last = m.index + m[0].length; }
  if (!out.length) return <>{t}</>; out.push(t.slice(last)); return <>{out.map((x, i) => <Fragment key={i}>{x}</Fragment>)}</>;
}
export const Face = ({ e, s = 38 }: { e: string | null | undefined; s?: number }) => <span className="face" aria-hidden="true" style={{ width: s, height: s }}><Emo e={e || '💧'} s={Math.round(s * 0.55)} /></span>;
export const Tile = ({ e, s = 48 }: { e: string; s?: number }) => <span className="face tile" aria-hidden="true" style={{ width: s, height: s, borderRadius: s * 0.31 }}><Emo e={e} s={Math.round(s * 0.56)} /></span>;
/** A username is one long word. It gets a little smaller where it would not fit, so it never breaks in half. */
const wideOf = (s: string) => [...s].reduce((n, c) => n + (/[mw]/.test(c) ? 0.88 : /[MW]/.test(c) ? 1.02 : /[A-Z]/.test(c) ? 0.74 : /[iljI]/.test(c) ? 0.3 : /[ftr]/.test(c) ? 0.42 : 0.62), 0.1);
export const Nm = ({ children: s, line }: { children: string; line?: boolean }) => <span className={line ? 'nm line' : 'nm'} style={{ '--l': wideOf(s).toFixed(2) } as CSSProperties}><i>{s}</i></span>;
export const nameOf = (w: Who | { gone?: boolean; name?: string } | null | undefined) => !w || w.gone || !w.name ? W.gonePerson : w.name;

// ---- buttons
type B = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'main' | 'line' | 'mint' | 'bare'; busy?: boolean; big?: boolean };
/** Answers at once: while it works it stays where it is, and a second tap does nothing. */
export function Btn({ kind = 'main', busy, big, className = '', children, onClick, ...p }: B) { return <button type="button" className={`b ${kind}${big ? ' big' : ''}${busy ? ' busy' : ''} ${className}`} aria-busy={busy || undefined} onClick={(e) => { if (!busy) onClick?.(e); }} {...p}>{children}{busy && <i className="dots" aria-hidden="true"><i /><i /><i /></i>}</button>; }
export const IconBtn = ({ n, label, onClick, s, className = '', dot, w }: { n: string; label: string; onClick?: () => void; s?: number; className?: string; dot?: boolean; w?: number }) => <button type="button" className={'ib ' + className} aria-label={label + (dot ? ', ' + W.me.new : '')} onClick={onClick}><Icon n={n} s={s} w={w} />{dot && <i className="dot" />}</button>;
/** Runs something once at a time and turns a refusal into one kind sentence. */
export function useDo(): [boolean, (f: () => Promise<any>, no?: (e: Refused) => boolean | void) => Promise<any>] {
  const [busy, set] = useState(false), at = useRef(false), live = useRef(true); useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  return [busy, async (f, no) => { if (at.current) return; at.current = true; set(true); try { return await f(); } catch (e: any) { if (!(e instanceof Refused)) { console.error(e); toast(W.no('try_again')); } else if (!no?.(e)) toast(W.no(e.code, e.info)); } finally { at.current = false; if (live.current) set(false); } }];
}
export function Switch({ on, set, label, text }: { on: boolean; set: (v: boolean) => void; label: string; text?: string }) { const id = useId(); return <div className="row"><span className="grow" id={id}>{label}{text && <small>{text}</small>}</span><button type="button" role="switch" aria-checked={on} aria-labelledby={id} className="switch" onClick={() => set(!on)}><i /></button></div>; }
export function Pick<T extends string>({ all, is, set, label, wrap }: { all: [T, ReactNode][]; is: T | ''; set: (v: T) => void; label: string; wrap?: boolean }) { return <div className={'picks' + (wrap ? ' wrap' : '')} role="radiogroup" aria-label={label}>{all.map(([v, t]) => <button type="button" key={v} role="radio" aria-checked={is === v} className="chip" onClick={() => set(v)}>{t}</button>)}</div>; }

// ---- short words at the bottom
let say: ((t: { t: string; n: number; act?: [string, () => void] } | null) => void) | null = null, count = 0;
export const toast = (t: string, act?: [string, () => void]) => say?.({ t, n: ++count, act });
// a sheet that opens takes the place of an older message, and a message during a sheet shows above it
export function Toasts() { const [x, set] = useState<{ t: string; n: number; act?: [string, () => void] } | null>(null), sheet = !!useSheet(); say = set; useEffect(() => { if (sheet) set(null); }, [sheet]); useEffect(() => { if (!x) return; const h = setTimeout(() => set(null), Math.min(9000, (x.act ? 6000 : 2600) + x.t.length * 45)); return () => clearTimeout(h); }, [x]); return <div className={'toasts' + (sheet ? ' up' : '')} role="status" aria-live="polite">{x && <div className="toast" key={x.n}><span>{x.t}</span>{x.act && <button type="button" onClick={() => { x.act![1](); set(null); }}>{x.act[0]}</button>}</div>}</div>; }

// ---- sheets: the only thing that ever slides over a screen
export function Sheets() {
  const s = useSheet(), ref = useRef<HTMLDivElement>(null), was = useRef<Element | null>(null);
  useLayoutEffect(() => { if (!s) return; was.current = document.activeElement; const el = ref.current!; (el.querySelector<HTMLElement>('[data-first]') || el).focus({ preventScroll: true }); const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); shut(); } if (e.key === 'Tab') { const all = [...el.querySelectorAll<HTMLElement>('button,a[href],input,textarea,select')].filter((x) => !(x as any).disabled && x.offsetParent); if (!all.length) return e.preventDefault(); const i = all.indexOf(document.activeElement as HTMLElement); if (e.shiftKey ? i <= 0 : i === all.length - 1) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus(); } } }; document.addEventListener('keydown', key); return () => { document.removeEventListener('keydown', key); (was.current as HTMLElement)?.focus?.({ preventScroll: true }); }; }, [s?.id]);
  if (!s) return null; return <div className="shade" onClick={(e) => { if (e.target === e.currentTarget) shut(); }}><div className="sheet" role="dialog" aria-modal="true" tabIndex={-1} ref={ref} key={s.id}><i className="grab" aria-hidden="true" />{s.node}</div></div>;
}
export type Line = { t: string; do: () => void; n?: string; bad?: boolean; small?: string; e?: string } | false | null | undefined | '' | 0;
export const menu = (lines: Line[], title?: string) => open(<nav className="menu" aria-label={title || W.menu}>{title && <h2>{title}</h2>}{(lines.filter(Boolean) as Exclude<Line, false | null | undefined | '' | 0>[]).map((l, i) => <button type="button" key={i} className={l.bad ? 'bad' : ''} onClick={() => shut(l.do)}>{l.e && <Emo e={l.e} s={24} />}{l.n && <Icon n={l.n} />}<span>{l.t}{l.small && <small>{l.small}</small>}</span></button>)}</nav>);
/** Asks once before something that cannot be undone. The words say what will happen. */
export const sure = (title: string, text: ReactNode, yes: string, then: () => void, bad = true) => open(<div className="ask"><h2>{title}</h2>{typeof text === 'string' ? text && <p>{text}</p> : text}<div className="two"><Btn kind="line" onClick={() => shut()}>{W.cancel}</Btn><Btn className={bad ? 'bad' : ''} data-first onClick={() => shut(then)}>{yes}</Btn></div></div>);

// ---- a screen: its top line, its scrolling middle and its foot
export function Top({ title, sub, right, big, plain, onTitle }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; big?: number; plain?: boolean; onTitle?: () => void }) {
  const words = <><h1 style={big ? { fontSize: big / 16 + 'rem' } : undefined}>{title}</h1>{sub && <p>{sub}</p>}</>;
  return <header className={'top' + (plain ? ' plain' : '')}><IconBtn n="back" label={W.back} onClick={back} />{onTitle ? <button type="button" className="grow title" onClick={onTitle}>{words}</button> : <div className="grow title">{words}</div>}{right}</header>;
}
export const Off = () => useSignal() ? <p className="off" role="status">{W.offline}</p> : null;
export function Scroll({ children, className = '', r, onEnd, foot }: { children: ReactNode; className?: string; r?: RefObject<HTMLDivElement | null>; onEnd?: () => void; foot?: ReactNode }) {
  const mine = useRef<HTMLDivElement>(null), ref = r || mine, end = useRef<HTMLDivElement>(null), f = useRef(onEnd); f.current = onEnd;
  useEffect(() => { if (!end.current) return; const o = new IntersectionObserver((e) => { if (e[0].isIntersecting) f.current?.(); }, { root: ref.current, rootMargin: '900px' }); o.observe(end.current); return () => o.disconnect(); }, [!!onEnd]);
  return <div className={'scroll ' + className} ref={ref}>{children}{onEnd && <div ref={end} className="end" />}{foot}</div>;
}
/** Every quiet screen says something kind and something to do. */
export const Quiet = ({ text, btn, go: f, e, small }: { text: string; btn?: string; go?: () => void; e?: string; small?: string }) => <div className="quiet">{e && <Face e={e} s={64} />}<p>{text}</p>{small && <p className="dim">{small}</p>}{btn && <Btn onClick={f}>{btn}</Btn>}</div>;
/** The first time a screen opens with nothing remembered: its shape, softly, so nothing jumps when the words arrive. */
export const Shape = ({ n = 3, kind = 'card' }: { n?: number; kind?: 'card' | 'row' }) => <div className="shapes" role="status" aria-label={W.loading}>{Array.from({ length: n }, (_, i) => <div key={i} className={'shape ' + kind}><i /><b /><b /></div>)}</div>;
export function Trouble({ e, again }: { e: Refused; again?: () => void }) { const gone = !['offline', 'too_slow', 'try_again', 'slow_down'].includes(e.code); return <Quiet text={W.no(e.code, e.info)} btn={gone ? W.back : W.again} go={gone ? back : again} />; }

// ---- writing
/** A box that grows with what is written, says how much room is left near the end, and never cuts anything off. */
export function Grow({ value, set, most, label, hint, rows = 1, className = '', autoFocus, onEnter, r, id }: { value: string; set: (v: string) => void; most: number; label: string; hint?: string; rows?: number; className?: string; autoFocus?: boolean; onEnter?: () => void; r?: RefObject<HTMLTextAreaElement | null>; id?: string }) {
  const mine = useRef<HTMLTextAreaElement>(null), ref = r || mine, left = most - [...value].length;
  const fit = () => { const el = ref.current; if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 2 + 'px'; } }; useLayoutEffect(fit, [value]);
  // the box also fits again when the phone is turned, and once the letters have arrived
  useEffect(() => { const el = ref.current!; let w = el.clientWidth; const o = new ResizeObserver(() => { if (el.clientWidth !== w) { w = el.clientWidth; fit(); } }); o.observe(el); void document.fonts.ready.then(fit); return () => o.disconnect(); }, []);
  return <div className={'grow_ ' + className}><textarea ref={ref} id={id} rows={rows} value={value} aria-label={label} placeholder={hint} autoFocus={autoFocus} onChange={(e) => set(e.target.value)} enterKeyHint={onEnter ? 'send' : undefined} onKeyDown={(e) => { if (onEnter && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); onEnter(); } }} /><Left n={left} most={most} /></div>;
}
const Left = ({ n, most }: { n: number; most: number }) => n <= Math.max(10, Math.min(200, most * 0.15)) ? <small className={'left' + (n < 0 ? ' over' : '')} role={n < 0 ? 'alert' : undefined}>{W.left(n)}</small> : null;
export function Field({ label, value, set, most, hint, note: text, no, r, ...p }: { label: string; value: string; set: (v: string) => void; most?: number; hint?: string; note?: ReactNode; no?: string; r?: RefObject<HTMLInputElement | null> } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) { const id = useId(); return <div className="field"><label htmlFor={id}>{label}</label><input id={id} ref={r} type="text" value={value} placeholder={hint} aria-invalid={!!no || undefined} aria-describedby={id + 'n'} onChange={(e) => set(e.target.value)} {...p} /><div id={id + 'n'}>{no ? <small className="bad" role="alert">{no}</small> : text ? <small>{text}</small> : null}{most && <Left n={most - [...value].length} most={most} />}</div></div>; }
/** What is wrong with a form, said right where it is wrong. The page goes there, so nobody has to look for it. */
type Wrong = { at: string; t: string } | null;
export function useWrong(): [Wrong, (at: string, t?: string) => void, RefObject<HTMLDivElement | null>, (at: string) => ReactNode] {
  const [no, set] = useState<Wrong>(null), form = useRef<HTMLDivElement>(null);
  const say = (at: string, t = '') => { set(t ? { at, t } : null); if (t) setTimeout(() => { const e = form.current?.querySelector<HTMLElement>(`[data-at="${at}"]`); if (!e) return; e.scrollIntoView({ block: 'center' }); e.querySelector<HTMLElement>('input,textarea')?.focus({ preventScroll: true }); }, 30); };
  return [no, say, form, (at) => no?.at === at ? <p className="bad words" role="alert">{no.t}</p> : null];
}
export function SearchBox({ value, set, hint, label, go: f, autoFocus }: { value: string; set: (v: string) => void; hint: string; label?: string; go?: () => void; autoFocus?: boolean }) { return <label className="search"><Icon n="search" s={20} /><input type="search" value={value} aria-label={label || hint} placeholder={hint} autoFocus={autoFocus} autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search" onChange={(e) => set(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { (e.target as HTMLElement).blur(); f?.(); } }} />{value && <button type="button" aria-label={W.close} onClick={() => set('')}><Icon n="x" s={18} /></button>}</label>; }
/** Keeps what someone is writing on this phone, so a call, an update or a lost signal never costs them a word. */
export function useDraft(k: string, first = ''): [string, (v: string) => void, () => void] { const [v, set] = useState(() => note.get('d:' + k) || first); return [v, (x) => { set(x); note.set('d:' + k, x === first ? '' : x); }, () => { note.set('d:' + k, ''); set(''); }]; }
export const useSlow = <T,>(v: T, ms = 350) => { const [x, set] = useState(v); useEffect(() => { const t = setTimeout(() => set(v), ms); return () => clearTimeout(t); }, [v, ms]); return x; };

// ---- picking an emoji
type Names = [string, [string, string][]][]; let names: Names | null = null;
function emojiSheet(then: (e: string) => void, any = false) { open(<Emojis then={then} any={any} />); }
function Emojis({ then, any }: { then: (e: string) => void; any: boolean }) {
  const [all, set] = useState(names), [q, find] = useState(''), [g, tab] = useState(0), box = useRef<HTMLDivElement>(null); useEffect(() => { if (!all) void import('./made/emoji-names.json').then((m) => set((names = m.default as unknown as Names))); }, []);
  const ok = (e: string) => any || !['🦫', '🐟', '🦩', '🐋', '🌍'].includes(e), t = q.trim().toLowerCase(), shown = !all ? [] : t ? all.flatMap((x) => x[1]).filter((x) => t.split(/\s+/).every((w) => x[1].includes(w))).slice(0, 180) : all[g][1];
  return <div className="emojis"><h2>{W.emoji.title}</h2><SearchBox value={q} set={find} hint={W.emoji.search} />{!t && <div className="picks" role="tablist" aria-label={W.emoji.groups}>{all?.map((x, i) => <button type="button" key={x[0]} role="tab" aria-selected={i === g} className="chip" onClick={() => { tab(i); box.current!.scrollTop = 0; }}>{x[0]}</button>)}</div>}<div className="grid" ref={box}>{shown.filter((x) => ok(x[0])).map(([e, n]) => <button type="button" key={e} aria-label={n} onClick={() => shut(() => then(e))}><img src={picture(e)} width="30" height="30" alt="" loading="lazy" decoding="async" /></button>)}{all && !shown.length && <p className="dim">{W.emoji.none}</p>}</div></div>;
}
export const EmojiBtn = ({ e, set, any, label, s = 64 }: { e: string; set: (e: string) => void; any?: boolean; label: string; s?: number }) => <button type="button" className={'emojib' + (any ? ' tile' : '')} aria-label={label} style={{ width: s, height: s }} onClick={() => emojiSheet(set, any)}><Emo e={e} s={Math.round(s * 0.52)} /><i><Icon n="pen" s={13} w={2} /></i></button>;

// ---- sharing with other people, through the phone's own menu
export async function share(text: string, url: string, copied: string) { const t = `${text} ${url}`; if (navigator.share && matchMedia('(pointer: coarse)').matches) try { await navigator.share({ text, url }); return true; } catch (e: any) { if (e?.name === 'AbortError') return false; } await copy(t); toast(copied); return true; }
export async function copy(t: string) { try { await navigator.clipboard.writeText(t); return true; } catch { const a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.append(a); a.select(); const ok = document.execCommand('copy'); a.remove(); return ok; } }
/** Holding something down, or a right click, does the same as its menu button. */
export function hold(f: () => void) { let t = 0, x = 0, y = 0; const stop = () => clearTimeout(t); return { onPointerDown: (e: React.PointerEvent) => { x = e.clientX; y = e.clientY; stop(); if (e.pointerType !== 'mouse') t = window.setTimeout(() => { navigator.vibrate?.(8); const block = (c: Event) => { c.preventDefault(); c.stopPropagation(); }; addEventListener('click', block, { capture: true, once: true }); setTimeout(() => removeEventListener('click', block, true), 600); f(); }, 480); }, onPointerMove: (e: React.PointerEvent) => { if (Math.hypot(e.clientX - x, e.clientY - y) > 10) stop(); }, onPointerUp: stop, onPointerCancel: stop, onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); if ((e.nativeEvent as PointerEvent).pointerType === 'mouse') f(); } }; }
export const Link = ({ to, children, className = '', label, style }: { to: string; children: ReactNode; className?: string; label?: string; style?: CSSProperties }) => <a href={to} className={className} aria-label={label} style={style} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go(to); }}>{children}</a>;
export { signal, path, useStack };
/** If one screen breaks, only that screen says so, and there is a way out. */
export class Safe extends Component<{ children: ReactNode }, { bad: boolean }> { state = { bad: false }; static getDerivedStateFromError() { return { bad: true }; } componentDidCatch(e: any) { console.error('screen', e?.name, e?.message); if (/dynamically imported|Importing a module|module script/i.test(String(e?.message)) && !sessionStorage.getItem('wd-again')) { sessionStorage.setItem('wd-again', '1'); location.reload(); } } render() { return this.state.bad ? <div style={{ flex: 1, display: 'flex', background: 'var(--feed)' }}><Quiet text={W.no('try_again')} btn={W.again} go={() => { location.href = '/'; }} /></div> : this.props.children; } }
export const Wait = () => <div className="splash"><Logo s={72} /></div>;
