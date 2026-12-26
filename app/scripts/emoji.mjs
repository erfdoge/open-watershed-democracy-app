// The one set of emoji pictures everyone sees: Google's Noto Emoji (Apache License 2.0). Makes the lists the server and the app use, and the pictures.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = join(dirname(fileURLToPath(import.meta.url)), '..'), need = createRequire(import.meta.url), at = '@iconify-json/noto/';
const groups = need(at + 'metadata.json').categories, chars = need(at + 'chars.json');
const hexOf = Object.fromEntries(Object.entries(chars).map(([h, n]) => [n, h])), order = ['Animals & Nature', 'Food & Drink', 'Activities', 'Travel & Places', 'Objects', 'Smileys & Emotion', 'People & Body', 'Symbols', 'Flags'];
const title = { 'Animals & Nature': 'Nature', 'Food & Drink': 'Food', Activities: 'Fun', 'Travel & Places': 'Places', Objects: 'Things', 'Smileys & Emotion': 'Faces', 'People & Body': 'People', Symbols: 'Signs', Flags: 'Flags' };
export const list = order.map((g) => ({ name: title[g], all: groups[g].filter((n) => !/skin-tone/.test(n) && hexOf[n]).map((n) => [String.fromCodePoint(...hexOf[n].split('-').map((x) => parseInt(x, 16))), n.replaceAll('-', ' '), hexOf[n]]) }));
export function makeLists() {
  for (const d of ['server/made', 'src/made']) mkdirSync(join(here, d), { recursive: true });
  writeFileSync(join(here, 'server/made/emoji.json'), JSON.stringify(list.flatMap((g) => g.all.map((x) => x[0]))));
  writeFileSync(join(here, 'src/made/emoji-set.json'), JSON.stringify(list.flatMap((g) => g.all.map((x) => x[2])).join(' ')));
  writeFileSync(join(here, 'src/made/emoji-names.json'), JSON.stringify(list.map((g) => [g.name, g.all.map((x) => [x[0], x[1]])])));
}
export function makePictures(dir) {
  mkdirSync(dir, { recursive: true }); const icons = need(at + 'icons.json').icons;
  for (const g of list) for (const [, name, h] of g.all) { const f = join(dir, h + '.svg'); if (!existsSync(f)) writeFileSync(f, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">${icons[name.replaceAll(' ', '-')].body}</svg>`); }
}
