#!/usr/bin/env node
// Generates QR tokens, writes their hashes into data/locations.json, and
// creates printable pages in print/ (gitignored):
//   print/signs.html    one letter-size sign per location
//   print/kickoff.html  projector slide for the in-class kickoff (+ camera test code)
//   print/tokens.json   raw tokens (keep private; lets you reprint without rotating)
//
// Usage:
//   node tools/make-qr.mjs                 rotate ALL tokens (old signs stop working)
//   node tools/make-qr.mjs --only chs,dr   rotate only these locations
//   node tools/make-qr.mjs --reprint       rebuild pages from print/tokens.json, no rotation
//   add --access "HS200-TRIAL" to show the course access code on the kickoff slide
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import QRCode from 'qrcode';
import { randomToken, tokenHash, formatToken } from '../js/hash.js';

const CONFIG = 'data/config.json';
const LOCATIONS = 'data/locations.json';
const TOKENS = 'print/tokens.json';

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
}

const config = JSON.parse(readFileSync(CONFIG, 'utf8'));
const data = JSON.parse(readFileSync(LOCATIONS, 'utf8'));
mkdirSync('print', { recursive: true });

let tokens = existsSync(TOKENS) ? JSON.parse(readFileSync(TOKENS, 'utf8')) : {};
const reprint = !!arg('reprint');
// Information-only stops have no code, and the professor task uses add-professor.mjs.
const coded = data.locations.filter((l) => !l.noQr && l.kind !== 'task');
const only = typeof arg('only') === 'string' ? arg('only').split(',').map((s) => s.trim()) : null;

if (!reprint) {
  for (const loc of coded) {
    if (only && !only.includes(loc.id)) continue;
    tokens[loc.id] = randomToken(10);
  }
}
for (const loc of coded) {
  if (!tokens[loc.id]) {
    console.error(`No token for "${loc.id}". Run without --reprint first.`);
    process.exit(1);
  }
  loc.tokenHash = await tokenHash(config.salts.token, tokens[loc.id]);
}
if (!reprint) {
  writeFileSync(LOCATIONS, JSON.stringify(data, null, 2) + '\n');
  writeFileSync(TOKENS, JSON.stringify(tokens, null, 2) + '\n');
  console.log(`Updated token hashes in ${LOCATIONS}; raw tokens saved to ${TOKENS} (keep private, never commit).`);
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const urlFor = (token) => `${config.baseUrl}#s=${token}`;
const qrSvg = (text) => QRCode.toString(text, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 });
const buildings = Object.fromEntries(data.buildings.map((b) => [b.id, b]));
const fontUrl = '../assets/fonts/press-start-2p-latin-400-normal.woff2';

const baseCss = `
@font-face { font-family: 'Press Start 2P'; src: url('${fontUrl}') format('woff2'); }
* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #111; background: #fff; }
.pixel { font-family: 'Press Start 2P', monospace; letter-spacing: 0.02em; }
`;

