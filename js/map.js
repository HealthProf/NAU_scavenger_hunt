// Leaflet map showing our own pre-rendered 16-bit-style pixel tiles
// (assets/tiles, built by tools/render-map.mjs; no third-party tile server),
// one pin per building, wooden name signs, and street labels.
import { chestClosed, chestOpen } from './sprites.js';

const L = globalThis.L;

let map = null;
let markers = [];
let meta = null;
let signLayer = null;
let streetLayer = null;
const LABEL_MIN_ZOOM = 16;
const SIGN_MIN_ZOOM = 17;

export function getMap() {
  return map;
}

export function getMeta() {
  return meta;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function syncLabelVisibility() {
  if (!map) return;
  const z = map.getZoom();
  for (const [layer, minZ] of [[streetLayer, LABEL_MIN_ZOOM], [signLayer, SIGN_MIN_ZOOM]]) {
    if (!layer) continue;
    if (z >= minZ && !map.hasLayer(layer)) layer.addTo(map);
    if (z < minZ && map.hasLayer(layer)) layer.remove();
  }
}

export function initMap(el, mapMeta, labels) {
  if (map) return map;
  meta = mapMeta;
  if (!L) throw new Error('Leaflet failed to load.');
  if (!meta) {
    const missing = document.createElement('div');
    missing.className = 'map-missing';
    missing.textContent = 'The campus map has not been generated yet. Use the Quest Log to see all locations.';
    el.appendChild(missing);
  }
  const bounds = meta ? L.latLngBounds(meta.bounds) : L.latLngBounds([35.170, -111.665], [35.195, -111.640]);
  const t = meta?.tiles || {};
  map = L.map(el, {
    zoomSnap: 1,
    zoomDelta: 1,
    minZoom: t.minZoom ?? 15,
    maxZoom: t.maxZoom ?? 19,
    maxBounds: bounds.pad(0.05),
    maxBoundsViscosity: 0.9,
    attributionControl: true,
    keyboard: true,
  });
  if (meta?.tiles) {
    L.tileLayer(t.url, {
      minZoom: t.minZoom,
      maxZoom: t.maxZoom,
      maxNativeZoom: t.maxNativeZoom,
      bounds,
      className: 'pixel-tiles',
      errorTileUrl: '',
    }).addTo(map);
    map.attributionControl.setPrefix(false);
    map.attributionControl.addAttribution(meta.attribution || 'Map data &copy; OpenStreetMap contributors (ODbL)');
  }
  if (meta?.initialView) map.setView(meta.initialView.center, meta.initialView.zoom);
  else map.fitBounds(bounds);

  // Street labels (decorative; the Quest Log is the accessible list).
  streetLayer = L.layerGroup();
  for (const s of labels?.streets || []) {
    const angle = Math.abs(s.angle) >= 85 ? -90 : s.angle;
    L.marker([s.lat, s.lon], {
      interactive: false,
      keyboard: false,
      icon: L.divIcon({
        className: 'street-label-icon',
        html: `<span class="street-label" aria-hidden="true" style="transform:translate(-50%,-50%) rotate(${angle}deg)">${esc(s.name)}</span>`,
        iconSize: [0, 0],
      }),
    }).addTo(streetLayer);
  }
  signLayer = L.layerGroup();
  map.on('zoomend', syncLabelVisibility);
  syncLabelVisibility();
  return map;
}

// groups: [{ building, locations: [...], foundCount, total }]
export function setPins(groups, onSelect) {
  if (!map) return;
  markers.forEach((m) => m.remove());
  markers = [];
  signLayer.clearLayers();
  for (const g of groups) {
    const b = g.building;
    if (b.lat == null || b.lon == null) continue;
    const allFound = g.total > 0 && g.foundCount === g.total;
    const label = g.total ? `${b.name}: ${g.foundCount} of ${g.total} found` : `${b.name}: information only, no QR code`;
    const icon = L.divIcon({
      className: '',
      html: `<div class="pin ${allFound ? 'all-found' : ''}">${allFound ? chestOpen() : chestClosed()}<span class="badge">${g.total ? `${g.foundCount}/${g.total}` : 'info'}</span></div>`,
      iconSize: [40, 40],
      iconAnchor: [20, 36],
    });
    const m = L.marker([b.lat, b.lon], { icon, keyboard: true, title: label, alt: label, riseOnHover: true, zIndexOffset: 500 }).addTo(map);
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
    L.marker([b.lat, b.lon], {
      interactive: false,
      keyboard: false,
      zIndexOffset: 400,
      icon: L.divIcon({
        className: 'sign-icon',
        html: `<span class="map-sign" aria-hidden="true">${esc(b.sign || b.name)}</span>`,
        iconSize: [0, 0],
      }),
    }).addTo(signLayer);
  }
  syncLabelVisibility();
}

export function refreshSize() {
  if (map) setTimeout(() => map.invalidateSize(), 0);
}

export function inBounds(lat, lon) {
  if (!meta) return false;
  const [[s, w], [n, e]] = meta.bounds;
  return lat >= s && lat <= n && lon >= w && lon <= e;
}
