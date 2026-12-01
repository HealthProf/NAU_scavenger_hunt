#!/usr/bin/env node
// Renders data/osm/campus.geojson as original 16-bit-style top-down pixel art
// and cuts it into standard Web Mercator XYZ tiles:
//   assets/tiles/{z}/{x}/{y}.png  for z = 15, 16, 17 (z17 is the native art scale, ~1 m per pixel)
// Also writes data/map-meta.json for the app.
//
// All tiles, sprites, and colors below are original, defined in this file.
// Map data (c) OpenStreetMap contributors, ODbL 1.0.
//
// Usage: node tools/render-map.mjs [--preview <png path>]
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, statSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const Z = 17;
const TILE = 256;
const MIN_Z = 15;
const previewIdx = process.argv.indexOf('--preview');
const PREVIEW = previewIdx > 0 ? process.argv[previewIdx + 1] : null;

const gj = JSON.parse(readFileSync('data/osm/campus.geojson', 'utf8'));
const locs = JSON.parse(readFileSync('data/locations.json', 'utf8'));
const [WEST, SOUTH, EAST, NORTH] = gj.bbox;

// ---------------------------------------------------------------------------
// Projection: global Web Mercator pixels at zoom 17, so tiles line up with GPS.
const WORLD = TILE * 2 ** Z;
const gx = (lon) => ((lon + 180) / 360) * WORLD;
const gy = (lat) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * WORLD;
};
const ALIGN = 2 ** (Z - MIN_Z); // canvas aligned so lower-zoom tiles are whole
let tx0 = Math.floor(gx(WEST) / TILE), tx1 = Math.floor(gx(EAST) / TILE);
let ty0 = Math.floor(gy(NORTH) / TILE), ty1 = Math.floor(gy(SOUTH) / TILE);
tx0 = Math.floor(tx0 / ALIGN) * ALIGN;
ty0 = Math.floor(ty0 / ALIGN) * ALIGN;
tx1 = Math.ceil((tx1 + 1) / ALIGN) * ALIGN - 1;
ty1 = Math.ceil((ty1 + 1) / ALIGN) * ALIGN - 1;
const OX = tx0 * TILE, OY = ty0 * TILE;
const W = (tx1 - tx0 + 1) * TILE, H = (ty1 - ty0 + 1) * TILE;
const px = ([lon, lat]) => [gx(lon) - OX, gy(lat) - OY];
const N = W * H;
const inCanvas = (x, y) => x >= 0 && y >= 0 && x < W && y < H;

// ---------------------------------------------------------------------------
// Palette (original). Each color also gets a darker "shadow" twin.
const BASE = {
  K: '#1c1a24', white: '#eeefe8',
  // ground
  g0: '#4f9a3a', g1: '#3d7f2e', g2: '#6db84c', gc: '#3f8a33',
  l0: '#5cab42', l1: '#4a9236', l2: '#7cc45a', lc: '#4c9c3b',
  w0: '#3f7a32', w1: '#336a2a', w2: '#4f8c3c',
  fy: '#f2d35c', fw: '#f4f1e4', fp: '#e57a9a',
  pitch0: '#4ea844', pitch1: '#5ab84f',
  park: '#6a6c74', parkLine: '#d9d9d2', curb: '#a7a49b',
  water: '#3b7bd4', waterHi: '#7fb2f0', shore: '#1f4f94',
  plaza: '#c99b74', plazaLine: '#a77b57', plazaEdge: '#8c6446',
  path: '#e2c98f', pathHi: '#f1deae', pathEdge: '#bf9f62',
  road: '#5b5e67', roadSpeck: '#666973', dash: '#f0c64a',
  ballast: '#8a7d6e', tie: '#5e4636', rail: '#b4b9c0',
  // buildings
  brick: '#a84c38', brickDark: '#7e3628', brickLight: '#c0614a',
  stucco: '#d6c39e', stuccoDark: '#b49f7a', stuccoLight: '#e6d7b6',
  win: '#2b3a5e', winHi: '#8fb3e0', door: '#5a3420', doorDark: '#2a1a10',
  slate0: '#5d6878', slate1: '#7b8899', slate2: '#424b57', slate3: '#535d6b',
  teal0: '#3e7c84', teal1: '#5aa1a8', teal2: '#2b5a60', teal3: '#366d74',
  terra0: '#b0603a', terra1: '#cf8257', terra2: '#7f4127', terra3: '#9d5433',
  blue0: '#2f5fb3', blue1: '#4c7fd6', blue2: '#1f417f', blue3: '#2a54a0',
  gold: '#ffc627', goldDark: '#c9961a', navy: '#1d3b6e',
  dome0: '#eef0f4', dome1: '#cfd3db', dome2: '#aeb3bd', dome3: '#8f95a0', domeRib: '#9ea3ad',
  // trees
  pineH: '#5fa04a', pineP: '#2f6e36', pineD: '#1f4d2a', pineK: '#142a1a',
  roundH: '#8cc65a', roundP: '#4f9a3c', roundD: '#2f6a2a', roundK: '#16301a',
  trunk: '#7a4f2a', trunkD: '#523419',
};
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const PAL = []; // [[r,g,b], ...]
const C = {}; // name -> index
const SHADOW = []; // index -> shadow index
for (const [name, hex] of Object.entries(BASE)) {
  C[name] = PAL.length;
  PAL.push(hexRgb(hex));
}
const baseCount = PAL.length;
for (let i = 0; i < baseCount; i++) {
  const [r, g, b] = PAL[i];
  SHADOW[i] = PAL.length;
  PAL.push([Math.round(r * 0.62), Math.round(g * 0.66), Math.min(255, Math.round(b * 0.74 + 12))]);
}
for (let i = baseCount; i < PAL.length; i++) SHADOW[i] = i;
if (PAL.length > 256) throw new Error('Palette too large');

