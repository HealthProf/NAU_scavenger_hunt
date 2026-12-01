# HS-200 NAU Resource Quest — Build Plan

## Context
HS-200 students need to physically discover NAU support resources (health, academic, basic needs, career/belonging) outside class. The instructor wants a gamified, privacy-preserving activity: a GitHub Pages site behind a course access code, an 8-bit pixel-art map of the Flagstaff campus with resource pins, optional GPS with a customizable pixel avatar, and QR codes placed at each resource's door that mark it "found." Nothing is stored off the student's device. The prototype ships ~11 researched NAU resources plus printable QR signs for a faculty trial at a few real resource locations.

Repo: `HealthProf/NAU_scavenger_hunt` (currently empty, private; owner will make it public). Dev branch: `claude/affectionate-bell-a42avf`. Target URL: `https://healthprof.github.io/NAU_scavenger_hunt/` (QR codes bake this in; renaming the repo breaks printed signs).

Decisions already made with the instructor:
- Public repo, GitHub Pages, deploy from `main` root.
- Proof of completion: completion card (name, finish time, verification code) screenshotted to Canvas; private instructor checker page.
- Map: generated pixel map from OpenStreetMap footprints (ODbL, attribution shown).
- Equity: instructor-issued, name-bound "alternate route" unlock code; each stop then completes by reading the info and answering one question.
- Cheating: accept QR-photo-sharing risk; rotate tokens each semester.
- Trial: QR signs at 3-4 real resource locations; `required` list in config lets the trial complete with only those.
- On scan: celebratory "Item found!" screen with key facts.

## Non-goals
No server, accounts, analytics, or gradebook integration. No real security: access code, completion code, and alt code are deterrents a determined student with dev tools can bypass. This is stated in the README and instructor docs. No official NAU logos.

## Architecture
- **Static site, vanilla ES modules, no runtime build step.** Single maintainer; nothing to rot. Rejected: React/Vite (adds build/deploy step for no gain).
- **Leaflet 1.9.4 (vendored)** with a single `L.imageOverlay` of the generated pixel map, no tile server, `maxBounds` set, CSS `image-rendering: pixelated`. Gives pinch-zoom, markers, keyboard support for free. Map PNG is rendered in Web Mercator so overlay and GPS align exactly. Rejected: hand-rolled canvas pan/zoom.
- **jsQR 1.4.0 (vendored)** for in-app scanning via `getUserMedia`; use native `BarcodeDetector` when present.
- **Zero third-party runtime requests** (fonts self-hosted from `@fontsource/press-start-2p`, OFL) so the privacy statement is true.
- **Build-time Node tools** (`tools/`, Node 22, dev deps only: `qrcode`, `pngjs`, `osmtogeojson`, `@fontsource/press-start-2p`, `playwright`, `@axe-core/playwright`).

### File layout
```
index.html, instructor.html, manifest.webmanifest, sw.js
css/style.css
js/app.js        screens + hash router (#/map, #/log, #/avatar, #/found/<id>, #/done, #s=<token>)
js/state.js      localStorage load/save/migrate/reset/export/import
js/hash.js       sha256 hex + base32 helpers (crypto.subtle)
js/map.js        Leaflet setup, building-grouped pins, detail sheet
js/geo.js        opt-in watchPosition, avatar marker, accuracy ring, off-map handling
js/avatar.js     layered 16x16 pixel sprite renderer + editor
js/scanner.js    camera scan + manual code entry
js/complete.js   completion card, verification code, alt-route flow
data/config.json, data/locations.json, data/map-meta.json
assets/map.png, assets/fonts/, assets/sprites/
vendor/leaflet/, vendor/jsQR.js
tools/fetch-osm.mjs, tools/render-map.mjs, tools/make-qr.mjs, tools/set-codes.mjs
tests/unit/*.test.mjs (node:test), tests/e2e/*.spec.mjs (Playwright)
docs/PLAN.md (copy of this plan), README.md (instructor guide + privacy statement)
print/ (gitignored: generated QR sign sheets)
```

