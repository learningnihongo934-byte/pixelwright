// Auto-tiling terrain: a 16-tile dual-grid set. Each display tile sits between
// four world cells; its corners say which cells are the upper terrain (bit 1
// top-left, 2 top-right, 4 bottom-left, 8 bottom-right). The edge is a smooth
// field (bilinear over the corners plus periodic noise), so neighbouring
// tiles always continue each other's edges: seams can't break.
import { blank } from './png.mjs';
import { rgb } from './color.mjs';
import { rampFor, paletteColors, baseIndexOf } from './ramps.mjs';
import { textureTone, hash } from './texture.mjs';

const mod = (a, n) => ((a % n) + n) % n;
function valueNoise(x, y, T, cell, seed) {
  const n = Math.max(1, Math.round(T / cell));
  const gx = x / cell, gy = y / cell, x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
  const v = (i, j) => hash(mod(i, n), mod(j, n), seed);
  const s = (t) => t * t * (3 - 2 * t);
  const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * s(fx);
  const b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * s(fx);
  return a + (b - a) * s(fy);
}

function material(m, palette) {
  const steps = m.steps || 4;
  const ramp = m.ramp || rampFor(m.color, steps, palette);
  return { ...m, ramp, n: ramp.length, base: m.base ?? ramp.base ?? baseIndexOf(ramp.length) };
}

// Upper-terrain test for a pixel of tile `bits` (x, y may lie just outside the tile).
function fieldAt(bits, x, y, T, o) {
  const c = [(bits & 1) ? 1 : 0, (bits & 2) ? 1 : 0, (bits & 4) ? 1 : 0, (bits & 8) ? 1 : 0];
  const u = (x + 0.5) / T, v = (y + 0.5) / T;
  const f = c[0] * (1 - u) * (1 - v) + c[1] * u * (1 - v) + c[2] * (1 - u) * v + c[3] * u * v;
  const nz = (valueNoise(x, y, T, o.cell, o.seed) - 0.5) * o.rough + (valueNoise(x, y, T, o.cell / 2, o.seed + 5) - 0.5) * o.rough * 0.5;
  return f + nz;
}

export function makeTile(bits, T, up, lo, o) {
  const img = blank(T, T);
  const U = (x, y) => fieldAt(bits, x, y, T, o) > 0.5;
  const L2 = (() => { const [a, b] = o.light; const l = Math.hypot(a, b) || 1; return [a / l, b / l]; })();
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const isUp = U(x, y);
    const m = isUp ? up : lo;
    let t = m.base;
    const tex = m.texture && (typeof m.texture === 'string' ? { name: m.texture } : m.texture);
    if (tex) t += textureTone(tex.name, x, y, { ...tex, period: [T, T], light: o.light, seed: (tex.seed || 1) + (isUp ? 0 : 50) });
    if (isUp) {
      // rim: lit toward the light, dark away from it
      const towardLight = !U(Math.round(x + L2[0]), Math.round(y + L2[1])) || !U(x, y - 1);
      const away = !U(Math.round(x - L2[0]), Math.round(y - L2[1])) || !U(x, y + 1);
      if (o.style === 'raised') { if (!U(x, y + 1) || !U(x, y + 2)) t = 0; else if (towardLight) t = m.n - 1; }
      else if (away) t = Math.min(t, m.base - 1); else if (!U(x, y - 1) && o.rim) t = Math.max(t, Math.min(m.n - 1, m.base + 1));
    } else {
      // shadow cast by the upper terrain onto the lower
      const shadow = U(Math.round(x + L2[0]), Math.round(y + L2[1])) || U(x, y - 1);
      if (o.style === 'raised' && (U(x, y - 1) || U(x, y - 2))) { // cliff face below a plateau
        const face = o.face || up;
        t = U(x, y - 1) ? face.base - 1 : face.base - 2;
        const c = face.ramp[Math.max(0, Math.min(face.n - 1, t))];
        img.data.set([...rgb(c), 255], (y * T + x) * 4);
        continue;
      }
      if (shadow) t = Math.min(t, m.base - 1);
    }
    t = Math.max(0, Math.min(m.n - 1, t));
    img.data.set([...rgb(m.ramp[t]), 255], (y * T + x) * 4);
  }
  return img;
}

