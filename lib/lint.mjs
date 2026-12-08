// Pixel-art linter and fixer. Measures the things that make sprites look
// amateur (off-palette colours, soft edges, stray pixels, muddy values, pillow
// shading, no light direction, missing or black outlines, flat fills, blobby
// silhouettes) and repairs what can be repaired safely.
import { oklab, preparePalette, buildRamps, rgb } from './color.mjs';

const OPAQUE = 128;
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const N8 = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]];

function view(img) {
  const { width: w, height: h, data } = img;
  const idx = (x, y) => y * w + x;
  const inb = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
  const a = (x, y) => (inb(x, y) ? data[idx(x, y) * 4 + 3] : 0);
  const op = (x, y) => a(x, y) >= OPAQUE;
  const key = (x, y) => { const o = idx(x, y) * 4; return (data[o] << 16) | (data[o + 1] << 8) | data[o + 2]; };
  return { w, h, data, idx, inb, a, op, key };
}

const rgbOf = (v, x, y) => { const o = v.idx(x, y) * 4; return [v.data[o], v.data[o + 1], v.data[o + 2]]; };
const L = (k) => oklab((k >> 16) & 255, (k >> 8) & 255, k & 255)[0];

function components(v) {
  const lab = new Int32Array(v.w * v.h).fill(-1), comps = [];
  for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) {
    if (!v.op(x, y) || lab[v.idx(x, y)] >= 0) continue;
    const id = comps.length, px = [], st = [[x, y]];
    lab[v.idx(x, y)] = id;
    while (st.length) {
      const [cx, cy] = st.pop(); px.push([cx, cy]);
      for (const [dx, dy] of N8) {
        const nx = cx + dx, ny = cy + dy;
        if (v.op(nx, ny) && lab[v.idx(nx, ny)] < 0) { lab[v.idx(nx, ny)] = id; st.push([nx, ny]); }
      }
    }
    comps.push(px);
  }
  return { lab, comps };
}

// Chamfer distance from each opaque pixel to the nearest transparent one.
function edgeDistance(v, inside = (x, y) => v.op(x, y)) {
  const d = new Float32Array(v.w * v.h);
  for (let i = 0; i < d.length; i++) d[i] = inside(i % v.w, (i / v.w) | 0) ? 1e9 : 0;
  const at = (x, y) => (v.inb(x, y) ? d[v.idx(x, y)] : 0);
  for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) {
    const i = v.idx(x, y); if (!d[i]) continue;
    d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.41, at(x + 1, y - 1) + 1.41);
  }
  for (let y = v.h - 1; y >= 0; y--) for (let x = v.w - 1; x >= 0; x--) {
    const i = v.idx(x, y); if (!d[i]) continue;
    d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.41, at(x - 1, y + 1) + 1.41);
  }
  return d;
}

function corr(xs, ys) {
  const n = xs.length; if (n < 8) return 0;
  let mx = 0, my = 0; for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
  mx /= n; my /= n;
  let sxy = 0, sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { const a = xs[i] - mx, b = ys[i] - my; sxy += a * b; sx += a * a; sy += b * b; }
  return sx && sy ? sxy / Math.sqrt(sx * sy) : 0;
}

const isEdge = (v, x, y) => v.op(x, y) && N4.some(([dx, dy]) => !v.op(x + dx, y + dy));

