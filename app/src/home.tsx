// Home: Global, Watershed, Tribe, Following and the tabs of any level someone has unlocked. Every tab is a feed, and every feed can turn into the map.
import { useEffect, useRef, useState } from 'react';
import { W, LEVELS } from './words';
import { ask, type Refused } from './api';
import { useMe, useLoad, refreshMe, note, change, drop, type MyTribe, type Me } from './store';
import { go, want, wants, path } from './nav';
import { Nm, Btn, Emo, Face, Grow, Icon, IconBtn, Pick, Quiet, Say, Off, toast, useDo } from './ui';
import { Feed, type Place } from './feed';
import { Gathering, seen, type Post } from './posts';
import { HomeMap } from './mapview';
import { cameFrom } from './write';
import { inviteFriends } from './door';
import { inviteSheet } from './tribe';
import { plainDate } from './time';
type Tab = { k: string; t: string; e?: string; place: Place | null; tribe?: MyTribe; level?: number };
export function Home() {
  const m = useMe(), mine = m.tribes.find((t) => t.level === 1), tabs: Tab[] = [{ k: 'g', t: W.feed.g, place: { kind: 'g' } }, { k: 'w', t: W.feed.w, place: { kind: 'w' } }, { k: 't', t: W.feed.t, place: mine ? { kind: 't', id: mine.id } : null, tribe: mine, level: 1 }, { k: 'f', t: W.feed.f, place: { kind: 'f' } }, ...m.levels.map((l): Tab => { const x = m.tribes.find((t) => t.level === l); return { k: 'l' + l, t: W.feed.beaver(l), e: LEVELS[l].e, place: x ? { kind: 't', id: x.id } : null, tribe: x, level: l }; })];
  const [k, setK] = useState('g'), [map, setMap] = useState<Record<string, boolean>>({}), [top, setTop] = useState(''), [way, turn] = useState(''), seenTabs = useRef(new Set(['g'])), row = useRef<HTMLDivElement>(null), now = tabs.find((t) => t.k === k) || tabs[0], onMap = !now.place || !!map[now.k];
  seenTabs.current.add(now.k); useEffect(() => { cameFrom(now.k === 'f' ? '' : now.tribe ? 't' + now.tribe.id : /^[gw]$/.test(now.k) ? now.k : ''); }, [now.k, now.tribe?.id]);
  const show = (n: string, asMap = false) => { setK(n); if (/^[tl]/.test(n)) setMap((x) => ({ ...x, [n]: asMap })); };       // a tribe's tab always opens with its posts
  const pick = (n: string) => { if (n === now.k) { dispatchEvent(new CustomEvent('wd-again', { detail: '/' })); return; } const i = tabs.findIndex((t) => t.k === n); turn(i > tabs.indexOf(now) ? 'r' : 'l'); setTop(''); show(n); if (n === 'f' && m.following) change<Me>('me', (x) => ({ ...x, following: false })); };
  useEffect(() => { const f = () => { const t = wants(); if (!t) return; if (t === 'map') show('t', true); else show(t.startsWith('level') ? 'l' + t.slice(5) : t); }; f(); addEventListener('wd-want', f); return () => removeEventListener('wd-want', f); }, []);
  useEffect(() => { row.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [now.k]);
  // swiping sideways changes the tab, on the feeds only
  const from = useRef<[number, number, number] | null>(null), swipe = onMap ? {} : { onTouchStart: (e: React.TouchEvent) => { const t = e.touches[0]; from.current = e.touches.length === 1 && t.clientX > 24 && t.clientX < innerWidth - 24 ? [t.clientX, t.clientY, Date.now()] : null; }, onTouchEnd: (e: React.TouchEvent) => { const f = from.current, t = e.changedTouches[0]; from.current = null; if (!f || Date.now() - f[2] > 600) return; const x = t.clientX - f[0], y = t.clientY - f[1]; if (Math.abs(x) < 70 || Math.abs(x) < Math.abs(y) * 2) return; const n = tabs[tabs.indexOf(now) + (x < 0 ? 1 : -1)]; if (n) pick(n.k); } };
  const shed = m.shed.name, t = now.tribe, title = now.k === 'g' ? <h1 style={{ fontSize: '1.125rem' }}>{W.feed.global}</h1> : t ? <button type="button" className="title" onClick={() => go('/tribe/' + t.id)}><h1 style={{ fontSize: '1.4375rem' }}><Emo e={t.emoji || '🌊'} s={22} /><span>{t.name || W.underReview}</span></h1><p>{t.shed ? W.shed(t.shed) : '\u00a0'}</p></button> : <h1 style={{ fontSize: '1.5625rem' }}>{now.k === 'f' ? W.feed.f : now.level && now.level > 1 ? <><Emo e={LEVELS[now.level].e} s={24} /> {LEVELS[now.level].name}</> : shed}</h1>;
  return <><header className="head"><div className="grow">{title}</div><div>{now.place && !t && <IconBtn n={onMap ? 'posts' : 'map'} label={onMap ? W.feed.unmap : W.feed.map} className="on" onClick={() => { setMap({ ...map, [now.k]: !onMap }); }} />}{onMap && <IconBtn n="search" label={W.find.title} onClick={() => dispatchEvent(new CustomEvent('wd-find', { detail: now.k }))} />}<IconBtn n="bell" label={W.feed.bell} dot={m.bell} onClick={() => go('/notices')} /></div></header>
    <div className={'tabs' + (tabs.length > 4 ? ' many4' : '')} role="tablist" ref={row}>{tabs.map((x) => <button type="button" key={x.k} role="tab" aria-selected={x === now} aria-label={x.e ? x.t : undefined} className={x.e ? 'e' : ''} onClick={() => pick(x.k)}>{x.e ? <Emo e={x.e} s={22} /> : x.t}{x.k === 'f' && m.following && x !== now && <i className="dot" role="img" aria-label={W.me.new} />}</button>)}</div>
    {t && <div className="ways" role="group">{(['posts', 'map'] as const).map((x) => <button type="button" key={x} aria-pressed={onMap === (x === 'map')} onClick={() => show(now.k, x === 'map')}><Icon n={x} s={20} />{W.feed.ways[x]}</button>)}</div>}
    {!onMap && <><div className="order"><button type="button" aria-pressed={!top} onClick={() => setTop('')}>{W.feed.newest}</button><button type="button" aria-pressed={!!top} onClick={() => setTop(top || 'week')}>{W.feed.top}</button><IconBtn n="search" label={W.find.title} onClick={() => go('/search')} /></div>{top && <div className="tops"><Pick label={W.feed.top} is={top} set={setTop} all={Object.entries(W.feed.tops)} /></div>}</>}
    <div className="panes" {...swipe}>{tabs.filter((x) => seenTabs.current.has(x.k)).map((x) => { const on = x === now, asMap = !x.place || !!map[x.k]; return <div key={x.k + (x.tribe?.id || '')} className={'pane' + (on ? (way ? ' ' + way : '') : ' away')} inert={!on}>{asMap ? on && <HomeMap tab={x.k} level={x.level && x.level > 1 ? x.level : 0} tribe={x.tribe} /> : <Feed place={x.place!} top={on ? top : ''} on={on} key={on ? top : ''} cards={<Cards place={x.place!} tribe={x.tribe} on={on} />} quiet={<Still tab={x} />} />}</div>; })}</div></>;
}

/** Quiet must feel like the start of something. */
function Still({ tab }: { tab: Tab }) {
  const m = useMe(), k = tab.place!.kind, { data: q } = useLoad<any>('quiet', 'quiet', {}, { fresh: 20000 }), write = () => go('/write');
  if (k === 'g') return <Quiet e="🌱" text={W.quiet.g} btn={W.quiet.gBtn} go={write} />; if (k === 'f') return <Quiet e="🐚" text={W.quiet.follow} btn={W.quiet.look} go={() => want('g')} />;
  if (k === 'w') return !q ? null : q.neighbors ? <Quiet e="🌾" text={W.quiet.w} btn={W.quiet.wBtn} go={write} /> : <Quiet e="💧" text={W.quiet.wAlone(m.shed.name)} btn={W.invite.friends} go={inviteFriends} />; return <TribeStill id={tab.tribe!.id} e={tab.tribe!.emoji || '🌊'} />;
}
function TribeStill({ id, e }: { id: string; e: string }) { const { data: t } = useLoad<any>('tribe:' + id, 'tribe', { id }); return !t ? null : (t.people?.length || 1) < 2 ? <Quiet e={e} text={W.quiet.tribe} btn={W.quiet.invite} go={() => inviteSheet(t)} /> : <Quiet e={e} text={W.quiet.tribeMany} btn={W.quiet.wBtn} go={() => go('/write')} />; }

/** The only things ever above the posts: cards that need someone. */
function Cards({ place, tribe, on }: { place: Place; tribe?: MyTribe; on: boolean }) {
  const m = useMe(), pinned = place.kind === 'w' || place.kind === 't', { data: g } = useLoad<{ next: Post | null; decide: { id: string; title: string } | null }>(on ? `next:${place.kind}${place.id ? ':' + place.id : ''}` : null, 'next_gathering', { kind: place.kind === 'f' ? 'g' : place.kind, ...(place.id ? { id: place.id } : {}) }, { fresh: 15000 }), last = useRef(g); if (g) last.current = g; const x = last.current; useEffect(() => { if (x?.next) seen([x.next]); }, [x?.next]);
  return <>{m.renewal ? <Renew /> : m.items ? <div className="need"><h2>{W.renew.items}</h2><p>{W.sell.askText}</p><Btn onClick={() => go('/items')}>{W.renew.itemsBtn}</Btn></div> : null}{x?.decide && <Decide {...x.decide} />}{tribe && (tribe.waiting > 0 || tribe.todo > 0) && <Waiters tribe={tribe} />}{pinned && x?.next && <Gathering p={x.next} here={place} next />}</>;
}
function Renew() {
  const m = useMe(), r = m.renewal!, [busy, run] = useDo(), [gone, hide] = useState(false); if (gone) return null; const both = r.votes > 0 && r.seats > 0, first = m.tribes.find((t) => t.level === 1);
  return <div className="need"><h2>{W.renew.title(r.word)}</h2><p>{W.renew.text(plainDate(r.ends))}</p><div className="two"><Btn busy={busy} style={{ flex: '1 1 100%' }} onClick={() => void run(async () => { await ask('renew', { votes: r.votes > 0, seats: r.seats > 0 }); hide(true); toast(W.renew.done); void refreshMe(); })}>{both ? W.renew.both : r.votes ? W.renew.votes : W.renew.seat}</Btn>{r.votes > 0 && first && <Btn kind="line" onClick={() => go(`/tribe/${first.id}/voting`)}>{W.renew.change}</Btn>}</div></div>;
}
function Decide({ id, title }: { id: string; title: string }) { const [t, set] = useState(note.get('d:decide' + id)), [busy, run] = useDo(), [gone, hide] = useState(false); if (gone) return null; return <div className="need" style={{ borderColor: 'var(--gold)', background: 'var(--card)' }}><h2>{W.gather.decide}</h2><p>{W.gather.decideText(title)}</p><Grow rows={3} most={2000} label={W.gather.decide} hint={W.gather.decideHint} value={t} set={(v) => { set(v); note.set('d:decide' + id, v); }} /><Btn style={{ marginTop: 10 }} busy={busy} disabled={!t.trim() || [...t.trim()].length > 2000} onClick={() => void run(async () => { await ask('gathering_decided', { id, text: t.trim() }); note.set('d:decide' + id, ''); hide(true); drop('next:'); drop('feed'); dispatchEvent(new Event('wd-fresh')); })}>{W.gather.decideBtn}</Btn></div>; }
/** Someone at the door shows up where nobody has to hunt for them. */
function Waiters({ tribe }: { tribe: MyTribe }) {
  const { data: t } = useLoad<any>('tribe:' + tribe.id, 'tribe', { id: tribe.id }, { fresh: 5000 }), w = (t?.waiting || []).filter((x: any) => !x.mine && !(x.needs === 0 && !t.lead));
  return <>{tribe.todo > 0 && <div className="card act"><strong style={{ fontWeight: 600 }}>{W.tribe.flagged(tribe.todo)}</strong><Btn kind="line" onClick={() => go(`/tribe/${tribe.id}/flagged`)}>{W.tribe.look}</Btn></div>}{w.length === 1 ? <div className="card"><h2 className="tag">{W.tribe.waiting}</h2><Applicant a={w[0]} t={t} /></div> : w.length > 1 ? <div className="card act"><strong style={{ fontWeight: 600 }}>{W.tribe.many(w.length)}</strong><Btn onClick={() => go(`/tribe/${tribe.id}/waiting`)}>{W.tribe.see}</Btn></div> : null}</>;
}
export function Applicant({ a, t }: { a: any; t: any }) {
  const [busy, run] = useDo(), only = a.needs === 0 && !t.lead;
  return <><button type="button" className="row" onClick={() => go('/u/' + a.name)}><Face e={a.emoji} s={44} /><span className="grow"><Nm>{a.name}</Nm><small>{a.bio ? <Say t={a.bio} /> : W.tribe.nobody}</small></span></button><div className="act" style={{ marginTop: 12 }}><span className="dim">{only ? W.tribe.leaderYes : a.needs > 1 ? W.tribe.yeses(a.yes, a.needs) : ''}</span>{only ? null : a.mine ? <span className="dim">{W.tribe.said}</span> : <Btn busy={busy} onClick={() => void run(async () => { const r = await ask('tribe_yes', { id: a.app }); if (r.in) toast(W.tribe.cameIn(a.name)); change<any>('tribe:' + t.id, (x) => ({ ...x, count: x.count + (r.in ? 1 : 0), waiting: r.in ? x.waiting.filter((y: any) => y.app !== a.app) : x.waiting.map((y: any) => y.app === a.app ? { ...y, mine: true, yes: y.yes + 1 } : y) })); void refreshMe(); }, (e: Refused) => { if (['application_over', 'already_in', 'full'].includes(e.code)) { drop('tribe:' + t.id); void refreshMe(); } return false; })}>{W.tribe.yes}</Btn>}</div></>;
}
export { Off, path };
