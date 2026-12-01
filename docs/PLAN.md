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

## Status at plan revision (2026-12-01)
Built but not yet committed (all files untracked on branch `claude/affectionate-bell-a42avf`): `index.html`, `instructor.html`, `css/style.css`, `js/{app,state,hash,avatar,map,geo,scanner,sprites}.js`, `sw.js`, `manifest.webmanifest`, `data/{config,locations,map-meta}.json`, `data/osm/campus.geojson`, `assets/{map.png,icons,fonts}`, `vendor/{leaflet,jsqr}`, `tools/{vendor,fetch-osm,render-map,make-qr,set-codes,make-icons}.mjs`, `tests/unit/*.test.mjs` (17 passing), `tests/e2e/run.mjs`. Trial codes are set (access `HS200-TRIAL`; instructor code is in the scratchpad file `instructor-code.txt`; `required` = start, chs, lwc, asc). `print/` (signs, kickoff slide, raw tokens) is generated and gitignored.
- Map data source changed: `overpass-api.de` resets connections from this cloud network, so `tools/fetch-osm.mjs` uses the official OSM API (`api.openstreetmap.org/api/0.6/map`), which the owner approved.
- The e2e run was killed by a worker restart after 3 steps. Its screenshots exposed one bug: `.hud`/`.nav` set `display`, which overrides the `hidden` attribute, so the HUD and nav show on the gate/setup screens. Fix: add `[hidden] { display: none !important; }` to `css/style.css`.
- Deviation from the original spec: on iPhone, a Home Screen web app keeps storage separate from Safari, so "Add to Home Screen" is optional in the kickoff checklist and the "Protect your progress" text says to open the quest every few days and save a backup code, instead of telling students to add it to the Home Screen.

## Non-goals
No server, accounts, analytics, or gradebook integration. No real security: access code, completion code, and alt code are deterrents a determined student with dev tools can bypass. This is stated in the README and instructor docs. No official NAU logos.

## Architecture
- **Static site, vanilla ES modules, no runtime build step.** Single maintainer; nothing to rot. Rejected: React/Vite (adds build/deploy step for no gain).
- **Leaflet 1.9.4 (vendored)** showing our own pre-rendered pixel-art tiles (`assets/tiles/{z}/{x}/{y}.png`, standard Web Mercator XYZ scheme, served from the same GitHub Pages site, so no third-party tile server). `maxBounds` set, CSS `image-rendering: pixelated`. Gives pinch-zoom, markers, keyboard support for free; standard tiles mean GPS aligns exactly. Rejected: hand-rolled canvas pan/zoom. (The first build used a single `L.imageOverlay` PNG at 2.5 m/px; it is replaced by the tile set described in "Map art v2" below.)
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
data/config.json, data/locations.json, data/map-meta.json, data/map-labels.json, data/osm/campus.geojson
assets/tiles/{z}/{x}/{y}.png, assets/fonts/, assets/icon*.{svg,png}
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

## Map art v2: 16-bit top-down adventure style (owner request)
Goal: the map should feel like a 1990s top-down adventure/RPG overworld. All tiles, sprites, and the palette are original, defined as pixel grids in code. Nothing is copied from Nintendo or any other game (no tiles, characters, palettes, or logos), and there are no NAU logos. The owner chose: 16-bit look, building name signs, street name labels, and Flagstaff touches. A winter version was not chosen.

**Output and scale.** `tools/render-map.mjs` is rewritten to paint one large canvas aligned to the z17 Web Mercator pixel grid (about 0.98 m per art pixel at Flagstaff, about 1,750 x 3,100 px for the current campus bbox), then cut it into 256 px tiles at z17 (about 100 tiles). z16 and z15 are built by 2x majority-color downsampling (about 35 tiles total). Leaflet `L.tileLayer` gets `minZoom 15`, `maxNativeZoom 17`, `maxZoom 19`, `bounds`; z18 and z19 are upscaled with pixelated CSS for chunky "zoomed-in game" pixels. `data/map-meta.json` gains `tiles {url, minZoom, maxNativeZoom, maxZoom}`. `assets/map.png` and the image-overlay code are removed. Tiles load lazily, and the service worker caches the ones a student has viewed. Budget: under 6 MB for all tiles.

