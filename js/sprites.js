// Tiny pixel-art sprites rendered as crisp SVG strings.

const CHEST_CLOSED = [
  '..KKKKKKKKKK..',
  '.KBBBBBBBBBBK.',
  'KBBBBBBBBBBBBK',
  'KBBBBBBBBBBBBK',
  'KGGGGGGGGGGGGK',
  'KBBBBBYYBBBBBK',
  'KBBBBBYYBBBBBK',
  'KBBBBBBBBBBBBK',
  'KDDDDDDDDDDDDK',
  'KKKKKKKKKKKKKK',
];

const CHEST_OPEN = [
  'W....W....W...',
  '..KKKKKKKKKK..',
  '.KDDDDDDDDDDK.',
  'KDYYWYYYYWYYDK',
  'KYYYYYYYYYYYYK',
  'KGGGGGGGGGGGGK',
  'KBBBBBBBBBBBBK',
  'KBBBBBBBBBBBBK',
  'KDDDDDDDDDDDDK',
  'KKKKKKKKKKKKKK',
];

const STAR = [
  '......Y......',
  '.....YYY.....',
  '.....YYY.....',
  'YYYYYYYYYYYYY',
  '.YYYYYYYYYYY.',
  '...YYYYYYY...',
  '...YYYYYYY...',
  '..YYYY.YYYY..',
  '..YYY...YYY..',
  '.YY.......YY.',
];

const PALETTE = {
  K: '#1b1b1b',
  B: '#9a5b2a',
  D: '#6b3d1a',
  G: '#ffc627',
  Y: '#ffd84a',
  W: '#ffffff',
};

export function spriteSVG(rows, { palette = PALETTE, title = '' } = {}) {
  const h = rows.length;
  const w = rows[0].length;
  let rects = '';
  rows.forEach((row, y) => {
    row.split('').forEach((c, x) => {
      if (c !== '.' && palette[c]) rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="${palette[c]}"/>`;
    });
  });
  const t = title ? `<title>${title}</title>` : '';
  const aria = title ? 'role="img"' : 'aria-hidden="true" focusable="false"';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges" ${aria}>${t}${rects}</svg>`;
}

export const chestClosed = (title) => spriteSVG(CHEST_CLOSED, { title });
export const chestOpen = (title) => spriteSVG(CHEST_OPEN, { title });
export const star = (title) => spriteSVG(STAR, { title });
