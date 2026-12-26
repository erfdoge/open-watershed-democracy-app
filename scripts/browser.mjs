// The browser every picture and test uses. Playwright is found wherever this computer has it.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
const need = createRequire(import.meta.url);
let pw; try { pw = need('playwright'); } catch { pw = need(execSync('npm root -g', { encoding: 'utf8' }).trim() + '/playwright'); }
export const { chromium, devices } = pw;
// WebKit cannot run on every computer, so these are Chromium at each phone's exact size and touch settings
const phone = (w, h, dpr, ua) => ({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true, userAgent: ua });
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const DROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
export const sizes = {
  small: phone(320, 568, 2, IOS), se: phone(375, 667, 2, IOS), iphone15: phone(393, 852, 3, IOS), pixel7: phone(412, 915, 2.625, DROID), ipad: { ...phone(820, 1180, 2, IOS.replace('iPhone; CPU iPhone OS', 'iPad; CPU OS')) },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
};
export const launch = (o = {}) => chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--host-resolver-rules=MAP *.localhost 127.0.0.1', '--no-proxy-server', ...(o.args || [])], ...o, ...(o.args ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--host-resolver-rules=MAP *.localhost 127.0.0.1', '--no-proxy-server', ...o.args] } : {}) });
// a page that writes down everything the console complains about
export async function newPage(browser, size = 'iphone15', more = {}) {
  const ctx = await browser.newContext({ ...sizes[size], ...more });
  const page = await ctx.newPage(); page.problems = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader|WebGL|GroupMarker/i.test(m.text())) page.problems.push(m.text()); });
  page.on('pageerror', (e) => page.problems.push('error: ' + e.message));
  return page;
}
