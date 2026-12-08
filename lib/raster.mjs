// Shapes to pixels. Every shape is vector geometry tested at pixel centres,
// so parts can move, rotate and squash between animation frames and still
// land on clean pixels. Each shape also reports a surface normal per pixel,
// which the shader lights.

// ---- 2D transforms -------------------------------------------------------
// A transform is [a, b, c, d, e, f]: x' = a*x + c*y + e, y' = b*x + d*y + f.
const I = [1, 0, 0, 1, 0, 0];
const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const inv = (m) => {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-9;
  const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
};
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const applyVec = (m, x, y) => [m[0] * x + m[2] * y, m[1] * x + m[3] * y];
const translate = (x, y) => [1, 0, 0, 1, x, y];
const rotate = (deg) => { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [c, s, -s, c, 0, 0]; };
const scale = (sx, sy) => [sx, 0, 0, sy, 0, 0];
const around = (px, py, m) => mul(translate(px, py), mul(m, translate(-px, -py)));

// Part transform from {dx, dy, rot, sx, sy} about a pivot, composed with parents.
export function partMatrix(parts = {}, pose = {}, name, depth = 0) {
  if (!name || depth > 8) return I;
  if (name === 'root' && !pose.root) return I;
  const def = parts[name] || {};
  const p = pose[name] || {};
  const [px, py] = p.pivot || def.pivot || [0, 0];
  let m = around(px, py, mul(rotate(p.rot || 0), scale(p.sx ?? 1, p.sy ?? 1)));
  m = mul(translate(p.dx || 0, p.dy || 0), m);
  const parent = def.parent || (name !== 'root' ? 'root' : null);
  return parent ? mul(partMatrix(parts, pose, parent, depth + 1), m) : m;
}

// ---- SVG path to polygons ------------------------------------------------
export function pathToPolys(d) {
  const toks = String(d).match(/[MLHVCQSTAZmlhvcqstaz]|-?\d*\.?\d+(?:e-?\d+)?/g) || [];
  const polys = []; let cur = [], cmd = 'M', x = 0, y = 0, sx = 0, sy = 0, i = 0, lc = null;
  const num = () => parseFloat(toks[i++]);
  const curve = (pts) => { // flatten a bezier given control points incl. start
    const n = 12;
    for (let k = 1; k <= n; k++) {
      const t = k / n; let p = pts.map((q) => q.slice());
      while (p.length > 1) p = p.slice(1).map((q, j) => [p[j][0] + (q[0] - p[j][0]) * t, p[j][1] + (q[1] - p[j][1]) * t]);
      cur.push(p[0]);
    }
  };
  while (i < toks.length) {
    if (/[A-Za-z]/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === 'Z') { if (cur.length > 2) polys.push(cur); cur = []; x = sx; y = sy; lc = null; continue; }
    if (C === 'M') { if (cur.length > 2) polys.push(cur); x = ox + num(); y = oy + num(); sx = x; sy = y; cur = [[x, y]]; cmd = rel ? 'l' : 'L'; lc = null; continue; }
    if (C === 'L') { x = ox + num(); y = oy + num(); cur.push([x, y]); lc = null; continue; }
    if (C === 'H') { x = ox + num(); cur.push([x, y]); lc = null; continue; }
    if (C === 'V') { y = oy + num(); cur.push([x, y]); lc = null; continue; }
    if (C === 'C') { const p = [[x, y], [ox + num(), oy + num()], [ox + num(), oy + num()], [ox + num(), oy + num()]]; curve(p); lc = p[2]; [x, y] = p[3]; continue; }
    if (C === 'S') { const c1 = lc ? [2 * x - lc[0], 2 * y - lc[1]] : [x, y]; const p = [[x, y], c1, [ox + num(), oy + num()], [ox + num(), oy + num()]]; curve(p); lc = p[2]; [x, y] = p[3]; continue; }
    if (C === 'Q') { const p = [[x, y], [ox + num(), oy + num()], [ox + num(), oy + num()]]; curve(p); lc = p[1]; [x, y] = p[2]; continue; }
    if (C === 'T') { const c1 = lc ? [2 * x - lc[0], 2 * y - lc[1]] : [x, y]; const p = [[x, y], c1, [ox + num(), oy + num()]]; curve(p); lc = c1; [x, y] = p[2]; continue; }
    if (C === 'A') { num(); num(); num(); num(); num(); x = ox + num(); y = oy + num(); cur.push([x, y]); continue; } // arcs approximated by chords
    i++;
  }
  if (cur.length > 2) polys.push(cur);
  return polys;
}

