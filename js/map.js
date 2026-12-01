// Leaflet map with a single pixel-art image overlay (no tile server, no
// third-party requests) and one pin per building.
import { chestClosed, chestOpen } from './sprites.js';

const L = globalThis.L;

let map = null;
let markers = [];
let meta = null;

export function getMap() {
  return map;
}

export function getMeta() {
  return meta;
}

export function initMap(el, mapMeta) {
  if (map) return map;
  meta = mapMeta;
  if (!L) throw new Error('Leaflet failed to load.');
  if (!meta) {
    const missing = document.createElement('div');
    missing.className = 'map-missing';
    missing.textContent = 'The campus map image has not been generated yet. Use the Quest Log to see all locations.';
    el.appendChild(missing);
  }
  const bounds = meta ? L.latLngBounds(meta.bounds) : L.latLngBounds([35.170, -111.665], [35.195, -111.640]);
  map = L.map(el, {
    zoomSnap: 0.5,
    zoomDelta: 0.5,
    maxBounds: bounds.pad(0.15),
    maxBoundsViscosity: 0.8,
    attributionControl: true,
    keyboard: true,
    tap: true,
  });
  if (meta) {
    L.imageOverlay(meta.image, bounds, { alt: 'Pixel-art map of the NAU Flagstaff campus', interactive: false }).addTo(map);
    map.attributionControl.setPrefix(false);
    map.attributionControl.addAttribution(meta.attribution || 'Map data &copy; OpenStreetMap contributors (ODbL)');
  }
  map.fitBounds(meta && meta.initialBounds ? L.latLngBounds(meta.initialBounds) : bounds);
  const z = map.getZoom();
  map.setMinZoom(z - 1);
  map.setMaxZoom(z + 4);
  return map;
}

// groups: [{ building, locations: [...], foundCount, total }]
export function setPins(groups, onSelect) {
  if (!map) return;
  markers.forEach((m) => m.remove());
  markers = [];
  for (const g of groups) {
    const b = g.building;
    if (b.lat == null || b.lon == null) continue;
    const allFound = g.total > 0 && g.foundCount === g.total;
    const label = `${b.name}: ${g.foundCount} of ${g.total} found`;
    const icon = L.divIcon({
      className: '',
      html: `<div class="pin ${allFound ? 'all-found' : ''}">${allFound ? chestOpen() : chestClosed()}<span class="badge">${g.foundCount}/${g.total}</span></div>`,
      iconSize: [40, 40],
      iconAnchor: [20, 36],
    });
    const m = L.marker([b.lat, b.lon], { icon, keyboard: true, title: label, alt: label, riseOnHover: true }).addTo(map);
    m.on('click', () => onSelect(g));
    const el = m.getElement();
    if (el) {
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', label);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(g);
        }
      });
    }
    markers.push(m);
  }
}

export function refreshSize() {
  if (map) setTimeout(() => map.invalidateSize(), 0);
}

export function inBounds(lat, lon) {
  if (!meta) return false;
  const [[s, w], [n, e]] = meta.bounds;
  return lat >= s && lat <= n && lon >= w && lon <= e;
}
