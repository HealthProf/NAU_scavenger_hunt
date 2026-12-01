#!/usr/bin/env node
// Renders data/osm/campus.geojson into a retro pixel-art PNG (assets/map.png)
// in Web Mercator, so Leaflet's image overlay lines up exactly with GPS.
// Writes data/map-meta.json describing the image bounds.
//
// Usage: node tools/render-map.mjs [--mpp 2.5]
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const mppArg = process.argv.indexOf('--mpp');
const MPP = mppArg > 0 ? Number(process.argv[mppArg + 1]) : 2.5; // meters per pixel

const gj = JSON.parse(readFileSync('data/osm/campus.geojson', 'utf8'));
const locs = JSON.parse(readFileSync('data/locations.json', 'utf8'));
const [WEST, SOUTH, EAST, NORTH] = gj.bbox;

// ---- Projection -------------------------------------------------------------
const mercX = (lon) => (lon * Math.PI) / 180;
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const lat0 = (SOUTH + NORTH) / 2;
const widthM = (EAST - WEST) * 111320 * Math.cos((lat0 * Math.PI) / 180);
const W = Math.round(widthM / MPP);
const H = Math.round((W * (mercY(NORTH) - mercY(SOUTH))) / (mercX(EAST) - mercX(WEST)));
const px = ([lon, lat]) => [
  ((mercX(lon) - mercX(WEST)) / (mercX(EAST) - mercX(WEST))) * W,
  ((mercY(NORTH) - mercY(lat)) / (mercY(NORTH) - mercY(SOUTH))) * H,
];

// ---- Palette (limited, 8-bit flavored) ----------------------------------------
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const C = {
  ground: hex('#7fae4b'), groundSpeck: hex('#8fbd58'),
  campus: hex('#93c25a'), campusSpeck: hex('#a3cf68'),
  green: hex('#6fb24a'), greenSpeck: hex('#82c45a'),
  treeDark: hex('#2f5d2a'), treeLight: hex('#4c8a3a'), wood: hex('#5e9a44'),
  pitch: hex('#4fa043'), pitchStripe: hex('#5db44f'),
  parking: hex('#a4a29a'), parkingLine: hex('#c9c7bd'),
  water: hex('#3d7bd9'), waterLight: hex('#6a9ee8'),
  roadEdge: hex('#3e3e44'), road: hex('#6c6c74'), majorRoad: hex('#5a5a62'), roadLine: hex('#e8c547'),
  path: hex('#e6d3a0'), pathEdge: hex('#c4ad74'),
  rail: hex('#5b4636'), railTie: hex('#8a7058'),
  shadow: hex('#3c5a2a'),
  brick: hex('#b9543c'), brickLight: hex('#d9785a'), brickEdge: hex('#4a1e14'),
  bldg: hex('#b4aca2'), bldgLight: hex('#cfc8be'), bldgEdge: hex('#45413c'),
  target: hex('#ffc627'), targetEdge: hex('#5a4300'),
};

const png = new PNG({ width: W, height: H });
const set = (x, y, c) => {
  x |= 0; y |= 0;
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  png.data[i] = c[0]; png.data[i + 1] = c[1]; png.data[i + 2] = c[2]; png.data[i + 3] = 255;
};
const hash2 = (x, y) => {
  let h = (x * 374761393 + y * 668265263) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
};

// ---- Raster primitives ----------------------------------------------------------
function ringsOf(geom) {
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  return [];
}

function fillRings(rings, colorAt, dx = 0, dy = 0) {
  const pr = rings.map((r) => r.map(px).map(([x, y]) => [x + dx, y + dy]));
  let minY = Infinity, maxY = -Infinity;
  for (const r of pr) for (const [, y] of r) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  minY = Math.max(0, Math.floor(minY)); maxY = Math.min(H - 1, Math.ceil(maxY));
  for (let y = minY; y <= maxY; y++) {
    const sy = y + 0.5;
    const xs = [];
    for (const r of pr) {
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
      for (let x = a; x <= b; x++) set(x, y, colorAt(x, y));
    }
  }
}

function line(p0, p1, plot) {
  let [x0, y0] = p0.map(Math.round);
  const [x1, y1] = p1.map(Math.round);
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

function strokeLines(geom, width, colorAt) {
  const lines = geom.type === 'LineString' ? [geom.coordinates]
    : geom.type === 'MultiLineString' ? geom.coordinates
    : ringsOf(geom).flat();
  const r0 = -Math.floor((width - 1) / 2);
  for (const ln of lines) {
    const pts = ln.map(px);
    for (let i = 1; i < pts.length; i++) {
      line(pts[i - 1], pts[i], (x, y, s) => {
        for (let a = r0; a < r0 + width; a++) for (let b = r0; b < r0 + width; b++) {
          const c = colorAt(x + a, y + b, s);
          if (c) set(x + a, y + b, c);
        }
      });
    }
  }
}

function outlineRings(rings, color) {
  for (const poly of rings) for (const ring of poly) {
    const pts = ring.map(px);
    for (let i = 1; i < pts.length; i++) line(pts[i - 1], pts[i], (x, y) => set(x, y, color));
  }
}

// ---- Draw -------------------------------------------------------------------------
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) set(x, y, hash2(x, y) % 13 === 0 ? C.groundSpeck : C.ground);

