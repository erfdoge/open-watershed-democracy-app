#!/usr/bin/env node
// Runs every test of Open Watershed against a fresh copy of everything on this computer: npm run proof
// node scripts/proof.mjs feeds market      runs only the tests whose names start like that
// node scripts/proof.mjs --keep feeds      uses what is already running
// Every file starts with an empty copy, so no test can lean on another one or trip over what it left. --as-is leaves the copy as it is.
import { rmSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import pg from 'pg';
import { ROOT, world } from '../../scripts/lib.mjs';
import { startWorld, startPostgres, psql } from '../../scripts/start.mjs';
import { empty } from './reload.mjs';

const args = process.argv.slice(2), only = args.filter((a) => !a.startsWith('--')), tests = join(ROOT, 'app/tests'), w = world('proof');
const files = readdirSync(tests).filter((f) => f.endsWith('.test.mjs') && (only.length ? only.some((o) => f.startsWith(o)) : !f.startsWith('load'))).sort();
let up = null;
export async function fresh() {
  for (const d of ['website-state', 'mail', 'standins-state.json']) rmSync(join(w.dir, d), { recursive: true, force: true });
  startPostgres(w); psql(w, 'postgres', 'drop database if exists watershed with (force)'); psql(w, 'postgres', 'create database watershed');
  const got = await startWorld('proof', { quiet: true }), db = new pg.Client({ connectionString: w.database }); await db.connect();
  // a clock that tests can turn, only ever in this copy
  await db.query(`create table wd.test_clock (shift interval not null); insert into wd.test_clock values ('0'); grant select on wd.test_clock to wd_server; create or replace function wd.now() returns timestamptz language sql stable as 'select clock_timestamp() + shift from wd.test_clock'`); await db.end(); return got;
}
if (!args.includes('--keep')) up = await fresh();
let bad = 0; const results = [];
try {
  for (const f of files) {
    if (!args.includes('--as-is')) await empty(w);
    console.log('\n' + f); const t0 = Date.now(), r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', '--test-force-exit', '--test-reporter=spec', join(tests, f)], { cwd: join(ROOT, 'app'), stdio: 'inherit', env: { ...process.env, WORLD: 'proof' } });
    results.push({ file: 'app/tests/' + f, passed: r.status === 0, seconds: Math.round((Date.now() - t0) / 1000) }); if (r.status !== 0) bad++;
  }
} finally { if (up && !args.includes('--leave')) await up.stop(); }
if (!only.length) { mkdirSync(join(ROOT, 'reports'), { recursive: true }); writeFileSync(join(ROOT, 'reports/app-tests.json'), JSON.stringify({ passed: !bad, results }, null, 1) + '\n'); }
console.log(bad ? `\n${bad} test files failed.` : '\nEvery app test passed.'); if (!args.includes('--leave')) process.exit(bad ? 1 : 0);