export function lintPixel(img, bible) {
  const v = view(img), rules = bible.pixel, pal = preparePalette(bible.palette.colors);
  const issues = [];
  const add = (id, severity, penalty, msg, pixels) => issues.push({ id, severity, penalty: Math.round(penalty), msg, pixels: pixels?.slice(0, 400) });

  let opaque = 0;
  const soft = [], off = [];
  for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) {
    const al = v.a(x, y);
    if (al > 0 && al < 255) soft.push([x, y]);
    if (al < OPAQUE) continue;
    opaque++;
    const o = v.idx(x, y) * 4;
    if (pal.nearest(v.data[o], v.data[o + 1], v.data[o + 2]).d > 0.02) off.push([x, y]);
  }
  if (!opaque) return { score: 0, pass: false, issues: [{ id: 'empty', severity: 'error', penalty: 100, msg: 'Image has no opaque pixels.' }], stats: {} };

  if (soft.length) add('soft-edges', 'error', Math.min(30, 5 + (soft.length / opaque) * 200), `${soft.length} semi-transparent pixels. Pixel art needs hard edges (usually from scaling or anti-aliasing).`, soft);
  if (off.length) add('off-palette', 'error', Math.min(35, 8 + (off.length / opaque) * 120), `${off.length} pixels (${pct(off.length, opaque)}) are not in the ${bible.palette.name} palette.`, off);

  const { comps } = components(v);
  const islands = comps.filter((c) => c.length <= 2);
  if (islands.length) add('islands', 'error', Math.min(20, islands.length * 3), `${islands.length} stray floating pixel${islands.length > 1 ? 's' : ''} detached from any shape.`, islands.flat());
  const sprites = comps.filter((c) => c.length > 2);

  // Colours per sprite.
  let worstColors = 0;
  for (const c of sprites) worstColors = Math.max(worstColors, new Set(c.map(([x, y]) => v.key(x, y))).size);
  if (worstColors > rules.maxColors) add('too-many-colors', worstColors > rules.maxColors * 1.5 ? 'error' : 'warn', Math.min(25, (worstColors - rules.maxColors) * 2), `A sprite uses ${worstColors} colours; this bible allows ${rules.maxColors}. Fewer, deliberate shades read cleaner.`);

  // Orphans: interior pixels with no same-coloured 8-neighbour.
  const orphans = [];
  for (const c of sprites) for (const [x, y] of c) {
    if (isEdge(v, x, y)) continue;
    const k = v.key(x, y);
    if (!N8.some(([dx, dy]) => v.op(x + dx, y + dy) && v.key(x + dx, y + dy) === k)) orphans.push([x, y]);
  }
  const orphanRate = orphans.length / opaque;
  if (orphanRate > 0.03) add('noise', orphanRate > 0.08 ? 'error' : 'warn', Math.min(25, orphanRate * 250), `${orphans.length} lone pixels (${pct(orphans.length, opaque)}) make the sprite noisy. Keep single pixels for deliberate highlights only.`, orphans);

  // Values.
  const Ls = [];
  for (const c of sprites) for (const [x, y] of c) Ls.push(L(v.key(x, y)));
  Ls.sort((a, b) => a - b);
  const q = (p) => Ls[Math.min(Ls.length - 1, Math.floor(p * Ls.length))];
  const spread = q(0.95) - q(0.05);
  if (spread < rules.minValueSpread) add('muddy-values', spread < rules.minValueSpread * 0.6 ? 'error' : 'warn', Math.min(30, (rules.minValueSpread - spread) * 120), `Value range is ${spread.toFixed(2)} (needs ${rules.minValueSpread}). Lights and darks are too close, so shapes read muddy.`);

  // Light direction vs pillow shading, per sprite with real interior.
  const dist = edgeDistance(v);
  const [lx, ly] = norm2(rules.light);
  let pillow = 0, flatLit = 0, wrongLit = 0, judged = 0;
  const flatPx = [];
  for (const m of materials(v, buildRamps(bible.palette.colors), 0.3)) {
    const c = m.px;
    const inner = c.filter(([x, y]) => !isEdge(v, x, y));
    if (inner.length < 24 || inner.length < c.length * 0.4) continue; // outline rings and slivers
    judged++;
    let cx = 0, cy = 0; for (const [x, y] of c) { cx += x; cy += y; } cx /= c.length; cy /= c.length;
    let rad = 1; for (const [x, y] of c) rad = Math.max(rad, Math.hypot(x - cx, y - cy));
    const e = [], d = [], l = [];
    for (const [x, y] of inner) {
      e.push(dist[v.idx(x, y)]); d.push(((x - cx) * lx + (y - cy) * ly) / rad); l.push(L(v.key(x, y)));
    }
    const ce = corr(e, l), cd = corr(d, l);
    if (ce > 0.45 && cd < 0.2) pillow++;
    else if (Math.abs(cd) < 0.12) flatLit++;
    else if (cd < -0.25) wrongLit++;
    // Large single-colour fills.
    const counts = new Map(); for (const [x, y] of inner) counts.set(v.key(x, y), (counts.get(v.key(x, y)) || 0) + 1);
    for (const [k, n] of counts) if (n > 64 && n / inner.length > 0.72) flatPx.push(...inner.filter(([x, y]) => v.key(x, y) === k));
  }
  if (pillow) add('pillow-shading', 'error', 22, `${pillow} material${pillow > 1 ? 's are' : ' is'} pillow-shaded (light from the edges in). Shade from one light direction; \`gesso fix --relight\` rebuilds it.`);
  if (flatLit) add('no-light', 'error', 18, `${flatLit} material${flatLit > 1 ? 's have' : ' has'} no readable light direction. The bible lights from ${dirName(rules.light)}.`);
  if (wrongLit) add('wrong-light', 'warn', 10, `${wrongLit} material${wrongLit > 1 ? 's are' : ' is'} lit from the opposite side to the bible (${dirName(rules.light)}).`);
  if (flatPx.length) add('flat-fill', 'warn', 10, `Big single-colour areas (${flatPx.length} px). Break them with at least two shades.`, flatPx);

  // Patchy colour: neighbours that change hue/chroma without changing value.
  // One material shaded with unrelated colours looks like camouflage.
  let pairs = 0, patchy = 0;
  const patchPx = [];
  for (const c of sprites) for (const [x, y] of c) {
    if (isEdge(v, x, y)) continue;
    const p = oklab(...rgbOf(v, x, y));
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const nx = x + dx, ny = y + dy;
      if (!v.op(nx, ny) || isEdge(v, nx, ny)) continue;
      pairs++;
      const q = oklab(...rgbOf(v, nx, ny));
      if (Math.abs(p[0] - q[0]) < 0.08 && Math.hypot(p[1] - q[1], p[2] - q[2]) > 0.06) { patchy++; patchPx.push([x, y]); }
    }
  }
  const patchRate = patchy / Math.max(1, pairs);
  if (patchRate > 0.04) add('patchy-colour', patchRate > 0.07 ? 'error' : 'warn', Math.min(25, patchRate * 250), `${pct(patchy, pairs)} of neighbouring pixels change colour without changing value. Keep each material on one ramp.`, patchPx);

  // Outlines.
  const edges = [];
  for (const c of sprites) for (const [x, y] of c) if (isEdge(v, x, y)) edges.push([x, y]);
  let darker = 0, black = 0;
  for (const [x, y] of edges) {
    const le = L(v.key(x, y));
    if (le < 0.16) black++;
    const ins = N8.map(([dx, dy]) => [x + dx, y + dy]).filter(([a, b]) => v.op(a, b) && !isEdge(v, a, b));
    if (!ins.length || ins.some(([a, b]) => L(v.key(a, b)) - le > 0.07)) darker++;
  }
  const edgeN = Math.max(1, edges.length);
  if (rules.outline !== 'none' && darker / edgeN < 0.6 && edges.length > 12) add('no-outline', 'error', 18, `Only ${pct(darker, edgeN)} of the edge is darker than the fill. This bible wants a ${rules.outline} outline so shapes read on any background.`, edges);
  if (rules.outline === 'selective' && black / edgeN > 0.8) add('black-outline', 'warn', 8, 'Outline is near-black all round. Selective outlines use the darkest shade of each fill and lighten on the lit side.', edges);
  if (rules.outline === 'none' && darker / edgeN > 0.8 && black / edgeN > 0.5) add('unwanted-outline', 'warn', 6, 'This bible has no outlines but the sprite has a dark rim.');

  // Silhouette.
  for (const c of sprites) {
    if (c.length < 64) continue;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (const [x, y] of c) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const fill = c.length / ((x1 - x0 + 1) * (y1 - y0 + 1));
    if (fill > 0.93) { add('boxy-silhouette', 'warn', 8, `A ${x1 - x0 + 1}x${y1 - y0 + 1} sprite fills ${pct(c.length, (x1 - x0 + 1) * (y1 - y0 + 1))} of its box. A rectangle silhouette reads as a block; give it a shape.`); break; }
  }

  // Edge vs background contrast.
  const bgHex = rules.background || bible.roles?.paper;
  if (bgHex && edges.length) {
    const bgL = oklab(...rgb(bgHex))[0];
    const edgeL = edges.reduce((s, [x, y]) => s + L(v.key(x, y)), 0) / edges.length;
    if (Math.abs(edgeL - bgL) < 0.15) add('melts-into-bg', 'warn', 10, `The sprite's edge (L ${edgeL.toFixed(2)}) is too close to the game background ${bgHex} (L ${bgL.toFixed(2)}); it will vanish.`);
  }

  const penalty = issues.reduce((s, i) => s + i.penalty, 0);
  const score = Math.max(0, 100 - penalty);
  const pass = score >= (bible.gate?.pass ?? 80) && !issues.some((i) => i.severity === 'error');
  return { score, pass, issues, stats: { width: v.w, height: v.h, opaque, sprites: sprites.length, colors: worstColors, valueSpread: +spread.toFixed(3), judged } };
}

