// HS-200 Resource Quest: main app. Static site; all data stays on this device.
import * as S from './state.js';
import { accessHash, tokenHash, completionCode, altUnlockCode, parseScan, normCode, formatToken } from './hash.js';
import { OPTIONS, OPTION_LABELS, drawAvatar, randomAvatar } from './avatar.js';
import { initMap, setPins, refreshSize } from './map.js';
import { startGps, stopGps, centerOnMe, gpsSupported, updateAvatarIcon, gpsPermission, onGpsPermissionChange } from './geo.js';
import { startScanner, stopScanner, cameraSupported } from './scanner.js';
import { chestClosed, chestOpen, star } from './sprites.js';

const CATEGORIES = [
  { id: 'kickoff', label: 'Getting started' },
  { id: 'health', label: 'Health and wellness' },
  { id: 'academic', label: 'Academic success' },
  { id: 'basic-needs', label: 'Basic needs and support' },
  { id: 'career-belonging', label: 'Career and belonging' },
];

// Shown on the Me screen and in GPS help so you can confirm a phone has the latest code.
const APP_VERSION = '2026-12-30.4';

const PRIVACY_TEXT =
  'Your name, avatar, progress, and location stay on this device. This app has no accounts, no analytics, and sends nothing to anyone. Location is optional and never saved. The site is hosted on GitHub Pages, which, like any web host, receives standard connection info (such as IP address) when the page loads. Clearing your browser data or using private browsing erases your progress.';

let config = null;
let data = null;
let mapMeta = null;
let mapLabels = null;
let professors = [];
let locById = {};
let buildingById = {};
let state = S.load();
const freshArrivalViaScan = !S.hasStarted() && /^#(s|t)=/.test(location.hash);
let mapReady = false;
let gpsOn = false;

const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function announce(text) {
  const live = $('#live');
  live.textContent = '';
  setTimeout(() => { live.textContent = text; }, 50);
}

function save() {
  S.save(state);
  renderChrome();
}

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

