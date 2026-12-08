// The critic: Gesso's pixel linter (off-palette, soft edges, strays, noise,
// muddy values, pillow shading, light direction, outlines, flat fills,
// silhouettes) plus checks that matter most at 16 and 32 px.
import { lintPixel } from './lint.mjs';
import { oklab } from './color.mjs';

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function critique(img, { palette = null, light = [-1, -1], outline = 'selective', kind = 'sprite', background = '#6d9a5b' } = {}) {
  const colors = palette || uniqueColors(img);
  const bible = {
    palette: { name: palette ? 'project' : 'own colours', colors },
    pixel: { light, outline: kind === 'tile' ? 'none' : outline, maxColors: img.width <= 16 ? 16 : 24, minValueSpread: 0.38, scale: 3, background },
    gate: { pass: 80 },
  };
  const base = lintPixel(img, bible);
  const issues = [...base.issues];
  const { width: W, height: H, data } = img;
  const op = (x, y) => x >= 0 && y >= 0 && x < W && y < H && data[(y * W + x) * 4 + 3] >= 128;
  const add = (id, severity, penalty, msg, pixels = []) => issues.push({ id, severity, penalty: Math.round(penalty), msg, pixels });

  // sprite size in its canvas
  let x0 = W, y0 = H, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (op(x, y)) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (kind === 'sprite' && n && Math.max(x1 - x0 + 1, y1 - y0 + 1) < Math.max(W, H) * 0.6) add('small-in-canvas', 'warn', 6, `The sprite only spans ${x1 - x0 + 1}x${y1 - y0 + 1} of its ${W}x${H} canvas. Use the space: bigger shapes read better.`);

  // doubled outline pixels: an outline that steps in L-corners looks jagged
  if (kind !== 'tile' && outline !== 'none') {
    const edge = (x, y) => op(x, y) && N4.some(([dx, dy]) => !op(x + dx, y + dy));
    const L = (x, y) => { const o = (y * W + x) * 4; return oklab(data[o], data[o + 1], data[o + 2])[0]; };
    const doubles = [];
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      if (!edge(x, y) || L(x, y) > 0.45) continue;
      // L-corner: dark edge pixel with dark edge neighbours right and down (or left and down...) and the diagonal also dark edge
      for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        if (edge(x + dx, y) && edge(x, y + dy) && edge(x + dx, y + dy) && L(x + dx, y) < 0.45 && L(x, y + dy) < 0.45 && L(x + dx, y + dy) < 0.45 && !op(x - dx, y - dy) && !op(x + 2 * dx, y + 2 * dy)) { doubles.push([x, y]); break; }
      }
    }
    if (doubles.length > 2) add('thick-outline-corners', 'warn', Math.min(10, doubles.length), `${doubles.length} spots where the outline doubles up into 2x2 clumps. Keep the outline 1px wide; step diagonally.`, doubles);
  }

  // banding: two tone boundaries running parallel one pixel apart
  let band = 0; const bandPx = [];
  const lum = (x, y) => { const o = (y * W + x) * 4; return oklab(data[o], data[o + 1], data[o + 2])[0]; };
  for (let y = 0; y < H; y++) for (let x = 1; x < W - 1; x++) {
    if (!op(x - 1, y) || !op(x, y) || !op(x + 1, y)) continue;
    const a = lum(x - 1, y), b = lum(x, y), c = lum(x + 1, y);
    if ((a < b - 0.04 && b < c - 0.04) || (a > b + 0.04 && b > c + 0.04)) {
      if (y > 0 && op(x, y - 1) && op(x + 1, y - 1) && op(x - 1, y - 1)) {
        const a2 = lum(x - 1, y - 1), b2 = lum(x, y - 1), c2 = lum(x + 1, y - 1);
        if (Math.abs(a2 - a) < 0.01 && Math.abs(b2 - b) < 0.01 && Math.abs(c2 - c) < 0.01) { band++; bandPx.push([x, y]); }
      }
    }
  }
  if (band > Math.max(4, n * 0.03)) add('banding', 'warn', Math.min(12, band / 2), `${band} pixels sit in 1px-wide stripes between a darker and a lighter shade (banding). Widen the middle shade or merge it.`, bandPx);

  const penalty = issues.reduce((s, i) => s + (i.penalty || 0), 0);
  const score = Math.max(0, Math.round(100 - penalty));
  return { score, pass: score >= 80 && !issues.some((i) => i.severity === 'error'), issues };
}

export function uniqueColors(img) {
  const s = new Set();
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3] >= 128) s.add('#' + [0, 1, 2].map((k) => img.data[i + k].toString(16).padStart(2, '0')).join(''));
  return [...s];
}

export const issueText = (issues) => issues.map((i) => `  ${i.severity === 'error' ? 'x' : '!'} ${i.id} (-${i.penalty}): ${i.msg}`).join('\n');
