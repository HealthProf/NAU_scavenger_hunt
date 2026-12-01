// Optional GPS. Positions are used only to draw the avatar on the map and are
// never saved or sent anywhere.
import { avatarDataURL } from './avatar.js';
import { getMap, inBounds } from './map.js';

const L = globalThis.L;

let watchId = null;
let marker = null;
let ring = null;
let lastLatLng = null;
let centeredOnce = false;

export function gpsSupported() {
  return 'geolocation' in navigator && globalThis.isSecureContext !== false;
}

// 'granted' | 'denied' | 'prompt' | 'unknown' (Permissions API is best effort).
export async function gpsPermission() {
  try {
    if (!navigator.permissions?.query) return 'unknown';
    return (await navigator.permissions.query({ name: 'geolocation' })).state;
  } catch {
    return 'unknown';
  }
}

// Calls cb(newState) when the user changes the site's location permission.
export async function onGpsPermissionChange(cb) {
  try {
    if (!navigator.permissions?.query) return;
    const status = await navigator.permissions.query({ name: 'geolocation' });
    status.addEventListener('change', () => cb(status.state));
  } catch {
    /* not supported */
  }
}

// Location options, tried in order. High accuracy (GPS chip) first; if it
// times out or is unavailable before any fix, fall back to normal accuracy
// (Wi-Fi/cell), which works indoors and on phones where high accuracy fails.
const HIGH = { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 };
const LOW = { enableHighAccuracy: false, maximumAge: 60000, timeout: 30000 };
let retryTimer = null;
let session = 0;

export function startGps(avatar, onStatus) {
  const map = getMap();
  if (!gpsSupported()) {
    onStatus({ kind: 'error', text: 'Location is not available in this browser. You can still use the map without GPS.' });
    return false;
  }
  stopGps();
  const my = ++session;
  centeredOnce = false;
  let mode = 'high';
  let gotFix = false;
  onStatus({ kind: 'info', text: 'Finding your location... (outdoors works best)' });
  const icon = L.icon({ iconUrl: avatarDataURL(avatar, 3), iconSize: [48, 48], iconAnchor: [24, 44], className: 'me-marker' });

  const onPos = (pos) => {
    if (my !== session) return;
    gotFix = true;
    const { latitude: lat, longitude: lon, accuracy } = pos.coords;
    lastLatLng = [lat, lon];
    if (!map) return;
    if (!marker) {
      marker = L.marker(lastLatLng, { icon, interactive: false, keyboard: false, zIndexOffset: 450, alt: 'You are here' }).addTo(map);
      ring = L.circle(lastLatLng, { radius: accuracy, color: '#003466', weight: 2, dashArray: '4 6', fillColor: '#ffc627', fillOpacity: 0.15, interactive: false }).addTo(map);
    } else {
      marker.setLatLng(lastLatLng);
      ring.setLatLng(lastLatLng).setRadius(accuracy);
    }
    if (!inBounds(lat, lon)) {
      onStatus({ kind: 'warn', text: "You're off the map! Your location is outside the campus area shown here." });
      return;
    }
    if (!centeredOnce) {
      map.panTo(lastLatLng);
      centeredOnce = true;
    }
    if (accuracy > 50) {
      onStatus({ kind: 'warn', text: `Location is rough (about ${Math.round(accuracy)} m). It improves outdoors and away from tall buildings.` });
    } else {
      onStatus({ kind: 'ok', text: `GPS on (about ${Math.round(accuracy)} m accuracy). Your location stays on this device.` });
    }
  };

  const begin = (opts) => {
    if (watchId != null) navigator.geolocation.clearWatch(watchId);
    watchId = navigator.geolocation.watchPosition(onPos, onErr, opts);
  };

  function onErr(err) {
    if (my !== session) return;
    if (err.code === 1) {
      onStatus({ kind: 'error', code: 1, text: 'Location is blocked for this site.', detail: err.message });
      return;
    }
    if (mode === 'high' && !gotFix) {
      // Fall back to normal accuracy instead of giving up.
      mode = 'low';
      onStatus({ kind: 'info', text: 'GPS signal is weak. Trying a quicker, rougher location...' });
      begin(LOW);
      return;
    }
    if (!gotFix) {
      onStatus({ kind: 'warn', code: err.code, detail: err.message, text: "Still can't find your location. Keep the app open outdoors for a moment; it keeps trying. The map works without GPS." });
    }
    // Keep trying: restart the watch after a pause (some phones stop after an error).
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => { if (my === session) begin(mode === 'high' ? HIGH : LOW); }, 8000);
  }

  // A quick, rough first fix (often from a recent cached position) so the
  // avatar appears fast, while the high-accuracy watch warms up.
  navigator.geolocation.getCurrentPosition((pos) => { if (!gotFix) onPos(pos); }, () => {}, { enableHighAccuracy: false, maximumAge: 300000, timeout: 10000 });
  begin(HIGH);
  return true;
}

export function stopGps() {
  session++;
  clearTimeout(retryTimer);
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  if (marker) marker.remove();
  if (ring) ring.remove();
  marker = null;
  ring = null;
  lastLatLng = null;
}

export function centerOnMe() {
  const map = getMap();
  if (map && lastLatLng) map.panTo(lastLatLng);
  return !!lastLatLng;
}

export function updateAvatarIcon(avatar) {
  if (marker) marker.setIcon(L.icon({ iconUrl: avatarDataURL(avatar, 3), iconSize: [48, 48], iconAnchor: [24, 44], className: 'me-marker' }));
}