// ---------------------------------------------------------------------------
// Buffers
const canvas = new Uint8Array(N);
const cover = new Uint8Array(N); // 0 ground, 1 campus lawn, 2 green, 3 wood, 4 pitch, 5 parking, 6 water, 7 plaza
const way = new Uint8Array(N); // 0 none, 1 path, 2 service, 3 road, 4 major, 5 rail
const xing = new Uint8Array(N); // path crossing a road
const dashes = new Uint8Array(N);
const occ = new Uint8Array(N); // building footprints
const shade = new Uint8Array(N);

const hash2 = (x, y) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
};
const hashStr = (s) => {
  let h = 2166136261;
  for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
};

// ---------------------------------------------------------------------------
// Raster primitives
function ringsOf(geom) {
  if (geom.type === 'Polygon') return geom.coordinates;
  if (geom.type === 'MultiPolygon') return geom.coordinates.flat();
  return [];
}

// Even-odd scanline fill. rings: arrays of [x,y] in canvas pixels.
function fillPx(rings, plot) {
  let minY = Infinity, maxY = -Infinity;
  for (const r of rings) for (const [, y] of r) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
  minY = Math.max(0, Math.floor(minY));
  maxY = Math.min(H - 1, Math.ceil(maxY));
  const xs = [];
  for (let y = minY; y <= maxY; y++) {
    const sy = y + 0.5;
    xs.length = 0;
    for (const r of rings) {
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [x0, y0] = r[j];
        const [x1, y1] = r[i];
        if ((y0 <= sy && y1 > sy) || (y1 <= sy && y0 > sy)) xs.push(x0 + ((sy - y0) / (y1 - y0)) * (x1 - x0));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil(xs[k] - 0.5));
      const b = Math.min(W - 1, Math.floor(xs[k + 1] - 0.5));
      for (let x = a; x <= b; x++) plot(x, y);
    }
  }
}
const fillGeo = (geom, plot) => fillPx(ringsOf(geom).map((r) => r.map(px)), plot);

