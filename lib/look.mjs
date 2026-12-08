// A second review image beside the main sheet, kept separate so it stays
// full size when Claude looks at it:
//   close-ups   the face, hands, weapon, flagged pixels and what just changed,
//               blown up with a coordinate grid (small details get lost at
//               whole-sprite zoom; this is where 32px faces go wrong)
//   last pass   before / now / changed pixels, with counts, so every fix can
//               be judged as a fix
//   in game     the sprite on the project's own terrain beside the project's
//               other sprites, at the size players see it
import fs from 'node:fs';
import path from 'node:path';
import { Canvas } from './canvas.mjs';
import { readImage, writeImage, blank } from './png.mjs';
import { oklab } from './color.mjs';

const PAD = 18;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const grey = (c) => { const l = Math.round(oklab(...c)[0] * 255); return [l, l, l]; };
const opaque = (img, i) => img.data[i * 4 + 3] >= 128;

export function crop(img, x, y, w, h) {
  const out = blank(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const sx = x + i, sy = y + j;
    if (sx < 0 || sy < 0 || sx >= img.width || sy >= img.height) continue;
    const o = (sy * img.width + sx) * 4;
    out.data.set(img.data.subarray(o, o + 4), (j * w + i) * 4);
  }
  return out;
}

// ---- what changed since the last pass ---------------------------------------
export function diff(prev, img) {
  if (!prev || prev.width !== img.width || prev.height !== img.height) return prev ? { resized: true, count: img.width * img.height, added: [], removed: [], recoloured: [] } : null;
  const added = [], removed = [], recoloured = [], W = img.width;
  for (let i = 0; i < W * img.height; i++) {
    const a0 = opaque(prev, i), a1 = opaque(img, i), p = [i % W, (i / W) | 0];
    if (!a0 && !a1) continue;
    if (!a0) added.push(p); else if (!a1) removed.push(p);
    else if (prev.data[i * 4] !== img.data[i * 4] || prev.data[i * 4 + 1] !== img.data[i * 4 + 1] || prev.data[i * 4 + 2] !== img.data[i * 4 + 2]) recoloured.push(p);
  }
  const all = [...added, ...removed, ...recoloured];
  const bbox = all.length ? [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))] : null;
  return { count: all.length, added, removed, recoloured, bbox };
}

// Keeps every distinct pass of a sprite in .pixelwright/history/<name>/NNN.png.
export function history(root, name, image) {
  const dir = path.join(root, '.pixelwright', 'history', name.replace(/[^\w.-]+/g, '_'));
  fs.mkdirSync(dir, { recursive: true });
  const files = fs.readdirSync(dir).filter((f) => /^\d+\.png$/.test(f)).sort();
  const last = files.length ? parseInt(files.at(-1), 10) : 0;
  let prev = null;
  if (files.length) try { prev = readImage(path.join(dir, files.at(-1))); } catch {}
  const d = diff(prev, image);
  if (d && !d.count) return { prev, pass: last, diff: d, same: true };
  writeImage(path.join(dir, `${String(last + 1).padStart(3, '0')}.png`), image);
  return { prev, pass: last + 1, diff: d, same: false };
}

// ---- where to zoom ------------------------------------------------------------
function centroid(W, H, test) {
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (test(y * W + x, x, y)) { sx += x; sy += y; n++; }
  return n ? [sx / n + 0.5, sy / n + 0.5, n] : null;
}

