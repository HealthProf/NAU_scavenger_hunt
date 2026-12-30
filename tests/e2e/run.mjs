#!/usr/bin/env node
// End-to-end test of the full student + instructor flow in headless Chromium
// with phone emulation. Needs: print/tokens.json (run tools/make-qr.mjs), and
// the instructor code passed as INSTRUCTOR_CODE env var. Starts its own server.
//
// Usage: INSTRUCTOR_CODE=... ACCESS_CODE=HS200-TRIAL node tests/e2e/run.mjs [--shots dir]
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { tokenHash } from '../../js/hash.js';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/node-tools/node_modules/playwright'); }
const { chromium, devices } = playwright;
const AxeBuilder = require('@axe-core/playwright').default;

const PORT = 8173;
const BASE = `http://127.0.0.1:${PORT}/`;
const ACCESS = process.env.ACCESS_CODE || 'HS200-TRIAL';
const INSTRUCTOR = process.env.INSTRUCTOR_CODE;
const shotsIdx = process.argv.indexOf('--shots');
const SHOTS = shotsIdx > 0 ? process.argv[shotsIdx + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const tokens = JSON.parse(readFileSync('print/tokens.json', 'utf8'));
const config = JSON.parse(readFileSync('data/config.json', 'utf8'));
const NAME = 'Pat Lumberjack';
const LOCS = JSON.parse(readFileSync('data/locations.json', 'utf8'));
const shown = LOCS.locations;
const NEED = config.optionalNeeded || 0;
const GOAL = config.required.length + NEED;
const optionalIds = shown.filter((l) => !l.noQr && !config.required.includes(l.id)).map((l) => l.id);
const pinCount = LOCS.buildings.filter((b) => shown.some((l) => l.buildingId === b.id)).length;

// A made-up professor, so this test does not depend on who has signed up.
const PROF_TOKEN = 'TESTPR0F99';
const PROF = {
  id: 'test1', name: 'Robin Pine', pronouns: '', title: 'Lecturer', department: 'Department of Testing', office: 'Example Hall, Room 1',
  email: 'robin.pine@example.edu', phone: '', facts: [{ label: 'Courses (Fall 2026)', text: 'HS 200: Healthy Lifestyles' }],
  source: 'https://directory.nau.edu/person/test1', pulledOn: '2026-12-30', tokenHash: await tokenHash(config.salts.token, PROF_TOKEN),
};

const server = spawn('npx', ['http-server', '-p', String(PORT), '-a', '127.0.0.1', '-c-1', '-s', '.'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1500));

const browser = await chromium.launch();
const phone = { ...devices['iPhone 13'], deviceScaleFactor: 1 };
delete phone.defaultBrowserType;
let failures = 0;
let passes = 0;

async function step(name, fn) {
  try {
    await fn();
    passes++;
    console.log(`ok - ${name}`);
  } catch (e) {
    failures++;
    console.log(`not ok - ${name}\n   ${String(e.message || e).split('\n').slice(0, 6).join('\n   ')}`);
  }
}

async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function axe(page, label) {
  const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('.leaflet-container').analyze();
  const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  assert.equal(bad.length, 0, `${label} axe: ${bad.map((v) => `${v.id} (${v.nodes.length}) ${v.nodes[0]?.target}`).join('; ')}`);
}

const consoleErrors = [];
async function newPage(ctxOpts = {}) {
  const ctx = await browser.newContext({ ...phone, ...ctxOpts });
  await ctx.route('**/data/professors.json', (r) => r.fulfill({ json: { professors: [PROF] } }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_FILE_NOT_FOUND/.test(m.text())) consoleErrors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  return { ctx, page };
}

async function onboard(page, { viaUrl } = {}) {
  await page.goto(viaUrl || BASE);
  await page.fill('#access', ACCESS);
  await page.click('#gate-form button[type=submit]');
  await page.fill('#pname', NAME);
  await page.click('#setup-form button[type=submit]');
  await page.click('#protect-ok');
}

// ---------------------------------------------------------------------------
const { ctx: c1, page } = await newPage();

await step('gate shows scan notice when opened from a QR link', async () => {
  await page.goto(`${BASE}#s=${tokens.start}`);
  await page.waitForSelector('#gate-form');
  assert.match(await page.textContent('main'), /You opened a Resource Quest QR code/);
  await shot(page, '01-gate');
  await axe(page, 'gate');
});

await step('wrong access code is rejected', async () => {
  await page.fill('#access', 'WRONG');
  await page.click('#gate-form button[type=submit]');
  await page.waitForSelector('#access-err .error');
});

await step('unlock, create player, avatar editor works', async () => {
  await page.fill('#access', ACCESS.toLowerCase());
  await page.click('#gate-form button[type=submit]');
  await page.waitForSelector('#setup-form');
  await page.fill('#pname', NAME);
  await page.click('label.opt:has(input[name=av-hat][value="2"])');
  await page.click('label.opt:has(input[name=av-skin][value="4"])');
  await shot(page, '02-setup');
  await axe(page, 'setup');
  await page.click('#setup-form button[type=submit]');
  await page.waitForSelector('#protect-ok');
  await shot(page, '03-protect');
  await page.click('#protect-ok');
});

await step('pending kickoff token applies after setup (QUEST STARTED)', async () => {
  await page.waitForSelector('.item-get');
  assert.match(await page.textContent('.item-get'), /QUEST STARTED/);
  assert.equal((await page.textContent('#hud-progress')).trim(), `1/${GOAL}`);
  await shot(page, '04-kickoff-found');
});

await step('setup checklist renders and saves a check', async () => {
  await page.click('a[href="#/setup-check"]');
  await page.waitForSelector('.checklist');
  await page.check('#chk-browser');
  await shot(page, '05-setup-check');
  await axe(page, 'setup check');
  await page.reload();
  await page.waitForSelector('.checklist');
  assert.ok(await page.isChecked('#chk-browser'));
});

await step('manual code entry marks a resource found', async () => {
  await page.goto(`${BASE}#/scan`);
  await page.waitForSelector('#manual-form');
  await shot(page, '06-scan');
  const t = tokens.chs;
  await page.fill('#manual', `${t.slice(0, 4)}-${t.slice(4, 7)}-${t.slice(7)}`.toLowerCase());
  await page.click('#manual-form button[type=submit]');
  await page.waitForSelector('.item-get');
  assert.match(await page.textContent('.item-get'), /ITEM GET/);
  assert.match(await page.textContent('main'), /Campus Health Services/);
  await shot(page, '07-found');
  await axe(page, 'found');
});

await step('progress persists after reload; re-scan says already found', async () => {
  await page.goto(`${BASE}#s=${tokens.chs}`);
  await page.waitForSelector('.item-get');
  assert.match(await page.textContent('.item-get'), /ALREADY FOUND/);
  assert.equal((await page.textContent('#hud-progress')).trim(), `2/${GOAL}`);
});

await step('bad code shows a clear message', async () => {
  await page.goto(`${BASE}#s=ZZZZZZZZZZ`);
  await page.waitForSelector('text=isn\'t active');
});

await step('quest log lists all stops with text status', async () => {
  await page.goto(`${BASE}#/log`);
  await page.waitForSelector('.log-item');
  const n = await page.locator('.log-item').count();
  assert.equal(n, shown.length);
  assert.ok((await page.locator('.status.found').count()) >= 2);
  await shot(page, '08-log');
  await axe(page, 'log');
});

await step('map shows one pin per building and opens a sheet', async () => {
  await page.goto(`${BASE}#/map`);
  await page.waitForSelector('.leaflet-tile-loaded');
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.pin').count(), pinCount);
  assert.ok((await page.locator('.leaflet-tile-loaded').count()) > 0, 'tiles loaded');
  assert.ok((await page.locator('.street-label').count()) > 0, 'street labels at z16');
  assert.equal(await page.locator('.map-sign').count(), 0, 'signs hidden below z17');
  await page.click('.leaflet-control-zoom-in');
  await page.waitForSelector('.map-sign');
  assert.equal(await page.locator('.map-sign').count(), pinCount);
  await shot(page, '09-map');
  await page.locator('.leaflet-marker-icon[aria-label^="Health and Learning Center"]').click();
  await page.waitForSelector('#sheet:not([hidden])');
  assert.match(await page.textContent('#sheet'), /Disability Resources/);
  await shot(page, '10-sheet');
  await page.click('#sheet-close');
});

await step('every map pin can be tapped at zoom 17 (none hidden under another)', async () => {
  const covered = await page.evaluate(() => [...document.querySelectorAll('.pin')].filter((p) => {
    const r = p.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const el = document.elementFromPoint(x, y);
    const mapBox = document.querySelector('#map').getBoundingClientRect();
    if (x < mapBox.left || x > mapBox.right || y < mapBox.top || y > mapBox.bottom || el?.closest('.map-tools, .leaflet-control')) return false;
    return !p.contains(el);
  }).map((p) => p.parentElement.getAttribute('aria-label')));
  assert.deepEqual(covered, []);
});

await step('information-only stops: no scan button, clear note, website link', async () => {
  for (const l of shown.filter((x) => x.noQr)) {
    await page.goto(`${BASE}#/info/${l.id}`);
    await page.waitForSelector(`h1:has-text("${l.name.slice(0, 12)}")`);
    assert.match(await page.textContent('main'), /no QR code[\s\S]*nothing to scan here[\s\S]*does not count/i);
    assert.equal(await page.locator('main a[href="#/scan"], main a[href^="#/alt/"]').count(), 0);
    assert.ok(await page.locator(`main a[href="${l.website}"]`).count());
  }
  await shot(page, '18-info-only');
  await axe(page, 'info only');
});

await step('stops without a building number read correctly', async () => {
  await page.goto(`${BASE}#/info/jacksshare`);
  await page.waitForSelector('h1:has-text("JacksShare")');
  assert.doesNotMatch(await page.textContent('main'), /null|undefined/);
});

await step('professor task: map button, instructions, facts locked until scanned', async () => {
  await page.goto(`${BASE}#/map`);
  await page.waitForSelector('.pin');
  await page.click('.map-tools a[href="#/professor"]');
  await page.waitForSelector('main h1:has-text("Find My Professor")');
  assert.match(await page.textContent('main'), /Canvas[\s\S]*NAU directory/);
  await shot(page, '16-professor-task');
  await axe(page, 'professor task');
  await page.goto(`${BASE}#/professor/test1`);
  await page.waitForSelector('main h1:has-text("Find My Professor")');
  assert.doesNotMatch(await page.textContent('main'), /Robin Pine/);
});

await step('professor QR shows quick facts and records the name', async () => {
  await page.goto(`${BASE}#s=${PROF_TOKEN}`);
  await page.waitForSelector('.item-get');
  assert.match(await page.textContent('main'), /PROFESSOR FOUND![\s\S]*Robin Pine[\s\S]*Healthy Lifestyles/);
  await shot(page, '17-professor-found');
  await axe(page, 'professor found');
  await page.goto(`${BASE}#s=${PROF_TOKEN}`);
  await page.waitForSelector('.item-get:has-text("ALREADY FOUND")');
  await page.goto(`${BASE}#/log`);
  await page.waitForSelector('.log-item:has-text("Offices found: Robin Pine")');
});

let backup;
await step('Me screen shows the app version', async () => {
  await page.goto(`${BASE}#/me`);
  assert.match(await page.textContent('#app-version'), /App version \d{4}-\d{2}-\d{2}/);
});

await step('backup code export', async () => {
  await page.goto(`${BASE}#/backup`);
  backup = await page.inputValue('#backup-code');
  assert.match(backup, /^NQ1\./);
  await page.click('#saved');
  await page.waitForSelector('#backup-msg .success');
});

await step('backup restores progress in a fresh browser', async () => {
  const { ctx, page: p2 } = await newPage();
  await p2.goto(BASE);
  await p2.fill('#access', ACCESS);
  await p2.click('#gate-form button[type=submit]');
  await p2.click('#to-restore');
  await p2.fill('#restore-code', backup);
  await p2.click('#restore-form button[type=submit]');
  await p2.waitForSelector('#restore-msg .success');
  await p2.waitForSelector('.log-item:has-text("Offices found: Robin Pine")');
  assert.equal((await p2.textContent('#hud-progress')).trim(), `${config.required.includes('professor') ? 3 : 2}/${GOAL}`);
  await ctx.close();
});

let completion;
await step('finishing required stops shows certificate with code', async () => {
  const visit = async (id) => {
    const name = id === 'professor' ? PROF.name : shown.find((l) => l.id === id).name;
    await page.goto(`${BASE}#s=${id === 'professor' ? PROF_TOKEN : tokens[id]}`);
    await page.waitForSelector(`.item-get:has-text("${name}")`);
  };
  for (const id of config.required) await visit(id);
  const picks = optionalIds.slice(-NEED || optionalIds.length);
  if (NEED) {
    // Required alone, or one optional short, must not unlock the certificate.
    for (const id of picks.slice(0, -1)) await visit(id);
    await page.goto(`${BASE}#/done`);
    await page.waitForSelector('text=1 more optional');
    assert.equal(await page.locator('.cert').count(), 0);
    await shot(page, '19-almost');
    await visit(picks.at(-1));
  }
  assert.match(await page.textContent('main'), /QUEST COMPLETE/);
  await page.goto(`${BASE}#/done`);
  await page.waitForSelector('.cert .vcode');
  completion = (await page.textContent('.cert .vcode')).trim();
  assert.equal(completion.length, 8);
  const cert = await page.textContent('.cert dl');
  assert.match(cert, /Professor\s*Robin Pine/);
  if (NEED) for (const id of picks) assert.ok(cert.includes(shown.find((l) => l.id === id).name), `${id} listed on certificate`);
  await shot(page, '11-certificate');
  await axe(page, 'certificate');
});

if (INSTRUCTOR) {
  await step('instructor page verifies the certificate', async () => {
    const { ctx, page: ip } = await newPage({ viewport: { width: 1100, height: 900 }, isMobile: false, hasTouch: false });
    await ip.goto(`${BASE}instructor.html`);
    await ip.fill('#icode', 'nope');
    await ip.click('#gate button');
    await ip.waitForSelector('#gate-msg .error');
    await ip.fill('#icode', INSTRUCTOR);
    await ip.click('#gate button');
    await ip.waitForSelector('#tools:not([hidden])');
    await ip.fill('#v-name', 'pat  lumberjack');
    await ip.fill('#v-code', completion.toLowerCase());
    await ip.click('#verify button');
    await ip.waitForSelector('#v-msg .success');
    await ip.fill('#v-name', 'Pat Lumberjak');
    await ip.click('#verify button');
    await ip.waitForSelector('#v-msg .error');
    await axe(ip, 'instructor');
    await ctx.close();
  });
}

await step('alternate route: name-bound code unlocks questions', async () => {
  const { ctx, page: ap } = await newPage();
  await onboard(ap);
  await ap.goto(`${BASE}#/alt`);
  await ap.fill('#alt-code', 'ABC123');
  await ap.click('#alt-form button');
  await ap.waitForSelector('#alt-msg .error');
  const code = await ap.evaluate(async (n) => {
    const m = await import('./js/hash.js');
    const cfg = await (await fetch('data/config.json')).json();
    return m.altUnlockCode(cfg, n);
  }, NAME);
  await ap.fill('#alt-code', code);
  await ap.click('#alt-form button');
  await ap.waitForSelector('text=Alternate route is');
  await ap.goto(`${BASE}#/alt/dr`);
  await ap.waitForSelector('#q-form');
  await shot(ap, '12-alt-question');
  await axe(ap, 'alt question');
  const loc = JSON.parse(readFileSync('data/locations.json', 'utf8')).locations.find((l) => l.id === 'dr');
  const wrongIdx = loc.altQuestion.answerIndex === 0 ? 1 : 0;
  await ap.check(`input[name=q][value="${wrongIdx}"]`);
  await ap.click('#q-form button');
  await ap.waitForSelector('#q-msg .error');
  await ap.check(`input[name=q][value="${loc.altQuestion.answerIndex}"]`);
  await ap.click('#q-form button');
  await ap.waitForSelector('.item-get');
  await ctx.close();
});

await step('GPS (mocked at Health and Learning Center) shows avatar', async () => {
  const hlc = JSON.parse(readFileSync('data/locations.json', 'utf8')).buildings.find((b) => b.id === 'b25');
  const { ctx, page: gp } = await newPage({ geolocation: { latitude: hlc.lat, longitude: hlc.lon, accuracy: 12 }, permissions: ['geolocation'] });
  await onboard(gp);
  await gp.goto(`${BASE}#/map`);
  await gp.waitForSelector('.pin');
  await gp.click('#gps-toggle');
  await gp.waitForSelector('.me-marker');
  await gp.waitForSelector('#gps-status:has-text("GPS on")');
  await shot(gp, '13-gps');
  // GPS stays on after a reload (browser still allows location).
  await gp.reload();
  await gp.goto(`${BASE}#/map`);
  await gp.waitForSelector('.me-marker');
  assert.equal(await gp.getAttribute('#gps-toggle', 'aria-pressed'), 'true');
  // Turning it off is remembered across reloads too.
  await gp.click('#gps-toggle');
  assert.equal(await gp.getAttribute('#gps-toggle', 'aria-pressed'), 'false');
  await gp.reload();
  await gp.goto(`${BASE}#/map`);
  await gp.waitForSelector('.pin');
  await gp.waitForTimeout(800);
  assert.equal(await gp.locator('.me-marker').count(), 0);
  assert.equal(await gp.getAttribute('#gps-toggle', 'aria-pressed'), 'false');
  await ctx.close();
});

await step('GPS falls back to normal accuracy when high accuracy fails', async () => {
  const { ctx, page: gp } = await newPage({ geolocation: { latitude: 35.1894, longitude: -111.6517, accuracy: 40 }, permissions: ['geolocation'] });
  // Simulate a phone whose high-accuracy GPS times out and that has no cached fix.
  await gp.addInitScript(() => {
    const geo = navigator.geolocation;
    const realWatch = geo.watchPosition.bind(geo);
    geo.getCurrentPosition = (ok, err) => setTimeout(() => err && err({ code: 3, message: 'Timeout expired' }), 50);
    geo.watchPosition = (ok, err, opts) => {
      if (opts && opts.enableHighAccuracy) {
        setTimeout(() => err({ code: 3, message: 'Timeout expired' }), 100);
        return 9999;
      }
      return realWatch(ok, err, opts);
    };
  });
  await onboard(gp);
  await gp.goto(`${BASE}#/map`);
  await gp.waitForSelector('.pin');
  await gp.click('#gps-toggle');
  await gp.waitForSelector('.me-marker');
  assert.equal(await gp.getAttribute('#gps-toggle', 'aria-pressed'), 'true');
  await ctx.close();
});

await step('blocked-location help matches the browser (Firefox and Chrome on Android)', async () => {
  const cases = [
    { ua: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0', expect: 'Android (Firefox)', not: 'Site settings' },
    { ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', expect: 'Android (Chrome)', not: 'Exceptions' },
  ];
  for (const c of cases) {
    const android = { ...devices['Pixel 7'], deviceScaleFactor: 1, userAgent: c.ua };
    delete android.defaultBrowserType;
    const ctx = await browser.newContext(android);
    const gp = await ctx.newPage();
    gp.on('dialog', (d) => d.accept());
    await onboard(gp);
    await gp.goto(`${BASE}#/map`);
    await gp.waitForSelector('.pin');
    await gp.click('#gps-toggle');
    await gp.waitForSelector('#gps-status:has-text("Location is blocked")', { timeout: 15000 });
    const text = await gp.textContent('#gps-status');
    assert.ok(text.includes(c.expect), `expected "${c.expect}" in help`);
    assert.ok(!text.includes(c.not), `did not expect "${c.not}" in ${c.expect} help`);
    if (c.expect.includes('Firefox')) await shot(gp, '15-gps-firefox-help');
    await ctx.close();
  }
});

await step('GPS off-campus says off the map', async () => {
  const { ctx, page: gp } = await newPage({ geolocation: { latitude: 35.25, longitude: -111.6, accuracy: 10 }, permissions: ['geolocation'] });
  await onboard(gp);
  await gp.goto(`${BASE}#/map`);
  await gp.click('#gps-toggle');
  await gp.waitForSelector('#gps-status:has-text("off the map")');
  await ctx.close();
});

await step('GPS denied shows guidance', async () => {
  const { ctx, page: gp } = await newPage();
  await onboard(gp);
  await gp.goto(`${BASE}#/map`);
  await gp.click('#gps-toggle');
  await gp.waitForSelector('#gps-status:has-text("Location is blocked")', { timeout: 15000 });
  assert.equal(await gp.getAttribute('#gps-toggle', 'aria-pressed'), 'false');
  assert.ok(await gp.isVisible('#gps-retry'), 'Try again button');
  assert.match(await gp.textContent('#gps-status'), /App version \d{4}-\d{2}-\d{2}/);
  await shot(gp, '14-gps-blocked');
  // After the student allows location in settings, GPS turns on by itself (the
  // browser reports the permission change) or via Try again.
  await ctx.setGeolocation({ latitude: 35.1894, longitude: -111.6517, accuracy: 15 });
  await ctx.grantPermissions(['geolocation']);
  await gp.click('#gps-retry', { timeout: 2000 }).catch(() => {});
  await gp.waitForSelector('.me-marker');
  assert.equal(await gp.getAttribute('#gps-toggle', 'aria-pressed'), 'true');
  await ctx.close();
});

await step('bottom buttons clear the menu bar on Android (normal and tall system bar)', async () => {
  const android = { ...devices['Pixel 7'], deviceScaleFactor: 1 };
  delete android.defaultBrowserType;
  const ctx = await browser.newContext(android);
  const ap = await ctx.newPage();
  ap.on('pageerror', (e) => consoleErrors.push(String(e)));
  ap.on('dialog', (d) => d.accept());
  await onboard(ap);
  const screens = ['#/info/chs', '#/info/care', `#/found/chs`, '#/setup-check', '#/me', '#/log', '#/backup'];
  for (const tallBar of [false, true]) {
    for (const h of screens) {
      await ap.goto(`${BASE}${h}`);
      await ap.waitForSelector('main .btn');
      if (tallBar) await ap.addStyleTag({ content: ':root { --nav-h: 112px !important; }' });
      const r = await ap.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        const btns = [...document.querySelectorAll('main .btn')];
        const last = btns[btns.length - 1].getBoundingClientRect();
        const nav = document.querySelector('#nav').getBoundingClientRect();
        return { last: Math.round(last.bottom), nav: Math.round(nav.top) };
      });
      assert.ok(r.last <= r.nav, `${h}${tallBar ? ' (tall bar)' : ''}: last button bottom ${r.last} > menu top ${r.nav}`);
    }
  }
  await ctx.close();
});

await step('no uncaught page errors', async () => {
  assert.deepEqual(consoleErrors, []);
});

await c1.close();
await browser.close();
server.kill();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