function line([ax, ay], [bx, by], plot) {
  let x0 = Math.round(ax), y0 = Math.round(ay);
  const x1 = Math.round(bx), y1 = Math.round(by);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy, step = 0;
  for (;;) {
    plot(x0, y0, step++);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

function strokeGeo(geom, width, plot) {
  const lines = geom.type === 'LineString' ? [geom.coordinates]
    : geom.type === 'MultiLineString' ? geom.coordinates
    : ringsOf(geom);
  const r0 = -Math.floor((width - 1) / 2);
  let total = 0;
  for (const ln of lines) {
    const pts = ln.map(px);
    for (let i = 1; i < pts.length; i++) {
      line(pts[i - 1], pts[i], (x, y, s) => {
        for (let a = r0; a < r0 + width; a++) for (let b = r0; b < r0 + width; b++) {
          if (inCanvas(x + a, y + b)) plot(x + a, y + b, total + s, a === 0 && b === 0);
        }
      });
      total += Math.ceil(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    }
  }
}

const by = (cls) => gj.features.filter((f) => f.properties.cls === cls);

// ---------------------------------------------------------------------------
// 1. Land cover masks
const coverOrder = [['campus', 1], ['green', 2], ['wood', 3], ['pitch', 4], ['parking', 5], ['water', 6], ['plaza', 7]];
for (const [cls, v] of coverOrder) for (const f of by(cls)) fillGeo(f.geometry, (x, y) => { cover[y * W + x] = v; });

// 2. Ways
for (const f of by('path')) strokeGeo(f.geometry, 3, (x, y) => { const i = y * W + x; if (!way[i]) way[i] = 1; });
const roadPlot = (v) => (x, y) => {
  const i = y * W + x;
  if (way[i] === 1) xing[i] = 1;
  if (way[i] < v || way[i] === 1) way[i] = Math.max(v, way[i] === 1 ? v : way[i]);
};
for (const f of by('service')) strokeGeo(f.geometry, 4, roadPlot(2));
for (const f of by('road')) strokeGeo(f.geometry, 7, roadPlot(3));
for (const f of by('major-road')) {
  strokeGeo(f.geometry, 10, roadPlot(4));
  strokeGeo(f.geometry, 1, (x, y, s) => { if (s % 10 < 5) dashes[y * W + x] = 1; });
}
for (const f of by('rail')) strokeGeo(f.geometry, 5, (x, y) => { way[y * W + x] = 5; });
// Crosswalks only where the path really crosses (not along a whole sidewalk).
for (let i = 0; i < N; i++) if (xing[i] && way[i] < 3) xing[i] = 0;

// ---------------------------------------------------------------------------
// 3. Ground art (16x16 original grass tiles)
const GRASS_TILES = [
  [
    '................', '.....,..........', '....,\'..........', '................',
    '..........,.....', '.........,\'.....', '................', '................',
    '..,.............', '.,\'.............', '................', '.............,..',
    '............,\'..', '................', '......,.........', '.....,\'.........',
  ],
  [
    '................', '..,.,...........', '..\',\'...........', '................',
    '.........,.,....', '.........\',\'....', '................', '....,...........',
    '...,\',..........', '................', '...........,.,..', '...........\',\'..',
    '................', '.,.,............', '.\',\'............', '................',
  ],
  [
    '................', '....w...........', '...wyw..........', '....w...........',
    '..........p.....', '.........pyp....', '..........p.....', '................',
    '..,.............', '.,\'.............', '.............w..', '............wyw.',
    '.............w..', '......,.........', '.....,\'.........', '................',
  ],
  [
    '................', '..cc............', '.c\'\'c...........', '..cc............',
    '................', '.........cc.....', '........c\'\'c....', '.........cc.....',
    '................', '................', '...cc...........', '..c\'\'c..........',
    '...cc......,....', '..........,\'....', '................', '................',
  ],
];
for (const t of GRASS_TILES) for (const row of t) if (row.length !== 16 || t.length !== 16) throw new Error('bad grass tile');
const GRASS_SETS = {
  ground: { '.': C.g0, ',': C.g1, "'": C.g2, c: C.gc, y: C.fy, w: C.fw, p: C.fp },
  lawn: { '.': C.l0, ',': C.l1, "'": C.l2, c: C.lc, y: C.fy, w: C.fw, p: C.fp },
  wood: { '.': C.w0, ',': C.w1, "'": C.w2, c: C.w1, y: C.w2, w: C.w2, p: C.w2 },
};
function grassAt(x, y, set) {
  const cx = x >> 4, cy = y >> 4;
  const h = hash2(cx, cy) % 100;
  const t = h < 52 ? 0 : h < 78 ? 1 : h < 90 ? 2 : 3;
  // Offset tiles by a per-cell shift so the repeat is less obvious.
  const sx = (hash2(cy, cx) & 7);
  return GRASS_SETS[set][GRASS_TILES[t][y & 15][(x + sx) & 15]];
}

const coverAt = (x, y) => (inCanvas(x, y) ? cover[y * W + x] : 0);
const wayAt = (x, y) => (inCanvas(x, y) ? way[y * W + x] : 0);
const coverEdge = (x, y, v) => coverAt(x - 1, y) !== v || coverAt(x + 1, y) !== v || coverAt(x, y - 1) !== v || coverAt(x, y + 1) !== v;

for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const cv = cover[i];
    let c;
    switch (cv) {
      case 1: case 2: c = grassAt(x, y, 'lawn'); break;
      case 3: c = grassAt(x, y, 'wood'); break;
      case 4: c = coverEdge(x, y, 4) ? C.white : (Math.floor(y / 8) % 2 ? C.pitch1 : C.pitch0); break;
      case 5: c = coverEdge(x, y, 5) ? C.curb : (x % 7 === 0 && y % 14 !== 0 ? C.parkLine : C.park); break;
      case 6: c = coverEdge(x, y, 6) ? C.shore : (y % 6 === 0 && (x + y * 3) % 11 < 3 ? C.waterHi : C.water); break;
      case 7: c = coverEdge(x, y, 7) ? C.plazaEdge : (y % 4 === 0 || (x + (Math.floor(y / 4) % 2) * 4) % 8 === 0 ? C.plazaLine : C.plaza); break;
      default: c = grassAt(x, y, 'ground');
    }
    canvas[i] = c;
  }
}

// ---------------------------------------------------------------------------
// 4. Paths, roads, rail
const isRoad = (v) => v >= 2 && v <= 4;
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const v = way[i];
    if (!v) continue;
    if (v === 1) {
      const edge = [wayAt(x - 1, y), wayAt(x + 1, y), wayAt(x, y - 1), wayAt(x, y + 1)].some((n) => n === 0);
      canvas[i] = edge ? C.pathEdge : hash2(x, y) % 13 === 0 ? C.pathHi : C.path;
    } else if (isRoad(v)) {
      const edge = [wayAt(x - 1, y), wayAt(x + 1, y), wayAt(x, y - 1), wayAt(x, y + 1)].some((n) => !isRoad(n) && n !== 5);
      if (xing[i] && !edge) canvas[i] = ((x + y) >> 1) % 2 === 0 ? C.white : C.road;
      else if (edge) canvas[i] = C.curb;
      else if (dashes[i]) canvas[i] = C.dash;
      else canvas[i] = hash2(x, y) % 19 === 0 ? C.roadSpeck : C.road;
    } else if (v === 5) {
      canvas[i] = C.ballast;
    }
  }
}
for (const f of by('rail')) {
  strokeGeo(f.geometry, 5, (x, y, s) => { if (s % 3 === 0) canvas[y * W + x] = C.tie; });
  strokeGeo(f.geometry, 3, (x, y, s, center) => { if (!center) canvas[y * W + x] = C.rail; });
}

