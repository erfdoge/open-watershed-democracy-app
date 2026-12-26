// Work that happens by itself: every minute the tribes, gatherings and seasons move on, and everything that waits is tried again.
import type { Env, Settings } from './settings';
import { Db } from './db';
import { brevo, letters, sendOnce } from './mail';
import { settle, stripe } from './join';
import { buzz } from './push';

type Job = { id: string; kind: string; data: any; tries: number };
async function doJob(env: Env, S: Settings, db: Db, j: Job): Promise<boolean> {
  const d = j.data; switch (j.kind) {
    case 'mail_thanks': { const pi = await stripe(env, S, 'GET', `/v1/payment_intents/${d.payment}?expand[]=latest_charge`), to = pi.latest_charge?.billing_details?.email || pi.receipt_email; if (to) await sendOnce(env, S, to, letters.thanks(S)); return true; }
    case 'mail_owner': await sendOnce(env, S, S.contact, letters.owner(S, d.subject, d.body)); return true;
    case 'mail_out': await sendOnce(env, S, d.email, letters.out(S, d.how, d.why)); return true;
    case 'list_add': await brevo(env, S, 'POST', '/v3/contacts', { email: d.email, updateEnabled: true, listIds: [S.lists.members] }); return true;
    case 'list_news': if (d.on) await brevo(env, S, 'POST', '/v3/contacts', { email: d.email, updateEnabled: true, listIds: [S.lists.news] }); else await brevo(env, S, 'PUT', '/v3/contacts/' + encodeURIComponent(d.email), { unlinkListIds: [S.lists.news] }); return true;
    case 'list_out': await brevo(env, S, 'PUT', '/v3/contacts/' + encodeURIComponent(d.email), { unlinkListIds: [S.lists.members, S.lists.news] }); return true;         // the website may know this person too, so only our lists let go
    case 'cancel_unpaid': await cancel(env, S, db, 'all'); return true;
    default: return true;
  }
}
async function cancel(env: Env, S: Settings, db: Db, what: string) { for (const id of await db.one('select wd.pay_open($1), $2::text as fresh', [what, crypto.randomUUID()]) as string[]) { try { await stripe(env, S, 'POST', `/v1/payment_intents/${id}/cancel`, {}); } catch {} try { await settle(env, S, db, id); } catch {} } }
// everything that waits right now: jobs, then phones to buzz
export async function work(env: Env, S: Settings) {
  const db = new Db(env); try {
    for (let round = 0; round < 10; round++) { const jobs: Job[] = await db.one('select wd.take_jobs()'); if (!jobs.length) break; await Promise.all(jobs.map(async (j) => { try { if (await doJob(env, S, db, j)) await db.one('select wd.job_done($1)', [j.id]); } catch (e: any) { console.error('job', j.kind, String(e?.status || e?.name || '')); if (j.kind.startsWith('mail')) try { await db.one('select wd.mail_trouble()'); } catch {} } })); if (jobs.length < 20) break; }
    for (let round = 0; round < 4 && await buzz(env, S, db); round++);        // what is left goes a minute later
  } finally { await db.end(); }
}
export async function tick(env: Env, S: Settings, cron: string) {
  const db = new Db(env); try {
    if (cron === '23 9 * * *') { await db.one('select wd.clean_up()'); return; }
    try { await db.one('select wd.tick()'); } catch {}
    try { await cancel(env, S, db, 'old'); for (const id of await db.one('select wd.pay_open($1), $2::text as fresh', ['lost', crypto.randomUUID()]) as string[]) try { await settle(env, S, db, id); } catch {} } catch {}
  } finally { await db.end(); }
  await work(env, S);
}
