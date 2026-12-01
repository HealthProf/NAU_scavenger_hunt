// Copies third-party runtime files from node_modules into vendor/ and assets/
// so the live site makes zero third-party network requests.
import { cpSync, mkdirSync, existsSync } from 'node:fs';

const copies = [
  ['node_modules/leaflet/dist/leaflet.js', 'vendor/leaflet/leaflet.js'],
  ['node_modules/leaflet/dist/leaflet.css', 'vendor/leaflet/leaflet.css'],
  ['node_modules/leaflet/LICENSE', 'vendor/leaflet/LICENSE'],
  ['node_modules/jsqr/dist/jsQR.js', 'vendor/jsqr/jsQR.js'],
  ['node_modules/jsqr/LICENSE', 'vendor/jsqr/LICENSE'],
  ['node_modules/@fontsource/press-start-2p/files/press-start-2p-latin-400-normal.woff2', 'assets/fonts/press-start-2p-latin-400-normal.woff2'],
  ['node_modules/@fontsource/press-start-2p/LICENSE', 'assets/fonts/OFL-LICENSE.txt'],
];
for (const [from, to] of copies) {
  if (!existsSync(from)) { console.error('Missing', from); process.exitCode = 1; continue; }
  mkdirSync(to.split('/').slice(0, -1).join('/'), { recursive: true });
  cpSync(from, to);
  console.log('copied', to);
}