// ---------------------------------------------------------------------------
// 5. Objects: buildings and trees, drawn back-to-front (by base y)
const objects = [];
const targetIds = new Set(locs.buildings.map((b) => b.osmId).filter(Boolean));
const flags = [];

const ROOFS = {
  slate: [C.slate0, C.slate1, C.slate2, C.slate3],
  teal: [C.teal0, C.teal1, C.teal2, C.teal3],
  terra: [C.terra0, C.terra1, C.terra2, C.terra3],
  blue: [C.blue0, C.blue1, C.blue2, C.blue3],
};

for (const f of [...by('building'), ...by('campus-building')]) {
  const rings = ringsOf(f.geometry).map((r) => r.map(px));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of rings) for (const [x, y] of r) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  const campus = f.properties.cls === 'campus-building';
  const isDome = /skydome/i.test(f.properties.name || '');
  const target = targetIds.has(f.id);
  const lv = f.properties.levels;
  const hgt = isDome ? 7 : lv ? Math.max(6, Math.min(18, Math.round(lv * 3) + 3)) : campus ? 11 : 5;
  const bx0 = Math.floor(minX) - 1, by0 = Math.floor(minY) - hgt - 1;
  const bw = Math.ceil(maxX) - bx0 + 2, bh = Math.ceil(maxY) - by0 + 2;
  if (bw <= 2 || bh <= 2 || bx0 > W || by0 > H || bx0 + bw < 0 || by0 + bh < 0) continue;
  const M = new Uint8Array(bw * bh);
  fillPx(rings, (x, y) => {
    const lx = x - bx0, ly = y - by0;
    if (lx >= 0 && ly >= 0 && lx < bw && ly < bh) M[ly * bw + lx] = 1;
    occ[y * W + x] = 1;
  });
  const m = (x, y) => (x >= 0 && y >= 0 && x < bw && y < bh ? M[y * bw + x] : 0);
  const R = (x, y) => m(x, y + hgt);
  const E = (x, y) => { for (let k = 0; k <= hgt; k++) if (m(x, y + k)) return 1; return 0; };
  const Ebuf = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) Ebuf[y * bw + x] = E(x, y);
  const e = (x, y) => (x >= 0 && y >= 0 && x < bw && y < bh ? Ebuf[y * bw + x] : 0);

  // Shadow to the southeast (applied before objects are drawn).
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    if (!m(x, y)) continue;
    for (const [dx, dy] of [[3, 1], [2, 2], [1, 2]]) {
      const gx2 = bx0 + x + dx, gy2 = by0 + y + dy;
      if (inCanvas(gx2, gy2)) shade[gy2 * W + gx2] = 1;
    }
  }

  const roofKind = target ? 'blue' : isDome ? null : campus ? (hashStr(f.id) % 3 === 0 ? 'teal' : 'slate') : (hashStr(f.id) % 3 === 0 ? 'slate' : 'terra');
  const wallSet = campus ? [C.brick, C.brickDark, C.brickLight] : [C.stucco, C.stuccoDark, C.stuccoLight];

  // Roof geometry for the dome and the flag.
  let rTop = Infinity, rcx = 0, rcy = 0, rn = 0;
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (R(x, y)) { rcx += x; rcy += y; rn++; if (y < rTop) rTop = y; }
  rcx /= rn || 1; rcy /= rn || 1;
  let rMax = 1;
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (R(x, y)) rMax = Math.max(rMax, Math.hypot(x - rcx, y - rcy));

  // Door: longest run along the bottom of the south wall.
  let door = null;
  {
    let best = null;
    for (let y = 0; y < bh; y++) {
      let run = 0;
      for (let x = 0; x <= bw; x++) {
        const bottom = x < bw && e(x, y) && !R(x, y) && !e(x, y + 1);
        if (bottom) run++;
        else {
          if (run >= 7 && (!best || run > best.len)) best = { len: run, x: x - run, y };
          run = 0;
        }
      }
    }
    if (best && hgt >= 5) door = { x: best.x + Math.floor(best.len / 2) - 1, y: best.y };
  }

  // Rooftop vents / AC boxes on bigger roofs (fully inside the roof, away from edges).
  const vents = [];
  if (!isDome && rn > 220) {
    const want = Math.min(6, Math.floor(rn / 450) + 1);
    let seed = hashStr(f.id);
    for (let tries = 0; tries < 40 && vents.length < want; tries++) {
      seed = Math.imul(seed ^ (seed >>> 15), 2246822507) >>> 0;
      const vw = 3 + (seed % 3), vh = 3;
      const vx = (seed >>> 8) % bw, vy = (seed >>> 16) % bh;
      let ok = true;
      for (let yy = vy - 2; yy < vy + vh + 2 && ok; yy++) for (let xx = vx - 2; xx < vx + vw + 2 && ok; xx++) if (!R(xx, yy)) ok = false;
      if (ok && !vents.some((v) => Math.abs(v.x - vx) < 8 && Math.abs(v.y - vy) < 8)) vents.push({ x: vx, y: vy, w: vw, h: vh });
    }
  }

  objects.push({
    y: Math.ceil(maxY),
    draw() {
      for (let y = 0; y < bh; y++) {
        for (let x = 0; x < bw; x++) {
          if (!e(x, y)) continue;
          const gx2 = bx0 + x, gy2 = by0 + y;
          if (!inCanvas(gx2, gy2)) continue;
          const i = gy2 * W + gx2;
          const outline = !e(x - 1, y) || !e(x + 1, y) || !e(x, y - 1) || !e(x, y + 1);
          if (outline) { canvas[i] = C.K; continue; }
          if (R(x, y)) {
            if (isDome) {
              const d = Math.hypot(x - rcx, y - rcy) / rMax;
              const ang = Math.atan2(y - rcy, x - rcx);
              const rib = d > 0.2 && Math.abs(((ang * 6) / Math.PI) % 1) < 0.08;
              canvas[i] = rib ? C.domeRib : d < 0.3 ? C.dome0 : d < 0.6 ? C.dome1 : d < 0.85 ? C.dome2 : C.dome3;
              continue;
            }
            const [r0, r1, r2, r3] = ROOFS[roofKind];
            if (target) {
              const ring = !R(x - 2, y) || !R(x + 2, y) || !R(x, y - 2) || !R(x, y + 2);
              const ring1 = !R(x - 1, y) || !R(x + 1, y) || !R(x, y - 1) || !R(x, y + 1);
              if (ring1) { canvas[i] = C.goldDark; continue; }
              if (ring) { canvas[i] = C.gold; continue; }
            }
            const edge1 = !R(x - 1, y) || !R(x + 1, y) || !R(x, y - 1) || !R(x, y + 1);
            if (edge1) { canvas[i] = !R(x, y + 1) ? r2 : r1; continue; } // parapet: lit, dark at the eave
            const inner = !R(x - 2, y) || !R(x, y - 2);
            if (inner && rn > 120) { canvas[i] = r2; continue; } // shadow inside the parapet (top/left)
            const vent = vents.find((v) => x >= v.x && x < v.x + v.w && y >= v.y && y < v.y + v.h);
            if (vent) { canvas[i] = y === vent.y ? r1 : x === vent.x + vent.w - 1 || y === vent.y + vent.h - 1 ? C.K : r3; continue; }
            canvas[i] = (y - rTop) % 4 === 3 ? r3 : r0;
            continue;
          }
          // Wall: row index from the top of this wall run.
          let r = 0;
          while (e(x, y - r - 1) && !R(x, y - r - 1)) r++;
          let len = r + 1;
          while (e(x, y + len - r) && !R(x, y + len - r)) len++;
          const [w0, w1, w2] = wallSet;
          let c = w0;
          if (r === 0) c = w1;
          else if (r === len - 1) c = w1;
          else if (r >= 2 && r <= len - 3 && (r - 2) % 4 < 2 && (gx2 % 4 === 1 || gx2 % 4 === 2)) c = (r - 2) % 4 === 0 && gx2 % 4 === 1 ? C.winHi : C.win;
          else if (campus && r % 3 === 0) c = w1;
          else if (gx2 % 4 === 0 && campus) c = w2;
          canvas[i] = c;
        }
      }
      if (door) {
        for (let dy = 0; dy < Math.min(5, hgt - 1); dy++) for (let dx = 0; dx < 3; dx++) {
          const gx2 = bx0 + door.x + dx, gy2 = by0 + door.y - dy;
          if (!inCanvas(gx2, gy2)) continue;
          const edgePix = dx === 0 || dx === 2 || dy === Math.min(5, hgt - 1) - 1;
          canvas[gy2 * W + gx2] = edgePix ? C.doorDark : C.door;
        }
      }
      if (target && rn) flags.push({ x: bx0 + Math.round(rcx), y: by0 + rTop + 2 });
    },
  });
}