const inPolys = (polys, x, y) => {
  let inside = false;
  for (const poly of polys) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

const segDist = (px, py, [ax, ay], [bx, by]) => {
  const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1e-9;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2));
  const cx = ax + vx * t, cy = ay + vy * t;
  return [Math.hypot(px - cx, py - cy), px - cx, py - cy];
};

// Pixel-perfect line: Bresenham per segment, then drop the corner pixel of
// every L so 1px lines step cleanly.
export function pixelLine(points) {
  const out = [];
  for (let s = 0; s < points.length - 1; s++) {
    let [x0, y0] = points[s].map(Math.floor), [x1, y1] = points[s + 1].map(Math.floor);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      const last = out[out.length - 1];
      if (!last || last[0] !== x0 || last[1] !== y0) out.push([x0, y0]);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  const pp = [];
  for (let i = 0; i < out.length; i++) {
    const a = pp[pp.length - 1], b = out[i], c = out[i + 1];
    if (a && c && (a[0] === b[0] || a[1] === b[1]) && (c[0] === b[0] || c[1] === b[1]) && a[0] !== c[0] && a[1] !== c[1]) continue;
    pp.push(b);
  }
  return pp;
}

// ---- shapes --------------------------------------------------------------
export const SHAPE_KEYS = ['circle', 'ellipse', 'rect', 'poly', 'path', 'line', 'rows'];
export const shapeKind = (s) => SHAPE_KEYS.find((k) => s[k] !== undefined);

// Local test for one shape: returns null (outside) or {m, n:[nx,ny,nz]} with
// an analytic normal when the form has one (null normal = use the height field).
function localShape(s, materials) {
  const kind = shapeKind(s);
  const form = s.form || materials[s.m]?.form || (kind === 'circle' || kind === 'ellipse' ? 'sphere' : kind === 'line' ? 'tube' : 'soft');
  const flatN = [0, 0, 1];
  if (kind === 'circle' || kind === 'ellipse') {
    const [cx, cy, rx, ry0] = s[kind]; const ry = kind === 'circle' ? rx : ry0;
    const rr = (s.fudge ?? 0.15);
    return { form, center: [cx, cy], test(x, y) {
      const u = (x - cx) / (rx + rr), v = (y - cy) / (ry + rr);
      const q = u * u + v * v; if (q > 1) return null;
      return form === 'sphere' ? [u, v, Math.sqrt(Math.max(0, 1 - q))] : form === 'cyl' ? [u, 0, Math.sqrt(Math.max(0, 1 - u * u))] : form === 'cylh' ? [0, v, Math.sqrt(Math.max(0, 1 - v * v))] : form === 'flat' ? flatN : true;
    } };
  }
  if (kind === 'rect') {
    const [rx, ry, w, h] = s.rect, r = Math.min(s.r || 0, w / 2, h / 2), cx = rx + w / 2, cy = ry + h / 2;
    return { form, center: [cx, cy], test(x, y) {
      if (x < rx || y < ry || x > rx + w || y > ry + h) return null;
      if (r) { const qx = Math.max(Math.abs(x - cx) - (w / 2 - r), 0), qy = Math.max(Math.abs(y - cy) - (h / 2 - r), 0); if (qx * qx + qy * qy > r * r + 0.1) return null; }
      const u = (x - cx) / (w / 2), v = (y - cy) / (h / 2);
      return form === 'cyl' ? [u * 0.95, 0, Math.sqrt(Math.max(0, 1 - u * u * 0.9))] : form === 'cylh' ? [0, v * 0.95, Math.sqrt(Math.max(0, 1 - v * v * 0.9))] : form === 'flat' ? flatN : form === 'sphere' ? [u * 0.8, v * 0.8, Math.sqrt(Math.max(0, 1 - 0.64 * Math.min(1, u * u + v * v)))] : true;
    } };
  }
  if (kind === 'poly' || kind === 'path') {
    const polys = kind === 'poly' ? [s.poly] : pathToPolys(s.path);
    const xs = polys.flat().map((p) => p[0]), ys = polys.flat().map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const hw = (Math.max(...xs) - Math.min(...xs)) / 2 || 1, hh = (Math.max(...ys) - Math.min(...ys)) / 2 || 1;
    return { form, center: [cx, cy], test(x, y) {
      if (!inPolys(polys, x, y)) return null;
      const u = (x - cx) / hw, v = (y - cy) / hh;
      return form === 'flat' ? flatN : form === 'cyl' ? [u * 0.9, 0, Math.sqrt(Math.max(0, 1 - 0.81 * u * u))] : form === 'cylh' ? [0, v * 0.9, Math.sqrt(Math.max(0, 1 - 0.81 * v * v))] : form === 'sphere' ? [u * 0.8, v * 0.8, Math.sqrt(Math.max(0, 1 - 0.64 * Math.min(1, u * u + v * v)))] : true;
    } };
  }
  if (kind === 'line') {
    const pts = s.line, w = s.w ?? 1;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return { form, line: w <= 1, center: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2], test(x, y) {
      let best = null;
      for (let i = 0; i < pts.length - 1; i++) { const d = segDist(x, y, pts[i], pts[i + 1]); if (!best || d[0] < best[0]) best = d; }
      if (!best || best[0] > w / 2 + 0.05) return null;
      if (form === 'flat') return flatN;
      const u = best[1] / (w / 2 + 0.05), v = best[2] / (w / 2 + 0.05);
      return [u, v, Math.sqrt(Math.max(0, 1 - u * u - v * v))];
    } };
  }
  if (kind === 'rows') {
    const rows = s.rows, [ax, ay] = s.at || [0, 0], key = s.key || {};
    const h = rows.length, w = Math.max(...rows.map((r) => r.length));
    return { form, center: [ax + w / 2, ay + h / 2], rows: true, test(x, y) {
      const i = Math.floor(x - ax), j = Math.floor(y - ay);
      if (j < 0 || j >= h || i < 0) return null;
      const ch = rows[j][i];
      if (!ch || ch === '.' || ch === ' ') return null;
      const m = key[ch] ?? (s.m || ch);
      return { m, n: form === 'flat' ? flatN : null, tone: s.tones?.[ch] };
    } };
  }
  throw new Error(`shape has no geometry (one of ${SHAPE_KEYS.join(', ')}): ${JSON.stringify(s).slice(0, 120)}`);
}

