// Codes from an authenticator app (RFC 6238), and the backup codes to keep on paper.
const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const bytes = (h: string) => new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16)));
export function newKey(seed?: string) { const b = seed ? bytes(seed).slice(0, 20) : crypto.getRandomValues(new Uint8Array(20)); let bits = '', out = ''; for (const x of b) bits += x.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) out += AZ[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return out; }
async function codeAt(key: string, step: number) {
  let bits = ''; for (const c of key) bits += AZ.indexOf(c).toString(2).padStart(5, '0'); const raw = new Uint8Array(Math.floor(bits.length / 8)); for (let i = 0; i < raw.length; i++) raw[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  const m = new DataView(new ArrayBuffer(8)); m.setUint32(0, Math.floor(step / 2 ** 32)); m.setUint32(4, step >>> 0);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']), m.buffer)), o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}
// the step the code belongs to, or null. One step early or late is fine, and never a step that was used before.
export async function rightCode(key: string, code: string, last: number) { if (!/^\d{6}$/.test(code)) return null; const now = Math.floor(Date.now() / 30000); for (const s of [now, now - 1, now + 1]) if (s > last && await codeAt(key, s) === code) return s; return null; }
export function codes() { const az = 'abcdefghjkmnpqrstuvwxyz23456789'; return Array.from({ length: 10 }, () => { const r: string[] = []; while (r.length < 10) { const v = crypto.getRandomValues(new Uint8Array(1))[0]; if (v < 248) r.push(az[v % 31]); } return r.slice(0, 5).join('') + '-' + r.slice(5).join(''); }); }