async function fetchJSON(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

// ---------------------------------------------------------------------------
// Progress helpers

const required = () => config.required.filter((id) => locById[id]);
const isFound = (id) => !!state.found[id];
const requiredFoundCount = () => required().filter(isFound).length;
// Optional stops: anything scannable that is not required. The certificate needs
// every required stop plus config.optionalNeeded of these (any ones).
const optionalNeeded = () => config.optionalNeeded || 0;
const optionalStops = () => data.locations.filter((l) => !l.noQr && !config.required.includes(l.id));
const optionalFoundIn = (s) => optionalStops().filter((l) => s.found[l.id]);
const isCompleteFor = (s) => required().every((id) => !!s.found[id]) && optionalFoundIn(s).length >= optionalNeeded();
const isComplete = () => isCompleteFor(state);
const goalTotal = () => required().length + optionalNeeded();
const goalDone = () => requiredFoundCount() + Math.min(optionalFoundIn(state).length, optionalNeeded());
function progressText() {
  const req = `${requiredFoundCount()} of ${required().length} required stops found`;
  return optionalNeeded() ? `${req}, plus ${optionalFoundIn(state).length} optional (${optionalNeeded()} needed)` : req;
}
const OPTIONAL_STATUS = '<span class="status bonus">Optional</span>';
const resources = () => data.locations.filter((l) => l.kind === 'resource');

function buildingGroups() {
  return data.buildings.map((b) => {
    const locs = resources().filter((l) => l.buildingId === b.id);
    const scannable = locs.filter((l) => !l.noQr);
    return { building: b, locations: locs, total: scannable.length, foundCount: scannable.filter((l) => isFound(l.id)).length };
  }).filter((g) => g.locations.length > 0);
}

function markFound(id, method) {
  if (state.found[id]) return false;
  state.found[id] = { at: new Date().toISOString(), method };
  if (isComplete() && !state.completedAt) state.completedAt = new Date().toISOString();
  save();
  return true;
}

function fmtDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

// ---------------------------------------------------------------------------
// Environment detection (best effort, for the setup check)

function browserInfo() {
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/.test(ua);
  let name = 'your browser';
  if (/CriOS/.test(ua)) name = 'Chrome';
  else if (/FxiOS|Firefox/.test(ua)) name = 'Firefox';
  else if (/EdgiOS|EdgA|Edg\//.test(ua)) name = 'Edge';
  else if (/SamsungBrowser/.test(ua)) name = 'Samsung Internet';
  else if (/Chrome\//.test(ua)) name = 'Chrome';
  else if (/Safari\//.test(ua)) name = 'Safari';
  const inApp = /FBAN|FBAV|Instagram|Snapchat|Line\/|LinkedInApp|GSA\/|Twitter|TikTok|musical_ly|canvas|instructure|; wv\)/i.test(ua) ||
    (isIOS && !/Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua));
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  return { isIOS, isAndroid, name, inApp, standalone, device: isIOS ? 'iPhone/iPad' : isAndroid ? 'Android' : 'computer' };
}

// ---------------------------------------------------------------------------
// Chrome: HUD, nav, banner

function renderChrome() {
  const unlocked = !!(state.unlockedAt && state.name && state.seenProtectNote);
  $('#hud').hidden = !unlocked;
  $('#nav').hidden = !unlocked;
  document.body.classList.toggle('has-nav', unlocked);
  if (!unlocked) {
    $('#banner').hidden = true;
    return;
  }
  drawAvatar($('#hud-avatar'), state.avatar, 3);
  const p = $('#hud-progress');
  p.textContent = `${goalDone()}/${goalTotal()}`;
  p.setAttribute('aria-label', `${goalDone()}/${goalTotal()} found. ${progressText()}. Open Quest Log.`);

  const banner = $('#banner');
  const found = Object.keys(state.found).length;
  if (!S.storageAvailable()) {
    banner.innerHTML = '<strong>Warning:</strong> this browser is blocking storage (private mode?). Your progress will disappear when you close this tab. Open the quest in a normal browser window.';
    banner.hidden = false;
  } else if (found - (state.backupFoundCount || 0) >= 3) {
    banner.innerHTML = `You have ${found - (state.backupFoundCount || 0)} new finds since your last backup. <a href="#/backup">Update your backup code</a>`;
    banner.hidden = false;
  } else {
    banner.hidden = true;
  }
}

function setNav(name) {
  document.querySelectorAll('#nav a').forEach((a) => {
    if (a.dataset.nav === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

function showMain(html, { title, nav = '' } = {}) {
  stopScanner();
  closeSheet();
  $('#map-wrap').hidden = true;
  app.hidden = false;
  app.innerHTML = html;
  document.title = title ? `${title} | Resource Quest` : 'HS-200 Resource Quest';
  setNav(nav);
  window.scrollTo(0, 0);
  app.focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------
// Router

async function route() {
  const hash = location.hash || '';

  // QR deep links: #s=TOKEN (location code) or #t=camera (camera test).
  const scan = parseScan(hash);
  if (scan) {
    history.replaceState(null, '', '#/');
    if (scan.type === 'test') {
      if (state.unlockedAt) return renderNativeTest();
    } else {
      state.pendingToken = scan.value;
      S.save(state);
    }
  }

  renderChrome();
  if (!state.unlockedAt) return renderGate();
  if (!state.name) return renderSetup();
  if (!state.seenProtectNote) return renderProtect(true);
  if (state.pendingToken) {
    const t = state.pendingToken;
    state.pendingToken = null;
    S.save(state);
    return applyToken(t);
  }

  const [, path = '', arg = ''] = (location.hash.match(/^#\/([^/?]*)\/?([^?]*)/) || []);
  switch (path) {
    case '':
    case 'map': return renderMap();
    case 'log': return renderLog();
    case 'scan': return renderScan();
    case 'found': return renderFound(arg);
    case 'info': return renderInfo(arg);
    case 'setup-check': return renderKickoff();
    case 'me': return renderMe();
    case 'backup': return renderBackup();
    case 'restore': return renderRestore();
    case 'professor': return arg ? renderProfessorFound(arg) : renderProfessorTask();
    case 'alt': return arg ? renderAltQuestion(arg) : renderAltUnlock();
    case 'done': return renderDone();
    case 'protect': return renderProtect(false);
    case 'privacy': return renderPrivacy();
    default: return renderMap();
  }
}

// ---------------------------------------------------------------------------
// Gate, setup, first-run notes

function renderGate() {
  const fromScan = freshArrivalViaScan || !!state.pendingToken;
  showMain(`
    <div class="card dark">
      <h1>HS-200<br>RESOURCE QUEST</h1>
      <p>Explore campus, find NAU student resources, and scan their QR codes to fill your Quest Log.</p>
    </div>
    ${fromScan ? `<div class="warn"><strong>You opened a Resource Quest QR code.</strong> This browser hasn't been used for the quest yet.
      If you already started the quest in a different browser or app, open it there and use its <strong>Scan</strong> button instead.
      If this is your first time, enter the course code below. The code you scanned will count after you finish setup.</div>` : ''}
    <form id="gate-form" class="card" novalidate>
      <label for="access">Course code</label>
      <input id="access" class="code-input" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" required aria-describedby="access-hint access-err">
      <p id="access-hint" class="hint">Your instructor gives you this code.</p>
      <div id="access-err" role="alert"></div>
      <div class="btn-row"><button class="btn btn-primary btn-block" type="submit">Unlock</button></div>
    </form>
    <div class="note"><strong>Privacy:</strong> ${esc(PRIVACY_TEXT)}</div>
    <p class="muted">The course code keeps casual visitors out; it is not a security system.</p>
  `, { title: 'Unlock' });

  $('#gate-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = $('#access').value;
    const ok = (await accessHash(config.salts.access, val)) === config.accessCodeHash;
    if (!ok) {
      $('#access-err').innerHTML = '<p class="error">That code didn\'t work. Check it with your instructor and try again.</p>';
      $('#access').setAttribute('aria-invalid', 'true');
      return;
    }
    state.unlockedAt = new Date().toISOString();
    save();
    try { await navigator.storage?.persist?.(); } catch { /* optional */ }
    route();
  });
}

function avatarEditorHTML() {
  const groups = Object.keys(OPTIONS).map((key) => {
    const opts = OPTIONS[key].map((o, i) => `
      <label class="opt"><input type="radio" name="av-${key}" value="${i}" ${state.avatar[key] === i ? 'checked' : ''}>
        <span>${o.color ? `<i class="swatch" style="background:${o.color}" aria-hidden="true"></i>` : ''}${esc(o.label)}</span></label>`).join('');
    return `<fieldset class="opts"><legend>${esc(OPTION_LABELS[key])}</legend><div class="opt-row">${opts}</div></fieldset>`;
  }).join('');
  return `
    <div class="avatar-preview"><canvas id="av-preview" width="64" height="64" role="img" aria-label="Your avatar preview"></canvas></div>
    <div class="btn-row"><button type="button" class="btn btn-small" id="av-random">Randomize</button></div>
    ${groups}`;
}

function wireAvatarEditor(onChange) {
  const preview = $('#av-preview');
  drawAvatar(preview, state.avatar, 4);
  app.querySelectorAll('.opts input').forEach((inp) => {
    inp.addEventListener('change', () => {
      const key = inp.name.replace('av-', '');
      state.avatar[key] = Number(inp.value);
      drawAvatar(preview, state.avatar, 4);
      onChange?.();
    });
  });
  $('#av-random').addEventListener('click', () => {
    state.avatar = randomAvatar();
    app.querySelectorAll('.opts input').forEach((inp) => {
      inp.checked = state.avatar[inp.name.replace('av-', '')] === Number(inp.value);
    });
    drawAvatar(preview, state.avatar, 4);
    onChange?.();
  });
}

function renderSetup() {
  showMain(`
    <h1>Create your player</h1>
    <form id="setup-form" novalidate>
      <div class="card">
        <label for="pname">Your name (as it appears in Canvas)</label>
        <input id="pname" type="text" autocomplete="name" maxlength="60" required aria-describedby="pname-hint pname-err" value="${esc(state.name)}">
        <p id="pname-hint" class="hint">Shown only on your completion certificate so your instructor can match it. Stored only on this device.</p>
        <div id="pname-err" role="alert"></div>
      </div>
      <div class="card">
        <h2>Customize your avatar</h2>
        ${avatarEditorHTML()}
      </div>
      <button class="btn btn-primary btn-block" type="submit">Start my quest</button>
    </form>
    <p class="muted" style="margin-top:16px">Already started on this phone in another browser, or got a new phone? <a href="#/restore" id="to-restore">Restore from a backup code</a>.</p>
  `, { title: 'Create your player' });
  wireAvatarEditor();
  $('#to-restore').addEventListener('click', (e) => {
    e.preventDefault();
    renderRestore();
  });
  $('#setup-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#pname').value.trim().replace(/\s+/g, ' ');
    if (name.length < 2) {
      $('#pname-err').innerHTML = '<p class="error">Please enter your name.</p>';
      $('#pname').setAttribute('aria-invalid', 'true');
      $('#pname').focus();
      return;
    }
    state.name = name;
    save();
    route();
  });
}

const PROTECT_HTML = `
  <p>Your progress lives <strong>only in this browser on this phone</strong>. You can lose it if you:</p>
  <ul class="tight">
    <li>clear your browser data or history,</li>
    <li>use private or incognito mode,</li>
    <li>switch browsers, or open the quest from inside another app (Canvas, email, social media),</li>
    <li>go about a week without opening the quest on an iPhone, or</li>
    <li>get a new phone.</li>
  </ul>
  <p><strong>To stay safe:</strong></p>
  <ul class="tight">
    <li>Always use the same browser (Safari or Chrome).</li>
    <li>Use the <strong>Scan</strong> button inside the quest, not your camera app.</li>
    <li>Open the quest at least every few days until you finish.</li>
    <li>Save your <a href="#/backup">backup code</a> after each find (email it to yourself or paste it in Notes).</li>
  </ul>`;

function renderProtect(firstRun) {
  showMain(`
    <h1>Protect your progress</h1>
    <div class="card">${PROTECT_HTML}</div>
    ${firstRun ? '<button class="btn btn-primary btn-block" id="protect-ok" type="button">Got it, show me the map</button>' : '<a class="btn" href="#/me">Back</a>'}
  `, { title: 'Protect your progress' });
  if (firstRun) {
    $('#protect-ok').addEventListener('click', () => {
      state.seenProtectNote = true;
      save();
      if (state.pendingToken) route();
      else go('#/map');
    });
  }
}

function renderPrivacy() {
  showMain(`
    <h1>Privacy</h1>
    <div class="card"><p>${esc(PRIVACY_TEXT)}</p>
    <p>What is stored on this device: your name, avatar choices, which stops you found and when, which professors' offices you found, and your setup checklist. Location (GPS) is used live to draw your avatar and is never stored.</p>
    <p>Map data &copy; OpenStreetMap contributors, available under the Open Database License.</p></div>
    <a class="btn" href="#/me">Back</a>
  `, { title: 'Privacy', nav: 'me' });
}

// ---------------------------------------------------------------------------
// Map and sheet

function renderMap() {
  stopScanner();
  app.hidden = true;
  $('#map-wrap').hidden = false;
  document.title = 'Map | Resource Quest';
  setNav('map');
  if (!mapReady) {
    initMap($('#map'), mapMeta, mapLabels);
    mapReady = true;
    wireGpsControls();
  }
  setPins(buildingGroups(), openSheet);
  refreshSize();
}

// Room plus building name, without repeating text the room line already has.
function whereText(loc) {
  const b = buildingById[loc.buildingId];
  if (!b) return loc.room;
  return /building|hall|library|center|fieldhouse|union/i.test(loc.room) ? loc.room : `${loc.room}, ${b.name}`;
}

function extraDirections(loc) {
  const b = buildingById[loc.buildingId];
  if (!loc.directions) return '';
  // Directions in the data often restate the building and address; show only the extra part.
  let d = loc.directions;
  if (b) {
    d = d.replace(new RegExp(`^[^.]*\\(Building ${b.number}\\)[^.]*\\.\\s*`), '');
    d = d.replace(new RegExp(`^${b.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^.]*\\.\\s*`), '');
  }
  return d.trim();
}

function locationCardHTML(loc, { compact = false } = {}) {
  if (loc.noQr) {
    return `
    <div class="log-item">
      <div aria-hidden="true" class="info-mark pixel">i</div>
      <div>
        <h3>${esc(loc.name)}</h3>
        <p><span class="status bonus">Info only: no QR code</span></p>
        <p><strong>Where:</strong> ${esc(whereText(loc))}</p>
        ${compact ? '' : `<p>${esc(loc.summary)}</p>`}
        <div class="btn-row"><a class="btn btn-small" href="#/info/${loc.id}">Details</a><a class="btn btn-small" href="${esc(loc.website)}" target="_blank" rel="noopener noreferrer">Check website</a></div>
      </div>
    </div>`;
  }
  const found = isFound(loc.id);
  const req = required().includes(loc.id);
  const statusHTML = found
    ? `<span class="status found">&#10003; Found ${esc(fmtDate(state.found[loc.id].at))}</span>`
    : req ? '<span class="status todo">To find</span>' : OPTIONAL_STATUS;
  const action = found ? '' : state.altRoute
    ? `<a class="btn btn-small btn-blue" href="#/alt/${loc.id}">Answer question</a>`
    : loc.kind === 'task'
      ? '<a class="btn btn-small btn-primary" href="#/professor">How to find it</a>'
      : '<a class="btn btn-small btn-primary" href="#/scan">Scan QR</a>';
  const details = loc.kind === 'task' ? '#/professor' : `#/info/${loc.id}`;
  return `
    <div class="log-item ${found ? 'is-found' : ''}">
      <div>${found ? chestOpen() : chestClosed()}</div>
      <div>
        <h3>${esc(loc.name)}</h3>
        <p>${statusHTML}</p>
        <p><strong>Where:</strong> ${esc(whereText(loc))}</p>
        ${compact ? '' : `<p>${esc(loc.summary)}</p>`}
        ${loc.kind === 'task' ? professorListHTML() : ''}
        <div class="btn-row">${loc.kind === 'task' && action && !state.altRoute ? '' : `<a class="btn btn-small" href="${details}">Details</a>`}${action}</div>
      </div>
    </div>`;
}

let sheetReturnFocus = null;

function openSheet(group) {
  const b = group.building;
  sheetReturnFocus = document.activeElement;
  $('#sheet-body').innerHTML = `
    <h2 id="sheet-title">${esc(b.name)}</h2>
    <p class="muted">${b.number ? `Building ${esc(b.number)} &middot; ` : ''}${esc(b.address)} &middot; ${group.total ? `${group.foundCount} of ${group.total} found` : 'Information only'}</p>
    ${group.locations.map((l) => locationCardHTML(l, { compact: true })).join('')}`;
  $('#sheet').hidden = false;
  $('#sheet-close').focus();
}

function closeSheet() {
  if ($('#sheet').hidden) return;
  $('#sheet').hidden = true;
  if (sheetReturnFocus && document.contains(sheetReturnFocus)) sheetReturnFocus.focus();
}

function setGpsStatus({ kind, text, html }) {
  const el = $('#gps-status');
  el.hidden = !text && !html;
  if (html) el.innerHTML = html;
  else el.textContent = text || '';
  el.dataset.kind = kind || '';
}

// Steps to allow location, specific to the student's browser and phone.
function gpsSteps(info) {
  const site = '<strong>healthprof.github.io</strong>';
  const phoneLoc = '<li>Phone location is on: <strong>Settings &gt; Location &gt; Use location</strong>.</li>';
  const reload = '<li>Reload the page, tap <strong>GPS</strong>, and choose <strong>Allow</strong> if the browser asks.</li>';
  const appPerm = (app) => `<li>${app} may use location: phone <strong>Settings &gt; Apps &gt; ${app} &gt; Permissions &gt; Location</strong>, choose <strong>Allow only while using the app</strong>, and turn on <strong>Use precise location</strong>.</li>`;
  if (info.isIOS) {
    const app = info.name === 'Safari' || info.name === 'your browser' ? null : info.name;
    return `<p><strong>iPhone${app ? ` (${app})` : ' (Safari)'}:</strong></p><ol class="tight">
      <li><strong>Settings &gt; Privacy &amp; Security &gt; Location Services</strong> is on.</li>
      <li>In that list, ${app ? `<strong>${app}</strong>` : '<strong>Safari Websites</strong>'} is set to <strong>While Using the App</strong> (or <strong>Ask Next Time</strong>).</li>
      ${app ? '' : '<li>In Safari, open the page menu in the address bar, choose <strong>Website Settings</strong>, and set <strong>Location</strong> to <strong>Allow</strong> or <strong>Ask</strong>.</li>'}
      ${reload}</ol>`;
  }
  if (info.isAndroid && info.name === 'Firefox') {
    return `<p><strong>Android (Firefox):</strong></p><ol class="tight">
      ${appPerm('Firefox')}
      <li>In Firefox, tap the <strong>&#8942;</strong> menu, then <strong>Settings &gt; Site permissions &gt; Location</strong> and choose <strong>Ask to allow</strong>. Then go back to <strong>Site permissions &gt; Exceptions</strong>; if ${site} is listed, tap it and clear its permissions.</li>
      ${phoneLoc}${reload}</ol>`;
  }
  if (info.isAndroid && info.name === 'Samsung Internet') {
    return `<p><strong>Android (Samsung Internet):</strong></p><ol class="tight">
      ${appPerm('Samsung Internet')}
      <li>In Samsung Internet, open the menu, then <strong>Settings &gt; Sites and downloads &gt; Site permissions &gt; Location</strong> (names vary a little by version). If ${site} is blocked, allow or remove it.</li>
      ${phoneLoc}${reload}</ol>`;
  }
  if (info.isAndroid && (info.name === 'Chrome' || info.name === 'Edge')) {
    return `<p><strong>Android (${info.name}):</strong></p><ol class="tight">
      ${appPerm(info.name)}
      <li>In ${info.name}, tap the <strong>&#8942;</strong> or <strong>&#8230;</strong> menu, then <strong>Settings &gt; Site settings</strong> (or <strong>Site permissions</strong>) <strong>&gt; Location</strong>. Turn location on for sites, and if ${site} is blocked, tap it and choose <strong>Allow</strong>.</li>
      ${phoneLoc}${reload}</ol>`;
  }
  return `<p><strong>${info.isAndroid ? 'Android' : 'This device'} (${esc(info.name)}):</strong></p><ol class="tight">
      ${info.isAndroid ? appPerm('your browser app') : ''}
      <li>In your browser's settings, find <strong>Site permissions</strong> (or <strong>Privacy</strong>) <strong>&gt; Location</strong>, and allow ${site}.</li>
      ${info.isAndroid ? phoneLoc : ''}${reload}</ol>`;
}

function gpsHelpHTML(detail) {
  const info = browserInfo();
  return `<p><strong>Location is blocked</strong>, so GPS turned off. It looks like you are using <strong>${esc(info.name)}</strong> on ${esc(info.device)}.</p>
    ${gpsSteps(info)}
    <p class="muted">Quick check: if it still won't work, try opening the quest in a different browser (for example Chrome). GPS is optional; the map and Quest Log work without it.${detail ? ` Browser message: "${esc(detail)}".` : ''} App version ${APP_VERSION}.</p>
    <div class="btn-row"><button type="button" class="btn btn-small btn-primary" id="gps-retry">Try again</button><button type="button" class="btn btn-small" id="gps-help-close">Close</button></div>`;
}

function showGpsHelp(detail) {
  setGpsStatus({ kind: 'error', html: gpsHelpHTML(detail) });
  $('#gps-retry')?.addEventListener('click', () => turnGpsOn());
  $('#gps-help-close')?.addEventListener('click', () => setGpsStatus({ text: '' }));
}

async function turnGpsOn({ auto = false } = {}) {
  if (!gpsSupported() || gpsOn) return;
  const perm = await gpsPermission();
  if (perm === 'denied') {
    if (!auto) showGpsHelp('permission state: denied');
    return;
  }
  if (!auto && !state.gpsExplained && !state.gpsEnabled) {
    const ok = confirm('Turn on GPS?\n\nYour location is used only on this device to show your avatar on the map. It is never saved or sent anywhere. Your browser will ask for permission.');
    if (!ok) return;
  }
  state.gpsExplained = true;
  state.gpsEnabled = true;
  save();
  gpsOn = startGps(state.avatar, (s) => {
    if (s.kind === 'error' && s.code === 1) {
      gpsOn = false;
      stopGps();
      syncGpsButtons();
      showGpsHelp(s.detail);
      return;
    }
    setGpsStatus(s);
    if (s.kind === 'ok' && !state.kickoffChecks.gps) {
      state.kickoffChecks.gps = true;
      S.save(state);
    }
  });
  syncGpsButtons();
}

function turnGpsOff() {
  stopGps();
  gpsOn = false;
  state.gpsEnabled = false;
  save();
  setGpsStatus({ text: '' });
  syncGpsButtons();
}

function wireGpsControls() {
  const toggle = $('#gps-toggle');
  const center = $('#gps-center');
  if (!gpsSupported()) {
    toggle.disabled = true;
    toggle.textContent = 'GPS unavailable';
    return;
  }
  toggle.addEventListener('click', () => (gpsOn ? turnGpsOff() : turnGpsOn()));
  center.addEventListener('click', () => {
    if (!centerOnMe()) setGpsStatus({ kind: 'info', text: 'Still finding your location...' });
  });
  // If the student fixes the permission in settings and comes back, start automatically.
  onGpsPermissionChange((perm) => {
    if (perm === 'granted' && state.gpsEnabled && !gpsOn) turnGpsOn({ auto: true });
  });
  // Resume GPS after a reload if the student had it on and the browser still allows it.
  if (state.gpsEnabled) {
    gpsPermission().then((perm) => {
      if (perm === 'granted') turnGpsOn({ auto: true });
    });
  }
}

function syncGpsButtons() {
  const toggle = $('#gps-toggle');
  toggle.textContent = gpsOn ? 'GPS: On' : 'GPS: Off';
  toggle.setAttribute('aria-pressed', String(gpsOn));
  $('#gps-center').hidden = !gpsOn;
}

// ---------------------------------------------------------------------------
// Quest Log and info

function renderLog() {
  const total = goalTotal();
  const done = goalDone();
  const groups = CATEGORIES.map((c) => {
    const locs = data.locations.filter((l) => l.category === c.id);
    if (!locs.length) return '';
    return `<section class="log-group"><h2>${esc(c.label)}</h2>${locs.map((l) => locationCardHTML(l)).join('')}</section>`;
  }).join('');
  showMain(`
    <h1>Quest Log</h1>
    <p><strong>${esc(progressText())}.</strong>${isComplete() ? ' <a href="#/done">See your certificate</a>.' : ''}</p>
    ${optionalNeeded() ? `<p>To earn your certificate, find every required stop (marked "To find") and any ${optionalNeeded()} optional stops you choose. Info-only stops do not count.</p>` : ''}
    <div class="progress-bar" role="img" aria-label="${done} of ${total} found"><div style="width:${total ? Math.round((100 * done) / total) : 0}%"></div></div>
    ${groups}
  `, { title: 'Quest Log', nav: 'log' });
}

function infoBodyHTML(loc) {
  const b = buildingById[loc.buildingId];
  return `
    ${b?.number ? `<p><strong>Building:</strong> ${esc(b.name)} (Building ${esc(b.number)}), ${esc(b.address)}</p>` : ''}
    <p><strong>Where:</strong> ${esc(loc.room)}</p>
    ${extraDirections(loc) ? `<p>${esc(extraDirections(loc))}</p>` : ''}
    <p>${esc(loc.summary)}</p>
    ${loc.services?.length ? `<h3>What they offer</h3><ul class="tight">${loc.services.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
    ${loc.whyItMatters ? `<h3>Why it matters</h3><p>${esc(loc.whyItMatters)}</p>` : ''}
    ${loc.website || loc.phone ? `<h3>Contact</h3><ul class="tight">
      ${loc.website ? `<li><a href="${esc(loc.website)}" target="_blank" rel="noopener noreferrer">Official website (opens nau.edu)</a></li>` : ''}
      ${loc.phone ? `<li>Phone: <a href="tel:${esc(loc.phone.replace(/[^0-9+]/g, ''))}">${esc(loc.phone)}</a></li>` : ''}</ul>` : ''}
    ${loc.needsVerification ? '<p class="muted">Details were gathered from nau.edu and may change. Check the official website for current hours.</p>' : ''}`;
}

function renderInfo(id) {
  const loc = locById[id];
  if (!loc) return renderLog();
  if (loc.kind === 'task') return renderProfessorTask();
  if (loc.noQr) {
    showMain(`
    <h1>${esc(loc.name)}</h1>
    <p><span class="status bonus">Info only: no QR code</span></p>
    <div class="note"><strong>There is nothing to scan here,</strong> and it does not count toward your certificate. Details can change, so check the <a href="${esc(loc.website)}" target="_blank" rel="noopener noreferrer">official website</a> before you go.</div>
    <div class="card">${infoBodyHTML(loc)}</div>
    <div class="btn-row"><a class="btn" href="#/log">Quest Log</a><a class="btn" href="#/map">Map</a></div>
  `, { title: loc.name, nav: 'log' });
    return;
  }
  const found = isFound(id);
  showMain(`
    <h1>${esc(loc.name)}</h1>
    <p>${found ? `<span class="status found">&#10003; Found ${esc(fmtDate(state.found[id].at))}</span>` : required().includes(id) ? '<span class="status todo">To find</span>' : OPTIONAL_STATUS}</p>
    <div class="card">${infoBodyHTML(loc)}</div>
    <div class="btn-row">
      ${found ? '' : state.altRoute ? `<a class="btn btn-blue" href="#/alt/${id}">Answer question</a>` : '<a class="btn btn-primary" href="#/scan">Scan QR</a>'}
      <a class="btn" href="#/log">Quest Log</a><a class="btn" href="#/map">Map</a>
    </div>
  `, { title: loc.name, nav: 'log' });
}

// ---------------------------------------------------------------------------
// Scanning

async function applyToken(token) {
  const h = await tokenHash(config.salts.token, token);
  const prof = professors.find((p) => p.tokenHash === h);
  if (prof && locById.professor) return recordProfessor(prof);
  const loc = data.locations.find((l) => l.tokenHash && l.tokenHash === h);
  if (!loc) {
    showMain(`
      <h1>Hmm...</h1>
      <div class="card"><p class="error">That code isn't active for this quest. It may be from a different semester, or it may have been typed wrong.</p>
      <p>Check the code and try again. If a sign looks damaged or out of date, let your instructor know.</p></div>
      <div class="btn-row"><a class="btn btn-primary" href="#/scan">Try again</a><a class="btn" href="#/map">Map</a></div>
    `, { title: 'Code not recognized' });
    return;
  }
  const isNew = markFound(loc.id, 'qr');
  go(`#/found/${loc.id}${isNew ? '' : '?again'}`);
}

// ---------------------------------------------------------------------------
// "Find My Professor's Office": any participating professor counts. The name is
// kept on this device so it can be shown on the certificate.

function recordProfessor(prof) {
  const again = state.professors.some((p) => p.id === prof.id);
  if (!again) {
    state.professors.push({ id: prof.id, name: prof.name, at: new Date().toISOString() });
    save();
  }
  markFound('professor', 'qr');
  go(`#/professor/${prof.id}${again ? '?again' : ''}`);
}

function professorListHTML() {
  if (!state.professors.length) return '';
  return `<p><strong>Offices found:</strong> ${state.professors.map((p) => (professors.some((x) => x.id === p.id)
    ? `<a href="#/professor/${esc(p.id)}">${esc(p.name)}</a>` : esc(p.name))).join(', ')}</p>`;
}

function renderProfessorTask() {
  const loc = locById.professor;
  if (!loc) return renderLog();
  const req = required().includes('professor');
  showMain(`
    <h1>${esc(loc.name)}</h1>
    <p>${isFound('professor') ? '<span class="status found">&#10003; Found</span>' : req ? '<span class="status todo">To find</span>' : OPTIONAL_STATUS}</p>
    ${professorListHTML()}
    <div class="card">
      <p>This stop is not on the map, because every professor's office is different. Finding it is the quest!</p>
      <ol class="tight">
        <li><strong>Look it up.</strong> Check your course's <strong>Canvas</strong> shell first (try the syllabus or home page). You can also search your professor's name in the <a href="${esc(loc.website)}" target="_blank" rel="noopener noreferrer">NAU directory</a>, but not every professor lists an office there.</li>
        <li><strong>Go there.</strong> Note the building and room number. Office hours are a good time to go, so you can say hello.</li>
        <li><strong>Scan the QR code</strong> at the office to see some quick facts about your professor. Their name will be added to your certificate.</li>
      </ol>
      <h3>Why it matters</h3><p>${esc(loc.whyItMatters)}</p>
    </div>
    <div class="note">No QR code at the door? Your professor may not be taking part yet. Ask your instructor.</div>
    <div class="btn-row">
      ${state.altRoute && !isFound('professor') ? '<a class="btn btn-blue" href="#/alt/professor">Answer question</a>' : '<a class="btn btn-primary" href="#/scan">Scan QR</a>'}
      <a class="btn" href="#/log">Quest Log</a><a class="btn" href="#/map">Map</a>
    </div>
  `, { title: loc.name, nav: 'log' });
}

function renderProfessorFound(idWithQuery) {
  const id = idWithQuery.split('?')[0];
  const p = professors.find((x) => x.id === id);
  // Facts unlock by scanning, so an unscanned link shows the instructions.
  if (!p || !state.professors.some((x) => x.id === id)) return renderProfessorTask();
  const again = /\?again/.test(location.hash);
  const newFinds = Object.keys(state.found).length - (state.backupFoundCount || 0);
  showMain(`
    <div class="item-get">
      <div class="pixel">${again ? 'ALREADY FOUND!' : 'PROFESSOR FOUND!'}</div>
      <div class="sprite-big">${star()}</div>
      <p style="font-size:20px;font-weight:700;margin:0">${esc(p.name)}</p>
      <p style="margin:6px 0 0">${esc(progressText())}</p>
    </div>
    <div class="card">
      <h2>Quick facts</h2>
      <p><strong>${esc(p.title)}</strong>${p.department ? `<br>${esc(p.department)}` : ''}${p.pronouns ? `<br>Pronouns: ${esc(p.pronouns)}` : ''}</p>
      ${p.facts.map((f) => `<h3>${esc(f.label)}</h3><p>${esc(f.text)}</p>`).join('')}
      <h3>Contact</h3><ul class="tight">
        ${p.office ? `<li>Office: ${esc(p.office)}</li>` : ''}
        ${p.email ? `<li>Email: <a href="mailto:${esc(p.email)}">${esc(p.email)}</a></li>` : ''}
        ${p.phone ? `<li>Phone: <a href="tel:${esc(p.phone.replace(/[^0-9+]/g, ''))}">${esc(p.phone)}</a></li>` : ''}
        <li><a href="${esc(p.source)}" target="_blank" rel="noopener noreferrer">Full profile in the NAU directory</a></li></ul>
      <p class="muted">From the public NAU directory and the professor${p.pulledOn ? `, ${esc(p.pulledOn)}` : ''}.</p>
    </div>
    ${isComplete() ? '<div class="card dark"><h2>QUEST COMPLETE!</h2><p>You found everything you need for your certificate.</p><a class="btn btn-primary" href="#/done">See your certificate</a></div>' : ''}
    ${newFinds > 0 ? `<div class="note">Keep your progress safe: <a href="#/backup">update your backup code</a> (${newFinds} new since your last backup).</div>` : ''}
    <div class="btn-row"><a class="btn" href="#/map">Back to map</a><a class="btn" href="#/log">Quest Log</a></div>
  `, { title: again ? 'Already found' : 'Professor found!', nav: 'log' });
  if (!again) announce(`Found the office of ${p.name}. ${progressText()}.`);
}

function renderScan() {
  showMain(`
    <h1>Scan a QR code</h1>
    ${cameraSupported() ? `
      <div class="scanner"><video id="scan-video" muted playsinline aria-label="Camera view"></video><div class="frame"></div><div class="scan-msg" id="scan-msg" role="status">Starting camera...</div></div>
      <p class="hint" style="text-align:center">Hold the QR code inside the dashed box.</p>` : ''}
    <div id="scan-err" role="alert"></div>
    <form id="manual-form" class="card" novalidate>
      <label for="manual">Or type the code under the QR code</label>
      <input id="manual" class="code-input" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXX-XXX">
      <div class="btn-row"><button class="btn btn-primary" type="submit">Submit code</button></div>
    </form>
  `, { title: 'Scan', nav: 'scan' });

  const handleText = (text) => {
    const r = parseScan(text);
    stopScanner();
    if (!r) {
      $('#scan-err').innerHTML = '<p class="error">That QR code isn\'t a Resource Quest code.</p><button class="btn btn-small" id="rescan" type="button">Scan again</button>';
      $('#rescan')?.addEventListener('click', () => renderScan());
      return;
    }
    if (r.type === 'test') {
      state.kickoffChecks.camera = true;
      save();
      $('#scan-err').innerHTML = '<p class="success"><strong>Camera works!</strong> That was the test code, so it does not count as a find.</p><div class="btn-row"><a class="btn btn-primary" href="#/setup-check">Back to setup check</a><button class="btn" id="rescan" type="button">Scan another</button></div>';
      $('#rescan')?.addEventListener('click', () => renderScan());
      announce('Camera works. Test code scanned.');
      return;
    }
    applyToken(r.value);
  };

  const video = $('#scan-video');
  if (video) {
    startScanner(video, handleText, (msg) => {
      $('#scan-msg').textContent = 'Camera off';
      $('#scan-err').innerHTML = `<p class="error">${esc(msg)}</p>`;
    }).then(() => {
      const m = $('#scan-msg');
      if (m && m.textContent === 'Starting camera...') m.textContent = 'Looking for a QR code...';
    });
  }
  $('#manual-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = normCode($('#manual').value);
    if (code.length !== 10) {
      $('#scan-err').innerHTML = '<p class="error">Codes have 10 letters and numbers, like ABCD-123-XYZ.</p>';
      return;
    }
    stopScanner();
    applyToken(code);
  });
}

function renderNativeTest() {
  state.kickoffChecks.nativeTest = true;
  save();
  showMain(`
    <h1>Test code</h1>
    <div class="card"><p class="success">You opened the camera test code with your phone's camera app. That works, but for real finds use the <strong>Scan</strong> button inside Resource Quest so your progress stays in one place.</p></div>
    <div class="btn-row"><a class="btn btn-primary" href="#/scan">Try the Scan button</a><a class="btn" href="#/setup-check">Setup check</a></div>
  `, { title: 'Test code' });
}

function renderFound(idWithQuery) {
  const id = idWithQuery.split('?')[0];
  const loc = locById[id];
  if (!loc) return renderMap();
  const again = /\?again/.test(location.hash);
  const kickoff = loc.kind === 'kickoff';
  const newFinds = Object.keys(state.found).length - (state.backupFoundCount || 0);
  showMain(`
    <div class="item-get">
      <div class="pixel">${again ? 'ALREADY FOUND!' : kickoff ? 'QUEST STARTED!' : 'ITEM GET!'}</div>
      <div class="sprite-big">${kickoff ? star() : chestOpen()}</div>
      <p style="font-size:20px;font-weight:700;margin:0">${esc(loc.name)}</p>
      <p style="margin:6px 0 0">${esc(progressText())}</p>
    </div>
    ${kickoff ? `
      <div class="card"><p>${esc(loc.summary)}</p>
      <a class="btn btn-primary btn-block" href="#/setup-check">Run the setup check</a></div>` : `
      <div class="card">${infoBodyHTML(loc)}</div>`}
    ${isComplete() ? '<div class="card dark"><h2>QUEST COMPLETE!</h2><p>You found everything you need for your certificate.</p><a class="btn btn-primary" href="#/done">See your certificate</a></div>' : ''}
    ${!kickoff && newFinds > 0 ? `<div class="note">Keep your progress safe: <a href="#/backup">update your backup code</a> (${newFinds} new since your last backup).</div>` : ''}
    <div class="btn-row"><a class="btn" href="#/map">Back to map</a><a class="btn" href="#/log">Quest Log</a></div>
  `, { title: again ? 'Already found' : 'Found!' });
  if (!again) announce(`${kickoff ? 'Quest started' : 'Found'}: ${loc.name}. ${progressText()}.`);
}

// ---------------------------------------------------------------------------
// Kickoff setup check

function renderKickoff() {
  const info = browserInfo();
  const c = state.kickoffChecks;
  const storageOk = S.storageAvailable();
  const item = (key, title, body, { auto = false, optional = false } = {}) => `
    <li class="${c[key] ? 'done' : ''}">
      <div class="check-head">
        <input type="checkbox" id="chk-${key}" data-key="${key}" ${c[key] ? 'checked' : ''} ${auto ? 'disabled' : ''}>
        <label for="chk-${key}">${title}${optional ? ' <span class="muted">(optional)</span>' : ''}</label>
      </div>
      <div style="margin-top:8px">${body}</div>
    </li>`;
  showMain(`
    <h1>Setup check</h1>
    <p>Do these now so your progress is safe for the rest of the quest.</p>
    <ol class="checklist">
      ${item('browser', '1. I am using my main browser, and I will use it for the whole quest', `
        <p>It looks like you are using <strong>${esc(info.name)}</strong> on ${esc(info.device)}${info.standalone ? ' (Home Screen app)' : ''}.</p>
        ${info.inApp ? '<p class="error">This looks like a browser <strong>inside another app</strong> (for example Canvas, email, or social media). Progress saved here can disappear. Copy the quest link and open it in Safari or Chrome instead.</p>' : ''}`)}
      ${item('private', '2. I am not in private or incognito mode', storageOk
        ? '<p>We can\'t always detect this. In Safari, the address bar is dark/black in Private mode. In Chrome, look for the Incognito icon. If you are in private mode, switch to a normal tab and start again.</p>'
        : '<p class="error">This browser is blocking storage, which usually means private mode. Your progress will NOT be saved. Open the quest in a normal tab.</p>')}
      ${item('camera', '3. The Scan button works', `
        <p>Tap below, then scan the small <strong>camera test code</strong> your instructor shows.</p>
        <a class="btn btn-small btn-primary" href="#/scan">Test the Scan button</a>`, { auto: true })}
      ${item('backup', '4. I saved my backup code', `
        <p>Your backup code can restore your progress in another browser or on a new phone.</p>
        <a class="btn btn-small" href="#/backup">Get my backup code</a>`, { auto: true })}
      ${item('homescreen', '5. Add the quest to my Home Screen', `
        ${info.isIOS ? `<p><strong>iPhone:</strong> In Safari, tap Share, then "Add to Home Screen."</p>
          <p class="warn">On iPhone, the Home Screen version keeps its <strong>own separate progress</strong>. If you add it, open the quest from the Home Screen icon from now on and restore your backup code there once.</p>` :
          '<p><strong>Android/Chrome:</strong> tap the menu (three dots), then "Add to Home screen" or "Install app."</p>'}`, { optional: true })}
      ${item('gps', '6. Try GPS on the map', `
        <p>Optional. Shows your avatar on the map. Your location stays on this device and is never saved.</p>
        <a class="btn btn-small" href="#/map">Open map</a>`, { auto: true, optional: true })}
    </ol>
    <details><summary>Having trouble?</summary>
      <ul class="tight">
        <li><strong>Camera won't start:</strong> allow camera access for this site in your browser settings (iPhone: Settings &gt; Safari &gt; Camera; Android: tap the lock icon by the address). You can always type the code printed under each QR code.</li>
        <li><strong>Scanning with the camera app opened a different browser:</strong> close that tab, go back to the browser where you started, and use the Scan button there.</li>
        <li><strong>"Code isn't active":</strong> retype it carefully (letters O and 0, I and 1 are treated the same).</li>
        <li><strong>Lost progress:</strong> open the quest, enter the course code, then choose "Restore from a backup code."</li>
        <li><strong>GPS is far off:</strong> normal indoors. GPS is optional; you can turn it off.</li>
        <li><strong>No smartphone or can't walk campus:</strong> talk to your instructor about the alternate route.</li>
      </ul>
    </details>
    <div class="btn-row"><a class="btn btn-primary" href="#/map">Go to map</a><a class="btn" href="#/protect">Protect your progress</a></div>
  `, { title: 'Setup check' });
  app.querySelectorAll('.checklist input[type=checkbox]:not([disabled])').forEach((cb) => {
    cb.addEventListener('change', () => {
      state.kickoffChecks[cb.dataset.key] = cb.checked;
      save();
      cb.closest('li').classList.toggle('done', cb.checked);
    });
  });
}

// ---------------------------------------------------------------------------
// Me, backup, restore

function renderMe() {
  showMain(`
    <h1>Me</h1>
    <div class="card">
      <label for="me-name">Name (as it appears in Canvas)</label>
      <input id="me-name" type="text" maxlength="60" value="${esc(state.name)}" aria-describedby="me-name-hint">
      <p class="hint" id="me-name-hint">Your completion code depends on your name, so use the same spelling as Canvas.</p>
    </div>
    <div class="card"><h2>Avatar</h2>${avatarEditorHTML()}</div>
    <div class="card">
      <h2>Keep progress safe</h2>
      <div class="btn-row"><a class="btn btn-primary" href="#/backup">Backup code</a><a class="btn" href="#/restore">Restore</a></div>
      <div class="btn-row"><a class="btn" href="#/setup-check">Setup check</a><a class="btn" href="#/protect">Protect your progress</a></div>
    </div>
    <div class="card">
      <h2>More</h2>
      <div class="btn-row">
        <a class="btn" href="#/done">Certificate</a>
        <a class="btn" href="#/alt">${state.altRoute ? 'Alternate route: on' : 'Alternate route code'}</a>
        <a class="btn" href="#/privacy">Privacy</a>
      </div>
      <div class="btn-row"><button class="btn btn-danger" id="reset" type="button">Erase all my data</button></div>
      <p class="muted" id="app-version">App version ${APP_VERSION}</p>
    </div>
  `, { title: 'Me', nav: 'me' });
  wireAvatarEditor(() => {
    save();
    updateAvatarIcon(state.avatar);
  });
  $('#me-name').addEventListener('change', (e) => {
    const v = e.target.value.trim().replace(/\s+/g, ' ');
    if (v.length >= 2) {
      state.name = v;
      save();
      announce('Name saved.');
    }
  });
  $('#reset').addEventListener('click', () => {
    if (!confirm('Erase your name, avatar, and all progress from this device? This cannot be undone unless you saved a backup code.')) return;
    stopGps();
    gpsOn = false;
    syncGpsButtons();
    setGpsStatus({ text: '' });
    S.reset();
    state = S.load();
    go('#/');
  });
}

function renderBackup() {
  const code = S.exportCode(state);
  showMain(`
    <h1>Backup code</h1>
    <div class="card">
      <p>This code holds your name, avatar, and finds. Save it somewhere safe: email it to yourself or paste it into your Notes app. A screenshot is not enough, because the code is long.</p>
      <label for="backup-code">Your backup code (${Object.keys(state.found).length} finds)</label>
      <textarea id="backup-code" readonly>${esc(code)}</textarea>
      <div class="btn-row">
        <button class="btn btn-primary" id="copy" type="button">Copy</button>
        ${navigator.share ? '<button class="btn" id="share" type="button">Share / email</button>' : ''}
        <button class="btn" id="saved" type="button">I saved it</button>
      </div>
      <div id="backup-msg" role="status"></div>
    </div>
    <a class="btn" href="#/me">Back</a>
  `, { title: 'Backup code', nav: 'me' });
  const markSaved = (msg) => {
    state.backupFoundCount = Object.keys(state.found).length;
    state.kickoffChecks.backup = true;
    save();
    $('#backup-msg').innerHTML = `<p class="success">${esc(msg)}</p>`;
  };
  $('#copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code);
      markSaved('Copied! Now paste it somewhere safe.');
    } catch {
      $('#backup-code').select();
      $('#backup-msg').innerHTML = '<p class="warn">Copy was blocked. The code is selected; use your phone\'s Copy option.</p>';
    }
  });
  $('#share')?.addEventListener('click', async () => {
    try {
      await navigator.share({ title: 'Resource Quest backup code', text: code });
      markSaved('Shared. Keep it somewhere safe.');
    } catch { /* cancelled */ }
  });
  $('#saved').addEventListener('click', () => markSaved('Great. Update it again after a few more finds.'));
}

function renderRestore() {
  showMain(`
    <h1>Restore progress</h1>
    <form class="card" id="restore-form" novalidate>
      <label for="restore-code">Paste your backup code</label>
      <textarea id="restore-code" autocomplete="off" spellcheck="false" placeholder="NQ1...."></textarea>
      <div id="restore-msg" role="alert"></div>
      <div class="btn-row"><button class="btn btn-primary" type="submit">Restore</button></div>
    </form>
    <p class="muted">Restoring replaces whatever is saved in this browser right now.</p>
    <a class="btn" href="#/me">Back</a>
  `, { title: 'Restore' });
  $('#restore-form').addEventListener('submit', (e) => {
    e.preventDefault();
    let next;
    try {
      next = S.importCode($('#restore-code').value);
    } catch (err) {
      $('#restore-msg').innerHTML = `<p class="error">${esc(err.message)}</p>`;
      return;
    }
    const currentFinds = Object.keys(state.found).length;
    if (currentFinds > 0 && !confirm(`This browser already has ${currentFinds} finds. Replace them with the ${Object.keys(next.found).length} finds in the backup code?`)) return;
    // Keep finds from both, so nothing is lost when merging two browsers.
    for (const [id, v] of Object.entries(state.found)) if (!next.found[id]) next.found[id] = v;
    for (const p of state.professors) if (!next.professors.some((x) => x.id === p.id)) next.professors.push(p);
    next.unlockedAt = state.unlockedAt || next.unlockedAt;
    if (isCompleteFor(next) && !next.completedAt) next.completedAt = new Date().toISOString();
    state = next;
    save();
    $('#restore-msg').innerHTML = `<p class="success">Restored ${Object.keys(state.found).length} finds for ${esc(state.name)}.</p>`;
    setTimeout(() => go('#/log'), 900);
  });
}

// ---------------------------------------------------------------------------
// Alternate route

function renderAltUnlock() {
  showMain(`
    <h1>Alternate route</h1>
    <div class="card">
      <p>If walking campus isn't possible for you, your instructor can give you an alternate-route code. With it, each stop is completed by reading about the resource and answering one question.</p>
      ${state.altRoute ? '<p class="success">Alternate route is <strong>on</strong> for you. Open any stop in the Quest Log and choose "Answer question."</p>' : `
      <form id="alt-form" novalidate>
        <label for="alt-code">Alternate-route code</label>
        <input id="alt-code" class="code-input" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="alt-hint">
        <p class="hint" id="alt-hint">This code is tied to your name: <strong>${esc(state.name)}</strong>. Your name must match what your instructor used.</p>
        <div id="alt-msg" role="alert"></div>
        <div class="btn-row"><button class="btn btn-primary" type="submit">Turn on alternate route</button></div>
      </form>`}
    </div>
    <a class="btn" href="#/me">Back</a>
  `, { title: 'Alternate route', nav: 'me' });
  $('#alt-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const expected = await altUnlockCode(config, state.name);
    if (normCode($('#alt-code').value) !== normCode(expected)) {
      $('#alt-msg').innerHTML = '<p class="error">That code doesn\'t match your name. Check that your name is spelled exactly as your instructor has it (Me &gt; Name), then try again.</p>';
      return;
    }
    state.altRoute = true;
    save();
    renderAltUnlock();
    announce('Alternate route turned on.');
  });
}

function seededOrder(id, n) {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const idx = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx;
}

function renderAltQuestion(id) {
  const loc = locById[id];
  if (!loc || loc.noQr || !loc.altQuestion) return renderLog();
  if (!state.altRoute) return renderAltUnlock();
  if (isFound(id)) return renderInfo(id);
  const q = loc.altQuestion;
  const order = seededOrder(id, q.choices.length);
  showMain(`
    <h1>${esc(loc.name)}</h1>
    <div class="card">${loc.kind === 'kickoff' ? `<p>${esc(loc.summary)}</p>` : infoBodyHTML(loc)}</div>
    <form class="card" id="q-form" novalidate>
      <fieldset class="opts"><legend>${esc(q.prompt)}</legend>
        ${order.map((i) => `<label class="opt" style="display:block;margin:6px 0"><input type="radio" name="q" value="${i}"><span style="width:100%;justify-content:flex-start">${esc(q.choices[i])}</span></label>`).join('')}
      </fieldset>
      <div id="q-msg" role="alert"></div>
      <div class="btn-row"><button class="btn btn-primary" type="submit">Check answer</button></div>
    </form>
  `, { title: loc.name, nav: 'log' });
  $('#q-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const pick = app.querySelector('input[name=q]:checked');
    if (!pick) {
      $('#q-msg').innerHTML = '<p class="error">Choose an answer first.</p>';
      return;
    }
    if (Number(pick.value) !== q.answerIndex) {
      $('#q-msg').innerHTML = '<p class="error">Not quite. Re-read the information above (or the official website) and try again.</p>';
      return;
    }
    markFound(id, 'alt');
    go(`#/found/${id}`);
  });
}

// ---------------------------------------------------------------------------
// Completion certificate

async function renderDone() {
  if (!isComplete()) {
    const left = required().filter((id) => !isFound(id)).map((id) => locById[id]);
    showMain(`
      <h1>Certificate</h1>
      <div class="card"><p>Your certificate unlocks when you find all ${required().length} required stops${optionalNeeded() ? ` and any ${optionalNeeded()} optional stops` : ''}. So far: ${esc(progressText())}.</p>
      <h3>Still to find</h3><ul class="tight">${left.map((l) => `<li><a href="#/info/${l.id}">${esc(l.name)}</a></li>`).join('')}
      ${optionalFoundIn(state).length < optionalNeeded() ? `<li>${optionalNeeded() - optionalFoundIn(state).length} more optional (your choice; see the <a href="#/log">Quest Log</a>)</li>` : ''}</ul></div>
      <a class="btn" href="#/log">Quest Log</a>
    `, { title: 'Certificate', nav: 'me' });
    return;
  }
  const route = state.altRoute ? 'alt' : 'qr';
  const code = await completionCode(config, state.name, route);
  const finds = required().map((id) => locById[id]);
  const extras = optionalFoundIn(state);
  showMain(`
    <div class="cert">
      <h1>QUEST<br>COMPLETE!</h1>
      <canvas id="cert-avatar" width="64" height="64" role="img" aria-label="Player avatar"></canvas>
      <p class="name">${esc(state.name)}</p>
      <p>${esc(config.courseName)} Resource Quest &middot; ${esc(config.term)}</p>
      <p>Verification code</p>
      <p class="vcode">${esc(code)}</p>
      <dl>
        <dt>Finished</dt><dd>${esc(fmtDate(state.completedAt))}</dd>
        <dt>Route</dt><dd>${route === 'alt' ? 'Alternate route' : 'Campus QR route'}</dd>
        <dt>Required</dt><dd>${finds.length} of ${finds.length}</dd>
        ${extras.length ? `<dt>Optional</dt><dd>${extras.map((l) => esc(l.name)).join('; ')}</dd>` : ''}
        ${state.professors.length ? `<dt>Professor</dt><dd>${state.professors.map((p) => esc(p.name)).join(', ')}</dd>` : ''}
      </dl>
    </div>
    <div class="note" style="margin-top:20px"><strong>Take a screenshot of this certificate and upload it to Canvas.</strong></div>
    <details><summary>Stops found</summary><ul class="tight">
      ${[...finds, ...extras].map((l) => `<li>${esc(l.name)}: ${esc(fmtDate(state.found[l.id].at))}${state.found[l.id].method === 'alt' ? ' (alternate)' : ''}</li>`).join('')}
    </ul></details>
  `, { title: 'Quest complete', nav: 'me' });
  drawAvatar($('#cert-avatar'), state.avatar, 4);
}

// ---------------------------------------------------------------------------
// Boot

async function boot() {
  try {
    [config, data] = await Promise.all([fetchJSON('data/config.json'), fetchJSON('data/locations.json')]);
  } catch (e) {
    app.innerHTML = `<div class="card"><h1>Could not load</h1><p class="error">The quest data didn't load. Check your connection and refresh. (${esc(e.message)})</p></div>`;
    return;
  }
  try {
    professors = (await fetchJSON('data/professors.json')).professors;
  } catch {
    professors = []; // the rest of the quest still works
  }
  try {
    mapMeta = await fetchJSON(config.mapMeta || 'data/map-meta.json');
  } catch {
    mapMeta = null;
  }
  try {
    mapLabels = mapMeta?.labels ? await fetchJSON(mapMeta.labels) : null;
  } catch {
    mapLabels = null;
  }
  locById = Object.fromEntries(data.locations.map((l) => [l.id, l]));
  buildingById = Object.fromEntries(data.buildings.map((b) => [b.id, b]));

  $('#sheet-close').addEventListener('click', closeSheet);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
  $('#sheet').addEventListener('click', (e) => {
    if (e.target.closest('a[href^="#/"]')) $('#sheet').hidden = true;
  });
  window.addEventListener('hashchange', route);
  window.addEventListener('storage', () => { state = S.load(); renderChrome(); });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    // When a new version is published, the new service worker takes over and
    // the page reloads once so it runs the new code (Home Screen apps can
    // otherwise keep an old page open for days). Not while scanning.
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      if (location.hash.startsWith('#/scan')) return;
      reloading = true;
      location.reload();
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    }).catch(() => {});
  }
  route();
}

boot();
