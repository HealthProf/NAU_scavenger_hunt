# HS-200 Resource Quest

An 8-bit-style scavenger hunt that gets HS-200 students out to find NAU student-support resources. Students open a website on their phone, enter a course code, create a pixel avatar, and explore a retro map of the NAU Flagstaff campus. Each resource office has a QR code sign on its door; scanning it marks that stop "found." When all required stops (plus any set number of optional ones) are found, students screenshot a completion certificate and upload it to Canvas.

Live site (after GitHub Pages is turned on): `https://healthprof.github.io/NAU_scavenger_hunt/`

## Privacy (shown to students in the app)

> Your name, avatar, progress, and location stay on this device. This app has no accounts, no analytics, and sends nothing to anyone. Location is optional and never saved. The site is hosted on GitHub Pages, which, like any web host, receives standard connection info (such as IP address) when the page loads. Clearing your browser data or using private browsing erases your progress.

All student data lives in the browser's `localStorage` on the student's own device. The site loads no third-party scripts, fonts, or map tiles. GPS positions are used live to draw the avatar and are never stored. QR codes put their token after `#` in the URL, which browsers do not send to the server.

## Honest limits

- **The codes deter casual misuse but are not security.** There is no server, so everything needed to check the course code, the QR codes, the completion code, and the alternate-route code ships to the browser. A student with web-development skills could bypass them.
- **QR photos can be shared** in group chats. Rotate the codes each semester (see below).
- **Progress can be lost.** It lives only in one browser on one phone. Clearing browser data, private mode, switching browsers, opening the link inside another app (Canvas, email, social media), going about a week without opening it on an iPhone, or getting a new phone can each lose it. The app teaches students to use one browser, to use the in-app **Scan** button, and to save a **backup code** that restores progress anywhere.
- **Indoor GPS is often 20-50 m off.** GPS is optional; the map and Quest Log work without it.
- **Students without a smartphone, or who cannot walk campus,** use the alternate route (below).

## One-time setup (owner)

1. Merge the development branch into `main`.
2. **Settings > General**: change the repository visibility to **Public** (GitHub Pages is free for public repos). Nothing private is committed: codes are stored only as hashes, and printed QR tokens stay in the ignored `print/` folder.
3. **Settings > Pages**: Source = "Deploy from a branch", Branch = `main`, folder = `/ (root)`. Wait a minute, then open the live URL.

The QR codes contain the live URL. If the repository is renamed or moved, reprint all signs.

## Each semester

These commands need Node.js 20+ (or ask Claude Code to run them). Run `npm install` once first.

```bash
# 1. Set the term, course code, instructor code, and which stops are required
node tools/set-codes.mjs --term "Spring 2027" --access "NEW-COURSE-CODE" --instructor "NEW-PRIVATE-CODE" --required start,chs,lwc,asc --optional 3

# 2. Make new QR codes (old signs stop working) and printable pages
node tools/make-qr.mjs --access "NEW-COURSE-CODE"
```

- **Before making signs,** read the `needsVerification` notes in `data/locations.json`. A stop with `"tokenHash": null` has no QR code yet; unless it is marked `noQr` or is the professor task, run `make-qr.mjs` before students use it.
- `--required` takes `all` or a comma list of stop ids (for example `start,chs,lwc,asc`). `start` (the in-class kickoff) is always required.
- `--optional 3` means the certificate also needs any 3 stops that are not required. The certificate lists the ones the student found. Use `--optional 0` for none.
- Stops marked `"noQr": true` in `data/locations.json` are information only: they show on the map with a website link, have no QR code, and cannot be required or counted.
- Changing `--term` also changes every completion code, so last semester's certificates won't verify this semester.
- `make-qr.mjs` writes `print/signs.html` (one letter-size sign per resource), `print/kickoff.html` (projector slide), and `print/tokens.json` (the raw codes). **Keep `tokens.json` somewhere private** (for example, your own drive). With it, `node tools/make-qr.mjs --reprint` rebuilds the pages without changing any codes. To replace one lost sign, `node tools/make-qr.mjs --only chs` changes only that stop.
- Commit and push the changed `data/config.json` and `data/locations.json` (they hold only hashes), never `print/`.
- Ask each office for permission before posting a sign, and confirm the room and details listed for them in `data/locations.json` (see "Resource information").

## Find My Professor's Office

This stop has no map pin. Students tap **Find My Professor's Office**, look the office up in Canvas or the NAU directory, and scan the QR code at the door. They see quick facts about the professor, and the professor's name appears on their certificate. Scanning any participating professor counts.

To add a professor (ask them first):