// Rasterises one shape into the canvas size. Returns { mask, mat, normal,
// tone } arrays (tone: fixed ramp index from rows.tones, -1 = lit).
export function rasterShape(s, W, H, { materials = {}, parts = {}, pose = {} } = {}) {
  const L = localShape(s, materials);
  let m = partMatrix(parts, pose, s.part || 'root');
  if (s.rot || s.sx || s.sy) m = mul(m, around(...L.center, mul(rotate(s.rot || 0), scale(s.sx ?? 1, s.sy ?? 1))));
  if (s.flip) m = mul([-1, 0, 0, 1, W, 0], m);
  const mi = inv(m);
  const N = W * H, mask = new Uint8Array(N), mat = new Array(N), normal = new Float32Array(N * 3), tone = new Int8Array(N).fill(-1);
  const put = (i, res) => {
    mask[i] = 1;
    let mm = s.m, n = res === true ? null : res, t = -1;
    if (res && res !== true && !Array.isArray(res)) { mm = res.m; n = res.n; t = res.tone ?? -1; }
    mat[i] = mm; tone[i] = t;
    if (n) {
      let [nx, ny] = applyVec(m, n[0], n[1]);
      const k = Math.hypot(n[0], n[1]) / (Math.hypot(nx, ny) || 1);
      nx *= k; ny *= k;
      normal[i * 3] = nx; normal[i * 3 + 1] = ny; normal[i * 3 + 2] = n[2];
    } else normal[i * 3 + 2] = -9; // marker: needs height-field normal
  };
  if (L.line) {
    // 1px lines: pixel-perfect stepping instead of centre sampling
    const pts = s.line.map(([x, y]) => apply(m, x, y));
    for (const [x, y] of pixelLine(pts)) if (x >= 0 && y >= 0 && x < W && y < H) put(y * W + x, [0, 0, 1]);
  } else {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const [lx, ly] = apply(mi, x + 0.5, y + 0.5);
      const res = L.test(lx, ly);
      if (res) put(y * W + x, res);
    }
  }
  // round shapes: drop single-pixel nubs at the extremes
  if ((shapeKind(s) === 'circle' || shapeKind(s) === 'ellipse') && !s.keepNubs) {
    const nub = [];
    for (let i = 0; i < N; i++) if (mask[i]) {
      const x = i % W, y = (i / W) | 0;
      const n4 = (x > 0 && mask[i - 1]) + (x < W - 1 && mask[i + 1]) + (y > 0 && mask[i - W]) + (y < H - 1 && mask[i + W]);
      if (n4 <= 1) nub.push(i);
    }
    if (nub.length && nub.length < mask.reduce((a, b) => a + b, 0) / 4) for (const i of nub) mask[i] = 0;
  }
  return { mask, mat, normal, tone, form: L.form };
}

