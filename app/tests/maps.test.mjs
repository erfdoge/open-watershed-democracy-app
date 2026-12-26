// The map pieces: only for people who are signed in, squeezed exactly once, and never faster than a person can look.
import { test, assert, member, Person, Person as Phone, APP } from './helper.mjs';
import http from 'node:http'; import { gunzipSync } from 'node:zlib';
const raw = (path, jar) => new Promise((ok, no) => { const u = new URL(APP); http.get({ host: '127.0.0.1', port: u.port, path, headers: { host: u.host, 'accept-encoding': 'gzip', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } }, (r) => { const b = []; r.on('data', (x) => b.push(x)); r.on('end', () => ok({ status: r.statusCode, headers: r.headers, body: Buffer.concat(b) })); }).on('error', no); });
test('a member gets map pieces, squeezed once, and nobody else gets any', async () => {
  const p = await member(); assert.equal((await raw('/map/w/3/1/3', p.jar)).status, 403, 'no pass yet'); await p.do('me'); assert.ok(p.jar.get('__Host-wd-map'), 'opening the app gives the pass');
  const r = await raw('/map/w/3/1/3', p.jar); assert.equal(r.status, 200); assert.equal(r.headers['content-encoding'], 'gzip'); const tile = gunzipSync(r.body); assert.notEqual(tile.subarray(0, 2).toString('hex'), '1f8b', 'squeezed only once'); assert.equal(tile[0], 0x1a, 'a real map piece'); assert.match(r.headers['cache-control'], /private/); assert.equal(r.headers['x-content-type-options'], 'nosniff');
  assert.equal((await raw('/map/w/3/1/3', new Phone().jar)).status, 403); const bent = new Map(p.jar), [end, who, sign] = p.jar.get('__Host-wd-map').split('.');
  for (const v of [`${+end + 9999}.${who}.${sign}`, `${end}.${who}x.${sign}`, `${end}.${who}.${sign.slice(0, -2)}aa`, `1.${who}.${sign}`, '..', '']) { bent.set('__Host-wd-map', v); assert.equal((await raw('/map/w/3/1/3', bent)).status, 403, v); }
});
test('the pass names nobody, and odd addresses go nowhere', async () => {
  const p = await member(); await p.do('me'); const pass = p.jar.get('__Host-wd-map'); assert.ok(!pass.includes(p.id) && !pass.includes(p.name));
  for (const [path, want] of [['/map/w/3/9/3', 404], ['/map/w/16/1/1', 404], ['/map/x/3/1/3', 404], ['/map/w/3/1/3/../../../api', 404], ['/map/w/3/1/3?u=http://example.com', 200], ['/map/b/3/1', 404]]) assert.equal((await raw(path, p.jar)).status, want, path);
  await p.do('out'); assert.ok(!p.jar.get('__Host-wd-map'), 'signing out takes the pass away'); void Person;
});
