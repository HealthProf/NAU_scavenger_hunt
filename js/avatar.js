// 16x16 layered pixel-art avatar. Sprites are drawn in code (no image files).
// Palette keys: S skin, E eyes, H hair, T shirt, P pants, K shoes/dark,
// A hat color, B hat band/dark accent, '.' transparent.

export const OPTIONS = {
  skin: [
    { label: 'Tone 1', color: '#ffdbac' },
    { label: 'Tone 2', color: '#f1c27d' },
    { label: 'Tone 3', color: '#e0ac69' },
    { label: 'Tone 4', color: '#c68642' },
    { label: 'Tone 5', color: '#8d5524' },
    { label: 'Tone 6', color: '#5c3a21' },
  ],
  hairStyle: [
    { label: 'None' },
    { label: 'Short' },
    { label: 'Long' },
    { label: 'Curly' },
    { label: 'Bun' },
  ],
  hairColor: [
    { label: 'Black', color: '#1d1a1a' },
    { label: 'Brown', color: '#5a3825' },
    { label: 'Blonde', color: '#e6c35c' },
    { label: 'Red', color: '#b0472c' },
    { label: 'Gray', color: '#b9b9b9' },
    { label: 'Blue', color: '#3a6fd8' },
    { label: 'Pink', color: '#e05aa0' },
  ],
  shirt: [
    { label: 'Blue', color: '#1f5fbf' },
    { label: 'Gold', color: '#ffc627' },
    { label: 'Green', color: '#2e8b57' },
    { label: 'Red', color: '#c0392b' },
    { label: 'Purple', color: '#7d4cc2' },
    { label: 'White', color: '#f2f2f2' },
  ],
  hat: [
    { label: 'None' },
    { label: 'Beanie' },
    { label: 'Cap' },
    { label: 'Headphones' },
  ],
};

export const OPTION_LABELS = {
  skin: 'Skin tone',
  hairStyle: 'Hair style',
  hairColor: 'Hair color',
  shirt: 'Shirt',
  hat: 'Headwear',
};

const BASE = [
  '................',
  '................',
  '................',
  '.....SSSSSS.....',
  '....SSSSSSSS....',
  '....SSSSSSSS....',
  '....SESSSSES....',
  '....SSSSSSSS....',
  '.....SSSSSS.....',
  '.......SS.......',
  '...TTTTTTTTTT...',
  '..STTTTTTTTTTS..',
  '..STTTTTTTTTTS..',
  '....PPPPPPPP....',
  '....PPP..PPP....',
  '....KKK..KKK....',
];

const HAIR = [
  null,
  [
    '................',
    '................',
    '....HHHHHHHH....',
    '...HHHHHHHHHH...',
    '...HH......HH...',
  ],
  [
    '................',
    '................',
    '....HHHHHHHH....',
    '...HHHHHHHHHH...',
    '...HH......HH...',
    '...H........H...',
    '...H........H...',
    '...H........H...',
    '...HH......HH...',
    '...HH......HH...',
  ],
  [
    '................',
    '....HHHHHHHH....',
    '..HHHHHHHHHHHH..',
    '..HHHHHHHHHHHH..',
    '..HHH......HHH..',
    '..HH........HH..',
    '...H........H...',
  ],
  [
    '......HHHH......',
    '......HHHH......',
    '....HHHHHHHH....',
    '...HHHHHHHHHH...',
    '...HH......HH...',
  ],
];

const HATS = [
  null,
  [
    '................',
    '.....AAAAAA.....',
    '....AAAAAAAA....',
    '...AAAAAAAAAA...',
    '...BBBBBBBBBB...',
  ],
  [
    '................',
    '................',
    '....AAAAAAAA....',
    '...AAAAAAAAAA...',
    '...BBBBBBBBBBBBB',
  ],
  [
    '................',
    '................',
    '....KKKKKKKK....',
    '...K........K...',
    '...K........K...',
    '..AA........AA..',
    '..AA........AA..',
  ],
];

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * f)));
  const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * f)));
  const b = Math.max(0, Math.min(255, Math.round((n & 255) * f)));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function pick(list, i) {
  return list[Math.max(0, Math.min(list.length - 1, i | 0))];
}

// Returns a 16x16 array of color strings or null.
export function avatarPixels(avatar) {
  const hairColor = pick(OPTIONS.hairColor, avatar.hairColor).color;
  const shirt = pick(OPTIONS.shirt, avatar.shirt).color;
  const hatColor = avatar.shirt === 1 ? '#1f5fbf' : '#ffc627';
  const palette = {
    S: pick(OPTIONS.skin, avatar.skin).color,
    E: '#1b1b1b',
    H: hairColor,
    T: shirt,
    P: '#2b3a55',
    K: '#1b1b1b',
    A: hatColor,
    B: shade(hatColor, 0.65),
  };
  const grid = BASE.map((row) => row.split('').map((c) => (c === '.' ? null : palette[c])));
  const overlay = (rows) => {
    if (!rows) return;
    rows.forEach((row, y) => row.split('').forEach((c, x) => { if (c !== '.') grid[y][x] = palette[c]; }));
  };
  const hat = pick(HATS, avatar.hat);
  // Hats that cover the top of the head hide hair on those rows; long/curly hair still shows below.
  overlay(pick(HAIR, avatar.hairStyle));
  overlay(hat);
  return grid;
}

export function drawAvatar(canvas, avatar, scale = 4) {
  const px = avatarPixels(avatar);
  canvas.width = 16 * scale;
  canvas.height = 16 * scale;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      if (!px[y][x]) continue;
      ctx.fillStyle = px[y][x];
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  return canvas;
}

export function avatarDataURL(avatar, scale = 3) {
  const c = document.createElement('canvas');
  drawAvatar(c, avatar, scale);
  return c.toDataURL('image/png');
}

export function randomAvatar() {
  const r = (n) => Math.floor(Math.random() * n);
  return {
    skin: r(OPTIONS.skin.length),
    hairStyle: r(OPTIONS.hairStyle.length),
    hairColor: r(OPTIONS.hairColor.length),
    shirt: r(OPTIONS.shirt.length),
    hat: r(OPTIONS.hat.length),
  };
}
