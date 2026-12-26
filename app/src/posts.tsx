// A post, a gathering, their votes and their menus. Every screen shows the same card.
import { useSyncExternalStore, useState, type ReactNode } from 'react';
import { W, shedShort } from './words';
import { ask, unsure, type Refused } from './api';
import { me, useMe, peek, change, keptKeys, drop, lookAgain, note, type Who } from './store';
import { go } from './nav';
import { Nm, Btn, Emo, Face, Icon, IconBtn, Say, menu, nameOf, sure, toast, useDo, type Line } from './ui';
import { ago, when } from './time';
import { mapsLink } from './chart';
export type Placed = { kind: 'g' | 'w' | 't'; id?: string; name?: string | null; emoji?: string | null; level?: number };
type Gath = { title: string; goal: string; starts: string; ends: string; zone: string; at: [number, number]; watershed: string; going: number; canceled: boolean; over: boolean; decided: string | null; in: boolean; out: boolean; mine: boolean };
export type Post = { id: string; at: string; by: Who; mine: boolean; shed: string; places: Placed[]; kind: string; comments: number; folded?: boolean; text?: string; more?: boolean; score: number; vote: number; gathering?: Gath | null; gone?: boolean };

// one copy of every post, so a vote on one screen shows on all of them
const all = new Map<string, Post>(), subs = new Map<string, Set<() => void>>(), flying = new Map<string, number>(), tell = (id: string) => subs.get(id)?.forEach((f) => f());
export function seen(list: Post[] | undefined | null) { for (const p of list || []) { const old = all.get(p.id); all.set(p.id, old && flying.has('post' + p.id) ? { ...p, vote: old.vote, score: old.score } : p.more && old?.text && !old.more ? { ...p, text: old.text, more: false } : p); tell(p.id); } return list || []; }
export const tweak = (id: string, f: (p: Post) => Post) => { const p = all.get(id); if (p) { all.set(id, f(p)); tell(id); } };
export const usePost = (p: Post): Post => useSyncExternalStore((f) => { let s = subs.get(p.id); if (!s) subs.set(p.id, (s = new Set())); s.add(f); return () => { s!.delete(f); }; }, () => all.get(p.id) || p);
export const known = (id: string) => all.get(id);
// Out of a tribe: a post that could only be read there is gone from every screen, and from every feed this phone kept. My own words stay mine.
addEventListener('wd-out', (e) => { const out = new Set((e as CustomEvent<string[]>).detail), lost = (p: Post) => !p.mine && !!p.places?.length && p.places.every((x) => x.kind === 't' && out.has(x.id!));
  for (const k of keptKeys('feed:')) change<{ posts: Post[] }>(k, (v) => v.posts.some(lost) ? { ...v, posts: v.posts.filter((p) => !lost(p)) } : v); for (const [id, p] of all) if (lost(p)) { all.set(id, { ...p, gone: true }); tell(id); } });

/** Shows the vote at once, sends only the last choice, and gently takes it back if the server says no. */
export function castVote(kind: 'post' | 'comment', id: string, was: { vote: number; score: number }, tap: 1 | -1, show: (x: { vote: number; score: number }) => void) {
  const v = was.vote === tap ? 0 : tap, next = { vote: v, score: was.score + v - was.vote }, k = kind + id, busy = flying.has(k); flying.set(k, v); show(next); navigator.vibrate?.(5); if (busy) return;
  const send = async (base: { vote: number; score: number }): Promise<void> => { const want = flying.get(k)!; try { const r = await ask(kind === 'post' ? 'vote' : 'comment_vote', { id, v: want }); if (flying.get(k) !== want) return send({ vote: r.vote, score: r.score }); flying.delete(k); show({ vote: r.vote, score: r.score }); } catch (e: any) { flying.delete(k); show(base); toast(W.no(e.code, e.info)); } }; void send(was);
}
export function Votes({ score, vote, mine, on, children, s = 22, off }: { score: number; vote: number; mine: boolean; on: (v: 1 | -1) => void; children?: ReactNode; s?: number; off?: boolean }) { if (off) return <div className="votes">{children}</div>; const no = () => toast(W.no('own_vote')), w = s < 20 ? 1.8 : 1.6; return <div className="votes"><button type="button" aria-label={W.feed.up} aria-pressed={vote === 1} aria-disabled={mine || undefined} onClick={() => mine ? no() : on(1)}><Icon n="up" s={s} w={w} fill={vote === 1} /></button><b className={vote === 1 ? 'on' : ''}>{score.toLocaleString('en-US')}</b><button type="button" aria-label={W.feed.down} aria-pressed={vote === -1} aria-disabled={mine || undefined} onClick={() => mine ? no() : on(-1)}><Icon n="down" s={s} w={w} fill={vote === -1} /></button>{children}</div>; }

