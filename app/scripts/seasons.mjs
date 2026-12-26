// The Equinoxes and Solstices, worked out by a trusted astronomy library.
import { Seasons } from 'astronomy-engine';
export function seasons(from = 2025, to = 2060) {
  const out = [];
  for (let y = from; y <= to; y++) { const s = Seasons(y); for (const [k, word] of [['mar_equinox', 'Equinox'], ['jun_solstice', 'Solstice'], ['sep_equinox', 'Equinox'], ['dec_solstice', 'Solstice']]) out.push({ word, at: s[k].date }); }
  return out.map((s, i) => ({ id: i + 1, word: s.word, starts: s.at.toISOString(), ends: new Date(+s.at + 14 * 864e5).toISOString() }));
}