const by = (cls) => gj.features.filter((f) => f.properties.cls === cls);

for (const f of by('campus')) fillRings(ringsOf(f.geometry).flat(), (x, y) => (hash2(x, y) % 11 === 0 ? C.campusSpeck : C.campus));
for (const f of by('green')) fillRings(ringsOf(f.geometry).flat(), (x, y) => (hash2(x, y) % 9 === 0 ? C.greenSpeck : C.green));
const TREE = ['..DD..', '.DLLD.', 'DLLLLD', 'DLLLLD', '.DDDD.', '......'];
for (const f of by('wood')) {
  fillRings(ringsOf(f.geometry).flat(), (x, y) => {
    const ox = (Math.floor(y / 6) % 2) * 3;
    const c = TREE[y % 6][(x + ox) % 6];
    return c === 'D' ? C.treeDark : c === 'L' ? C.treeLight : C.wood;
  });
}
for (const f of by('pitch')) fillRings(ringsOf(f.geometry).flat(), (x, y) => (Math.floor(y / 4) % 2 ? C.pitchStripe : C.pitch));
for (const f of by('parking')) fillRings(ringsOf(f.geometry).flat(), (x, y) => (x % 5 === 0 && y % 4 !== 0 ? C.parkingLine : C.parking));
for (const f of by('water')) fillRings(ringsOf(f.geometry).flat(), (x, y) => ((x + y * 3) % 9 === 0 ? C.waterLight : C.water));

for (const f of by('rail')) {
  strokeLines(f.geometry, 4, (x, y) => ((x + y) % 4 === 0 ? C.railTie : null));
  strokeLines(f.geometry, 2, () => C.rail);
}
for (const f of by('service')) strokeLines(f.geometry, 3, () => C.road);
for (const f of by('road')) { strokeLines(f.geometry, 6, () => C.roadEdge); strokeLines(f.geometry, 4, () => C.road); }
for (const f of by('major-road')) {
  strokeLines(f.geometry, 8, () => C.roadEdge);
  strokeLines(f.geometry, 6, () => C.majorRoad);
  strokeLines(f.geometry, 1, (x, y, s) => (s % 6 < 3 ? C.roadLine : null));
}
for (const f of by('path')) { strokeLines(f.geometry, 3, () => C.pathEdge); strokeLines(f.geometry, 2, () => C.path); }

const targetIds = new Set(locs.buildings.map((b) => b.osmId).filter(Boolean));
const buildings = [...by('building'), ...by('campus-building')];
for (const f of buildings) fillRings(ringsOf(f.geometry).flat(), () => C.shadow, 1, 2);
for (const f of buildings) {
  const isTarget = targetIds.has(f.id);
  const campus = f.properties.cls === 'campus-building';
  const [base, light, edge] = isTarget ? [C.target, C.target, C.targetEdge] : campus ? [C.brick, C.brickLight, C.brickEdge] : [C.bldg, C.bldgLight, C.bldgEdge];
  fillRings(ringsOf(f.geometry).flat(), (x, y) => (isTarget ? base : (y % 3 === 0 ? light : base)));
  outlineRings(ringsOf(f.geometry), edge);
}

writeFileSync('assets/map.png', PNG.sync.write(png, { colorType: 2 }));

// ---- Meta -----------------------------------------------------------------------
const pins = locs.buildings.filter((b) => b.lat != null);
const pad = 0.0016;
const initialBounds = pins.length
  ? [[Math.min(...pins.map((b) => b.lat)) - pad, Math.min(...pins.map((b) => b.lon)) - pad],
     [Math.max(...pins.map((b) => b.lat)) + pad, Math.max(...pins.map((b) => b.lon)) + pad]]
  : null;
writeFileSync('data/map-meta.json', JSON.stringify({
  image: 'assets/map.png',
  bounds: [[SOUTH, WEST], [NORTH, EAST]],
  width: W,
  height: H,
  metersPerPixel: MPP,
  initialBounds,
  attribution: 'Map data &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors (ODbL)',
}, null, 2) + '\n');
console.log(`Wrote assets/map.png (${W}x${H}, ${MPP} m/px) and data/map-meta.json`);
