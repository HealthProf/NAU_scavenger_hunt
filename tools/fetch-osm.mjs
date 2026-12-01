#!/usr/bin/env node
// Downloads OpenStreetMap data for the NAU Flagstaff campus from the official
// OSM API, keeps only what the pixel map needs, and writes
// data/osm/campus.geojson. Also fills building lat/lon in data/locations.json
// by matching names (see "osmMatch" in that file).
//
// Map data (c) OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright
//
// Usage: NODE_USE_ENV_PROXY=1 node tools/fetch-osm.mjs [--file local.osm]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { DOMParser } from '@xmldom/xmldom';
import osmtogeojson from 'osmtogeojson';

// Campus area: NAU university polygon (35.1720..35.1951, -111.6612..-111.6484) plus margin.
export const BBOX = { south: 35.1700, west: -111.6640, north: 35.1968, east: -111.6455 };

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

let xmlText;
const file = arg('file');
if (file) {
  xmlText = readFileSync(file, 'utf8');
} else {
  const url = `https://api.openstreetmap.org/api/0.6/map?bbox=${BBOX.west},${BBOX.south},${BBOX.east},${BBOX.north}`;
  console.log('Fetching', url);
  const res = await fetch(url, { headers: { 'User-Agent': 'nau-resource-quest-build/0.1 (educational static map)' } });
  if (!res.ok) throw new Error(`OSM API ${res.status}`);
  xmlText = await res.text();
}

const gj = osmtogeojson(new DOMParser().parseFromString(xmlText, 'text/xml'));

function classify(p) {
  if (p.building && p.building !== 'no') return p.building === 'university' || p.building === 'dormitory' || p.building === 'college' ? 'campus-building' : 'building';
  if (p.railway === 'rail') return 'rail';
  const hw = p.highway;
  if (hw) {
    if (['footway', 'path', 'pedestrian', 'steps', 'cycleway', 'bridleway', 'track'].includes(hw)) return 'path';
    if (hw === 'service') return 'service';
    if (['motorway', 'trunk', 'primary', 'secondary'].includes(hw)) return 'major-road';
    if (['tertiary', 'residential', 'unclassified', 'living_street', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'].includes(hw)) return 'road';
    return null;
  }
  if (p.amenity === 'parking' || p.parking) return 'parking';
  if (p.natural === 'water' || p.water || p.waterway === 'riverbank') return 'water';
  if (p.leisure === 'pitch' || p.leisure === 'track' || p.leisure === 'stadium') return 'pitch';
  if (p.natural === 'wood' || p.landuse === 'forest') return 'wood';
  if (p.leisure === 'park' || p.leisure === 'garden' || p.landuse === 'grass' || p.landuse === 'recreation_ground' || p.natural === 'grassland' || p.natural === 'scrub' || p.landuse === 'meadow') return 'green';
  if (p.amenity === 'university' && p.name === 'Northern Arizona University') return 'campus';
  return null;
}

const round = (c) => (typeof c[0] === 'number' ? [+c[0].toFixed(6), +c[1].toFixed(6)] : c.map(round));
const features = [];
for (const f of gj.features) {
  if (!f.geometry || f.geometry.type === 'Point') continue;
  const cls = classify(f.properties);
  if (!cls) continue;
  features.push({
    type: 'Feature',
    id: f.id,
    properties: { cls, name: f.properties.name || undefined, ref: f.properties.ref || undefined },
    geometry: { type: f.geometry.type, coordinates: round(f.geometry.coordinates) },
  });
}

mkdirSync('data/osm', { recursive: true });
writeFileSync('data/osm/campus.geojson', JSON.stringify({
  type: 'FeatureCollection',
  attribution: 'Map data (c) OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright',
  bbox: [BBOX.west, BBOX.south, BBOX.east, BBOX.north],
  features,
}));
console.log(`Wrote data/osm/campus.geojson (${features.length} features)`);

// ---- Building centroids for pins -----------------------------------------
function ringCentroid(ring) {
  // Area-weighted centroid in lon/lat (fine at campus scale).
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x0, y0] = ring[j];
    const [x1, y1] = ring[i];
    const k = x0 * y1 - x1 * y0;
    a += k; cx += (x0 + x1) * k; cy += (y0 + y1) * k;
  }
  if (Math.abs(a) < 1e-14) {
    const n = ring.length;
    return [ring.reduce((s, c) => s + c[0], 0) / n, ring.reduce((s, c) => s + c[1], 0) / n];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

const locPath = 'data/locations.json';
const locs = JSON.parse(readFileSync(locPath, 'utf8'));
for (const b of locs.buildings) {
  const match = features.find((f) => f.properties.cls.endsWith('building') && f.properties.name && b.osmMatch.some((m) => f.properties.name.toLowerCase() === m.toLowerCase()))
    || features.find((f) => f.properties.cls.endsWith('building') && f.properties.name && b.osmMatch.some((m) => f.properties.name.toLowerCase().includes(m.toLowerCase())));
  if (!match) {
    console.warn(`No OSM match for ${b.name}; lat/lon unchanged.`);
    continue;
  }
  const ring = match.geometry.type === 'Polygon' ? match.geometry.coordinates[0] : match.geometry.coordinates[0][0];
  const [lon, lat] = ringCentroid(ring);
  b.lat = +lat.toFixed(6);
  b.lon = +lon.toFixed(6);
  b.osmId = match.id;
  console.log(`${b.name} -> ${match.properties.name} (${match.id}) ${b.lat}, ${b.lon}`);
}
writeFileSync(locPath, JSON.stringify(locs, null, 2) + '\n');
