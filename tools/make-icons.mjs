#!/usr/bin/env node
// Builds app icons (SVG + PNG) from the chest sprite on a navy background.
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { spriteSVG } from '../js/sprites.js';

const ROWS = [
  '................',
  '................',
  '................',
  '...KKKKKKKKKK...',
  '..KBBBBBBBBBBK..',
  '.KBBBBBBBBBBBBK.',
  '.KBBBBBBBBBBBBK.',
  '.KGGGGGGGGGGGGK.',
  '.KBBBBBYYBBBBBK.',
  '.KBBBBBYYBBBBBK.',
  '.KBBBBBBBBBBBBK.',
  '.KDDDDDDDDDDDDK.',
  '.KKKKKKKKKKKKKK.',
  '................',
  '................',
  '................',
];
const PAL = { '.': '#0b1f3a', K: '#000000', B: '#9a5b2a', D: '#6b3d1a', G: '#ffc627', Y: '#ffd84a' };
writeFileSync('assets/icon.svg', spriteSVG(ROWS, { palette: PAL }));
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
for (const size of [180, 192, 512]) {
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = ROWS[Math.floor((y * 16) / size)][Math.floor((x * 16) / size)];
    const [r, g, b] = hex(PAL[c]);
    const i = (y * size + x) * 4;
    png.data[i] = r; png.data[i + 1] = g; png.data[i + 2] = b; png.data[i + 3] = 255;
  }
  writeFileSync(`assets/icon-${size}.png`, PNG.sync.write(png));
}
console.log('icons written');
