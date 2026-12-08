// Review sheets: what Claude looks at after every pass. A big zoom with a
// numbered pixel grid (so fixes can be aimed at exact coordinates), the build
// passes, values, problem pixels, real game scale on three backgrounds, and
// references at the same scale.
import { Canvas } from './canvas.mjs';
import { oklab } from './color.mjs';
import { shrink } from './png.mjs';

const grey = (c) => { const l = Math.round(oklab(...c)[0] * 255); return [l, l, l]; };
const BGS = ['#f2efe6', '#3b3a45', '#6d9a5b'];

function gridZoom(c, img, x, y, z, { grid = true } = {}) {
  c.checker(x, y, img.width * z, img.height * z, Math.max(2, z >> 1));
  c.blit(img, x, y, z);
  if (!grid || z < 6) return;
  for (let i = 0; i <= img.width; i++) c.rect(x + i * z, y, 1, img.height * z, i % 8 === 0 ? '#5a5866' : '#b9b5aa', i % 8 === 0 ? 150 : 70);
  for (let j = 0; j <= img.height; j++) c.rect(x, y + j * z, img.width * z, 1, j % 8 === 0 ? '#5a5866' : '#b9b5aa', j % 8 === 0 ? 150 : 70);
  // coordinate ticks every 4 pixels
  for (let i = 0; i < img.width; i += 4) c.text(x + i * z + 1, y - 9, String(i), '#77736a', 1);
  for (let j = 0; j < img.height; j += 4) c.text(x - 4 * (String(j).length + 1) - 1, y + j * z + 1, String(j), '#77736a', 1);
}

