// Spec to sprite, in the passes a pixel artist works in:
//   1 silhouette  2 flat colour  3 light and shadow  4 finish (outline, clean-up, details)
// Every pass is kept so the review sheet can show the build-up.
import { rasterShape, fieldNormals, shapeKind } from './raster.mjs';
import { rampFor, paletteColors, darkest, lightness } from './ramps.mjs';
import { textureTone } from './texture.mjs';
import { rgb } from './color.mjs';
import { blank } from './png.mjs';

const THRESH = { 2: [0.25], 3: [0.15, 0.93], 4: [-0.1, 0.38, 0.94], 5: [-0.15, 0.3, 0.8, 0.96], 6: [-0.3, 0.1, 0.45, 0.82, 0.96] };
import { baseIndexOf as baseIndex } from "./ramps.mjs";

function toneFor(s, n) {
  const t = THRESH[n] || THRESH[4];
  let k = 0; while (k < t.length && s >= t[k]) k++;
  return Math.min(n - 1, k);
}

const norm3 = ([x, y, z]) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function resolveMaterials(spec, palette) {
  const out = {};
  for (const [name, m0] of Object.entries(spec.materials || {})) {
    const m = typeof m0 === 'string' ? { color: m0 } : { ...m0 };
    const steps = m.steps || (m.shine ? 5 : 4);
    const r = m.ramp || rampFor(m.color || '#888888', steps, palette);
    m.ramp = r.map((h) => h.toLowerCase());
    m.n = m.ramp.length;
    m.base = m.base ?? r.base ?? baseIndex(m.n);
    out[name] = m;
  }
  return out;
}

export function expandMirror(spec, W) {
  const shapes = [];
  for (const s0 of spec.shapes || []) {
    const s = { ...s0 };
    shapes.push(s);
    const mir = s.mirror ?? spec.mirror;
    if (mir && !s.erase) shapes.push({ ...s, flip: !s.flip, _mirror: true });
    else if (mir && s.erase) shapes.push({ ...s, flip: !s.flip });
  }
  return shapes;
}