const pct = (a, b) => `${Math.round((100 * a) / Math.max(1, b))}%`;
const norm2 = ([x, y]) => { const m = Math.hypot(x, y) || 1; return [x / m, y / m]; };
const dirName = ([x, y]) => `${y < 0 ? 'top' : y > 0 ? 'bottom' : ''}${x && y ? '-' : ''}${x < 0 ? 'left' : x > 0 ? 'right' : ''}`;

// ---------- fixes ----------

export function fixPixel(img, bible, opts = {}) {
  const out = { width: img.width, height: img.height, data: new Uint8Array(img.data) };
  const v = view(out), rules = bible.pixel, pal = preparePalette(bible.palette.colors);
  const did = [];
  const set = (x, y, hex) => { const c = rgb(hex), o = v.idx(x, y) * 4; out.data[o] = c[0]; out.data[o + 1] = c[1]; out.data[o + 2] = c[2]; out.data[o + 3] = 255; };
  const clear = (x, y) => out.data.fill(0, v.idx(x, y) * 4, v.idx(x, y) * 4 + 4);

  const lint0 = lintPixel(img, bible); // judged on the input: snapping can hide pillow shading
  // 1. hard alpha
  let n = 0;
  for (let i = 3; i < out.data.length; i += 4) if (out.data[i] && out.data[i] < 255) { if (out.data[i] >= OPAQUE) out.data[i] = 255; else out.data.fill(0, i - 3, i + 1); n++; }
  if (n) did.push(`hardened ${n} soft-edge pixels`);

  // 2. stray islands
  n = 0;
  for (const c of components(v).comps) if (c.length <= 2) { c.forEach(([x, y]) => clear(x, y)); n += c.length; }
  if (n) did.push(`removed ${n} stray pixels`);

  // 2b. materials, from the ORIGINAL colours (before snapping can scatter one
  // material across unrelated palette entries)
  const ramps = buildRamps(bible.palette.colors);
  const where = new Map(); ramps.forEach((r, ri) => r.forEach((hx, si) => where.set(parseInt(hx.slice(1), 16), [ri, si])));
  const mats = materials(v, ramps);

  // 3. snap to palette
  n = 0;
  for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) {
    if (!v.op(x, y)) continue;
    const o = v.idx(x, y) * 4, hit = pal.nearest(out.data[o], out.data[o + 1], out.data[o + 2]);
    const c = pal.colors[hit.i].rgb;
    if (c[0] !== out.data[o] || c[1] !== out.data[o + 1] || c[2] !== out.data[o + 2]) { out.data.set(c, o); n++; }
  }
  if (n) did.push(`snapped ${n} pixels to ${bible.palette.name}`);

  // 4. colour budget: merge rarest colours into their nearest used neighbour
  const counts = new Map();
  for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) if (v.op(x, y)) counts.set(v.key(x, y), (counts.get(v.key(x, y)) || 0) + 1);
  const budget = opts.maxColors ?? rules.maxColors;
  if (counts.size > budget && !opts.relight) {
    const keep = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, budget).map(([k]) => k);
    const keepPal = preparePalette(keep.map((k) => '#' + k.toString(16).padStart(6, '0')));
    let m = 0;
    for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) {
      if (!v.op(x, y) || keep.includes(v.key(x, y))) continue;
      const o = v.idx(x, y) * 4; out.data.set(keepPal.colors[keepPal.nearest(out.data[o], out.data[o + 1], out.data[o + 2]).i].rgb, o); m++;
    }
    did.push(`merged ${counts.size - budget} rare colours (${m} px) to fit ${budget}`);
  }

  // 5. relight (always when asked; also when the lint finds pillow/no light)
  const lint = lintPixel(out, bible);
  const needLight = opts.relight || [...lint0.issues, ...lint.issues].some((i) => ['pillow-shading', 'no-light', 'wrong-light', 'flat-fill', 'muddy-values'].includes(i.id));
  let relit = 0;
  if (needLight && opts.relight !== false) {
    relit = relight(v, ramps, where, rules, opts.bands ?? bible.three?.bands ?? 3, set, mats);
    if (relit) did.push(`relit ${relit} pixels from ${dirName(rules.light)} using the palette's ramps`);
  }

  // 6. outline
  if (rules.outline !== 'none' && (opts.outline || relit || lint.issues.some((i) => i.id === 'no-outline' || i.id === 'black-outline'))) {
    const changed = outline(v, ramps, where, rules, set);
    if (changed) did.push(`${rules.outline} outline on ${changed} edge pixels`);
  }

  // 7. remove interior noise (after relight so it cleans its edges too)
  n = 0;
  for (let pass = 0; pass < 2; pass++) for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) {
    if (!v.op(x, y) || isEdge(v, x, y)) continue;
    const k = v.key(x, y), tally = new Map();
    let same = 0;
    for (const [dx, dy] of N8) { if (!v.op(x + dx, y + dy)) continue; const nk = v.key(x + dx, y + dy); if (nk === k) same++; tally.set(nk, (tally.get(nk) || 0) + 1); }
    if (same) continue;
    const [best, cnt] = [...tally.entries()].sort((a, b) => b[1] - a[1])[0] || [];
    const sameRamp = where.get(k) && where.get(best) && where.get(k)[0] === where.get(best)[0];
    if (cnt >= 5 && sameRamp) { set(x, y, '#' + best.toString(16).padStart(6, '0')); n++; }
  }
  if (n) did.push(`cleaned ${n} noisy pixels`);

  return { img: out, did };
}

