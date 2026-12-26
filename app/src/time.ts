// Dates and times, always in the person's own time zone, in short plain words.
import { W } from './words';
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), days = (d: Date) => Math.round((day(new Date()) - day(d)) / 864e5);
const f = (o: Intl.DateTimeFormatOptions) => { const x = new Intl.DateTimeFormat('en-US', o); return (d: Date) => x.format(d); };
const weekday = f({ weekday: 'long' }), monthDay = f({ month: 'long', day: 'numeric' }), withYear = f({ month: 'long', day: 'numeric', year: 'numeric' });
const date = (d: Date) => d.getFullYear() === new Date().getFullYear() ? monthDay(d) : withYear(d);
export const myZone = zone;
export function ago(at: string) { const d = new Date(at), m = Math.floor((Date.now() - +d) / 6e4), n = days(d); return m < 1 ? W.time.now : m < 60 ? W.time.minutes(m) : m < 1440 && n < 2 ? W.time.hours(Math.floor(m / 60)) : n <= 1 ? W.time.yesterday : n < 7 ? W.time.days(n) : date(d); }
export function short(at: string) { const d = new Date(at), m = Math.floor((Date.now() - +d) / 6e4), n = days(d); return m < 1 ? W.time.nowShort : m < 60 ? W.time.min(m) : n === 0 || m < 360 ? W.time.hour(Math.floor(m / 60)) : n === 1 ? W.time.yesterday : n < 7 ? weekday(d) : date(d); }
export function dayWord(at: string | number) { const d = new Date(typeof at === 'number' ? at * 1000 : at), n = days(d); return n <= 0 ? W.time.today : n === 1 ? W.time.yesterdayLow : n < 7 ? weekday(d) : date(d); }
export function dayTitle(at: string) { const d = new Date(at), n = days(d); return n <= 0 ? W.time.Today : n === 1 ? W.time.yesterday : n < 7 ? weekday(d) : date(d); }
export const clock = (at: string | Date, z = zone) => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: z }).format(new Date(at)).replace(':00', '').replace('\u202f', ' ');
export const fullDay = (at: string | Date, z = zone) => { const d = new Date(at), y = d.getFullYear() !== new Date().getFullYear(); return new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(y ? { year: 'numeric' } : {}), timeZone: z }).format(d); };
export const plainDate = (at: string) => date(new Date(at));
/** "Saturday, January 9 at 10 AM", plus the time where it happens when that is somewhere else. */
export function when(starts: string, z: string) { const mine = `${fullDay(starts)} ${W.time.at} ${clock(starts)}`; try { const there = `${fullDay(starts, z)} ${W.time.at} ${clock(starts, z)}`; return there === mine ? mine : W.time.there(mine, fullDay(starts, z) === fullDay(starts) ? clock(starts, z) : there); } catch { return mine; } }
export const until = (starts: string, ends: string) => { const m = Math.round((+new Date(ends) - +new Date(starts)) / 6e4); return m % 60 === 0 ? W.time.hours_(m / 60) : m < 60 ? W.time.minutes_(m) : W.time.mixed(Math.floor(m / 60), m % 60); };
export const hoursLeft = (ends: string) => Math.max(0, Math.ceil((+new Date(ends) - Date.now()) / 36e5));
