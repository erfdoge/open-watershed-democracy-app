// Writing a post. Only the tab someone came from is picked, so nothing private goes public by accident.
import { useState } from 'react';
import { W, LEVELS } from './words';
import { nonce, Refused } from './api';
import { useMe, me, outbox, sendOne, whenSent, change, type Me } from './store';
import { back } from './nav';
import { Btn, Emo, Grow, Quiet, Scroll, Top, toast, useDo, useDraft } from './ui';
import { samePlaces, type Placed } from './posts';
import { justPosted } from './feed';
type Choice = { k: string; place: { kind: 'g' | 'w' | 't'; id?: string }; t: string; e?: string | null };
export const choices = (m: Me): Choice[] => [{ k: 'g', place: { kind: 'g' }, t: W.feed.g }, { k: 'w', place: { kind: 'w' }, t: W.feed.w }, ...m.tribes.map((t): Choice => ({ k: 't' + t.id, place: { kind: 't', id: t.id }, t: t.level === 1 ? t.name || W.feed.t : LEVELS[t.level].name, e: t.level === 1 ? t.emoji : LEVELS[t.level].e }))];
// the tab of Home someone is in right now
let from = 'g'; export const cameFrom = (k: string) => { from = k; }, whereFrom = () => from;
export function WritePost() {
  const m = useMe(), all = choices(m), [text, set, clear] = useDraft('post'), [to, pick] = useState<string[]>(() => (samePlaces() || [from]).filter((k) => all.some((x) => x.k === k))), [no, say] = useState(''), [busy, run] = useDo(), many = [...text].length;
  const go = () => { const t = text.trim(); if (!t) return say(W.no('empty')); if (!to.length) return say(W.no('pick_a_place')); say(''); void run(async () => {
    const w = { nonce: nonce(), name: 'post', body: { text: t, places: all.filter((x) => to.includes(x.k)).map((x) => x.place) }, for: '', at: Date.now() }; whenSent(w.nonce, (r) => justPosted(r.post)); outbox.add(w);
    try { const r = await sendOne(w); clear(); change<Me>('me', (x) => ({ ...x, wrote: true })); toast(r ? W.post.posted : W.post.queued); back(); } catch (e) { outbox.remove(w.nonce); throw e; }
  }, (e: Refused) => { say(W.no(e.code, e.info)); return true; }); };
  return <><Top title={W.post.title} right={<Btn busy={busy} disabled={!text.trim() || !to.length || many > 10000} onClick={go}>{W.post.button}</Btn>} />{m.posting ? <Scroll><div className="form"><Grow autoFocus rows={7} most={10000} value={text} set={(v) => { set(v); say(''); }} label={W.post.title} hint={m.wrote ? W.post.hint : W.post.first} className="tall" />{no && <p className="bad words" role="alert">{no}</p>}<Where all={all} is={to} set={pick} /><p className="dim">{W.post.places}</p></div></Scroll> : <Quiet text={W.no('posting_off')} btn={W.back} go={back} />}</>;
}
export function Where({ all, is, set, one, label = W.post.to }: { all: Choice[]; is: string[]; set: (v: string[]) => void; one?: boolean; label?: string }) { return <div><p className="lab">{label}</p><div className="picks wrap" role={one ? 'radiogroup' : 'group'} aria-label={label}>{all.map((x) => { const on = is.includes(x.k); return <button type="button" key={x.k} className="chip" {...(one ? { role: 'radio', 'aria-checked': on } : { 'aria-pressed': on })} onClick={() => set(one ? [x.k] : on ? is.filter((k) => k !== x.k) : [...is, x.k])}>{x.e && <Emo e={x.e} s={18} />}{x.t}</button>; })}</div></div>; }
export type { Placed }; export { me };
