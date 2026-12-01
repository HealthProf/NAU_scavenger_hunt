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

export function startGps(avatar, onStatus) {
  const map = getMap();
  if (!gpsSupported()) {
    onStatus({ kind: 'error', text: 'Location is not available in this browser. You can still use the map without GPS.' });
    return false;
  }
  stopGps();
  centeredOnce = false;
  onStatus({ kind: 'info', text: 'Finding your location... (outdoors works best)' });
  const icon = L.icon({ iconUrl: avatarDataURL(avatar, 3), iconSize: [48, 48], iconAnchor: [24, 44], className: 'me-marker' });
  watchId = navigator.geolocation.watchPosition(
    (pos) => {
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
    },
    (err) => {
      let text = 'Could not get your location. You can still use the map without GPS.';
      if (err.code === 1) text = 'Location is blocked for this site.';
      else if (err.code === 2) text = 'Your location is unavailable right now. Try again outdoors.';
      else if (err.code === 3) text = 'Finding your location is taking a while. Try again outdoors.';
      onStatus({ kind: 'error', text, code: err.code });
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
  );
  return true;
}

export function stopGps() {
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