export const placeName = (p: Placed) => p.kind === 'g' ? W.feed.g : p.kind === 'w' ? W.shed(p.name || '') : p.name || W.underReview;
// where else this can be read, so nobody writes thinking only their tribe can see it
function whereElse(p: Post, here?: { kind: string; id?: string }) { const rest = p.places.filter((x) => !here || !(x.kind === here.kind && (x.kind !== 't' || x.id === here.id))); if (here && here.kind !== 'f' && here.kind !== 'page') return rest.length ? W.feed.also(rest.map(placeName)) : ''; return p.places.length > 1 ? W.feed.seenIn(p.places.map(placeName)) : p.places[0]?.kind === 'g' ? '' : W.feed.only(p.places[0]?.kind === 'w' ? 'the ' + placeName(p.places[0]) : placeName(p.places[0])); }
export const profileOf = (w: Who) => { if (!w.gone) go('/u/' + w.name); };

export function flagIt(kind: string, id: string, by?: Who | null, then?: () => void) {
  menu(Object.entries(W.flag.reasons).map(([reason, t]) => ({ t, do: () => { ask('flag', { kind, id, reason }).then(() => { toast(kind === 'message' ? W.flag.blocked : W.flag.thanks, by && !by.gone && kind !== 'message' ? [W.post.block(by.name), () => blockAsk(by)] : undefined); then?.(); }, (e: Refused) => toast(W.no(e.code, e.info))); } })), W.flag.title);
}
export const blockAsk = (w: Who, then?: () => void) => sure(W.flag.blockAsk(w.name), W.flag.blockText, W.flag.block, () => { ask('block', { id: w.id, on: true }).then(() => { toast(W.flag.blockedNow(w.name)); for (const [id, p] of all) if (p.by?.id === w.id) { all.set(id, { ...p, gone: true }); tell(id); } drop('profile:' + w.name.toLowerCase()); drop('feed'); drop('chats'); drop('market'); then?.(); dispatchEvent(new Event('wd-fresh')); lookAgain(); }, (e: Refused) => toast(W.no(e.code, e.info))); });
// Words are never changed, only deleted and written again: they go back into the box they came from, with the same places picked
let same: string[] | null = null; export const samePlaces = () => { const l = same; same = null; return l; };
export const above = (words = '', old = '') => old ? `${words}\n\n${old}` : words, toDraft = (k: string, words?: string) => note.set('d:' + k, above(words, note.get('d:' + k)));
async function takeAway(p: Post, gone?: () => void) {
  const old = known(p.id) || p, again_ = p.mine && p.kind === 'text'; tweak(p.id, (x) => ({ ...x, gone: true })); gone?.();
  try { const words = again_ && old.more ? (await ask('post_one', { id: p.id })).post.text : old.text; await ask('post_delete', { id: p.id }); toast(W.post.deleted, again_ ? [W.post.rewrite, () => { toDraft('post', words); same = p.places.map((x) => x.kind + (x.id || '')); go('/write'); }] : undefined); }
  catch (e: any) { tweak(p.id, () => old); toast(W.no(e.code, e.info)); }
}
// what can be done with a post. For the words of someone who is gone that can be nothing, and then there is no button for it
function postLines(p: Post, gone?: () => void): Line[] {
  const tribe = p.places.length === 1 && p.places[0].kind === 't' ? me().tribes.find((t) => t.id === p.places[0].id) : undefined;
  return [p.mine && p.gathering && !p.gathering.over && !p.gathering.canceled && { t: W.gather.who_, n: 'person', do: () => go(`/gathering/${p.id}/people`) }, ...(p.mine && p.gathering && !p.gathering.over && !p.gathering.canceled ? [{ t: W.gather.edit, n: 'pen', do: () => go(`/gathering/${p.id}/edit`) }, cancelRow(p)] : []),
    (p.mine || me().owner) && { t: W.post.menuDelete, n: 'x', bad: true, do: () => sure(W.post.deleteAsk, p.mine ? W.post.deleteText : W.post.deleteTheirs, W.del, () => void takeAway(p, gone)) },
    !p.mine && !p.by.gone && { t: W.post.flag, n: 'flag', do: () => flagIt('post', p.id, p.by, () => { void again(p.id, gone); }) }, !p.mine && !p.by.gone && { t: W.post.block(p.by.name), n: 'block', do: () => blockAsk(p.by, gone) },
    !p.mine && !me().owner && tribe?.lead && { t: W.tribe.removePost, n: 'x', bad: true, do: () => sure(W.tribe.removePost + '?', W.tribe.removePostText, W.remove, () => { ask('tribe_post_remove', { id: p.id, tribe: tribe.id }).then(() => { tweak(p.id, (x) => ({ ...x, gone: true })); gone?.(); }, (e: Refused) => toast(W.no(e.code, e.info))); }) }].filter(Boolean) as Line[];
}
const postMenu = (p: Post, gone?: () => void) => menu(postLines(p, gone));
/** Looks again at one post. If it cannot be seen anymore it leaves every screen. */
export const again = (id: string, gone?: () => void) => ask('post_one', { id }).then((r) => { if (r.post) seen([r.post]); else tweak(id, (x) => ({ ...x, gone: true })); return r; }, (e: Refused) => { if (!unsure(e)) { tweak(id, (x) => ({ ...x, gone: true })); gone?.(); } });

