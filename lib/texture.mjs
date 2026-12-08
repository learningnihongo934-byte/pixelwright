// Material textures as tone offsets (-1 darker, +1 lighter, 0 none). All are
// seeded and can wrap at a period so tiles stay seamless.

export function hash(x, y, seed = 0) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const mod = (a, n) => ((a % n) + n) % n;
// a cell size that divides the wrap period, so textures tile without seams
const fitCell = (c, period) => { if (!period) return c; const P = period[0]; let best = c; for (let k = 2; k <= P; k++) if (P % k === 0 && Math.abs(k - c) < Math.abs(best - c) + (P % best ? 99 : 0)) best = k; return best; };

// Voronoi cells over a wrapping grid of cell size c.
function voronoi(x, y, c, seed, period) {
  const gx = Math.floor(x / c), gy = Math.floor(y / c);
  let best = Infinity, second = Infinity, id = 0, bx = 0, by = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = gx + i, cy = gy + j;
    const wx = period ? mod(cx, Math.max(1, Math.round(period[0] / c))) : cx, wy = period ? mod(cy, Math.max(1, Math.round(period[1] / c))) : cy;
    const px = (cx + 0.15 + hash(wx, wy, seed) * 0.7) * c, py = (cy + 0.15 + hash(wy, wx, seed + 7) * 0.7) * c;
    const d = Math.hypot(x + 0.5 - px, y + 0.5 - py);
    if (d < best) { second = best; best = d; id = hash(wx, wy, seed + 3); bx = px; by = py; } else if (d < second) second = d;
  }
  return { edge: second - best, id, dx: x + 0.5 - bx, dy: y + 0.5 - by, d: best };
}

export const TEXTURES = {
  // small clusters of darker and lighter pixels
  speckle(x, y, o) {
    const c = fitCell(o.scale || 3, o.period), gx = Math.floor(x / c), gy = Math.floor(y / c);
    const W = o.period ? Math.max(1, Math.round(o.period[0] / c)) : 0, H = o.period ? Math.max(1, Math.round(o.period[1] / c)) : 0;
    const wx = W ? mod(gx, W) : gx, wy = H ? mod(gy, H) : gy;
    const r = hash(wx, wy, o.seed);
    if (r > (o.density ?? 0.45)) return 0;
    const px = gx * c + Math.floor(hash(wx, wy, o.seed + 1) * (c - 1)), py = gy * c + Math.floor(hash(wx, wy, o.seed + 2) * c);
    const long = hash(wx, wy, o.seed + 5) < 0.5;
    if (y === py && (x === px || (long && x === px + 1))) return r < (o.density ?? 0.45) * 0.62 ? -1 : 1;
    return 0;
  },
  bricks(x, y, o) {
    const bh = o.h || 4, bw = o.w || 8;
    const row = Math.floor(y / bh), off = row % 2 ? bw / 2 : 0, xx = mod(x + off, bw), yy = mod(y, bh);
    if (yy === bh - 1 || xx === 0) return -1;
    if (yy === 0 || xx === 1) return 1;
    return hash(Math.floor((x + off) / bw), row, o.seed) < 0.25 && yy === bh - 2 && xx > bw / 2 ? -1 : 0;
  },
  planks(x, y, o) {
    const pw = o.w || 5;
    const xx = mod(x, pw), col = Math.floor(x / pw);
    if (xx === pw - 1) return -1;
    if (xx === 0) return 1;
    const len = o.h || 12, seam = Math.floor(hash(col, 0, o.seed) * len);
    if (mod(y + seam, len) === 0) return -1;
    return hash(col, Math.floor((y + seam) / 3), o.seed + 9) < 0.12 && xx === 2 ? -1 : 0;
  },
  wood(x, y, o) {
    const v = Math.sin((y + Math.sin(x * 0.35 + o.seed) * 1.4) * 1.3);
    return v > 0.82 ? -1 : 0;
  },
  cobble(x, y, o) {
    const v = voronoi(x, y, o.scale || 5, o.seed, o.period);
    if (v.edge < 1.0) return -1;
    if (v.dx < -0.5 && v.dy < -0.5 && v.edge < 2.2) return 1;
    return v.id < 0.18 ? -1 : 0;
  },
  // round leafy clumps lit from the light
  leaves(x, y, o) {
    const v = voronoi(x, y, o.scale || 4, o.seed, o.period);
    if (v.edge < 0.9) return -1;
    const [lx, ly] = o.light || [-1, -1];
    const s = -(v.dx * lx + v.dy * ly) / Math.hypot(lx, ly);
    return s > 0.9 ? 1 : s < -1.1 ? -1 : 0;
  },
  grass(x, y, o) {
    const c = fitCell(o.scale || 4, o.period), gx = Math.floor(x / c), gy = Math.floor(y / c);
    const W = o.period ? Math.max(1, Math.round(o.period[0] / c)) : 0, H = o.period ? Math.max(1, Math.round(o.period[1] / c)) : 0;
    const wx = W ? mod(gx, W) : gx, wy = H ? mod(gy, H) : gy;
    if (hash(wx, wy, o.seed) > (o.density ?? 0.45)) return 0;
    const px = gx * c + Math.floor(hash(wx, wy, o.seed + 1) * c), py = gy * c + Math.floor(hash(wx, wy, o.seed + 2) * (c - 1));
    const kind = hash(wx, wy, o.seed + 4);
    if (kind < 0.6) { // dark V tuft
      if (y === py && (x === px - 1 || x === px + 1)) return -1;
      if (y === py + 1 && x === px) return -1;
    } else { // light blade with its shadow
      if (x === px && y === py) return 1;
      if (x === px && y === py + 1) return -1;
    }
    return 0;
  },
  scales(x, y, o) {
    const w = o.w || 4, h = o.h || 3, row = Math.floor(y / h), xx = mod(x + (row % 2 ? w / 2 : 0), w), yy = mod(y, h);
    const d = Math.hypot(xx - w / 2 + 0.5, yy + 0.5);
    return Math.abs(d - w / 2) < 0.6 ? -1 : yy === 0 && Math.abs(xx - w / 2 + 0.5) < 1 ? 1 : 0;
  },
  water(x, y, o) {
    const p = o.period ? o.period[0] : 16, k = (2 * Math.PI) / p;
    const row = Math.floor(y / 5), v = Math.sin(x * k + row * 2.3 + o.seed);
    if (mod(y, 5) === 0 && v > 0.8) return 1;
    return mod(y, 5) === 2 && v < -0.9 ? -1 : 0;
  },
  dirt(x, y, o) { return TEXTURES.speckle(x, y, { ...o, density: o.density ?? 0.3, scale: o.scale || 4 }) < 0 ? -1 : hash(x, y, o.seed + 11) < 0.04 ? 1 : 0; },
  stone(x, y, o) {
    const v = voronoi(x, y, o.scale || 7, o.seed, o.period);
    if (v.edge < 0.8) return -1;
    if (v.dy < -v.d * 0.5 && v.edge < 2) return 1;
    return 0;
  },
  sand(x, y, o) { const h = hash(o.period ? mod(x, o.period[0]) : x, o.period ? mod(y, o.period[1]) : y, o.seed); return h < 0.05 ? -1 : h > 0.95 ? 1 : 0; },
};

export function textureTone(name, x, y, o = {}) {
  const f = TEXTURES[name];
  if (!f) throw new Error(`unknown texture ${name}. Known: ${Object.keys(TEXTURES).join(', ')}`);
  return f(x, y, { seed: 1, ...o });
}
