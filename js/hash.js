// Hashing and code helpers shared by the browser app, the instructor page,
// the Node build tools, and the unit tests. Uses Web Crypto (crypto.subtle),
// which exists in all modern browsers (secure contexts) and in Node 20+.
//
// IMPORTANT: none of this is real security. Everything needed to recompute
// these codes ships to the browser. The codes only deter casual misuse.

const enc = new TextEncoder();
export const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export async function sha256Bytes(str) {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', enc.encode(str));
  return new Uint8Array(buf);
}

export async function sha256Hex(str) {
  const bytes = await sha256Bytes(str);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Crockford base32 encoding of a byte array (no padding).
export function base32(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += CROCKFORD[(value << (5 - bits)) & 31];
  return out;
}

export async function sha256Base32(str) {
  return base32(await sha256Bytes(str));
}

// Names: trim, collapse whitespace, lowercase, strip accents.
export function normName(s) {
  return String(s || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

// Access/instructor codes typed by people: uppercase, letters and digits only.
export function normAccess(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// Crockford-style codes (QR tokens, completion and alt codes): forgiving of
// look-alike characters so manual entry works. I/L -> 1, O -> 0, U dropped.
export function normCode(s) {
  return String(s || '')
    .toUpperCase()
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0')
    .replace(/[^0-9A-HJKMNP-TV-Z]/g, '');
}

export function formatToken(t) {
  const c = normCode(t);
  return c.length === 10 ? `${c.slice(0, 4)}-${c.slice(4, 7)}-${c.slice(7)}` : c;
}

export function randomToken(len = 10) {
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => CROCKFORD[b & 31]).join('');
}

export function randomSalt() {
  return randomToken(16);
}

export async function accessHash(salt, code) {
  return sha256Hex(`${salt}|${normAccess(code)}`);
}

export async function tokenHash(salt, token) {
  return sha256Hex(`${salt}|${normCode(token)}`);
}

// route: 'qr' (standard) or 'alt' (alternate route)
export async function completionCode(config, name, route) {
  const s = `v1|${config.courseName}|${config.term}|${normName(name)}|${route}|${config.salts.completion}`;
  return (await sha256Base32(s)).slice(0, 8);
}

export async function altUnlockCode(config, name) {
  return (await sha256Base32(`alt|${normName(name)}|${config.salts.alt}`)).slice(0, 6);
}

// Pull a token out of whatever a QR code contains: a full URL with #s=TOKEN,
// ?s=TOKEN, or a bare token. Returns {type:'token'|'test', value} or null.
export function parseScan(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const m = raw.match(/[#?&]([st])=([A-Za-z0-9-]+)/);
  if (m) {
    if (m[1] === 't') return { type: 'test', value: m[2] };
    return { type: 'token', value: normCode(m[2]) };
  }
  if (/^https?:/i.test(raw)) return null;
  const code = normCode(raw);
  return code.length === 10 ? { type: 'token', value: code } : null;
}