// the first few lines, ending at a whole word
const head = (t: string) => { let n = 0, i = 0; for (; i < t.length && i < 340; i++) if (t[i] === '\n' && ++n >= 6) break; if (i >= t.length || (t.length < 420 && n < 6)) return ''; const cut = t.slice(0, i), s = cut.lastIndexOf(' '); return (n >= 6 || s < 240 ? cut : cut.slice(0, s)).trimEnd() + '…'; };
export function Card({ p: first, here, whole, onGone, alone }: { p: Post; here?: { kind: string; id?: string }; whole?: boolean; onGone?: () => void; alone?: boolean }) {
  const p = usePost(first), [open, unfold] = useState(false); if (p.gone) return null; if (p.kind === 'gathering' && p.gathering) return <Gathering p={p} here={here} whole={whole} onGone={onGone} />;
  const show = () => { if (!whole) go('/post/' + p.id); }, cut = whole ? '' : head(p.text || ''), more = !!cut || (!whole && p.more), folded = p.folded && !open, also = whereElse(p, here), inTribe = here?.kind === 't' || alone;
  return <article className="post" aria-label={nameOf(p.by)}><div className="by"><button type="button" className="who" onClick={() => profileOf(p.by)}><Face e={p.by.emoji} /><span><strong><Nm>{nameOf(p.by)}</Nm></strong><span>{inTribe || !p.shed ? ago(p.at) : `${shedShort(p.shed)}, ${ago(p.at).replace(/^(Just|Yesterday)/, (x) => x.toLowerCase())}`}</span></span></button>{postLines(p).length > 0 && <IconBtn n="dots" label={W.more} onClick={() => postMenu(p, onGone)} />}</div>
    {/* one empty place for a picture or a video, for later */}<div data-media="" hidden />
    {folded ? <button type="button" className="text open dim" onClick={() => unfold(true)}>{p.by.gone ? W.feed.foldedYou : W.feed.folded(p.by.name)}</button> : whole ? <p className="text"><Say t={p.text || ''} /></p> : <button type="button" className="text open" onClick={show}><Say t={cut || p.text || ''} />{more && <span className="mint" style={{ fontWeight: 600 }}> {W.feed.more}</span>}</button>}
    {also && <p className="where">{also}</p>}{!p.folded && <Votes off={p.by.gone} score={p.score} vote={p.vote} mine={p.mine} on={(v) => castVote('post', p.id, known(p.id) || p, v, (x) => tweak(p.id, (o) => ({ ...o, ...x })))}><button type="button" onClick={show}>{W.feed.comments(p.comments)}</button></Votes>}</article>;
}