export function spriteSheet({ image, passes = {}, issues = [], score = null, title = '', refs = [], notes = [] }) {
  const w = image.width, h = image.height;
  const Z = Math.max(4, Math.min(16, Math.floor(400 / Math.max(w, h))));
  const pz = Math.max(2, Math.min(5, Math.floor(110 / Math.max(w, h))));
  const pad = 18;
  const zoomW = w * Z, zoomH = h * Z;
  const sideX = pad + 22 + zoomW + pad * 2;
  const sideW = Math.max(4 * (w * pz + 10), 3 * (w * 4 + 24));
  const width = sideX + sideW + pad;
  const refRow = refs.length ? 40 + Math.min(220, Math.max(...refs.map((r) => r.height * Math.max(1, Math.floor(160 / Math.max(r.width, r.height)))))) : 0;
  const sideH = 10 + (h * pz + 28) * 2 + 10 + 3 * (h * 4 + 8) + 6;
  const height = pad + 44 + Math.max(zoomH + 10, sideH) + Math.min(6, issues.length + notes.length) * 14 + refRow + 24;
  const c = new Canvas(width, height);

  c.text(pad, pad, (title || 'SPRITE').slice(0, 40), '#222222', 3);
  if (score) c.text(width - pad - score.length * 12, pad, score, (parseInt(score, 10) >= 80 ? '#2b7a3d' : '#b3261e'), 3);

  const top = pad + 44;
  gridZoom(c, image, pad + 22, top, Z);
  c.frame(pad + 21, top - 1, zoomW + 2, zoomH + 2, '#8f8b80');

  // passes strip
  let x = sideX, y = top - 12;
  const order = ['silhouette', 'flat', 'lit', 'final'].filter((k) => passes[k]);
  c.text(x, y, 'PASSES', '#555555', 1); y += 10;
  order.forEach((k, n) => {
    const px = x + n * (w * pz + 10);
    c.checker(px, y, w * pz, h * pz, 3); c.blit(passes[k], px, y, pz);
    c.text(px, y + h * pz + 3, k.slice(0, 6), '#77736a', 1);
  });
  y += h * pz + 18;

  // values + problems
  c.text(x, y, 'VALUES', '#555555', 1); c.text(x + w * pz + 10, y, 'PROBLEMS', '#555555', 1); y += 10;
  c.rect(x, y, w * pz, h * pz, '#f2efe6'); c.blit(image, x, y, pz, (col, a) => [grey(col), a]);
  const bad = new Set(issues.flatMap((i) => (i.pixels || []).map(([px, py]) => py * w + px)));
  const bx = x + w * pz + 10;
  c.rect(bx, y, w * pz, h * pz, '#f2efe6'); c.blit(image, bx, y, pz, (col, a, i, j) => (bad.has(j * w + i) ? [[230, 40, 40], 255] : [grey(col).map((v) => 150 + v / 3), a]));
  const sx = bx + w * pz + 10;
  c.text(sx, y - 10, 'SILHOUETTE', '#555555', 1);
  c.rect(sx, y, w * pz, h * pz, '#f2efe6'); c.blit(image, sx, y, pz, (_, a) => [[30, 28, 36], a]);
  y += h * pz + 18;

  // game scale on three backgrounds
  c.text(x, y, 'IN GAME 1X 2X 4X', '#555555', 1); y += 10;
  const cellW = w + w * 2 + w * 4 + 40;
  BGS.forEach((b, k) => {
    const yy = y + k * (h * 4 + 8);
    c.rect(x, yy, cellW, h * 4 + 4, b);
    c.blit(image, x + 6, yy + 2 + h * 3, 1);
    c.blit(image, x + 14 + w, yy + 2 + h * 2, 2);
    c.blit(image, x + 22 + w * 3, yy + 2, 4);
  });
  y += 3 * (h * 4 + 8) + 6;

  // notes / issues as text
  let ny = Math.max(y, top + zoomH + 10);
  for (const line of [...issues.map((i) => `${i.severity === 'error' ? 'X' : '!'} ${i.id}`), ...notes].slice(0, 6)) {
    c.text(pad, ny, line.slice(0, Math.floor((width - pad * 2) / 8)), /^X/.test(line) ? '#b3261e' : '#555555', 2); ny += 14;
  }
  if (refs.length) {
    ny += 8; c.text(pad, ny, 'REFERENCES', '#555555', 1); ny += 12;
    let rx = pad;
    for (const r of refs) {
      const s = Math.max(1, Math.floor(160 / Math.max(r.width, r.height)));
      const im = Math.max(r.width, r.height) > 256 ? shrink(r, 256) : r;
      const ss = im === r ? s : 1;
      if (rx + im.width * ss > width - pad) break;
      c.checker(rx, ny, im.width * ss, im.height * ss, 3); c.blit(im, rx, ny, ss);
      rx += im.width * ss + 14;
    }
  }
  return c.img;
}

// Several images side by side, labelled: animation strips, finalists, tiles.
export function stripSheet(items, { title = '', scale = 0, cols = 0, bg = null, labelEvery = true } = {}) {
  const mw = Math.max(...items.map((i) => i.image.width)), mh = Math.max(...items.map((i) => i.image.height));
  const s = scale || Math.max(2, Math.min(10, Math.floor(180 / Math.max(mw, mh))));
  const n = items.length, C = cols || Math.min(n, Math.max(1, Math.floor(900 / (mw * s + 14))));
  const R = Math.ceil(n / C), pad = 18;
  const width = Math.max(pad * 2 + C * (mw * s + 14), 260), height = pad * 2 + 30 + R * (mh * s + 26);
  const c = new Canvas(width, height);
  c.text(pad, pad, title.slice(0, 50), '#222222', 2);
  items.forEach((it, k) => {
    const x = pad + (k % C) * (mw * s + 14), y = pad + 30 + Math.floor(k / C) * (mh * s + 26);
    if (bg) c.rect(x, y, mw * s, mh * s, bg); else c.checker(x, y, mw * s, mh * s, Math.max(2, s >> 1));
    c.blit(it.image, x, y, s);
    if (labelEvery && it.label) c.text(x, y + mh * s + 4, String(it.label).slice(0, Math.floor((mw * s) / 4)), '#555555', 1);
  });
  return c.img;
}