export function render(spec, opts = {}) {
  const [W, H] = Array.isArray(spec.size) ? spec.size : [spec.size || 32, spec.size || 32];
  const palette = paletteColors(opts.palette ?? spec.palette ?? 'endesga-32');
  const mats = resolveMaterials(spec, palette);
  const light = spec.light || opts.light || [-1, -1];
  const L3 = norm3([light[0], light[1], spec.lightZ ?? 1.5]);
  const L2 = (() => { const l = Math.hypot(light[0], light[1]) || 1; return [light[0] / l, light[1] / l]; })();
  const N = W * H, warnings = [];
  const parts = spec.parts || {}, pose = opts.pose || {};

  // ---- 1. raster every shape, topmost wins --------------------------------
  const shapes = expandMirror(spec, W).map((s, i) => ({ s, i })).sort((a, b) => (a.s.z || 0) - (b.s.z || 0) || a.i - b.i).map((o) => o.s);
  const owner = new Int32Array(N).fill(-1), mat = new Array(N), nrm = new Float32Array(N * 3), fixed = new Int8Array(N).fill(-1);
  const rasters = [];
  shapes.forEach((s, si) => {
    if (opts.hideParts?.includes(s.part)) { rasters.push(null); return; }
    const r = rasterShape(s, W, H, { materials: mats, parts, pose });
    if (r.form === 'soft' || r.form === 'bevel' || r.form === 'box') fieldNormals(r.mask, r.normal, W, H, { bevel: r.form === 'soft' ? 0 : (s.bevel || 1.5), strength: s.strength ?? 1, blob: s.blob ?? mats[s.m]?.blob ?? 0.7 });
    else fieldNormals(r.mask, r.normal, W, H, {}); // fills any rows-without-normal pixels
    rasters.push(r);
    let count = 0;
    for (let i = 0; i < N; i++) if (r.mask[i]) {
      if (s.erase) { owner[i] = -1; mat[i] = undefined; continue; }
      if (s.only && owner[i] < 0) continue; // `only`: paint over existing pixels only (markings, patterns)
      owner[i] = si; mat[i] = r.mat[i]; fixed[i] = r.tone[i];
      nrm.set(r.normal.subarray(i * 3, i * 3 + 3), i * 3);
      count++;
    }
    s._area = count;
    if (!s.erase && !count && !s._mirror) warnings.push(`shape ${si} (${shapeKind(s)}, ${s.m || 'rows'}) is entirely off-canvas or covered`);
  });
  for (let i = 0; i < N; i++) if (owner[i] >= 0 && !mats[mat[i]]) {
    throw new Error(`material "${mat[i]}" is used but not defined. Defined: ${Object.keys(mats).join(', ') || 'none'}`);
  }

  const passes = {};
  const snapshot = (fn) => { const img = blank(W, H); for (let i = 0; i < N; i++) { const c = fn(i); if (c) { img.data.set(rgb(c), i * 4); img.data[i * 4 + 3] = 255; } } return img; };
  passes.silhouette = snapshot((i) => (owner[i] >= 0 ? '#2a2333' : null));
  passes.flat = snapshot((i) => (owner[i] >= 0 ? mats[mat[i]].ramp[mats[mat[i]].base] : null));

  // ---- 2. light ------------------------------------------------------------
  const tone = new Int8Array(N).fill(-1);
  for (let i = 0; i < N; i++) {
    if (owner[i] < 0) continue;
    const m = mats[mat[i]], s = shapes[owner[i]];
    if (fixed[i] >= 0) { tone[i] = Math.min(m.n - 1, fixed[i]); continue; }
    if (s.tone !== undefined) { tone[i] = Math.min(m.n - 1, s.tone); continue; }
    if (m.flat || s.flat) { tone[i] = m.tone ?? m.base; continue; }
    let n = [nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]];
    const tilt = s.tilt || m.tilt;
    if (tilt) n = norm3([n[0] + tilt[0], n[1] + tilt[1], n[2]]);
    let d = n[0] * L3[0] + n[1] * L3[1] + n[2] * L3[2];
    d += (m.bias || 0) + (s.bias || 0);
    if (m.shine) d = d > 0.75 ? d + 0.1 : d - 0.05;
    tone[i] = toneFor(d, m.n);
  }

  // cast shadows: a shape drawn above another darkens the pixels it shades
  const castLen = spec.cast ?? (Math.max(W, H) >= 48 ? 2 : 1);
  if (castLen > 0) {
    const shadowed = new Uint8Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, o = owner[i];
      if (o < 0 || fixed[i] >= 0 || mats[mat[i]].flat || shapes[o].noshade) continue;
      for (let k = 1; k <= castLen; k++) {
        const sx = Math.round(x + L2[0] * k * 1.01), sy = Math.round(y + L2[1] * k * 1.01);
        if (sx < 0 || sy < 0 || sx >= W || sy >= H) break;
        const j = sy * W + sx, oc = owner[j];
        if (oc > o && shapes[oc].cast !== false && (shapes[oc]._area || 0) >= (spec.minCaster ?? 6) && !mats[mat[j]].flat && shapes[oc].part !== shapes[o].part + '!') { shadowed[i] = 1; break; }
      }
    }
    for (let i = 0; i < N; i++) if (shadowed[i] && tone[i] > 0) tone[i] = Math.max(0, Math.min(tone[i] - 1, mats[mat[i]].base - 1));
  }

  // separate touching parts that share a material: a dark seam on the lower one
  if (spec.seams !== false) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, o = owner[i]; if (o < 0) continue;
      const s = shapes[o]; if (s.seam === false || fixed[i] >= 0) continue;
      for (const [dx, dy] of N4) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx, oj = owner[j];
        if (oj > o && mat[j] === mat[i] && shapes[oj].part !== s.part && shapes[oj].seam !== false && (shapes[oj]._area || 0) >= 4) { tone[i] = Math.max(0, Math.min(tone[i], mats[mat[i]].base) - 1); break; }
      }
    }
  }

  // textures (tone offsets inside each material)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (owner[i] < 0 || fixed[i] >= 0) continue;
    const m = mats[mat[i]], s = shapes[owner[i]];
    const tex = s.texture || m.texture; if (!tex) continue;
    const t = typeof tex === 'string' ? { name: tex } : tex;
    const d = textureTone(t.name, x, y, { ...t, light, period: t.period || spec.period });
    if (d) tone[i] = Math.max(0, Math.min(m.n - 1, tone[i] + d));
  }

  // ---- 3. clean-up: lone tone pixels inside a material join their neighbours
  if (spec.cleanup !== false) {
    for (let pass = 0; pass < 2; pass++) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (owner[i] < 0 || fixed[i] >= 0) continue;
      const m = mats[mat[i]];
      if (m.shine && tone[i] === m.n - 1) continue; // specular glints are allowed to be single
      if (m.texture || shapes[owner[i]].texture) continue;
      const counts = new Map(); let sameMat = 0, sameTone = 0;
      for (const [dx, dy] of N4) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx; if (owner[j] < 0 || mat[j] !== mat[i]) continue;
        sameMat++; if (tone[j] === tone[i]) sameTone++;
        counts.set(tone[j], (counts.get(tone[j]) || 0) + 1);
      }
      if (sameMat >= 3 && sameTone === 0) tone[i] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    }
  }

  // dithered transitions (opt-in per material)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (owner[i] < 0) continue;
    const m = mats[mat[i]]; if (!m.dither || (x + y) % 2) continue;
    const ax = Math.round(x - L2[0]), ay = Math.round(y - L2[1]); // neighbour away from the light
    if (ax < 0 || ay < 0 || ax >= W || ay >= H) continue;
    const j = ay * W + ax;
    if (owner[j] >= 0 && mat[j] === mat[i] && tone[j] === tone[i] - 1) tone[i] -= 1;
  }

  // manual tone strokes: [{at:[x,y], rows:[...]}] with digits = ramp index, '+'/'-' = relative
  for (const t of spec.tones || []) {
    const [ax, ay] = t.at || [0, 0];
    (t.rows || []).forEach((row, j) => [...row].forEach((ch, k) => {
      const x = ax + k, y = ay + j; if (x < 0 || y < 0 || x >= W || y >= H) return;
      const i = y * W + x; if (owner[i] < 0) return;
      const m = mats[mat[i]];
      if (/[0-9]/.test(ch)) tone[i] = Math.min(m.n - 1, +ch);
      else if (ch === '+') tone[i] = Math.min(m.n - 1, tone[i] + 1);
      else if (ch === '-') tone[i] = Math.max(0, tone[i] - 1);
      else if (ch === 'h') tone[i] = m.n - 1;
      else if (ch === 'd') tone[i] = 0;
    }));
  }

  const color = new Array(N);
  for (let i = 0; i < N; i++) if (owner[i] >= 0) color[i] = mats[mat[i]].ramp[Math.max(0, tone[i])];
  passes.lit = snapshot((i) => color[i]);

  // ---- 4. outline ----------------------------------------------------------
  const outline = spec.outline ?? opts.outline ?? 'selective';
  const dark = spec.outlineColor || darkest(palette);
  const outColor = (m, lit) => {
    if (outline === 'dark') return dark;
    if (outline === 'color') return m.ramp[0];
    const d0 = lightness(m.ramp[0]) > 0.42 ? dark : m.ramp[0];
    if (lit && outline === 'selective' && lightness(m.ramp[1]) < 0.5 && m.n >= 4) return m.ramp[Math.min(1, m.n - 1)];
    return d0;
  };
  const opaque = (i) => owner[i] >= 0 || color[i];
  if (outline !== 'none') {
    const ring = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const inner = outline === 'inner';
      if (inner ? owner[i] < 0 : owner[i] >= 0) continue;
      let best = null, lit = false;
      for (const [dx, dy] of N4) {
        const nx = x + dx, ny = y + dy;
        const out = nx < 0 || ny < 0 || nx >= W || ny >= H;
        if (inner) { if (out || owner[ny * W + nx] < 0) { best = i; lit = dx * L2[0] + dy * L2[1] > 0.3; break; } continue; }
        if (out) continue;
        const j = ny * W + nx; if (owner[j] < 0 || shapes[owner[j]].nooutline) continue;
        if (best === null || (owner[j] > owner[best])) { best = j; lit = -(dx * L2[0] + dy * L2[1]) > 0.3; }
      }
      if (best !== null) ring.push([i, outColor(mats[mat[best]], lit)]);
    }
    for (const [i, c] of ring) color[i] = c;
  }

  // inner contour lines: shapes with contour:true get a dark edge where they overlap others
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, o = owner[i]; if (o < 0 || !shapes[o].contour) continue;
    for (const [dx, dy] of N4) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (owner[j] >= 0 && owner[j] < o && mat[j] !== mat[i]) { color[i] = mats[mat[i]].ramp[0]; break; }
    }
  }

  // ---- 5. final pixels: [x, y, "material:tone" | "#hex" | null] -------------
  for (const p of spec.pixels || []) {
    const [x, y, v] = p; if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const i = y * W + x;
    if (v === null || v === 'clear') { color[i] = undefined; owner[i] = -1; continue; }
    if (String(v).startsWith('#')) { color[i] = v; continue; }
    const [mn, t] = String(v).split(':'); const m = mats[mn];
    if (!m) { warnings.push(`pixel ${x},${y}: unknown material ${mn}`); continue; }
    color[i] = m.ramp[Math.min(m.n - 1, t === undefined ? m.base : t === 'h' ? m.n - 1 : +t)];
  }

  const image = snapshot((i) => color[i]);
  passes.final = image;
  // which part and material own each pixel: lets review sheets zoom on the face, hands, weapon
  const pixelPart = Array.from(owner, (o) => (o >= 0 ? shapes[o].part ?? null : null));
  const pixelMat = Array.from(owner, (o, i) => (o >= 0 ? mat[i] ?? null : null));
  return { image, passes, materials: mats, palette, warnings, size: [W, H], light, pixelPart, pixelMat };
}
