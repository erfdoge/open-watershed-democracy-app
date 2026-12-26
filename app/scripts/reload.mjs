// While building: brings the running proof world's database up to date. With "empty" it also takes every person and thing out.
import pg from 'pg';
import { pathToFileURL } from 'node:url';
import { world, secrets } from '../../scripts/lib.mjs';
import { migrate } from './migrate.mjs';
/** Takes every person and thing out of a test copy and turns its clock and switches back, so each test file starts from nothing. */
export async function empty(w) {
  const db = new pg.Client({ connectionString: w.database }); await db.connect(); const keep = ['config', 'watershed', 'watershed_part', 'country', 'season', 'door', 'test_clock'];
  if (!(await db.query("select to_regclass('wd.test_clock') as t")).rows[0].t) { await db.end(); throw new Error('This is not a test copy.'); }
  const t = (await db.query("select tablename from pg_tables where schemaname = 'wd'")).rows.map((r) => r.tablename).filter((x) => !keep.includes(x)); await db.query('set session_replication_role = replica'); await db.query(`truncate ${t.map((x) => 'wd.' + x).join(', ')} cascade`);
  await db.query("update wd.config set value = 'false' where key = 'joining'; update wd.config set value = 'true' where key in ('founder_welcome', 'posting', 'market'); update wd.config set value = '3' where key = 'posts_a_day'; update wd.test_clock set shift = '0'; update wd.season set done_at = null where ends_at > clock_timestamp()"); await db.end();
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) { const w = world(process.env.WORLD || 'proof'); await migrate(w, secrets(w), { say: console.log }); if (process.argv.includes('empty')) await empty(w); }