// Trees ------------------------------------------------------------------------
const PINE = [
  '.....K.....', '....KHK....', '....KHPK...', '...KHPPDK..', '...KHPDDK..', '..KHPPPDK..',
  '...KKPDKK..', '..KHPPPDDK.', '.KHHPPPPDK.', '..KKPPPDKK.', '.KHPPPPPDDK', 'KHHPPPPPPDK',
  'KHPPPPPPDDK', '.KKDDDDDDK.', '....KTtK...', '....KTtK...', '.....KK....',
];
const ROUND = [
  '...KKKKK...', '..KHHPPPK..', '.KHHPPPPDK.', 'KHHPPHPPPDK', 'KHPPPPPPPDK', 'KPPHPPPPDDK',
  'KPPPPPPDDDK', '.KPPPPDDDK.', '..KKDDDDKK.', '....KTtK...', '....KTtK...', '.....KK....',
];
for (const s of [PINE, ROUND]) for (const row of s) if (row.length !== 11) throw new Error(`bad tree row "${row}"`);
const PINE_PAL = { K: C.pineK, H: C.pineH, P: C.pineP, D: C.pineD, T: C.trunk, t: C.trunkD };
const ROUND_PAL = { K: C.roundK, H: C.roundH, P: C.roundP, D: C.roundD, T: C.trunk, t: C.trunkD };

