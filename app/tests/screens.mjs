// Shared by the browser tests: a real browser signed in as anyone, with every complaint of the page written down.
import { createHmac } from 'node:crypto';
import { mkdirSync } from 'node:fs'; import { join } from 'node:path';
import { launch, newPage } from '../../scripts/browser.mjs';
import { APP, ROOT, request } from './helper.mjs';
export { launch, newPage };
// the 6 digits an authenticator app would show
const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const totp = (key, plus = 0) => { let bits = ''; for (const c of key.replace(/\s/g, '')) bits += AZ.indexOf(c).toString(2).padStart(5, '0'); const k = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2))), b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + plus)); const h = createHmac('sha1', k).update(b).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0'); };
export const calm = (p) => p.problems.filter((x) => !/blocked by Playwright|status of (400|401|403|404|409|429)|net::ERR_INTERNET_DISCONNECTED/.test(x));
export async function phone(b, who, { size = 'iphone15', ...more } = {}) { const p = await newPage(b, size, { deviceScaleFactor: 1, reducedMotion: 'reduce', serviceWorkers: 'block', ...more }); if (who) await signedIn(p, who); return p; }
export const signedIn = (p, who) => p.context().addCookies([{ name: '__Host-wd', value: who.jar.get('__Host-wd'), url: APP.replace('http:', 'https:'), secure: true, httpOnly: true, sameSite: 'Lax' }]);
export const shot = async (p, name) => { const f = join(ROOT, 'reports/app', name + '.png'); mkdirSync(join(f, '..'), { recursive: true }); await p.screenshot({ path: f }); return f; };
// presses what a thumb would find: anything that can be pressed, in the page that is on top
export const tap = (p, name, o = {}) => { let l = null; for (const r of ['button', 'tab', 'checkbox', 'radio', 'switch', 'link', 'menuitem']) { const x = p.getByRole(r, { name, exact: typeof name === 'string', ...o }); l = l ? l.or(x) : x; } return l.locator('visible=true').first().click({ timeout: 8000 }); };
export const wide = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
export const openNow = (r) => request(r).then((x) => x.status);
// runs a story and, when it breaks, leaves a picture of where it stood
export const story = (p, f) => f().catch(async (e) => { await p.screenshot({ path: join(ROOT, '.local/broken.png') }).catch(() => {}); console.log('stood at', p.url(), p.problems.slice(-6)); throw e; });