// Groups pixels into materials: 4-connected runs of similar colour (same hue
// family, close in OKLab), then gives each material the ramp that matches it.
function materials(v, ramps, tol = 0.14) {
  const lab = new Array(v.w * v.h);
  for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) if (v.op(x, y)) { const o = v.idx(x, y) * 4; lab[v.idx(x, y)] = oklab(v.data[o], v.data[o + 1], v.data[o + 2]); }
  const close = (p, q) => {
    if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > tol) return false;
    const cp = Math.hypot(p[1], p[2]), cq = Math.hypot(q[1], q[2]);
    if (cp < 0.04 && cq < 0.04) return true;
    if (cp < 0.04 || cq < 0.04) return Math.abs(cp - cq) < 0.05;
    const hp = Math.atan2(p[2], p[1]), hq = Math.atan2(q[2], q[1]);
    let dh = Math.abs(hp - hq) * 57.3; if (dh > 180) dh = 360 - dh;
    return dh < (tol > 0.2 ? 65 : 40);
  };
  const rampLab = ramps.map((r) => r.map((h) => oklab(...rgb(h))));
  const mat = new Int32Array(v.w * v.h).fill(-1), out = [];
  for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) {
    if (!v.op(x, y) || mat[v.idx(x, y)] >= 0) continue;
    const id = out.length, px = [], st = [[x, y]];
    mat[v.idx(x, y)] = id;
    while (st.length) {
      const [cx, cy] = st.pop(); px.push([cx, cy]);
      for (const [dx, dy] of N4) {
        const nx = cx + dx, ny = cy + dy;
        if (v.op(nx, ny) && mat[v.idx(nx, ny)] < 0 && close(lab[v.idx(cx, cy)], lab[v.idx(nx, ny)])) { mat[v.idx(nx, ny)] = id; st.push([nx, ny]); }
      }
    }
    const m = [0, 0, 0]; for (const [a, b] of px) { const l = lab[v.idx(a, b)]; m[0] += l[0]; m[1] += l[1]; m[2] += l[2]; }
    m[0] /= px.length; m[1] /= px.length; m[2] /= px.length;
    const mc = Math.hypot(m[1], m[2]), mh = Math.atan2(m[2], m[1]);
    let best = -1, bc = Infinity, base = 0;
    rampLab.forEach((r, ri) => {
      if (r.length < 2) return;
      let sd = Infinity, si = 0;
      r.forEach((l, k) => { const d = Math.hypot(l[0] - m[0], l[1] - m[1], l[2] - m[2]); if (d < sd) { sd = d; si = k; } });
      // Judge hue on the ramp as a whole so a ramp that passes near a colour but is a different material loses.
      const rc = r.reduce((a, l) => a + Math.hypot(l[1], l[2]), 0) / r.length;
      const rh = Math.atan2(r.reduce((a, l) => a + l[2], 0), r.reduce((a, l) => a + l[1], 0));
      let dh = Math.abs(mh - rh) * 57.3; if (dh > 180) dh = 360 - dh;
      const huePen = mc > 0.04 && rc > 0.03 ? (dh / 180) * 0.25 : Math.abs(mc - rc) * 1.5;
      const cost = sd + huePen + (r.length < 3 ? 0.05 : 0);
      if (cost < bc) { bc = cost; best = ri; base = si; }
    });
    out.push({ px, ramp: best, base });
  }
  return out;
}