function clearAround(x, y, r, allowCover = [0, 1, 2, 3]) {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const xx = x + dx, yy = y + dy;
    if (!inCanvas(xx, yy)) return false;
    const i = yy * W + xx;
    if (way[i] || occ[i] || !allowCover.includes(cover[i])) return false;
  }
  return true;
}

const treeSpots = [];
function addTree(x, y, kind) {
  treeSpots.push({ x, y, kind });
  for (let dy = -2; dy <= 1; dy++) for (let dx = -5; dx <= 6; dx++) {
    const xx = x + dx + 2, yy = y + dy;
    if (inCanvas(xx, yy) && (dx * dx) / 36 + (dy * dy) / 4 <= 1) shade[yy * W + xx] = 1;
  }
  objects.push({
    y,
    draw() {
      const sprite = kind === 'pine' ? PINE : ROUND;
      const pal = kind === 'pine' ? PINE_PAL : ROUND_PAL;
      const top = y - sprite.length + 1, left = x - 5;
      sprite.forEach((row, ry) => {
        for (let rx = 0; rx < row.length; rx++) {
          const ch = row[rx];
          if (ch === '.') continue;
          const xx = left + rx, yy = top + ry;
          if (inCanvas(xx, yy)) canvas[yy * W + xx] = pal[ch];
        }
      });
    },
  });
}

