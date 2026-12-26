// Making a gathering, changing it, and seeing who is in.
import { useEffect, useRef, useState } from 'react';
import { W } from './words';
import { ask, nonce, unsure, type Refused } from './api';
import { drop, note, useMe } from './store';
import { back, go, swap } from './nav';
import { Nm, Btn, Face, Field, Grow, Off, Quiet, Scroll, Shape, Top, Trouble, sure, toast, useDo, useWrong } from './ui';
import { again, known, tweak, type Post } from './posts';
import { justPosted } from './feed';
import { Where, choices, whereFrom } from './write';
import { Spot } from './tribe';
import { forgetSquares } from './mapview';
import { myZone } from './time';
import type { Place } from './chart';
const two = (n: number) => String(n).padStart(2, '0');
/** What a clock on the wall says somewhere on Earth, and back again. */
const wall = (at: Date, zone: string) => { const p: Record<string, string> = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(at)) p[x.type] = x.value; return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }; };
const moment = (day: string, time: string, zone: string) => { const want = Date.parse(`${day}T${time}:00Z`); let t = want; for (let i = 0; i < 2; i++) { const w = wall(new Date(t), zone); t += want - Date.parse(`${w.day}T${w.time}:00Z`); } return new Date(t); };
const saturday = () => { const d = new Date(); d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7)); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
export function GatherForm({ id }: { id?: string }) {
  const [p, set] = useState<Post | undefined>(id ? known(id) : undefined), [spot, at] = useState<[number, number] | null>(null), [no, fail] = useState<Refused | null>(null), look = () => { fail(null); void again(id!).then((r: any) => r?.post && set(r.post)); ask('gathering_spot', { id: id! }).then((r) => at(r.spot || p?.gathering?.at || null), fail); };
  useEffect(() => { if (id) look(); }, []); if (!id) return <Form />; if (no) return <><Top title={W.gather.edit} /><Trouble e={no} again={look} /></>; return p?.gathering && spot ? <Form p={p} spot={spot} /> : <><Top title={W.gather.edit} /><Scroll><Shape n={2} /></Scroll></>;
}
type Draft = { title: string; goal: string; day: string; time: string; long: string };
function Form({ p, spot }: { p?: Post; spot?: [number, number] }) {
  const m = useMe(), g = p?.gathering, all = choices(m), first = useRef<Draft>(null as any); if (!first.current) { const w = g && wall(new Date(g.starts), g.zone); let old: any = {}; if (!g) try { old = JSON.parse(note.get('d:gather') || '{}'); } catch { /* start fresh */ } first.current = g ? { title: g.title, goal: g.goal, day: w!.day, time: w!.time, long: String(Math.round((+new Date(g.ends) - +new Date(g.starts)) / 6e4)) } : { title: '', goal: '', time: '10:00', long: '120', ...old, day: old.day > new Date().toISOString().slice(0, 10) ? old.day : saturday() }; }
  const [d, put] = useState(first.current), [at, pin] = useState<[number, number] | null>(null), [zone, setZone] = useState(g?.zone || myZone), [who, pick] = useState<string[]>(() => { const f = whereFrom(); return [all.some((x) => x.k === f) ? f : all.length > 2 ? all[2].k : 'w']; }), [, say, form, wrong] = useWrong(), [busy, run] = useDo(), n = useRef(nonce()), start = useRef<Place>(spot ? { at: spot, zoom: 13 } : { box: m.shed.box });
  const set = (x: Partial<Draft>) => { const v = { ...d, ...x }; put(v); say('all'); if (!g) note.set('d:gather', JSON.stringify(v)); }, longs = Object.entries(W.gather.longs); if (!W.gather.longs[+d.long]) longs.push([d.long, W.time.minutes_(+d.long)]);
  // the clock on this form is the one where people will meet
  useEffect(() => { if (!at) return; let on = true; void import('tz-lookup').then((x: any) => { if (on) try { setZone((x.default || x)(at[1], at[0])); } catch { setZone(myZone); } }, () => {}); return () => { on = false; }; }, [at?.[0], at?.[1]]);
  const far = at && (!spot || Math.hypot(at[0] - spot[0], at[1] - spot[1]) > 0.0002), done = () => { if (!d.title.trim()) return say('title', W.no('gather_name')); if (!d.goal.trim()) return say('goal', W.no('gather_goal')); if (!d.day || !d.time) return say('time', W.no('bad_time')); if (!g && !at) return say('spot', W.gather.move); const starts = moment(d.day, d.time, zone); if (isNaN(+starts) || (+starts < Date.now() && +starts !== +new Date(g?.starts || 0)) || +starts > Date.now() + 365 * 864e5) return say('time', W.no('bad_time')); say('all');
    const b = { title: d.title.trim(), goal: d.goal.trim(), starts: starts.toISOString(), minutes: +d.long, zone };
    void run(async () => { if (g) { await ask('gathering_edit', { id: p!.id, ...b, ...(far ? { lng: at![0], lat: at![1] } : {}) }); void again(p!.id); drop('next:'); forgetSquares(); toast(W.saved); back(); } else { const r = await ask('gather', { ...b, lng: at![0], lat: at![1], place: all.find((x) => x.k === who[0])!.place, nonce: n.current }); note.set('d:gather', ''); drop('next:'); forgetSquares(); justPosted(r.post); toast(W.gather.made); swap('/post/' + r.post.id); } }, (e) => { say(e.code === 'bad_time' ? 'time' : ['in_the_sea', 'bad_spot'].includes(e.code) ? 'spot' : 'all', W.no(e.code, e.info)); return true; }); };
  if (!m.posting && !g) return <><Top title={W.gather.title} /><Quiet text={W.no('posting_off')} btn={W.back} go={back} /></>;
  return <><Top title={g ? W.gather.edit : W.gather.title} /><Off /><Scroll><div className="form" ref={form}><div data-at="title"><Field label={W.gather.name} value={d.title} set={(v) => set({ title: v })} most={60} autoComplete="off" />{wrong('title')}</div><div data-at="goal"><p className="lab" id="goal">{W.gather.goal}</p><Grow value={d.goal} set={(v) => set({ goal: v })} most={1000} label={W.gather.goal} rows={3} />{wrong('goal')}</div>
    <div data-at="time"><div className="two when"><Field label={W.gather.day} type="date" value={d.day} min={wall(new Date(), zone).day} set={(v) => set({ day: v })} /><Field label={W.gather.time} type="time" value={d.time} set={(v) => set({ time: v })} note={zone !== myZone ? W.gather.zone : undefined} /></div>{wrong('time')}</div>
    <div className="field"><label htmlFor="long">{W.gather.long}</label><select id="long" value={d.long} onChange={(e) => set({ long: e.target.value })}>{longs.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
    <div data-at="spot"><p className="lab">{W.gather.spot}</p>{wrong('spot')}<Spot start={start.current} at={spot || null} set={(a) => { pin(a); say('all'); }} notes={[W.gather.spotText, W.gather.spotNote]} /></div>{!g && <Where all={all} is={who} set={pick} one label={W.gather.who} />}</div></Scroll><div className="foot">{wrong('all')}<Btn big busy={busy} onClick={done}>{g ? W.gather.save : W.gather.button}</Btn></div></>;
}
export function GatherPeople({ id }: { id: string }) {
  const [l, set] = useState<any[] | null>(null), [no, fail] = useState<Refused | null>(null), [apart, guest] = useState(false), look = () => ask('gathering_spot', { id }).then((r) => { r.people ? set(r.people) : guest(true); fail(null); }, (e) => { if (!l || !unsure(e)) fail(e); }); useEffect(() => { void look(); }, []);
  const out = (p: any) => sure(W.gather.outAsk(p.name), W.gather.outText, W.gather.out, () => { set((x) => x!.filter((y) => y.id !== p.id)); ask('gathering_out', { id, who: p.id }).then(() => tweak(id, (x) => ({ ...x, gathering: x.gathering && { ...x.gathering, going: Math.max(0, x.gathering.going - 1) } })), (e: Refused) => { toast(W.no(e.code, e.info)); void look(); }); });
  return <><Top title={W.gather.who_} sub={known(id)?.gathering?.title} /><Off /><Scroll>{no ? <Trouble e={no} again={look} /> : apart ? <Quiet e="🌟" text={W.gather.hostOnly} btn={W.back} go={back} /> : !l ? <Shape kind="row" /> : !l.length ? <Quiet e="🌟" text={W.gather.nobody} btn={W.back} go={back} /> : <div className="list" style={{ padding: '0 8px' }}>{l.map((p) => <div className="row" key={p.id}><button type="button" className="row grow" onClick={() => go('/u/' + p.name)}><Face e={p.emoji} s={46} /><span className="grow"><Nm>{p.name}</Nm></span></button><Btn kind="bare" className="dim" onClick={() => out(p)}>{W.gather.out}</Btn></div>)}</div>}</Scroll></>;
}
