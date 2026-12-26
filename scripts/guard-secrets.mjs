#!/usr/bin/env node
// Git runs this before every save. It refuses anything that looks like a secret key.
// Run it by hand on any text: node scripts/guard-secrets.mjs --stdin < file
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const RULES = [
  ['a Stripe secret key', /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{16,}/],
  ['a Stripe webhook secret', /\bwhsec_[0-9A-Za-z+/=]{24,}/],
  ['a Brevo key', /\bxkeysib-[0-9a-f]{32,}/],
  ['a Supabase key', /\bsbp_[0-9a-f]{32,}/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['a database address with a password', /\bpostgres(?:ql)?:\/\/[^\s:@/'"`$]+:[^\s@'"`${}]{8,}@(?!127\.0\.0\.1|localhost)/],
  ['a long secret in a settings line', /(?:SECRET|TOKEN|PASSWORD|API_KEY|_KEY)[A-Z_]*\s*[=:]\s*['"]?[0-9a-fA-F]{40,}/],
];
const FORBIDDEN_FILES = /(^|\/)(\.dev\.vars[^/]*|\.env[^/]*|secrets\.json)$/;

function findSecrets(text) {
  return RULES.filter(([, re]) => re.test(text)).map(([name]) => name);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const bad = [];
  if (process.argv.includes('--stdin')) {
    for (const what of findSecrets(readFileSync(0, 'utf8'))) bad.push('the text holds what looks like ' + what);
  } else {
    const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 30 });
    const files = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split('\0').filter(Boolean);
    for (const f of files) {
      if (FORBIDDEN_FILES.test(f)) { bad.push(f + ' is a file for secrets and is never saved'); continue; }
      if (f === 'tools/check-done.mjs' || f === 'scripts/guard-secrets.mjs') continue;
      let text; try { text = git('show', ':' + f); } catch { continue; }
      for (const what of findSecrets(text)) bad.push(f + ' holds what looks like ' + what);
    }
  }
  if (bad.length) { console.error('Not saved. Take this out first:\n  ' + bad.join('\n  ')); process.exit(1); }
}