for (const f of by('tree')) {
  const [x, y] = px(f.geometry.coordinates).map(Math.round);
  if (!inCanvas(x, y) || occ[y * W + x]) continue;
  const kind = f.properties.leaf === 'broad' ? 'round' : f.properties.leaf === 'needle' ? 'pine' : hashStr(f.id) % 10 < 7 ? 'pine' : 'round';
  addTree(x, y, kind);
}
const tooCloseToTree = (x, y, d) => treeSpots.some((t) => Math.abs(t.x - x) < d && Math.abs(t.y - y) < d);
function scatter(spacing, prob, coverVals, clearance, minGap, kindFn) {
  for (let gy2 = spacing; gy2 < H - 2; gy2 += spacing) {
    for (let gx2 = spacing; gx2 < W - 6; gx2 += spacing) {
      const h = hash2(gx2 * 7 + 3, gy2 * 13 + 5);
      if ((h % 1000) / 1000 >= prob) continue;
      const x = gx2 + ((h >>> 10) % spacing) - (spacing >> 1);
      const y = gy2 + ((h >>> 20) % spacing) - (spacing >> 1);
      if (!inCanvas(x, y) || !coverVals.includes(cover[y * W + x])) continue;
      if (!clearAround(x, y, clearance)) continue;
      if (tooCloseToTree(x, y, minGap)) continue;
      addTree(x, y, kindFn(h));
    }
  }
}
scatter(8, 0.9, [3], 3, 6, () => 'pine'); // forest
scatter(13, 0.55, [1, 2], 3, 9, (h) => (h % 10 < 7 ? 'pine' : 'round')); // campus lawns and parks
scatter(14, 0.45, [0], 3, 9, (h) => (h % 10 < 8 ? 'pine' : 'round')); // neighborhoods and open ground

// Apply shadows (once, never compounding), then draw objects back to front.
for (let i = 0; i < N; i++) if (shade[i] && !occ[i]) canvas[i] = SHADOW[canvas[i]];
objects.sort((a, b) => a.y - b.y);
for (const o of objects) o.draw();

// Banner flags on resource buildings.
const FLAG = ['K.......', 'KGGGGGG.', 'KGNNGGGG', 'KGGGGGG.', 'K.......', 'K.......', 'K.......', 'K.......', 'K.......'];
const FLAG_PAL = { K: C.K, G: C.gold, N: C.navy };
for (const fl of flags) {
  const top = fl.y - FLAG.length + 1;
  FLAG.forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      if (row[rx] === '.') continue;
      const xx = fl.x + rx, yy = top + ry;
      if (inCanvas(xx, yy)) canvas[yy * W + xx] = FLAG_PAL[row[rx]];
    }
  });
}