**Rendering passes** (reuse the existing polygon fill, Bresenham line, and projection helpers in `tools/render-map.mjs`; rasterize each OSM class to a mask first, then paint):
1. **Ground:** 16x16 grass tiles in 4 variants (plain, tufts, small flowers, clover), picked by a position hash. The NAU campus polygon gets a slightly brighter lawn variant.
2. **Water, sports fields, parking, plazas:** water with a 1px dark shoreline and highlight dashes; pitches with striped turf and white boundary lines; parking with asphalt and white stall lines; pedestrian plazas (`highway=pedestrian` areas) with a brick-paver pattern.
3. **Roads and paths:** asphalt with a 1px curb edge, and dashed center lines on major roads; sandy paths with darker edge pixels found by edge detection on the path mask (gives a hand-drawn autotile look without authoring 47 blob tiles); rail as ties plus rails.
4. **Buildings in 3/4 view:** take the footprint mask M; wall height h = `building:levels` x 3 px, clamped to 6-14 (default 8). Roof = M shifted up by h; visible wall = (M extruded upward through h) minus roof. Campus buildings get red-brick walls with mortar lines, window rows every 4 px, and a door near the middle of the longest south-facing wall. Other buildings get stucco walls. Roofs use a small set of colors (slate, teal, terracotta) chosen by hash, with a light top edge and a dark lower edge. All buildings get a 1px dark outline and a soft drop shadow to the southeast. The building base stays on the true footprint, so GPS and pins line up.
5. **Resource buildings:** gold roof trim plus a small original banner-flag sprite, so they stand out like "dungeon entrances."
6. **Flagstaff touches:** an original ponderosa pine sprite (tall dark-green canopy with highlight clusters, brown trunk, shadow). Pines are placed at the 298 OSM `natural=tree` nodes, densely on a jittered grid inside wood/forest areas, and sparsely in campus lawns. They never go on paths, roads, or buildings, and are drawn sorted by y so overlaps look right. The Walkup Skydome (matched by OSM name) gets a shaded dome-roof treatment. Lumberjack Stadium is drawn as a striped field.
7. **Palette:** one original table of about 32 colors in `render-map.mjs`.

**Labels** (Leaflet layers, not baked into tiles, so text stays crisp):
- **Building signs:** a wooden-sign plaque `divIcon` in the pixel font under each of the 6 resource-building pins, shown at zoom 16 and above. Marked `aria-hidden`, because the pin's aria-label already names the building.
- **Street labels:** the fetch step writes `data/map-labels.json` (name, anchor lat/lon, rotation angle from the longest straight segment) for named roads in the bbox. That covers residential and larger roads, which includes Knoles, San Francisco, Beaver, McConnell, Riordan, Butler, and Milton. Labels are deduplicated to one per street per about 300 m and shown at zoom 16 and above as rotated outlined pixel text. Decorative and `aria-hidden`; the Quest Log stays the accessible equivalent.

**Review loop:** `node tools/render-map.mjs --preview` writes a 3x crop of north campus to the scratchpad. I review it, then share Playwright phone screenshots at zoom 16, 17, and 18 with the owner before committing the tile set.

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

## Remaining work, in order (phases 0-5 above are built; see Status)
1. **CSS bug:** add `[hidden] { display: none !important; }` to `css/style.css`. Re-run `npm test` and the e2e suite (`INSTRUCTOR_CODE=... node tests/e2e/run.mjs --shots <scratchpad>/shots`) on the current single-image map to confirm the app flow, then review the screenshots.
2. **Commit and push** the working prototype to `claude/affectionate-bell-a42avf` so nothing is lost if the container is reclaimed. Never commit `print/`.
3. **Map art v2:** extend `tools/fetch-osm.mjs` to keep `natural=tree` points, `building:levels`, pedestrian areas, and road names, and to write `data/map-labels.json`. Rewrite `tools/render-map.mjs` (passes above, tile cutting, `--preview`). Update `js/map.js` (tile layer, building signs, street labels with zoom-based visibility) and `css/style.css` (pixelated tiles, sign and label styles). In `sw.js`, drop `assets/map.png` from the precache. Delete `assets/map.png`.
   Done when: the preview crop and phone screenshots at z16/17/18 look like a coherent 16-bit overworld; pins sit on the correct buildings; GPS mock places the avatar on the Health and Learning Center; total tile size is under 6 MB.
4. **E2E updates:** the map step checks that tiles loaded (`.leaflet-tile-loaded` count > 0), 6 pins, building signs present at z16+.
5. **Phase 6 polish:** `README.md` instructor guide (setup, codes, rotating tokens, printing signs, kickoff runbook, verifying certificates, alternate route, limits, privacy statement, OSM attribution). Sync `docs/PLAN.md` with this plan.
6. **Commit, push, and share** the screenshots, sign sheet, and kickoff slide with the owner (via the scratchpad, since `print/` is gitignored). Then the owner does the deployment steps below.

## Testing
- Unit (`node --test`): hash/base32, normName, completion and alt codes, state migrate/export/import, lat/lon→pixel projection.
- E2E (`tests/e2e/run.mjs` drives the pre-installed Playwright library directly with iPhone 13 emulation and starts its own `http-server`): unlock → kickoff scan → checklist → backup export/import restores progress in a fresh context → scan URL → found → complete → instructor verifies; mocked geolocation; GPS denied; axe-core scan with zero serious/critical violations.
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
`npm test` (unit), `npm run e2e` with `INSTRUCTOR_CODE` set (e2e + axe), `node tools/render-map.mjs --preview` plus phone screenshots at three zoom levels for the map art, then a live check on the Pages URL after deploy.
