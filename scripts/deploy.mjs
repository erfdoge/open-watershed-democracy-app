#!/usr/bin/env node
// Puts your own copy online, in your own accounts. The README says what you need first.
//   node scripts/deploy.mjs secrets              makes the two secrets nobody has to think up, and lists the others
//   node scripts/deploy.mjs testing --dry-run    builds and checks everything and sends nothing
//   node scripts/deploy.mjs database             brings your database up to date. Do it before every new version goes online
//   node scripts/deploy.mjs testing              puts the app online. The other stage is called real
import { randomBytes, generateKeyPairSync } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './lib.mjs'; import { mapId, sendMap } from '../app/scripts/send-map.mjs'; import { mapFolder, migrate } from '../app/scripts/migrate.mjs';
const stage = process.argv[2], dry = process.argv.includes('--dry-run'), stop = (t) => { console.error(t); process.exit(1); };
if (stage === 'secrets') {
  console.log(`Save each one with:  cd app && npx wrangler secret put NAME --env testing

HASH_KEY            ${randomBytes(32).toString('hex')}
VAPID_PRIVATE_JWK   ${JSON.stringify(generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' }))}

From your own accounts: BREVO_API_KEY, BREVO_LISTS (the numbers of your two lists, like 3,4), TURNSTILE_SITE_KEY, TURNSTILE_SECRET.
Only if you take money: STRIPE_PUBLISHABLE_KEY, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET.
Also SITE_ORIGIN and APP_ORIGIN, the two addresses from places.json for this stage.
Each stage needs its own secrets. Never save them in a file.`); process.exit(0);
}
const maps = mapFolder(), real = maps?.endsWith('real'), NO_MAP = 'The real map is missing. Run: node app/maps/build.mjs --real';
if (stage === 'database') {
  const { DATABASE: database, DATABASE_PASSWORD } = process.env; if (!database || !DATABASE_PASSWORD) stop("Set DATABASE (the owner's address of your database) and DATABASE_PASSWORD (a long plain password for wd_server) for this one command."); if (!real) stop(NO_MAP);
  await migrate({ database }, { DATABASE_PASSWORD }, { say: console.log }); console.log('The database is ready.'); process.exit(0);
}
if (!['testing', 'real'].includes(stage)) stop('Say what to do: secrets, database, testing or real');
const W = join(ROOT, 'app/node_modules/wrangler/bin/wrangler.js'), env = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
if (!existsSync(W)) stop('First run: npm --prefix app ci');
const run = (args, o = {}) => { const r = spawnSync(process.execPath, args, { cwd: join(ROOT, 'app'), stdio: 'inherit', env, ...o }); if (r.status !== 0) stop('\nThis step did not work. Nothing after it was done.'); };
run(['scripts/build.mjs', '--stage', stage]);
// nothing of the pretend services, and no page that you still have to write, may go online
const D = join(ROOT, 'app/dist/client'), look = (d) => readdirSync(d, { withFileTypes: true }).flatMap((f) => f.isDirectory() ? look(join(d, f.name)) : [join(d, f.name)]), files = look(D).filter((f) => /\.(js|html|css|json|webmanifest)$/.test(f));
for (const f of files) if (/STANDIN\.|\/_test\/|127\.0\.0\.1|\.localhost/.test(readFileSync(f, 'utf8'))) stop('A stand in is still in ' + f);
const todo = [...['terms', 'privacy'].filter((p) => readFileSync(join(D, p + '.html'), 'utf8').includes('WRITE YOUR OWN')).map((p) => `write your own app/pages/${p}.html`), ...(JSON.stringify(JSON.parse(readFileSync(join(ROOT, 'places.json'), 'utf8'))[stage]).includes('example.org') ? ['put your own addresses into places.json and app/wrangler.jsonc'] : []),
  ...(readFileSync(join(ROOT, 'app/wrangler.jsonc'), 'utf8').split(`"${stage}": {`)[1].split('"real": {')[0].includes('YOUR-HYPERDRIVE') ? ['put the number of your Hyperdrive into app/wrangler.jsonc'] : [])];
if (todo.length) { console.log('\nStill to do before it can go online:\n  ' + todo.join('\n  ')); if (!dry) process.exit(1); }
if (!real) { console.log('\n' + NO_MAP); if (!dry) process.exit(1); }
if (!dry) {
  const map = join(maps, 'watersheds.pmtiles'), now = spawnSync(process.execPath, [W, 'r2', 'object', 'get', 'watershed-maps/maps/now.json', '--pipe', '--remote', '--env', stage], { cwd: join(ROOT, 'app'), encoding: 'utf8', env }).stdout || '';
  if (!now.includes(mapId(map))) sendMap(map, (key, file) => run([W, 'r2', 'object', 'put', 'watershed-maps/' + key, '--file', file, '--remote', '--env', stage]));
}
run([W, 'deploy', '--env', stage, ...(dry ? ['--dry-run'] : [])]);
console.log(dry ? '\nEverything builds. Nothing was sent.' : `\nThe ${stage} version is online.`);