function relight(v, ramps, where, rules, bands, set, regions) {
  // Height: dome over the whole silhouette blended with the region's own dome,
  // so big forms read round and parts still get their own volume.
  const dAll = edgeDistance(v);
  const ownD = new Float32Array(v.w * v.h);
  for (const r of regions) {
    const inside = new Set(r.px.map(([x, y]) => v.idx(x, y)));
    const local = edgeDistance(v, (x, y) => inside.has(v.idx(x, y)));
    for (const [x, y] of r.px) ownD[v.idx(x, y)] = local[v.idx(x, y)];
  }
  const maxAll = Math.max(1, ...dAll);
  const dome = (d, R) => { const t = Math.min(1, d / Math.max(1, R)); return Math.sqrt(1 - (1 - t) * (1 - t)); };
  const H = (x, y) => {
    if (!v.inb(x, y) || !v.op(x, y)) return 0;
    const i = v.idx(x, y);
    return 0.85 * dome(dAll[i], maxAll) + 0.15 * dome(ownD[i], 5);
  };
  const [lx0, ly0] = rules.light; const lm = Math.hypot(lx0, ly0, 1.3);
  const Lv = [lx0 / lm, ly0 / lm, 1.3 / lm];
  let changed = 0;
  for (const r of regions) {
    if (r.ramp < 0 || r.px.length < 6) continue; // tiny regions are details: eyes, buttons, sparkles
    const ramp = ramps[r.ramp];
    if (ramp.length < 2) continue;
    if (r.px.filter(([x, y]) => isEdge(v, x, y)).length > r.px.length * 0.6) continue; // outline rings keep their shade
    const base = r.base;
    const minFill = rules.outline !== 'none' && ramp.length >= 4 ? 1 : 0; // darkest step stays the outline's
    const top = ramp.length - 1;
    const mid = Math.min(Math.max(base, minFill + 1), top); // the original tone stays the main tone
    const s0 = Lv[2]; // a surface facing the viewer keeps the original tone
    const sc = maxAll / 3;
    const ds = r.px.map(([x, y]) => {
      const nx = (H(x - 1, y) - H(x + 1, y)) * sc, ny = (H(x, y - 1) - H(x, y + 1)) * sc, nz = 1;
      return (nx * Lv[0] + ny * Lv[1] + nz * Lv[2]) / Math.hypot(nx, ny, nz) - s0;
    });
    // Bands by rank within the material, so every form gets a small highlight,
    // a shadow side and a core, always ordered by the light.
    const sorted = ds.slice().sort((p, q) => p - q), q = (f) => sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))];
    const hiT = Math.max(0.11, q(0.88)), shT = -0.1, coreT = Math.min(-0.38, Math.max(-0.2, q(0.08)));
    // A highlight that jumps to another hue family (grey to peach) reads as a stain: skip it.
    const la = oklab(...rgb(ramp[mid])), lb = ramp[mid + 1] ? oklab(...rgb(ramp[mid + 1])) : null;
    const canHi = lb && Math.hypot(la[1] - lb[1], la[2] - lb[2]) < 0.07;
    r.px.forEach(([x, y], k) => {
      const d = ds[k];
      let step = mid + (canHi && d >= hiT ? 1 : 0) - (d <= shT ? 1 : 0) - (bands > 2 && d <= coreT ? 1 : 0);
      step = Math.min(top, Math.max(minFill, step));
      if (ramp[step] && where.get(v.key(x, y))?.[1] !== step) { set(x, y, ramp[step]); changed++; }
    });
  }
  return changed;
}