export function focusRegions({ image, pixelPart = null, pixelMat = null, spec = {}, issues = [], changes = null }) {
  const W = image.width, H = image.height;
  const S = Math.min(W, H, W >= 48 ? 16 : W >= 24 ? 12 : 8);
  const out = [];
  const overlap = (a, b) => {
    const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)), iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    return (ix * iy) / Math.min(a.w * a.h, b.w * b.h);
  };
  const add = (label, cx, cy, size = S) => {
    const r = { label, x: clamp(Math.round(cx - size / 2), 0, Math.max(0, W - size)), y: clamp(Math.round(cy - size / 2), 0, Math.max(0, H - size)), w: Math.min(size, W), h: Math.min(size, H) };
    if (out.some((o) => overlap(o, r) > 0.55)) return;
    out.push(r);
  };
  const part = (i) => pixelPart?.[i] || '', mat = (i) => pixelMat?.[i] || '';

  for (const f of spec.focus || []) {
    if (f.rect) out.push({ label: f.label || 'focus', x: f.rect[0], y: f.rect[1], w: f.rect[2], h: f.rect[3] });
    else if (f.at) add(f.label || 'focus', f.at[0] + 0.5, f.at[1] + 0.5, f.size || S);
    else if (f.part) { const c = centroid(W, H, (i) => part(i) === f.part); if (c) add(f.label || f.part, c[0], c[1], f.size || S); }
  }
  if (pixelMat) {
    const face = centroid(W, H, (i) => /eye|pupil/i.test(mat(i))) || centroid(W, H, (i) => /^(head|face)$/i.test(part(i)));
    if (face) add('face', face[0], face[1]);
  }
  if (pixelPart) {
    const has = (pt) => pixelPart.some((v) => v === pt);
    for (const arm of ['armR', 'armL', 'handR', 'handL', 'arm', 'hand']) {
      // an arm that holds something: the held thing covers the hand, so zoom on it instead
      const held = Object.entries(spec.parts || {}).filter(([k, v]) => v?.parent === arm && k !== 'fx' && has(k)).map(([k]) => k);
      if (held.length) {
        for (const k of held) { const c = centroid(W, H, (i) => part(i) === k); if (c) add(k, c[0], c[1]); }
        continue;
      }
      let maxY = -1;
      for (let i = 0; i < W * H; i++) if (part(i) === arm) maxY = Math.max(maxY, (i / W) | 0);
      if (maxY < 0) continue;
      const c = centroid(W, H, (i, x, y) => part(i) === arm && y >= maxY - 2);
      if (c) add(`hand ${arm.replace(/^(arm|hand)/, '') || ''}`.trim(), c[0], c[1]);
    }
    const w = centroid(W, H, (i) => /^weapon$/i.test(part(i)));
    if (w && !out.some((o) => o.label === 'weapon')) add('weapon', w[0], w[1]);
  }
  for (const is of issues) {
    if (!is.pixels?.length) continue;
    const cx = is.pixels.reduce((s, p) => s + p[0], 0) / is.pixels.length, cy = is.pixels.reduce((s, p) => s + p[1], 0) / is.pixels.length;
    add(is.id, cx + 0.5, cy + 0.5);
  }
  if (changes?.bbox && changes.count < W * H * 0.4) add('changed', (changes.bbox[0] + changes.bbox[2] + 1) / 2, (changes.bbox[1] + changes.bbox[3] + 1) / 2);
  // nothing named? zoom on the busiest window: that is where detail lives
  if (out.length < 2 && W >= 24) {
    let best = null;
    for (let y = 0; y + S <= H; y += 2) for (let x = 0; x + S <= W; x += 2) {
      let n = 0;
      for (let j = y; j < y + S; j++) for (let i = x; i < x + S - 1; i++) {
        const a = (j * W + i) * 4, b = a + 4;
        if (image.data[a + 3] !== image.data[b + 3] || image.data[a] !== image.data[b] || image.data[a + 1] !== image.data[b + 1] || image.data[a + 2] !== image.data[b + 2]) n++;
      }
      if (!best || n > best.n) best = { n, x, y };
    }
    if (best) add('detail', best.x + S / 2, best.y + S / 2);
  }
  return out.slice(0, 4);
}

// ---- the sprite in a game scene ----------------------------------------------
function over(dst, src, x0, y0) {
  for (let j = 0; j < src.height; j++) for (let i = 0; i < src.width; i++) {
    const x = x0 + i, y = y0 + j; if (x < 0 || y < 0 || x >= dst.width || y >= dst.height) continue;
    const o = (j * src.width + i) * 4; if (src.data[o + 3] < 128) continue;
    dst.data.set(src.data.subarray(o, o + 4), (y * dst.width + x) * 4);
  }
}
function shadow(dst, cx, cy, rx, ry) {
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
    if (x < 0 || y < 0 || x >= dst.width || y >= dst.height) continue;
    if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 > 1) continue;
    const o = (y * dst.width + x) * 4; for (let k = 0; k < 3; k++) dst.data[o + k] = Math.round(dst.data[o + k] * 0.68);
  }
}
const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

function terrain(root, made) {
  for (const k of Object.keys(made)) {
    if (!/(^|\/)tiles-[^/]*\.png$/.test(k)) continue;
    const json = path.join(root, k.replace(/\.png$/, '.json'));
    try {
      const meta = JSON.parse(fs.readFileSync(json, 'utf8'));
      if (meta.layout !== 'dual-grid') continue;
      return { sheet: readImage(path.join(root, k)), meta, name: path.basename(k, '.png') };
    } catch {}
  }
  return null;
}

