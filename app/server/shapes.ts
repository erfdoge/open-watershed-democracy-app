// The exact shape of everything a phone may send. Anything else is refused before the database hears of it.
import { No, type Body } from './tools';
import EMOJI from './made/emoji.json';
const set = new Set(EMOJI as string[]), LEVELS = new Set(['🦫', '🐟', '🦩', '🐋', '🌍']);
type Check = (v: any) => boolean | string;
const str = (max: number, min = 0): Check => (v) => typeof v === 'string' && v.length <= max * 2 && [...v].length >= min && v.isWellFormed() && !v.includes('\u0000');
const id: Check = (v) => typeof v === 'string' && /^\d{1,16}$/.test(v), int = (a: number, b: number): Check => (v) => Number.isInteger(v) && v >= a && v <= b, num = (a: number, b: number): Check => (v) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
const yes: Check = (v) => typeof v === 'boolean', one = (...a: unknown[]): Check => (v) => a.includes(v), when: Check = (v) => typeof v === 'string' && v.length < 40 && /^\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:?\d\d)$/.test(v) && !isNaN(+new Date(v));
const nonce: Check = (v) => typeof v === 'string' && /^[\w-]{8,64}$/.test(v), any: Check = (v) => typeof v === 'string' && set.has(v), plain: Check = (v) => typeof v === 'string' && LEVELS.has(v) ? 'emoji_taken' : any(v);
const list = (c: Check, most: number): Check => (v) => Array.isArray(v) && v.length <= most && v.every((x) => c(x) === true);
const obj = (s: Shape): Check => (v) => { if (!v || typeof v !== 'object' || Array.isArray(v)) return false; try { fits(s, v); return true; } catch { return false; } };
type Shape = Record<string, Check>;                       // a name that ends in ? may be left out
const lat = num(-90, 90), lng = num(-180, 180), square: Shape = { z: int(0, 9), x: int(0, 511), y: int(0, 511) };
const place = obj({ kind: one('g', 'w', 't', 'f'), 'id?': id }), after = obj({ at: when, id, 'score?': int(-1e9, 1e9) }), before = obj({ at: when, id }), top = one('week', 'month', 'year', 'all');
const item: Shape = { title: str(60, 1), emoji: any, body: str(2000), price: one('amount', 'free', 'trade'), 'amount?': num(0.01, 9999999999), 'currency?': (v) => typeof v === 'string' && /^[A-Z]{3}$/.test(v), lat, lng };
const gather: Shape = { title: str(60, 1), goal: str(1000, 1), starts: when, minutes: int(15, 4320), zone: str(60, 1) };
export const SHAPES: Record<string, Shape> = {
  joining: {}, join_name: { name: str(20, 1), emoji: plain }, where: { lat, lng }, join_done: { watershed: int(1, 1e7) }, letter: {}, letter_seen: {},
  me: {}, quiet: { 'level?': int(1, 6) }, feed: { kind: one('g', 'w', 't', 'f'), 'id?': id, 'top?': top, 'after?': after }, feed_new: { kind: one('g', 'w', 't', 'f'), 'id?': id, since: when }, seen_place: { place: one('f') },
  post: { text: str(10000, 1), places: list(place, 8), nonce }, post_one: { id }, post_delete: { id }, vote: { id, v: int(-1, 1) },
  comments: { post: id, 'under?': id, 'deep?': int(1, 4), 'after?': after }, comment: { post: id, 'parent?': id, text: str(2000, 1), nonce }, comment_delete: { id }, comment_vote: { id, v: int(-1, 1) },
  profile: { 'id?': id, 'name?': str(20, 1) }, profile_posts: { id, 'after?': before }, follow: { id, on: yes }, following: {}, block: { id, on: yes }, blocked: {}, search: { text: str(80), 'only?': one('people', 'map', 'posts') },
  map: { ...square, 'tribes?': yes, 'gatherings?': yes, 'level?': int(1, 6) }, closest: { ...square, 'level?': int(1, 6), 'room?': yes }, tribe_card: { id }, tribe_start: { level: int(1, 6), name: str(30, 1), emoji: any, lat, lng, seat: one('m', 'f') }, tribe_apply: { id, 'leads?': one('m', 'f', 'n') }, tribe_cancel: { id }, tribe_yes: { id }, tribe_leave: { id }, leads_as: { leads: one('m', 'f', 'n') },
  tribe: { id }, tribe_edit: { id, 'name?': str(30, 1), 'emoji?': plain, 'open?': yes, 'lat?': lat, 'lng?': lng }, voting: { id }, ballot: { id, kind: one('m', 'f'), 'who?': id }, renew: { votes: yes, seats: yes }, concern: { tribe: id, who: id }, stay: { tribe: id, who: id, stay: yes }, may_remove: { tribe: id, who: id },
  invite: { tribe: id, who: id }, link_off: { id }, tribe_reviews: { id }, tribe_judge: { id, keep: yes }, tribe_post_remove: { id, tribe: id },
  gather: { ...gather, place, lat, lng, nonce }, going: { id, on: yes }, gathering_spot: { id }, gathering_out: { id, who: id }, gathering_edit: { id, ...gather, 'lat?': lat, 'lng?': lng }, gathering_cancel: { id }, gathering_decided: { id, text: str(2000, 1) }, next_gathering: { kind: one('g', 'w', 't', 'f'), 'id?': id },
  market: { ...square, 'q?': str(80), 'emoji?': any }, market_list: { ...square, 'q?': str(80), 'emoji?': any, 'by?': one('near', 'new'), 'skip?': int(0, 5000) }, item: { id }, item_new: { ...item, nonce }, item_edit: { id, ...item }, item_end: { id, how: one('sold', 'removed') }, my_items: {}, item_keep: { id }, currency: { lat, lng },
  chats: { tab: one('chats', 'market', 'asks'), 'find?': str(60), 'skip?': int(0, 5000) }, chat: { id, 'before?': before }, chat_new: { id, since: when }, chat_with: { 'who?': id, 'item?': id }, message: { 'chat?': id, 'to?': id, 'item?': id, text: str(2000, 1), nonce }, message_delete: { id }, chat_set: { id, do: one('mute', 'delete', 'accept', 'leave'), 'on?': yes },
  group_new: { name: str(30, 1), emoji: any, people: list(id, 149), nonce }, group_edit: { id, 'name?': str(30, 1), 'emoji?': any, 'add?': id, 'out?': id },
  flag: { kind: one('post', 'comment', 'person', 'item', 'tribe', 'message', 'group'), id, reason: one('spam', 'harassment', 'fake', 'illegal', 'under18', 'other') }, notices: { 'after?': before }, phone_off: { address: str(700, 10) },
  settings: {}, settings_save: { 'watershed?': int(1, 1e7), 'name?': str(20, 1), 'emoji?': plain, 'bio?': str(200), 'link?': str(300), 'news?': yes, 'quiet?': list(str(20), 12), 'leads?': one('m', 'f', 'n') }, device_out: { id }, my_data: {},
  admin: {}, admin_judge: { id, do: one('restore', 'remove', 'kick', 'ban', 'minor', 'lock', 'locked_done'), 'why?': str(500) }, admin_find: { text: str(80, 1) }, admin_person: { id, do: one('suspend', 'back', 'kick', 'ban', 'minor', 'rename'), 'why?': str(500), 'name?': str(20) },
  admin_name: { kind: one('shed', 'tribe'), id, name: str(80, 1) }, admin_set: { key: str(30, 1), value: (v) => v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isInteger(v)) || (typeof v === 'string' && v.length < 8000) }, admin_done: { kind: one('alert', 'alerts', 'report'), 'id?': id, 'note?': str(1000) }, admin_reviewer: { name: str(21, 1), on: yes, 'watershed?': int(1, 1e7) }, admin_all_out: {},
};
export function fits(shape: Shape, b: Body): Body {
  const out: Body = {}, seen = new Set<string>();
  for (const [k, c] of Object.entries(shape)) { const may = k.endsWith('?'), n = may ? k.slice(0, -1) : k; seen.add(n); if (b[n] === undefined || (may && b[n] === null)) { if (may) continue; throw new No('bad_request'); } const r = c(b[n]); if (r !== true) throw new No(typeof r === 'string' ? r : 'bad_request'); out[n] = b[n]; }
  for (const k in b) if (!seen.has(k)) throw new No('bad_request'); return out;
}