// ---- Signs ---------------------------------------------------------------
const signs = [];
for (const loc of coded) {
  if (loc.kind === 'kickoff') continue;
  const b = buildings[loc.buildingId] || {};
  signs.push(`
  <section class="sign">
    <header class="pixel">HS-200 RESOURCE QUEST</header>
    <h1>${esc(loc.name)}</h1>
    <p class="where">${esc(b.name || '')}${b.number ? ` (Bldg ${esc(b.number)})` : ''}${loc.room ? ` &middot; ${esc(loc.room)}` : ''}</p>
    <div class="qr">${await qrSvg(urlFor(tokens[loc.id]))}</div>
    <p class="how">Open your Resource Quest and tap <strong>Scan</strong>, then point your camera here.</p>
    <p class="manual">Camera not working? Type this code: <span class="code">${formatToken(tokens[loc.id])}</span></p>
    <footer><span>${esc(config.courseName)} &middot; ${esc(config.term)}</span><span>Thank you for helping our students find you!</span></footer>
  </section>`);
}
writeFileSync('print/signs.html', `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>Resource Quest QR signs (${esc(config.term)})</title>
<style>${baseCss}
@page { size: letter portrait; margin: 0.5in; }
.sign { page-break-after: always; break-after: page; min-height: 9.8in; display: flex; flex-direction: column; align-items: center; text-align: center; border: 6px solid #003466; padding: 0.35in; }
.sign header { background: #003466; color: #ffc627; padding: 12px 16px; font-size: 18px; width: 100%; }
.sign h1 { font-size: 34px; margin: 0.3in 0 0.08in; color: #003466; }
.where { font-size: 18px; margin: 0; }
.qr svg { width: 4.6in; height: 4.6in; margin: 0.2in 0 0.1in; }
.how { font-size: 18px; margin: 0.05in 0; }
.manual { font-size: 15px; margin: 0.05in 0 0; }
.code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 22px; font-weight: 700; letter-spacing: 0.08em; }
footer { margin-top: auto; width: 100%; display: flex; justify-content: space-between; font-size: 12px; color: #444; border-top: 2px dashed #003466; padding-top: 8px; }
@media screen { body { background: #ddd; } .sign { background: #fff; width: 7.5in; margin: 0.3in auto; } }
</style></head><body>${signs.join('\n')}</body></html>`);

// ---- Kickoff slide ----------------------------------------------------------
const kickoff = data.locations.find((l) => l.kind === 'kickoff');
const accessDisplay = typeof arg('access') === 'string' ? arg('access') : '';
const testUrl = `${config.baseUrl}#t=camera`;
writeFileSync('print/kickoff.html', `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>Resource Quest kickoff slide</title>
<style>${baseCss}
@page { size: letter landscape; margin: 0.4in; }
body { background: #0b1f3a; color: #fff; }
.slide { min-height: 100vh; display: grid; grid-template-columns: 1.3fr 1fr; gap: 3vw; align-items: center; padding: 4vh 4vw; }
h1 { color: #ffc627; font-size: clamp(18px, 3vw, 40px); line-height: 1.4; margin: 0 0 3vh; }
ol { font-size: clamp(16px, 1.8vw, 28px); line-height: 1.6; padding-left: 1.2em; }
.url { font-family: ui-monospace, Menlo, monospace; color: #ffc627; word-break: break-all; }
.box { background: #fff; color: #111; padding: 2vh 2vw; text-align: center; border: 6px solid #ffc627; }
.box svg { width: min(36vw, 62vh); height: auto; display: block; margin: 0 auto; }
.box p { margin: 1vh 0 0; font-size: clamp(14px, 1.4vw, 22px); }
.test { margin-top: 3vh; display: flex; gap: 2vw; align-items: center; font-size: clamp(14px, 1.3vw, 20px); }
.test svg { width: 14vh; height: 14vh; background: #fff; }
.code { font-family: ui-monospace, Menlo, monospace; font-weight: 700; letter-spacing: 0.06em; }
</style></head><body><div class="slide">
<div>
  <h1 class="pixel">HS-200<br>RESOURCE QUEST</h1>
  <ol>
    <li>On your phone, open <span class="url">${esc(config.baseUrl)}</span> in your <strong>main browser</strong> (Safari or Chrome, not inside Canvas).</li>
    <li>Enter the course code${accessDisplay ? `: <span class="code">${esc(accessDisplay)}</span>` : ' your instructor gives you'}.</li>
    <li>Create your avatar.</li>
    <li>Tap <strong>Scan</strong> and scan the big code. Then follow the setup check.</li>
  </ol>
  <div class="test">${await qrSvg(testUrl)}<div><strong>Camera test code</strong><br>Scan this with the in-app Scan button to check your camera. It does not count as a find.</div></div>
</div>
<div class="box">
  ${await qrSvg(urlFor(tokens[kickoff.id]))}
  <p><strong>Stop 0: Class Kickoff</strong></p>
  <p>Manual code: <span class="code">${formatToken(tokens[kickoff.id])}</span></p>
</div>
</div></body></html>`);

console.log('Wrote print/signs.html and print/kickoff.html');
