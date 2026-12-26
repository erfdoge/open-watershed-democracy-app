// Small helpers shared by the scripts that run everything on this computer.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { randomBytes, generateKeyPairSync } from 'node:crypto';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const WIN = process.platform === 'win32';
const hex = (n) => randomBytes(n).toString('hex');

// One place for every port and folder. "main" is what people click through, "proof" is what the tests use, "closed" is a second copy where sales are closed.
export function world(name = 'main') {
  const base = { main: 8787, proof: 8800, closed: 8820, second: 8840 }[name];
  const p = { website: base, app: base + 1, standins: base + 3, postgres: { main: 54329, proof: 54331, closed: 54331, second: 54333 }[name] };
  return {
    name, ports: p, dir: join(ROOT, '.local', name),
    website: `http://openwatershed.localhost:${p.website}`,
    app: `http://app.openwatershed.localhost:${p.app}`,
    standins: `http://127.0.0.1:${p.standins}`,
    database: `postgres://wd_owner@127.0.0.1:${p.postgres}/watershed`,
  };
}

// Random secrets for this computer only. They live in .local, which Git ignores.
export function secrets(w) {
  mkdirSync(w.dir, { recursive: true });
  const file = join(w.dir, 'secrets.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const s = {
    STRIPE_WEBSITE_KEY: 'rk_test_' + hex(24), STRIPE_APP_KEY: 'rk_test_' + hex(24),
    STRIPE_PUBLIC_KEY: 'pk_test_' + hex(24), STRIPE_PRODUCT: 'prod_local',
    STRIPE_WEBSITE_WEBHOOK: 'whsec_' + hex(24), STRIPE_APP_WEBHOOK: 'whsec_' + hex(24),
    BREVO_WEBSITE_KEY: 'local-' + hex(16), BREVO_APP_KEY: 'local-' + hex(16),
    BUNNY_TOKEN_KEY: hex(18),
    WEBSITE_HASH_KEY: hex(32), APP_HASH_KEY: hex(32),
    DATABASE_PASSWORD: hex(24),
    VAPID_PRIVATE_JWK: JSON.stringify(privateKey.export({ format: 'jwk' })),
  };
  writeFileSync(file, JSON.stringify(s, null, 1), { mode: 0o600 });
  try { chmodSync(file, 0o600); } catch {}
  return s;
}

export function run(cmd, args, opt = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, ...opt });
  if (r.status !== 0 && !opt.allowFail) throw new Error(`${cmd} ${args.join(' ')} failed\n${r.stdout || ''}\n${r.stderr || ''}`);
  return r;
}
export function start(cmd, args, opt = {}) {
  return spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opt });
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Every *.localhost name points at this computer, whatever its settings say.
export function request(url, { method = 'GET', headers = {}, body } = {}) {
  const u = new URL(url);
  return new Promise((ok, no) => {
    const data = body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const req = http.request({
      host: '127.0.0.1', port: u.port, path: u.pathname + u.search, method, agent: false,
      headers: { host: u.host, ...(data ? { 'content-length': data.length } : {}), ...(data && typeof body === 'object' && !Buffer.isBuffer(body) ? { 'content-type': 'application/json' } : {}), ...headers },
    }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('end', () => {
        const buf = Buffer.concat(parts), text = buf.toString('utf8');
        ok({ status: res.statusCode, headers: res.headers, buf, text, json: () => JSON.parse(text), cookies: [].concat(res.headers['set-cookie'] || []) });
      });
    });
    req.on('error', no);
    req.setTimeout(60000, () => req.destroy(new Error('timeout ' + url)));
    if (data) req.write(data);
    req.end();
  });
}
export async function waitFor(url, seconds = 60) {
  for (let i = 0; i < seconds * 4; i++) {
    try { const r = await request(url); if (r.status < 500) return true; } catch {}
    await sleep(250);
  }
  throw new Error('Nothing answered at ' + url);
}