// ---------------------------------------------------------------------------
// Indexed PNG encoder (palette PNGs are ~3x smaller than RGB for pixel art).
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodeIndexed(w, h, idx) {
  // Remap to the colors used in this image only.
  const map = new Int16Array(PAL.length).fill(-1);
  const used = [];
  for (const v of idx) if (map[v] < 0) { map[v] = used.length; used.push(v); }
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w + 1)] = 0;
    for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = map[idx[y * w + x]];
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 3; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const plte = Buffer.from(used.flatMap((v) => PAL[v]));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('PLTE', plte),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Majority-color 2x downsample (keeps pixel art crisp at lower zooms).
function downsample(src, w, h) {
  const w2 = w >> 1, h2 = h >> 1;
  const out = new Uint8Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    const a = src[(2 * y) * w + 2 * x], b = src[(2 * y) * w + 2 * x + 1];
    const c = src[(2 * y + 1) * w + 2 * x], d = src[(2 * y + 1) * w + 2 * x + 1];
    out[y * w2 + x] = a === b || a === c || a === d ? a : b === c || b === d ? b : c === d ? c : a;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Cut tiles
rmSync('assets/tiles', { recursive: true, force: true });
const bx0 = gx(WEST) - OX, bx1 = gx(EAST) - OX, byN = gy(NORTH) - OY, byS = gy(SOUTH) - OY;
let img = canvas, iw = W, ih = H, totalBytes = 0, count = 0;
for (let z = Z; z >= MIN_Z; z--) {
  const f = 2 ** (Z - z);
  const ntx = iw / TILE, nty = ih / TILE;
  for (let ty = 0; ty < nty; ty++) {
    for (let tx = 0; tx < ntx; tx++) {
      const x0 = tx * TILE * f, x1 = (tx + 1) * TILE * f, y0 = ty * TILE * f, y1 = (ty + 1) * TILE * f;
      if (x1 <= bx0 || x0 >= bx1 || y1 <= byN || y0 >= byS) continue;
      const tileIdx = new Uint8Array(TILE * TILE);
      for (let y = 0; y < TILE; y++) tileIdx.set(img.subarray((ty * TILE + y) * iw + tx * TILE, (ty * TILE + y) * iw + tx * TILE + TILE), y * TILE);
      const dir = `assets/tiles/${z}/${tx0 / f + tx}`;
      mkdirSync(dir, { recursive: true });
      const buf = encodeIndexed(TILE, TILE, tileIdx);
      writeFileSync(`${dir}/${ty0 / f + ty}.png`, buf);
      totalBytes += buf.length;
      count++;
    }
  }
  if (z > MIN_Z) {
    img = downsample(img, iw, ih);
    iw >>= 1;
    ih >>= 1;
  }
}
console.log(`Wrote ${count} tiles, ${(totalBytes / 1048576).toFixed(2)} MB (canvas ${W}x${H}, palette ${PAL.length})`);

// ---------------------------------------------------------------------------
// Meta
const pins = locs.buildings.filter((b) => b.lat != null);
const center = pins.length
  ? [pins.reduce((s, b) => s + b.lat, 0) / pins.length, pins.reduce((s, b) => s + b.lon, 0) / pins.length]
  : [(SOUTH + NORTH) / 2, (WEST + EAST) / 2];
const pad = 0.0016;
writeFileSync('data/map-meta.json', JSON.stringify({
  tiles: { url: 'assets/tiles/{z}/{x}/{y}.png', minZoom: MIN_Z, maxNativeZoom: Z, maxZoom: 19 },
  bounds: [[SOUTH, WEST], [NORTH, EAST]],
  initialView: { center: center.map((v) => +v.toFixed(6)), zoom: 16 },
  initialBounds: pins.length
    ? [[Math.min(...pins.map((b) => b.lat)) - pad, Math.min(...pins.map((b) => b.lon)) - pad],
       [Math.max(...pins.map((b) => b.lat)) + pad, Math.max(...pins.map((b) => b.lon)) + pad]]
    : null,
  labels: 'data/map-labels.json',
  attribution: 'Map data &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors (ODbL)',
}, null, 2) + '\n');
console.log('Wrote data/map-meta.json');

// ---------------------------------------------------------------------------
// Preview: north-campus crop at 2x for review.
if (PREVIEW) {
  const cx = Math.round(gx(center[1]) - OX), cy = Math.round(gy(center[0]) - OY);
  const cw = 520, ch = 520, s = 2;
  const ox = Math.max(0, Math.min(W - cw, cx - cw / 2)), oy = Math.max(0, Math.min(H - ch, cy - ch / 2));
  const big = new Uint8Array(cw * s * ch * s);
  for (let y = 0; y < ch * s; y++) for (let x = 0; x < cw * s; x++) big[y * cw * s + x] = canvas[(oy + Math.floor(y / s)) * W + ox + Math.floor(x / s)];
  writeFileSync(PREVIEW, encodeIndexed(cw * s, ch * s, big));
  console.log(`Preview written to ${PREVIEW}`);
}
