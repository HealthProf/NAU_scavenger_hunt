#!/usr/bin/env node
// Adds a professor to the "Find My Professor's Office" task: pulls quick facts
// from the public NAU directory, makes a QR token, and prints a door sign.
//
//   node tools/add-professor.mjs --uid abc123 --office "Building name, Room 123"
//   node tools/add-professor.mjs --uid abc123 --dry-run   show the facts, write nothing
//   node tools/add-professor.mjs --uid abc123 --refresh   replace the saved entry with current directory facts
//   node tools/add-professor.mjs --uid abc123 --rotate    also make a new QR code
//   node tools/add-professor.mjs --remove abc123
//   node tools/add-professor.mjs --reprint                rebuild signs only
//
// --uid is the NAU user ID in the professor's directory link
// (directory.nau.edu/person/<uid>). Re-running it keeps the saved facts and QR
// code unless you add --refresh or --rotate. Facts live in the app, not in the
// QR code, so editing them never means reprinting a sign. Ask the professor first.
// Behind a proxy, set NODE_USE_ENV_PROXY=1.
//
// Writes data/professors.json (hash only), print/professor-tokens.json (raw
// tokens: keep private, never commit), and print/professor-signs.html.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import QRCode from 'qrcode';
import { randomToken, tokenHash, formatToken } from '../js/hash.js';
import { professorEntry } from './professor-facts.mjs';

const FILE = 'data/professors.json';
const TOKENS = 'print/professor-tokens.json';
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
};
const fail = (msg) => { console.error(msg); process.exit(1); };

const config = JSON.parse(readFileSync('data/config.json', 'utf8'));
const data = JSON.parse(readFileSync(FILE, 'utf8'));
const tokens = existsSync(TOKENS) ? JSON.parse(readFileSync(TOKENS, 'utf8')) : {};
const uid = arg('uid');
const remove = arg('remove');
if (!uid && !remove && !arg('reprint')) fail('Use --uid <NAU user ID>, --remove <NAU user ID>, or --reprint.');

if (typeof remove === 'string') {
  data.professors = data.professors.filter((p) => p.id !== remove.toLowerCase());
  delete tokens[remove.toLowerCase()];
}
if (uid !== undefined) {
  if (typeof uid !== 'string' || !/^[a-z0-9-]{2,20}$/i.test(uid)) fail('--uid should look like abc123.');
  const res = await fetch(`https://directory.nau.edu/api/elastic/directory/${uid.toLowerCase()}`);
  if (!res.ok) fail(`NAU directory returned ${res.status}.`);
  let rec;
  try { rec = JSON.parse(await res.text()); } catch { fail(`No directory record found for "${uid}".`); }
  if (rec?.uid?.toLowerCase() !== uid.toLowerCase()) fail(`No directory record found for "${uid}".`);
  const pulled = professorEntry(rec, { office: typeof arg('office') === 'string' ? arg('office') : '' });
  const old = data.professors.find((p) => p.id === pulled.id);
  const keep = old && !arg('refresh');
  const entry = keep ? { ...old, office: typeof arg('office') === 'string' ? arg('office') : old.office } : pulled;
  if (!entry.office && old?.office) entry.office = old.office;
  if (!entry.office) console.warn('Note: the directory lists no office for this person. Add one with --office "Building, Room".');
  if (!keep) entry.pulledOn = new Date().toISOString().slice(0, 10);
  if (arg('dry-run')) {
    console.log(JSON.stringify(entry, null, 2));
    process.exit(0);
  }
  if (old && !arg('rotate')) entry.tokenHash = old.tokenHash;
  else {
    tokens[entry.id] = randomToken(10);
    entry.tokenHash = await tokenHash(config.salts.token, tokens[entry.id]);
  }
  data.professors = [...data.professors.filter((p) => p.id !== entry.id), entry].sort((a, b) => a.name.localeCompare(b.name));
}

mkdirSync('print', { recursive: true });
if (!arg('reprint')) {
  writeFileSync(FILE, JSON.stringify(data, null, 2) + '\n');
  writeFileSync(TOKENS, JSON.stringify(tokens, null, 2) + '\n');
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const signs = [];
for (const p of data.professors) {
  const t = tokens[p.id];
  if (!t || (await tokenHash(config.salts.token, t)) !== p.tokenHash) {
    console.warn(`No sign for ${p.name}: the raw code is not in ${TOKENS}. Use --uid ${p.id} --rotate to make a new one.`);
    continue;
  }
  const qr = await QRCode.toString(`${config.baseUrl}#s=${t}`, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 });
  signs.push(`<section><header>RESOURCE QUEST</header><h1>You found ${esc(p.name)}'s office!</h1>
<p>${esc(p.title)}${p.department ? `, ${esc(p.department)}` : ''}</p><div class="qr">${qr}</div>
<p>Open your Resource Quest and tap <strong>Scan</strong>, then point your camera here.</p>
<p>Camera not working? Type this code: <span class="code">${formatToken(t)}</span></p></section>`);
}
writeFileSync('print/professor-signs.html', `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Professor office signs</title><style>
@font-face { font-family: 'Press Start 2P'; src: url('../assets/fonts/press-start-2p-latin-400-normal.woff2') format('woff2'); }
@page { size: letter portrait; margin: 0.5in; }
* { box-sizing: border-box; } body { margin: 0; font: 18px system-ui, -apple-system, 'Segoe UI', sans-serif; color: #111; }
section { break-after: page; min-height: 9.6in; border: 6px solid #003466; padding: 0.35in; text-align: center; }
header { background: #003466; color: #ffc627; padding: 12px; font: 18px 'Press Start 2P', monospace; }
h1 { color: #003466; font-size: 34px; margin: 0.3in 0 0.1in; } .qr svg { width: 4.6in; height: 4.6in; }
.code { font: 700 22px ui-monospace, Menlo, Consolas, monospace; letter-spacing: 0.08em; }
</style></head><body>${signs.join('\n')}</body></html>`);
console.log(`${data.professors.length} professor(s) listed; ${signs.length} sign(s) in print/professor-signs.html.`);