```bash
node tools/add-professor.mjs --uid abc123 --dry-run                        # preview the facts
node tools/add-professor.mjs --uid abc123 --office "Building, Room 123"    # add them and make the sign
```

- The `uid` is the last part of their directory link (`directory.nau.edu/person/abc123`). Facts come from the public NAU directory when you run the command; the app itself never contacts the directory. Behind a proxy, put `NODE_USE_ENV_PROXY=1` in front.
- Many directory entries list no office or bio. Use `--office`, and edit the `facts` in `data/professors.json` by hand if you like. Facts are stored in the app, not in the QR code, so editing them never means reprinting a sign. Re-running the command keeps your edits; add `--refresh` to replace them with current directory facts.
- Print `print/professor-signs.html`. Keep `print/professor-tokens.json` private; you need it to reprint. Commit only `data/professors.json`.
- Professor codes do **not** change when you run `make-qr.mjs` each semester, so door signs can stay up. Use `--rotate` to replace one, or `--remove abc123` to take someone out.
- The professor's name on the certificate is not part of the verification code, so it cannot be verified.

## In-class kickoff (about 15 minutes)

1. Before class: open `print/kickoff.html` and put it on the projector. It shows the site URL, the course code (if you passed `--access`), the big kickoff QR code, and a small **camera test** code.
2. Students open the URL in their phone's **main browser** (Safari or Chrome, not inside Canvas), enter the course code, and create an avatar.
3. Students tap **Scan** in the app and scan the big code. They get "Quest Started!" and a **setup check**: confirm their browser, rule out private mode, test the Scan button on the camera test code, save a backup code, and optionally try GPS. The setup check flags in-app browsers and blocked storage so you can help on the spot.
4. Anyone who can't finish (no phone, camera problems, can't walk campus) gets a follow-up or the alternate route.

## Checking submissions

Open `instructor.html` on the live site (it is not linked from the app) and enter your instructor code.

- **Verify a certificate:** type the name and 8-character code from the student's screenshot. The page says whether the code is valid for the campus route or the alternate route. Capitalization and spacing in the name don't matter, but spelling does. Also check that the screenshot shows the current term. The finish time on the certificate is shown but cannot be verified.
- **Alternate route:** type the student's name (as they entered it in the app, ideally their Canvas name) to get a 6-character code. The student enters it under **Me > Alternate route code**. Each stop then completes by reading about the resource and answering one question. Their certificate is marked "Alternate route."

## Resource information

Stops live in `data/locations.json`. Facts were gathered from nau.edu pages on the `verifiedOn` date; each entry lists its `sources` and a `needsVerification` flag with a note. Before printing signs, confirm the location and details with each office.

To edit a stop, change its text fields (`summary`, `services`, `whyItMatters`, `room`, `directions`, `website`, `phone`, `altQuestion`). Keep alternate-route questions answerable from the stop's own information. To add a stop, copy an existing entry, give it a new `id`, set `buildingId` (add a building if needed), then run `make-qr.mjs --only <new id>` and the map steps below.

## The map

The map is original 16-bit-style pixel art drawn from OpenStreetMap data: real building footprints, paths, roads, trees, and fields. Because of that, the GPS avatar lines up with the art. The tiles are pre-rendered into `assets/tiles/` (about 1.8 MB, loaded only as needed). To refresh the map after campus changes:

```bash
NODE_USE_ENV_PROXY=1 node tools/fetch-osm.mjs   # downloads campus data, updates pins and street labels
node tools/render-map.mjs                       # redraws the tiles
```

Map data &copy; OpenStreetMap contributors, available under the [Open Database License](https://www.openstreetmap.org/copyright). The attribution is shown on the map.

## Development

```bash
npm install
npm test                                        # unit tests
INSTRUCTOR_CODE=... npm run e2e                 # end-to-end phone tests + accessibility scans (needs print/tokens.json)
npm run serve                                   # local preview at http://localhost:8080
```

Structure: `index.html` + `js/` (app), `instructor.html`, `css/style.css`, `data/` (config, stops, professors, map metadata), `assets/` (tiles, font, icons), `vendor/` (Leaflet, jsQR), `tools/` (build scripts), `tests/`. The full design and decisions are in `docs/PLAN.md`.

## Credits and licenses

- Map data: OpenStreetMap contributors (ODbL 1.0).
- [Leaflet](https://leafletjs.com) 1.9.4 (BSD-2-Clause), [jsQR](https://github.com/cozmo/jsQR) 1.4.0 (Apache-2.0), and the Press Start 2P font (SIL Open Font License) are included in `vendor/` and `assets/fonts/` with their licenses.
- All map tiles, sprites, and avatar art are original to this project. No NAU logos are used.
