// On-device state. Everything lives in this browser's localStorage under one
// key. Nothing is ever sent anywhere. GPS coordinates are never stored.

export const STORAGE_KEY = 'nauQuest.v1';
export const STATE_VERSION = 1;

export function defaultState() {
  return {
    version: STATE_VERSION,
    unlockedAt: null,
    name: '',
    avatar: { skin: 2, hairStyle: 1, hairColor: 1, shirt: 0, hat: 0 },
    found: {}, // { [locationId]: { at: ISO string, method: 'qr' | 'alt' } }
    professors: [], // [{ id, name, at }] offices found; names go on the certificate
    altRoute: false,
    gpsEnabled: false, // student wants GPS on (resumes after reload if the browser still allows it)
    gpsExplained: false,
    completedAt: null,
    pendingToken: null,
    seenProtectNote: false,
    kickoffChecks: {},
    backupFoundCount: 0, // number of finds at last backup export
  };
}

function storage() {
  try {
    const s = globalThis.localStorage;
    const probe = '__nq_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

export function storageAvailable() {
  return storage() !== null;
}

let memoryFallback = null;

export function migrate(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  const merged = { ...base, ...raw };
  merged.avatar = { ...base.avatar, ...(raw.avatar || {}) };
  merged.found = raw.found && typeof raw.found === 'object' ? { ...raw.found } : {};
  merged.professors = Array.isArray(raw.professors) ? raw.professors.filter((p) => p && p.id && p.name) : [];
  merged.kickoffChecks = raw.kickoffChecks && typeof raw.kickoffChecks === 'object' ? { ...raw.kickoffChecks } : {};
  merged.version = STATE_VERSION;
  return merged;
}

export function load() {
  const s = storage();
  if (!s) return memoryFallback ? migrate(memoryFallback) : defaultState();
  try {
    const txt = s.getItem(STORAGE_KEY);
    return txt ? migrate(JSON.parse(txt)) : defaultState();
  } catch {
    return defaultState();
  }
}

export function save(state) {
  const s = storage();
  if (!s) {
    memoryFallback = JSON.parse(JSON.stringify(state));
    return false;
  }
  try {
    s.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function update(fn) {
  const state = load();
  fn(state);
  save(state);
  return state;
}

export function reset() {
  const s = storage();
  memoryFallback = null;
  if (s) s.removeItem(STORAGE_KEY);
}

export function hasStarted() {
  const s = storage();
  if (!s) return !!memoryFallback;
  return s.getItem(STORAGE_KEY) !== null;
}

// ---- Backup codes -------------------------------------------------------
// Compact JSON, base64url, with a short prefix and checksum so typos are
// caught. Contains the same info as localStorage: name, avatar, finds.

const PREFIX = 'NQ1.';

function b64urlEncode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function checksum(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return (h % 1296).toString(36).padStart(2, '0');
}

export function exportCode(state) {
  const a = state.avatar;
  const compact = {
    n: state.name,
    u: state.unlockedAt,
    a: [a.skin, a.hairStyle, a.hairColor, a.shirt, a.hat],
    f: Object.fromEntries(
      Object.entries(state.found).map(([id, v]) => [id, [Math.round(Date.parse(v.at) / 60000), v.method === 'alt' ? 1 : 0]])
    ),
    r: state.altRoute ? 1 : 0,
    c: state.completedAt,
    k: state.kickoffChecks,
    p: (state.professors || []).map((p) => [p.id, p.name, Math.round(Date.parse(p.at) / 60000)]),
  };
  const body = b64urlEncode(JSON.stringify(compact));
  return `${PREFIX}${body}.${checksum(body)}`;
}

export function importCode(code) {
  const clean = String(code || '').replace(/\s+/g, '');
  if (!clean.startsWith(PREFIX)) throw new Error('That does not look like a Resource Quest backup code.');
  const rest = clean.slice(PREFIX.length);
  const dot = rest.lastIndexOf('.');
  if (dot < 0) throw new Error('Backup code is incomplete.');
  const body = rest.slice(0, dot);
  const sum = rest.slice(dot + 1);
  if (checksum(body) !== sum) throw new Error('Backup code has a typo or is incomplete. Copy it again.');
  let c;
  try {
    c = JSON.parse(b64urlDecode(body));
  } catch {
    throw new Error('Backup code could not be read.');
  }
  const state = defaultState();
  state.name = String(c.n || '');
  state.unlockedAt = c.u || new Date().toISOString();
  const [skin, hairStyle, hairColor, shirt, hat] = Array.isArray(c.a) ? c.a : [];
  state.avatar = { ...state.avatar, ...clean5({ skin, hairStyle, hairColor, shirt, hat }) };
  for (const [id, v] of Object.entries(c.f || {})) {
    if (!/^[a-z0-9-]{1,32}$/.test(id) || !Array.isArray(v)) continue;
    state.found[id] = { at: new Date(v[0] * 60000).toISOString(), method: v[1] === 1 ? 'alt' : 'qr' };
  }
  for (const p of Array.isArray(c.p) ? c.p : []) {
    if (!Array.isArray(p) || !/^[a-z0-9-]{1,32}$/.test(p[0]) || typeof p[1] !== 'string' || !Number.isFinite(p[2])) continue;
    state.professors.push({ id: p[0], name: p[1].slice(0, 80), at: new Date(p[2] * 60000).toISOString() });
  }
  state.altRoute = c.r === 1;
  state.completedAt = c.c || null;
  state.kickoffChecks = c.k && typeof c.k === 'object' ? c.k : {};
  state.seenProtectNote = true;
  state.backupFoundCount = Object.keys(state.found).length;
  return state;
}

function clean5(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) if (Number.isInteger(v) && v >= 0 && v < 20) out[k] = v;
  return out;
}
