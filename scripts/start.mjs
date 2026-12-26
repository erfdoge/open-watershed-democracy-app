#!/usr/bin/env node
// One command that runs everything on this computer: npm start
// The database, the stand ins, the website and the app. No accounts and no internet services.
import { existsSync, mkdirSync, writeFileSync, readFileSync, chmodSync, createWriteStream, chownSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, WIN, world, secrets, run, start, sleep, waitFor, request } from './lib.mjs';
import { getTools, pgBin } from './tools.mjs';

const HERE = ['website', 'app'].filter((p) => existsSync(join(ROOT, p, 'package.json')));      // the open source copy holds only the app
const isRoot = () => !WIN && process.getuid && process.getuid() === 0;
// Postgres refuses to run as the administrator, so on such a computer it runs as an ordinary user.
function asPg(cmd, args, opt = {}) {
  if (!isRoot()) return run(cmd, args, opt);
  return run('setpriv', ['--reuid=65534', '--regid=65534', '--clear-groups', cmd, ...args], { ...opt, env: { ...process.env, HOME: '/tmp', ...(opt.env || {}) } });
}
export const psql = (w, db, sql, opt = {}) => run(pgBin('psql'), ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', String(w.ports.postgres), '-U', opt.user || 'wd_owner', '-d', db, '-At', '-f', '-'], { input: sql, ...opt }).stdout.trim();

export function startPostgres(w) {
  const data = join(w.dir, 'pg');
  if (!existsSync(join(data, 'PG_VERSION'))) {
    mkdirSync(data, { recursive: true });
    if (isRoot()) chownSync(data, 65534, 65534);
    chmodSync(data, 0o700);
    // letters of every language count as letters, the way they do on Supabase
    const all = WIN ? [] : String(run('locale', ['-a'], { allowFail: true }).stdout || '').split('\n'), words = all.find((l) => /^c\.utf-?8$/i.test(l)) || all.find((l) => /^en_US\.utf-?8$/i.test(l));
    asPg(pgBin('initdb'), ['-D', data, '-U', 'wd_owner', '--auth=trust', '-E', 'UTF8', words ? '--locale=' + words : '--no-locale']);
    const conf = `\nlisten_addresses = '127.0.0.1'\nport = ${w.ports.postgres}\nmax_connections = 700\nshared_buffers = 512MB\nwork_mem = 16MB\nmaintenance_work_mem = 256MB\nfsync = off\nsynchronous_commit = off\nfull_page_writes = off\nunix_socket_directories = ''\ntimezone = 'UTC'\nlog_min_messages = fatal\nlog_min_error_statement = panic\n`;
    writeFileSync(join(data, 'postgresql.auto.conf'), conf); if (isRoot()) chownSync(join(data, 'postgresql.auto.conf'), 65534, 65534);
  }
  const up = asPg(pgBin('pg_ctl'), ['-D', data, 'status'], { allowFail: true }).status === 0;
  if (!up) asPg(pgBin('pg_ctl'), ['-D', data, '-w', '-t', '60', '-l', join(data, 'server.log'), 'start'], { stdio: 'ignore' });
  if (psql(w, 'postgres', "select 1 from pg_database where datname='watershed'") !== '1') psql(w, 'postgres', 'create database watershed');
}
function stopPostgres(w) {
  const data = join(w.dir, 'pg');
  if (existsSync(join(data, 'postmaster.pid'))) asPg(pgBin('pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop'], { allowFail: true, stdio: 'ignore' });
}

function writeVars(w, s, over = {}) {
  const line = (o) => Object.entries(o).map(([k, v]) => `${k}=${JSON.stringify(String(v)).replace(/\\"/g, '"').replace(/^"(.*)"$/s, (m, x) => x.includes('"') ? `'${x}'` : `"${x}"`)}`).join('\n') + '\n';
  const site = {
    STAGE: 'local', LOCAL_WORLD: w.name, DAILY_FLOW_SALES: 'open', SITE_ORIGIN: w.website, APP_ORIGIN: w.app, STANDINS: w.standins,
    STRIPE_SECRET_KEY: s.STRIPE_WEBSITE_KEY, STRIPE_PUBLISHABLE_KEY: s.STRIPE_PUBLIC_KEY, STRIPE_PRODUCT: s.STRIPE_PRODUCT, STRIPE_WEBHOOK_SECRET: s.STRIPE_WEBSITE_WEBHOOK, BREVO_API_KEY: s.BREVO_WEBSITE_KEY,
    TURNSTILE_SECRET: '1x0000000000000000000000000000000AA', TURNSTILE_SITE_KEY: '1x00000000000000000000AA', BUNNY_TOKEN_KEY: s.BUNNY_TOKEN_KEY, HASH_KEY: s.WEBSITE_HASH_KEY, ...over.website,
  };
  const app = {
    STAGE: 'local', LOCAL_WORLD: w.name, SITE_ORIGIN: w.website, APP_ORIGIN: w.app, STANDINS: w.standins,
    STRIPE_SECRET_KEY: s.STRIPE_APP_KEY, STRIPE_PUBLISHABLE_KEY: s.STRIPE_PUBLIC_KEY, STRIPE_WEBHOOK_SECRET: s.STRIPE_APP_WEBHOOK, BREVO_API_KEY: s.BREVO_APP_KEY,
    TURNSTILE_SECRET: '1x0000000000000000000000000000000AA', TURNSTILE_SITE_KEY: '1x00000000000000000000AA', HASH_KEY: s.APP_HASH_KEY,
    VAPID_PRIVATE_JWK: s.VAPID_PRIVATE_JWK, ...over.app,
  };
  writeFileSync(join(w.dir, 'website.vars'), line(site), { mode: 0o600 });
  writeFileSync(join(w.dir, 'app.vars'), line(app), { mode: 0o600 });
}

// The very first time: the packages both projects need, and the map. Later starts skip this.
export async function firstTime(parts, say, map = true) {
  for (const p of ['website', 'app']) if (parts.includes(p) && !existsSync(join(ROOT, p, 'node_modules/wrangler/bin/wrangler.js'))) { say(`Getting the packages for the ${p}. This happens once ...`); run(WIN ? 'npm.cmd' : 'npm', ['ci', '--no-audit', '--no-fund'], { cwd: join(ROOT, p), shell: WIN }); }
  if (map && parts.includes('app') && !['real', 'standin'].some((k) => existsSync(join(ROOT, '.local/maps/out-' + k, 'watersheds.pmtiles')))) { say('Making the map. This happens once and takes a while ...'); run(process.execPath, [join(ROOT, 'app/maps/build.mjs')], { env: { ...process.env, NODE_USE_ENV_PROXY: '1' } }); }
}

export async function startWorld(name = 'main', { parts = ['postgres', 'standins', ...HERE], over = {}, quiet = false } = {}) {
  const w = world(name), s = secrets(w), kids = [];
  mkdirSync(w.dir, { recursive: true });
  writeVars(w, s, over);
  const say = (...a) => { if (!quiet) console.log(...a); };
  const log = (n) => createWriteStream(join(w.dir, n + '.log'), { flags: 'a' });
  const keep = (n, p) => { const l = log(n); p.stdout.pipe(l); p.stderr.pipe(l); kids.push(p); return p; };
  if (parts.includes('postgres')) { say('Starting the database ...'); await getTools(say); }
  await firstTime(parts, say);
  if (parts.includes('postgres')) startPostgres(w);
  if (parts.includes('standins')) {
    say('Starting the stand ins ...');
    keep('standins', start(process.execPath, [join(ROOT, 'standins/server.mjs')], { env: { ...process.env, NODE_USE_ENV_PROXY: '1', STANDINS: JSON.stringify({ port: w.ports.standins, dir: w.dir, secrets: s, website: w.website, app: w.app }) } }));
    await waitFor(w.standins + '/mail', 20);
  }
  // each world has its own finished files and its own copy of the settings, so both can run side by side
  const out = 'dist-' + name, addresses = { SITE_ORIGIN: w.website, APP_ORIGIN: w.app, STANDINS_ORIGIN: w.standins, BUILD_OUT: out };
  const config = (project) => {
    const c = JSON.parse(readFileSync(join(ROOT, project, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
    delete c.env; c.assets.directory = out + (project === 'website' ? '/files' : '/client'); if (c.main && c.main.startsWith('dist/')) c.main = c.main.replace('dist', out);
    const file = join(ROOT, project, `.wrangler-${name}.json`); writeFileSync(file, JSON.stringify(c, null, 1)); return file;
  };
  const wrangler = (project, port, extra = []) => keep(project, start(process.execPath, [join(ROOT, project, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '-c', config(project), '--local', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', String(port + 1000),
    '--persist-to', join(w.dir, project + '-state'), '--env-file', join(w.dir, project + '.vars'), '--test-scheduled', '--show-interactive-dev-session=false', '--log-level', 'warn', ...extra],
  { cwd: join(ROOT, project), detached: !WIN, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false', CI: '1', CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: `postgres://wd_server:${s.DATABASE_PASSWORD}@127.0.0.1:${w.ports.postgres}/watershed` } }));
  if (parts.includes('website')) {
    say('Building the website ...');
    run(process.execPath, ['scripts/build.mjs', '--stage', 'local', '--quiet'], { cwd: join(ROOT, 'website'), env: { ...process.env, ...addresses } });
    const { migrate } = await import(pathToFileURL(join(ROOT, 'website/scripts/migrate.mjs')));
    migrate(w);
    wrangler('website', w.ports.website);
  }
  if (parts.includes('app')) {
    say('Building the app ...');
    const { migrate, mapFolder } = await import(pathToFileURL(join(ROOT, 'app/scripts/migrate.mjs')));
    await migrate(w, s);
    // the finished map goes into the pretend R2 of this computer, once for each new map
    const map = mapFolder() && join(mapFolder(), 'watersheds.pmtiles'), mark = join(w.dir, 'app-map.txt');
    if (map) { const now = 'pieces ' + map + statSync(map).mtimeMs; if (!existsSync(mark) || readFileSync(mark, 'utf8') !== now || !existsSync(join(w.dir, 'app-state/v3/r2'))) {
      const { sendMap } = await import(pathToFileURL(join(ROOT, 'app/scripts/send-map.mjs'))); sendMap(map, (key, file) => run(process.execPath, [join(ROOT, 'app/node_modules/wrangler/bin/wrangler.js'), 'r2', 'object', 'put', 'watershed-maps/' + key, '--file', file, '--local', '--persist-to', join(w.dir, 'app-state'), '-c', join(ROOT, 'app/wrangler.jsonc')], { cwd: join(ROOT, 'app'), env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } })); writeFileSync(mark, now); } }
    run(process.execPath, ['scripts/build.mjs', '--stage', 'local', '--quiet'], { cwd: join(ROOT, 'app'), env: { ...process.env, ...addresses } });
    wrangler('app', w.ports.app);
  }
  if (parts.includes('website')) await waitFor(w.website + '/', 90);
  if (parts.includes('app')) await waitFor(w.app + '/', 90);
  const stop = async () => {
    for (const k of kids) { try { if (k.spawnargs.some((a) => /wrangler/.test(a)) && !WIN) process.kill(-k.pid, 'SIGTERM'); else k.kill('SIGTERM'); } catch {} }
    await sleep(400);
    if (parts.includes('postgres')) stopPostgres(w);
  };
  return { w, s, stop, kids };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const got = await startWorld('main');
  console.log(`
Everything is running on this computer.

${HERE.includes('website') ? `  The website        ${got.w.website}
  Your Daily Flow    ${got.w.website}/app/
` : ''}  The app            ${got.w.app}
  Pretend mailbox    ${got.w.standins}/mail    (your codes and PINs land here)

  Pretend card: 4242 4242 4242 4242, any date and code.
  Press Control and C to stop.
`);
  const bye = async () => { await got.stop(); process.exit(0); };
  process.on('SIGINT', bye); process.on('SIGTERM', bye);
  writeFileSync(join(got.w.dir, 'start.pid'), String(process.pid));
  // the minute clock that Cloudflare runs in the real version: emails, notices, renewals and cleaning up
  const tick = (at, cron) => request(`${at}/__scheduled?cron=${encodeURIComponent(cron)}`, {}).catch(() => {}); let minutes = 0;
  setInterval(() => { tick(got.w.app, '* * * * *'); minutes++; if (minutes % 1440 === 1) tick(got.w.app, '23 9 * * *'); if (!HERE.includes('website')) return; if (minutes % 5 === 0) tick(got.w.website, '*/5 * * * *'); if (minutes % 1440 === 1) tick(got.w.website, '17 9 * * *'); }, 60000);
}
