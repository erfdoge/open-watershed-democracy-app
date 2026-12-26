// Everything that goes to Brevo, and every email this app sends.
import type { Env, Settings } from './settings';
import { W } from '../src/words';
export type Letter = { subject: string; text: string; html: string };
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const p = (t: string) => `<p style="margin:0 0 14px;color:#E4E3DE">${t}</p>`, big = (t: string) => `<p style="margin:0 0 16px;font-size:42px;font-weight:800;letter-spacing:.18em;color:#9EE1D8">${t}</p>`;
const button = (href: string, t: string) => `<p style="margin:6px 0 20px"><a href="${esc(href)}" style="display:inline-block;padding:15px 30px;border-radius:999px;background:#3B7871;border:1.5px solid #9CE4D9;color:#F2EFE8;font-weight:700;text-decoration:none">${esc(t)}</a></p>`;
const look = (S: Settings, title: string, inner: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="dark"><title>${esc(title)}</title></head>
<body style="margin:0;background:#0A1218;color:#F2EFE8;font-family:Manrope,Helvetica,Arial,sans-serif;font-size:17px;line-height:1.6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0A1218"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#18282D;border:1px solid #1E2F35;border-radius:22px"><tr><td style="padding:30px 26px">
<p style="margin:0 0 6px;font-size:14px;font-weight:700;color:#9EE1D8">Open Watershed</p>
<h1 style="margin:0 0 16px;font-weight:600;font-size:28px;line-height:1.15;color:#F2EFE8">${esc(title)}</h1>
${inner}</td></tr></table>
<p style="margin:18px 0 0;font-size:13px;color:#A8B3B7">Questions? Write to <a href="mailto:${S.contact}" style="color:#9EE1D8">${S.contact}</a></p>
</td></tr></table></body></html>`;
export const letters = {
  pin: (S: Settings, code: string, use: string): Letter => { const why = use === 'delete' ? 'You asked to delete your Open Watershed account. Typing this PIN deletes it for good.' : 'It works once, for 10 minutes.'; return {
    subject: 'Your Open Watershed PIN', text: `Your PIN is ${code}\n\n${why} We will never ask you for this PIN.\n\nIf you didn't ask for it, you can ignore this email.`,
    html: look(S, 'Your PIN', big(code) + p(`${why} We will never ask you for this PIN.`) + p("If you didn't ask for it, you can ignore this email.")) }; },
  thanks: (S: Settings): Letter => { const [title, ...body] = W.thanks.paid; return {
    subject: 'Thank you', text: `${title}\n\n${body.join('\n\n')}\n\n${W.letter.sign}\n\nIf you haven't joined yet, come in here. Your email is all you need:\n${S.app}/join`,
    html: look(S, title, body.map((t) => p(esc(t))).join('') + p(W.letter.sign) + p("If you haven't joined yet, come in here. Your email is all you need.") + button(S.app + '/join', 'Come in')) }; },
  setup: (S: Settings, link: string): Letter => ({
    subject: 'Make your main account', text: `Here is the link to make your main account. It works for one hour:\n${link}\n\nIf you didn't ask for it, you can ignore this email. Never send this link to anybody.`,
    html: look(S, 'Make your main account', p('This link works for one hour.') + button(link, 'Make my account') + p("If you didn't ask for it, you can ignore this email. Never send this link to anybody.")) }),
  out: (S: Settings, how: string, why: string): Letter => { const t = how === 'ban' ? 'You can no longer use Open Watershed.' : 'Your account in Open Watershed was closed.', back = how === 'ban' ? '' : 'If you want to start over, you can join again in 30 days.';
    return { subject: 'Your Open Watershed account', text: `${t}\n\nThe reason: ${why}${back ? '\n\n' + back : ''}\n\nIf you think this is a mistake, reply to this email.`, html: look(S, 'About your account', p(t) + p(`The reason: ${esc(why)}`) + (back ? p(back) : '') + p('If you think this is a mistake, reply to this email.')) }; },
  owner: (S: Settings, subject: string, text: string): Letter => ({ subject: 'Open Watershed: ' + subject, text: `${text}\n\nYour admin area: ${S.app}/admin`, html: look(S, subject, p(esc(text)) + button(S.app + '/admin', 'Open my admin area')) }),
};
export async function brevo(env: Env, S: Settings, method: string, path: string, data?: unknown) {
  const r = await fetch(S.brevo + path, { method, headers: { 'api-key': env.BREVO_API_KEY, accept: 'application/json', ...(data ? { 'content-type': 'application/json' } : {}) }, body: data ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(10000) });
  if (!r.ok && !(r.status === 404 && method === 'PUT')) throw new Error('Brevo answered ' + r.status);
}
const once = (env: Env, S: Settings, to: string, l: Letter) => brevo(env, S, 'POST', '/v3/smtp/email', { sender: S.sender, replyTo: { email: S.contact }, to: [{ email: to }], subject: l.subject, textContent: l.text, htmlContent: l.html, tags: ['service'] });
// A PIN is never written down, so it is tried a few times right now and then given up, with a warning for the owner.
export async function send(env: Env, S: Settings, to: string, l: Letter) {
  for (let i = 0; ; i++) try { return await once(env, S, to, l); } catch { if (i >= 3) { const { Db } = await import('./db'), db = new Db(env); try { await db.one('select wd.mail_trouble()'); } catch {} await db.end(); return; } await new Promise((r) => setTimeout(r, 700 * 2 ** i)); }
}
export const sendOnce = once;