export function tileset({ variants = 3, size = 16, upper, lower, face = null, style = 'flat', rim = true, rough = 0.32, cell = 0, seed = 3, light = [-1, -1], palette = 'endesga-32' } = {}) {
  const pal = paletteColors(palette);
  const T = size, up = material(upper, pal), lo = material(lower, pal);
  const o = { style, rim, rough, cell: cell || Math.max(4, T / 2), seed, light, face: face ? material(face, pal) : null };
  const tiles = [];
  for (let b = 0; b < 16; b++) tiles.push(makeTile(b, T, up, lo, o));
  // extra fills so big areas don't repeat one tile: [upper..., lower...]
  const fills = { upper: [], lower: [] };
  for (let v = 1; v <= (variants || 0); v++) {
    const vo = { ...o, seed: o.seed + v * 31 };
    const vu = { ...up, texture: up.texture && { ...(typeof up.texture === 'string' ? { name: up.texture } : up.texture), seed: v * 13 } };
    const vl = { ...lo, texture: lo.texture && { ...(typeof lo.texture === 'string' ? { name: lo.texture } : lo.texture), seed: v * 13 } };
    fills.upper.push(makeTile(15, T, vu, lo, vo)); fills.lower.push(makeTile(0, T, up, vl, vo));
  }
  // 4x4 sheet, tile index = corner bits
  const sheet = blank(T * 4, T * 4);
  tiles.forEach((t, b) => { for (let y = 0; y < T; y++) sheet.data.set(t.data.subarray(y * T * 4, (y + 1) * T * 4), (((b >> 2) * T + y) * T * 4 + (b & 3) * T) * 4); });
  return { tiles, fills, sheet, materials: { upper: up.ramp, lower: lo.ramp } };
}

// A small world drawn with the set, to look for seams and repetition.
export function preview(tiles, T, { cols = 12, rows = 8, seed = 9, fills = null } = {}) {
  const world = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const d = Math.hypot((i - cols / 2) / (cols / 2.6), (j - rows / 2) / (rows / 2.6));
    world.push(d + (hash(i, j, seed) - 0.5) * 0.7 < 1 ? 1 : 0);
  }
  const w = (i, j) => world[j * (cols + 1) + i];
  const img = blank(cols * T, rows * T);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const b = w(i, j) | (w(i + 1, j) << 1) | (w(i, j + 1) << 2) | (w(i + 1, j + 1) << 3);
    let t = tiles[b];
    const fv = fills && (b === 15 ? fills.upper : b === 0 ? fills.lower : null);
    if (fv?.length) { const k = Math.floor(hash(i, j, seed + 2) * (fv.length + 1)); if (k) t = fv[k - 1]; }
    for (let y = 0; y < T; y++) img.data.set(t.data.subarray(y * T * 4, (y + 1) * T * 4), ((j * T + y) * cols * T + i * T) * 4);
  }
  return img;
}

// Fill tiles that repeat seamlessly (one material, textured).
export function fillTiles({ size = 16, material: m0, variants = 3, palette = 'endesga-32', light = [-1, -1] }) {
  const m = material(m0, paletteColors(palette));
  const tex = m.texture && (typeof m.texture === 'string' ? { name: m.texture } : m.texture);
  return Array.from({ length: variants }, (_, v) => {
    const img = blank(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let t = m.base + (tex ? textureTone(tex.name, x, y, { ...tex, period: [size, size], light, seed: (tex.seed || 1) + v * 17 }) : 0);
      t = Math.max(0, Math.min(m.n - 1, t));
      img.data.set([...rgb(m.ramp[t]), 255], (y * size + x) * 4);
    }
    return img;
  });
}