export function sceneImage({ root, image, self = '' }) {
  let made = {};
  try { made = JSON.parse(fs.readFileSync(path.join(root, '.pixelwright', 'made.json'), 'utf8')); } catch {}
  const ter = terrain(root, made);
  const T = ter?.meta.tile || 16, CW = 13, CH = 6, W = CW * T, H = CH * T;
  let ground = blank(W, H, [109, 154, 91, 255]), note = 'no terrain in this project yet (make one with pw_tiles to see sprites on it)';
  if (ter) {
    note = `ground: ${ter.name}`;
    const { sheet, meta } = ter;
    const tile = (cx, cy) => crop(sheet, cx * T, cy * T, T, T);
    const fill = (k) => tile(k % 4, 4 + Math.floor(k / 4));
    const upper = (i, j) => ((i - CW * 0.8) / 3.2) ** 2 + ((j - CH * 0.62) / 2.4) ** 2 > 1; // a pond/patch of the lower terrain on the right
    ground = blank(W, H);
    for (let j = 0; j < CH; j++) for (let i = 0; i < CW; i++) {
      const idx = (upper(i, j) ? 1 : 0) | (upper(i + 1, j) ? 2 : 0) | (upper(i, j + 1) ? 4 : 0) | (upper(i + 1, j + 1) ? 8 : 0);
      let t = tile(idx & 3, idx >> 2);
      if (idx === 15 && meta.upperFills) t = fill(Math.floor(hash(i, j) * meta.upperFills));
      if (idx === 0 && meta.lowerFills) t = fill(meta.upperFills + Math.floor(hash(j, i) * meta.lowerFills));
      over(ground, t, i * T, j * T);
    }
  }
  // neighbours: the project's other sprites, closest in size first
  const others = [];
  for (const k of Object.keys(made)) {
    if (k === self || !/\.png$/.test(k) || /tiles-|-sheet|@\d+x|(^|\/)fx\//.test(k)) continue;
    try { const im = readImage(path.join(root, k)); if (im.width <= 64 && im.height <= 64) others.push({ name: path.basename(k, '.png'), im }); } catch {}
  }
  others.sort((a, b) => Math.abs(a.im.height - image.height) - Math.abs(b.im.height - image.height));
  const crowd = [{ name: 'this', im: image }, ...others.slice(0, 4)];
  const feet = Math.round(H * 0.62);
  let x = T;
  for (const { im } of crowd) {
    if (x + im.width > W * 0.68 && im !== image) break; // keep the right side for the terrain patch
    shadow(ground, x + im.width / 2, feet - 1, Math.max(3, im.width * 0.32), Math.max(1.5, im.height * 0.06));
    over(ground, im, x, feet - im.height);
    x += im.width + Math.max(4, T / 2);
  }
  // and once more standing by the terrain edge, to check contrast against the other ground
  over(ground, image, Math.round(W * 0.6), Math.round(H * 0.95) - image.height);
  return { image: ground, note, neighbours: crowd.slice(1).map((c) => c.name) };
}

// ---- the panel ------------------------------------------------------------------
function zoomGrid(c, img, x, y, z, { x0 = 0, y0 = 0, mark = [], every = 2 } = {}) {
  c.checker(x, y, img.width * z, img.height * z, Math.max(2, z >> 2));
  c.blit(img, x, y, z);
  for (let i = 0; i <= img.width; i++) c.rect(x + i * z, y, 1, img.height * z, '#8f8b80', (x0 + i) % 4 === 0 ? 170 : 70);
  for (let j = 0; j <= img.height; j++) c.rect(x, y + j * z, img.width * z, 1, '#8f8b80', (y0 + j) % 4 === 0 ? 170 : 70);
  for (let i = 0; i < img.width; i++) if ((x0 + i) % every === 0) c.text(x + i * z + 2, y - 9, String(x0 + i), '#77736a', 1);
  for (let j = 0; j < img.height; j++) if ((y0 + j) % every === 0) c.text(x - 4 * (String(y0 + j).length + 1) - 1, y + j * z + 2, String(y0 + j), '#77736a', 1);
  for (const [px, py, col] of mark) {
    const mx = x + (px - x0) * z, my = y + (py - y0) * z;
    if (px < x0 || py < y0 || px >= x0 + img.width || py >= y0 + img.height) continue;
    c.frame(mx, my, z + 1, z + 1, col); if (col === '#e02828') c.frame(mx + 1, my + 1, z - 1, z - 1, col); // changed = thin, flagged = thick
  }
}

// Returns { image, notes } for the second review image, or null if there is nothing to add.
export function lookSheet({ image, root, name, self = '', pixelPart = null, pixelMat = null, spec = {}, issues = [] }) {
  const W = image.width, H = image.height, notes = [];
  const hist = root ? history(root, name, image) : null;
  const d = hist?.diff;
  const regions = focusRegions({ image, pixelPart, pixelMat, spec, issues, changes: d });
  const scene = root ? sceneImage({ root, image, self }) : null;

  const CZ = Math.max(6, Math.floor(168 / Math.max(...regions.map((r) => Math.max(r.w, r.h)), 8)));
  const cropW = Math.max(0, ...regions.map((r) => r.w * CZ)), cropH = Math.max(0, ...regions.map((r) => r.h * CZ));
  const DZ = clamp(Math.floor(150 / Math.max(W, H)), 3, 10);
  const SZ = scene ? clamp(Math.floor(680 / scene.image.width), 2, 4) : 0;
  const width = Math.max(PAD * 2 + 30 + regions.length * (cropW + 34), PAD * 2 + 3 * (W * DZ + 24), scene ? PAD * 2 + scene.image.width * SZ : 0, 420);
  const height = PAD + 30 + (regions.length ? cropH + 48 : 0) + (d || hist ? H * DZ + 58 : 0) + (scene ? scene.image.height * SZ + 46 : 0) + 10;
  const c = new Canvas(width, height);
  c.text(PAD, PAD, `${name.slice(0, 30)}  LOOK CLOSER`, '#222222', 2);
  let y = PAD + 30;

  // close-ups
  if (regions.length) {
    c.text(PAD, y, 'CLOSE-UPS  (ABSOLUTE PIXEL COORDINATES  RED = FLAGGED  PINK = CHANGED)', '#555555', 1); y += 18;
    const flagged = issues.flatMap((i) => (i.pixels || []).map(([px, py]) => [px, py, '#e02828']));
    const changed = d && !d.resized ? [...d.added, ...d.recoloured].map(([px, py]) => [px, py, '#d03cc8']) : [];
    regions.forEach((r, k) => {
      const x = PAD + 30 + k * (cropW + 34);
      zoomGrid(c, crop(image, r.x, r.y, r.w, r.h), x, y + 8, CZ, { x0: r.x, y0: r.y, mark: [...changed, ...flagged], every: CZ >= 12 ? 1 : 2 });
      c.text(x, y + 14 + r.h * CZ, `${r.label} ${r.x},${r.y}`.toUpperCase().slice(0, Math.floor((r.w * CZ) / 8)), '#333333', 2);
      notes.push(`${r.label}: x ${r.x}-${r.x + r.w - 1}, y ${r.y}-${r.y + r.h - 1}`);
    });
    y += cropH + 48;
  }

  // last pass
  if (hist) {
    const label = !hist.prev ? `PASS ${hist.pass}: FIRST DRAW, NOTHING TO COMPARE YET`
      : hist.same ? `PASS ${hist.pass}: NO CHANGE SINCE THE LAST DRAW`
      : d.resized ? `PASS ${hist.pass}: SIZE CHANGED`
      : `PASS ${hist.pass}: ${d.count} PX CHANGED (${d.added.length} ADDED ${d.removed.length} REMOVED ${d.recoloured.length} RECOLOURED)`;
    c.text(PAD, y, label, '#555555', 1); y += 12;
    notes.push(label.toLowerCase());
    const cells = [['BEFORE', hist.prev && !d?.resized ? hist.prev : null], ['NOW', image], ['CHANGES', 'diff']];
    cells.forEach(([t, im], k) => {
      const x = PAD + k * (W * DZ + 24);
      c.text(x, y, t, '#77736a', 1);
      if (im === 'diff') {
        c.rect(x, y + 10, W * DZ, H * DZ, '#f2efe6');
        const mark = new Map();
        if (d && !d.resized) { for (const [px, py] of [...d.added, ...d.recoloured]) mark.set(py * W + px, [208, 60, 200]); for (const [px, py] of d.removed) mark.set(py * W + px, [40, 170, 220]); }
        c.blit(image, x, y + 10, DZ, (col, a, i, j) => (mark.has(j * W + i) ? [mark.get(j * W + i), 255] : [grey(col).map((v) => 150 + v / 3), a]));
        if (d && !d.resized) for (const [px, py] of d.removed) c.rect(x + px * DZ, y + 10 + py * DZ, DZ, DZ, '#28aadc');
      } else if (im) { c.checker(x, y + 10, W * DZ, H * DZ, Math.max(2, DZ >> 1)); c.blit(im, x, y + 10, DZ); }
      else c.rect(x, y + 10, W * DZ, H * DZ, '#e6e2d8');
    });
    y += H * DZ + 46;
  }

  // in game
  if (scene) {
    c.text(PAD, y, `IN GAME  ${SZ}X  ${scene.note}${scene.neighbours.length ? '  BESIDE: ' + scene.neighbours.join(' ') : ''}`.toUpperCase().slice(0, Math.floor((width - PAD * 2) / 4)), '#555555', 1); y += 12;
    c.blit(scene.image, PAD, y, SZ);
    c.frame(PAD - 1, y - 1, scene.image.width * SZ + 2, scene.image.height * SZ + 2, '#8f8b80');
    notes.push(`in game: ${scene.note}${scene.neighbours.length ? '; beside ' + scene.neighbours.join(', ') : ''}`);
  }
  return { image: c.img, notes, pass: hist?.pass ?? 0 };
}