// ---- gatherings: the gold border, everywhere
function useGoing(p: Post) {
  const [busy, run] = useDo(); return [busy, (on: boolean) => void run(async () => { const g = p.gathering!, old = { going: g.going, in: g.in }; tweak(p.id, (x) => ({ ...x, gathering: { ...x.gathering!, in: on, going: Math.max(0, g.going + (on ? 1 : -1)) } })); try { const r = await ask('going', { id: p.id, on }); tweak(p.id, (x) => ({ ...x, gathering: { ...x.gathering!, in: on, going: r.going } })); } catch (e) { tweak(p.id, (x) => ({ ...x, gathering: { ...x.gathering!, ...old } })); throw e; } })] as const;
}
export function Gathering({ p: first, here, whole, next, onGone }: { p: Post; here?: { kind: string; id?: string }; whole?: boolean; next?: boolean; onGone?: () => void }) {
  const p = usePost(first), g = p.gathering!, [busy, turn] = useGoing(p), [spot, set] = useState<{ spot: [number, number] } | null>(null), [looking, run] = useDo(); if (p.gone || !g) return null; const show = () => { if (!whole) go('/post/' + p.id); }, done = g.over || g.canceled, my = g.in || g.mine;
  const only = p.places.length === 1 && p.places[0].kind === 't' && here?.kind === 't' ? W.gather.onlyTribe : shedShort(g.watershed), text = `${when(g.starts, g.zone)}. ${whole ? g.goal : head(g.goal) || g.goal}`;
  const openSpot = () => void run(async () => { const w = window.open('', '_blank'); try { const r: { spot: [number, number] } = spot || await ask('gathering_spot', { id: p.id }); set(r); const u = mapsLink(r.spot, g.title); if (w) { try { w.opener = null; } catch { /* older phones */ } w.location.href = u; } else location.href = u; } catch (e) { w?.close(); throw e; } });
  return <article className="gath" aria-label={g.title}><div className="up"><b>{next ? W.gather.next : W.gather.gathering}</b><span>{only}</span>{(whole || next) && null}</div><h2>{whole ? <Say t={g.title} /> : <button type="button" style={{ textAlign: 'left', width: '100%', fontWeight: 'inherit' }} onClick={show}><Say t={g.title} /></button>}</h2>
    {whole ? <p className="txt"><Say t={text} /></p> : <button type="button" className="txt" style={{ display: 'block', textAlign: 'left', width: '100%', fontWeight: 400 }} onClick={show}><Say t={text} /></button>}
    {g.decided && <div className="out"><strong style={{ display: 'block', fontWeight: 600 }}>{W.gather.decided}</strong><Say t={g.decided} /></div>}{!done && <p className="safe">{W.gather.only}</p>}
    {!done && my && <div className="spot"><Icon n="locate" s={20} /><span className="grow">{W.gather.spot}</span><Btn kind="line" busy={looking} onClick={openSpot}>{W.gather.openMaps}</Btn></div>}
    <div className="act"><span>{g.canceled ? W.gather.canceled : g.over ? W.gather.over : g.going ? W.gather.people(g.going) : g.mine ? W.gather.nobodyYet : W.gather.first}</span>{done ? null : g.out ? <span>{W.gather.removed}</span> : g.mine ? <Btn kind="line" onClick={() => hostMenu(p)}>{W.gather.host}</Btn> : <Btn kind={g.in ? 'line' : 'main'} busy={busy} onClick={() => g.in ? menu([{ t: W.gather.openMaps, n: 'locate', do: openSpot }, { t: W.gather.leave, n: 'x', do: () => turn(false) }], g.title) : turn(true)}>{g.in ? <><Icon n="check" s={18} w={2.2} />{W.gather.youIn}</> : W.gather.in}</Btn>}</div>
    {whole && <><button type="button" className="by" style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, marginTop: 8 }} onClick={() => profileOf(p.by)}><Face e={p.by.emoji} s={30} /><span className="grow">{nameOf(p.by)}, {ago(p.at).toLowerCase()}</span></button>{whereElse(p, { kind: 'page' }) && <p className="where dim">{whereElse(p, { kind: 'page' })}</p>}<Votes off={p.by.gone} score={p.score} vote={p.vote} mine={p.mine} on={(v) => castVote('post', p.id, known(p.id) || p, v, (x) => tweak(p.id, (o) => ({ ...o, ...x })))}>{postLines(p).length > 0 && <button type="button" aria-label={W.more} onClick={() => postMenu(p, onGone)}><Icon n="dots" /></button>}</Votes></>}</article>;
}
const hostMenu = (p: Post) => { const g = p.gathering!; menu([{ t: W.gather.who_, n: 'person', do: () => go(`/gathering/${p.id}/people`) }, { t: W.gather.edit, n: 'pen', do: () => go(`/gathering/${p.id}/edit`) }, cancelRow(p)], g.title); };
const cancelRow = (p: Post) => ({ t: W.gather.menu, n: 'x', bad: true, do: () => sure(W.gather.cancelAsk, W.gather.cancelText, W.gather.cancelBtn, () => { ask('gathering_cancel', { id: p.id }).then(() => { tweak(p.id, (x) => ({ ...x, gathering: { ...x.gathering!, canceled: true } })); drop('next:'); }, (e: Refused) => toast(W.no(e.code, e.info))); }) });
export { useMe, peek, Emo };
export type { Line };
