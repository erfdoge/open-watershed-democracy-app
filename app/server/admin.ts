// The door of the owner's admin area. An email PIN is not enough: it also takes a fresh code from an authenticator app.
import type { Ask } from './join';
import { No, hmac, json, lock, unlock } from './tools';
import { codes, newKey, rightCode } from './codes';

const state = async (a: Ask) => { const s = a.session ? await a.db.one('select wd.admin_state($1), $2::text as fresh', [a.session, crypto.randomUUID()]) : null; if (!s?.admin) throw new No('not_yours', {}, 403); return s as { kind: string; secret: string | null; last: string; member: string; strong: boolean }; };
// checks one code. Every try is counted first, a code works once, and a backup code works once ever.
async function prove(a: Ask, s: Awaited<ReturnType<typeof state>>, code: unknown) {
  if (!await a.db.one('select wd.admin_try($1)', [a.session])) throw new No('codes_stopped', {}, 429); const c = String(code ?? '').trim().toLowerCase();
  if (/^[a-z0-9]{5}-?[a-z0-9]{5}$/.test(c)) { const paper = c.includes('-') ? c : c.slice(0, 5) + '-' + c.slice(5); if (!await a.db.one('select wd.admin_in($1, 0, $2)', [a.session, await hmac(a.env.HASH_KEY, 'paper:' + paper)])) throw new No('code_wrong'); return; }
  const step = await rightCode(await unlock(a.env.HASH_KEY, s.secret!), c, +s.last); if (step === null || !await a.db.one('select wd.admin_in($1, $2, null)', [a.session, step])) throw new No('code_wrong');
}
export const ADMIN: Record<string, (a: Ask) => Promise<Response>> = {
  async admin_look(a) { const s = await state(a); return json({ kind: s.kind, first: !s.secret, strong: s.strong }); },
  // someone who was given the review job sets up their authenticator the first time
  async admin_first(a) {
    const s = await state(a); if (s.secret) throw new No('gone'); const key = newKey(await hmac(a.env.HASH_KEY, 'first-key:' + s.member + a.session)); if (a.body.code === undefined) return json({ key });
    const step = await rightCode(key, String(a.body.code), 0); if (step === null) throw new No('code_wrong'); const paper = codes(); await a.db.one('select wd.admin_first($1, $2, $3, $4)', [a.session, await lock(a.env.HASH_KEY, key), await Promise.all(paper.map((c) => hmac(a.env.HASH_KEY, 'paper:' + c))), step]); return json({ paper });
  },
  async admin_in(a) { const s = await state(a); if (!s.secret) throw new No('gone'); await prove(a, s, a.body.code); return json({}); },
};
// kicking out and banning remove what people wrote, so they ask for a new code every time
export async function sure(a: Ask, code: unknown) { const s = await state(a); if (!s.strong || !s.secret) throw new No('admin_code', {}, 403); await prove(a, s, code); }