function outline(v, ramps, where, rules, set) {
  let changed = 0;
  const [lx, ly] = rules.light;
  const edges = [];
  for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) if (isEdge(v, x, y)) edges.push([x, y]);
  for (const [x, y] of edges) {
    let fills = [];
    for (let rad = 1; rad <= 3 && !fills.length; rad++) for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
      const a = x + dx, b = y + dy;
      if (v.op(a, b) && !isEdge(v, a, b) && where.get(v.key(a, b))) fills.push(where.get(v.key(a, b)));
    }
    // An outline must not take its colour from another outline or a tiny detail.
    fills = fills.filter((f) => ramps[f[0]].length > 1);
    const tally = new Map(); for (const f of fills) tally.set(f[0], (tally.get(f[0]) || 0) + 1);
    const fr = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const w = fr === undefined ? where.get(v.key(x, y)) : [fr, Math.min(...fills.filter((f) => f[0] === fr).map((f) => f[1]))];
    let hx;
    if (rules.outline === 'dark' || !w) hx = ramps.flat().reduce((a, b) => (oklab(...rgb(a))[0] < oklab(...rgb(b))[0] ? a : b));
    else {
      const ramp = ramps[w[0]];
      const lit = N4.some(([dx, dy]) => !v.op(x + dx, y + dy) && dx * lx + dy * ly > 0);
      hx = ramp[Math.min(lit ? 1 : 0, Math.max(0, w[1] - 1))];
    }
    if (v.key(x, y) !== parseInt(hx.slice(1), 16)) { set(x, y, hx); changed++; }
  }
  return changed;
}