// Height-field normals for shapes without an analytic one: distance to the
// shape's edge, domed, then differentiated.
export function fieldNormals(mask, normal, W, H, { bevel = 0, strength = 1, blob = 0.7 } = {}) {
  const N = W * H, d = new Float32Array(N);
  for (let i = 0; i < N; i++) d[i] = mask[i] ? 1e9 : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : d[y * W + x]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (d[i]) d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.41, at(x + 1, y - 1) + 1.41); }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (d[i]) d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.41, at(x - 1, y + 1) + 1.41); }
  let mx = 0; for (let i = 0; i < N; i++) if (mask[i]) mx = Math.max(mx, d[i]);
  const h = new Float32Array(N);
  for (let i = 0; i < N; i++) if (mask[i]) {
    const t = bevel ? Math.min(1, d[i] / bevel) : d[i] / (mx || 1);
    h[i] = Math.sqrt(Math.max(0, 1 - (1 - t) ** 2));
  }
  const hv = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : h[y * W + x]);
  const k = (bevel ? 1.4 : Math.max(1.2, mx * 0.55)) * strength;
  // the whole shape read as one rounded body (an ellipsoid over its bounds)
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let i = 0; i < N; i++) if (mask[i]) { const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const bcx = (x0 + x1 + 1) / 2, bcy = (y0 + y1 + 1) / 2, brx = (x1 - x0 + 1) / 2 + 0.5, bry = (y1 - y0 + 1) / 2 + 0.5;
  const blobW = bevel ? 0 : blob;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!mask[i] || normal[i * 3 + 2] !== -9) continue;
    const gx = (hv(x + 1, y) - hv(x - 1, y)) / 2, gy = (hv(x, y + 1) - hv(x, y - 1)) / 2;
    let nx = -gx * k, ny = -gy * k, nz = 1;
    let l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    if (blobW) {
      const u = (x + 0.5 - bcx) / brx, v = (y + 0.5 - bcy) / bry, ez = Math.sqrt(Math.max(0.04, 1 - u * u - v * v));
      const el = Math.hypot(u, v, ez);
      nx = nx * (1 - blobW) + (u / el) * blobW; ny = ny * (1 - blobW) + (v / el) * blobW; nz = nz * (1 - blobW) + (ez / el) * blobW;
      l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    }
    normal[i * 3] = nx; normal[i * 3 + 1] = ny; normal[i * 3 + 2] = nz;
  }
}

export { mul, inv, apply, rotate, scale, translate, around };