## Data model
`data/config.json`: `courseName`, `term`, `baseUrl`, `accessCodeHash`, `instructorCodeHash`, `salts {access, token, completion, alt}`, `required: [locationId]` (trial = 3-4 ids; full = all), `mapMeta` path.

`data/locations.json` (array): `id`, `name`, `category` (health | academic | basic-needs | career-belonging), `building {number, name, address}`, `room`, `floor`, `directions`, `lat`, `lon`, `summary`, `services[]`, `whyItMatters`, `website`, `phone`, `tokenHash`, `altQuestion {prompt, choices[3], answerIndex}`, `sources[]`, `verifiedOn`, `needsVerification` (bool + note).

Device state, `localStorage["nauQuest.v1"]`: `version`, `unlockedAt`, `name`, `avatar {skin, hairStyle, hairColor, shirt, hat}`, `found {[id]: {at, method: "qr"|"alt"}}`, `altRoute` (bool), `gpsEnabled` (bool, default false), `completedAt`, `pendingToken`. GPS coordinates are never persisted.

### Codes (all SHA-256 via `crypto.subtle`, base32 Crockford, uppercase)
- Access code: compare `sha256(salt.access + normalized input)` to `accessCodeHash`.
- QR token: 10 random base32 chars per location (shown as `XXXX-XXX-XXX` for manual entry). QR URL = `<baseUrl>#s=<token>` (fragment is never sent to GitHub's servers). Repo stores only `sha256(salt.token + token)`. `make-qr.mjs` regenerates all (rotation) or `--only <id>`; writes hashes to `locations.json` and printable signs to `print/` (not committed). Losing a sign = regenerate that one location.
- Completion code: first 8 chars of `sha256("v1|" + courseName + "|" + term + "|" + normName + "|" + route + "|" + salt.completion)`. Finish time shown but not verified.
- Alt-route unlock: first 6 chars of `sha256("alt|" + normName + "|" + salt.alt)`, generated by instructor on the checker page for a named student.
- `normName`: trim, collapse spaces, lowercase, strip diacritics.

## Prototype resource set (researched on nau.edu 2026-12-01; owner confirms with each office when arranging sign placement)
| id | Resource | Building | Room / floor |
|---|---|---|---|
| chs | Campus Health Services (medical, counseling, health promotion) | Health & Learning Center (25), 824 S San Francisco St | 1st floor (urgent care) |
| rec | Campus Recreation | HLC (25) | Rec Center |
| dr | Disability Resources | HLC (25) | Rm 2050 |
| lwc | Lumberjack Writing Center | Cline Library (28) | Rm 240, 2nd floor |
| asc | Academic Success Centers (tutoring) | University Union Fieldhouse (30) | Rm 252 |
| dos | Dean of Students | University Union (30) | Rm 104 |
| care | Louie's Cupboard / Lumberjack CARE Center | Sechrist Hall (42) | Rm 2 — **sources conflict, verify** |
| ssc | Student Service Center (registrar, financial aid, accounts) | Student Academic Services (60) | Rm 103 |
| career | Career Development | Union Fieldhouse (30) | Rm 242 |
| cnaif | Center for Native American & Indigenous Futures (formerly NACC) | Building 14, 810 S Knoles Dr | — |
| vets | Veteran Success Center | Fieldhouse (30) | Rm 138 |

Plus one special stop, `start` ("Stop 0: Class Kickoff"): not tied to a campus building, so no map pin; it shows at the top of the Quest Log and in the HUD until found. Its QR is projected in class (`print/kickoff.html`, full-screen slide format). It is always in `required`.

Excluded for now: Inclusion & Multicultural Services (current status uncertain), Gateway Student Success Center (advising; can add). Pin lat/lon come from OSM building centroids by building name/number. Alt-route questions are written only from facts on the cited pages.

## UI specification (mobile-first, WCAG 2.1 AA)
1. **Gate**: course access code field, privacy notice (exact text below), "Unlock". Wrong code: inline error, no lockout.
2. **First run**: enter display name (used only on completion card) → avatar editor (skin 6, hair style 5, hair color 6, shirt 6, hat 4 incl. none; live preview; randomize).
3. **Map** (`#/map`): pixel map, one pin per building (closed chest = to find, open chest + check = all found, badge "1/3"); tap → bottom sheet listing that building's resources with status text (not color alone), room, directions, "Scan QR" button. HUD: progress "4/11", GPS toggle, Scan, Quest Log, Avatar. OSM attribution visible.
4. **GPS**: off by default; toggle explains "location used only on this device, never sent or saved." `watchPosition({enableHighAccuracy:true})`; avatar sprite at position, dotted accuracy ring, "center on me"; states: denied, unavailable, outside campus ("You're off the map"), low accuracy (>50 m) note. Without GPS the avatar appears in the HUD only.
5. **Quest Log** (`#/log`): full accessible list of all resources grouped by category with found/to-find status; the screen-reader-equivalent of the map.
6. **Scan**: camera viewfinder (permission explained), manual code entry fallback. Arriving via `#s=<token>`: if locked, store `pendingToken`, ask for access code, then apply. If no prior state exists, show "This may have opened in a different browser than you started in" with guidance.
7. **Found!** (`#/found/<id>`): 8-bit "ITEM GET" animation (skipped under `prefers-reduced-motion`), services, why it matters, website/phone, back to map. Unknown/old token: "This code isn't active this semester."
7b. **Class Kickoff + troubleshooting** (in class, first scan): scanning the projected `start` QR shows "Quest Started!" then a guided setup checklist, each item checkable: (1) "You're in the browser you'll use for the whole hunt" (shows detected browser; warns if it looks like an in-app browser such as Canvas, Instagram, or Gmail and says how to open it in Safari/Chrome); (2) not in private browsing (best-effort detection plus explanation); (3) Add to Home Screen (iOS/Android steps); (4) save a backup code (copy/screenshot); (5) test the in-app Scan button on a second projected test QR (marks nothing, just confirms the camera works); (6) optional GPS test. A "Having trouble?" panel lists common fixes so the instructor can troubleshoot live. The checklist stays reachable later from Settings.
8. **Alternate route**: settings → "I have an alternate-route code" → verify against name → each resource sheet shows the question instead of Scan.
9. **Completion** (`#/done`): when all `required` found: certificate with name, avatar, course/term, finish time, route, verification code, "Take a screenshot and upload it to Canvas."
10. **Settings**: backup code export/import (base64 JSON), "Add to Home Screen" tip, reset all data (confirm).
10b. **"Protect your progress" note** (student-facing, shown on first run after the privacy notice, in the kickoff checklist, and in Settings). Text: "Your progress lives only in this browser on this phone. You can lose it if you: clear browser data or history; use private/incognito mode; switch browsers or open the hunt from inside another app (Canvas, email, social media); go about a week without opening the hunt on an iPhone; or get a new phone. To stay safe: always use the same browser, add the hunt to your Home Screen, use the Scan button inside the hunt, and save your backup code after each find." After each find, the Found screen shows a one-tap "Update backup code" reminder. Startup check: if `navigator.storage.persist()` is available, request it; if the last backup is older than 3 finds, show a gentle banner.
11. **instructor.html** (unlinked, gated by instructor code): verify a name + completion code (both routes); generate alt-route codes.

Accessibility per component: pixel font for headings only, body system font ≥16px; contrast ≥4.5:1; all controls keyboard-reachable with visible focus; pins are buttons with aria-labels; live region announces finds; touch targets ≥44px.

Privacy notice text (gate + README): "Your name, avatar, progress, and location stay on this device. This app has no accounts, no analytics, and sends nothing to anyone. Location is optional and never saved. The site is hosted on GitHub Pages, which, like any web host, receives standard connection info (such as IP address) when the page loads. Clearing your browser data or using private browsing erases your progress."

## Phased implementation (each phase runnable)
0. **Setup**: copy plan to `docs/PLAN.md`; `package.json`, `.gitignore` (`print/`, `node_modules/`); vendor Leaflet/jsQR/font from npm. Request environment network access to `overpass-api.de` (owner approves). Fallback if declined: owner exports the campus area from openstreetmap.org and adds the `.osm` file.
1. **Shell + state + QR flow (riskiest)**: gate, privacy notice, state module, Quest Log list, `#s=` handling, manual code entry, Found screen, trial codes set via `set-codes.mjs`. Done when: unlock → open `#s=<token>` URL → resource shows found after reload; wrong token handled.
2. **Map**: `fetch-osm.mjs` (buildings, footways, roads, green, parking in campus bbox) → `render-map.mjs` (Web Mercator, ~2 m/px, 8-color palette, outlined buildings, dotted paths, tree speckle) → `map.png` + `map-meta.json`; Leaflet overlay, building pins, sheets. Done when: pins sit on correct buildings at 360px width and desktop.
3. **QR tooling + in-app scanner + kickoff**: `make-qr.mjs` produces `print/signs.html` (one letter page per location: big QR, resource name, "HS-200 Resource Quest", manual code, term) and `print/kickoff.html` (projector slide with kickoff QR, test QR, URL). Camera scanner, kickoff checklist, "Protect your progress" note, backup reminders. Done when: scanning a printed/displayed sign marks found, and scanning the kickoff QR opens the checklist.
4. **Avatar + GPS**: editor, sprite renderer, geolocation states. Done when: mocked coordinates place the avatar at the right building.
5. **Completion, instructor page, alt route, backup code.** Done when: completion code validates on instructor page; alt code works only for the matching name.
6. **PWA + polish**: manifest, versioned cache-first service worker for offline after first load; README instructor guide (setup, rotating codes, printing, placing signs, verifying submissions, limits). Done when all tests pass.

## Testing
- Unit (`node --test`): hash/base32, normName, completion and alt codes, state migrate/export/import, lat/lon→pixel projection.
- E2E (Playwright, Pixel 5 + iPhone 13 emulation, `--trace off`): unlock → kickoff scan → checklist → backup export/import restores progress in a fresh context → scan URL → found → complete → instructor verifies; mocked geolocation; GPS denied; axe-core scan with zero serious/critical violations.
- Manual (owner, before trial): iOS Safari and Android Chrome real devices: native camera QR scan, in-app scan, GPS outdoors, Add to Home Screen.

## Deployment (owner actions)
1. Merge the PR into `main`. 2. Settings → General → make repo public. 3. Settings → Pages → Deploy from branch `main` / root. 4. Print `print/signs.html` for 3-4 trial locations, with each office's permission. 5. Share URL + access code with faculty.

## In-class kickoff (instructor runbook, in README)
1. Before class: run `make-qr.mjs`, open `print/kickoff.html` (kickoff QR + test QR + URL + access code).
2. In class (~15 min): students open the URL in their phone's main browser, unlock, create avatar, scan the kickoff QR with the in-app Scan button, and work through the setup checklist. Instructor watches for in-app browser and private-mode warnings.
3. Students who can't complete it in class (no phone, camera issue) are flagged for the alternate route or a follow-up.

## Known limits to communicate (README, kickoff, and the in-app "Protect your progress" note)
- iOS Safari may delete site storage after ~7 days without visiting; mitigated by backup code and Add to Home Screen, not eliminated.
- Native-camera scans open the default browser; a student who started in another browser (or inside the Canvas app) will split progress. The in-app Scan button avoids this.
- Indoor GPS is often 20-50 m off.
- Students without a smartphone use the alternate route.

## Verification
`npm test` (unit), `npx playwright test --trace off` (e2e + axe), `npx http-server` local preview with mobile screenshots reviewed, then a live check on the Pages URL after deploy.
