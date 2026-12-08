// Colour maths in OKLab, a perceptual space: L is lightness 0..1, distance is
// roughly "how different it looks".
export const hex = (r, g, b) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
export const rgb = (h) => {
  const s = h.replace('#', '');
  const f = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16));
};

const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const LIN = Float64Array.from({ length: 256 }, (_, i) => lin(i));
const gam = (c) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));

export function oklab(r, g, b) {
  const R = LIN[r], G = LIN[g], B = LIN[b];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
export function fromOklab(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}
export const lch = ([L, a, b]) => [L, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360];
export const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
export const hueGap = (h1, h2) => { const d = Math.abs(h1 - h2) % 360; return d > 180 ? 360 - d : d; };

// A palette prepared for fast lookups.
export function preparePalette(hexes) {
  const cols = hexes.map((h) => { const c = rgb(h); return { hex: h.toLowerCase(), rgb: c, lab: oklab(...c) }; });
  const cache = new Map();
  return {
    colors: cols,
    nearest(r, g, b) {
      const key = (r << 16) | (g << 8) | b;
      let hit = cache.get(key);
      if (hit === undefined) {
        const lab = oklab(r, g, b);
        let best = 0, bd = Infinity;
        cols.forEach((c, i) => { const d = dist(lab, c.lab); if (d < bd) { bd = d; best = i; } });
        hit = { i: best, d: bd };
        cache.set(key, hit);
      }
      return hit;
    },
  };
}

// Groups a palette into ramps: chains of colours from dark to light that a
// painter would use to shade one material. Greedy: start from the darkest
// unused colour, keep stepping to the nearest lighter colour that stays within
// a hue/chroma budget.
export function buildRamps(hexes) {
  const cols = hexes.map((h) => { const lab = oklab(...rgb(h)); return { hex: h.toLowerCase(), lab, lch: lch(lab) }; });
  const left = new Set(cols.map((_, i) => i));
  const ramps = [];
  while (left.size) {
    let start = [...left].sort((a, b) => cols[a].lch[0] - cols[b].lch[0])[0];
    const ramp = [start]; left.delete(start);
    for (;;) {
      const cur = cols[ramp[ramp.length - 1]];
      let best = -1, bs = Infinity;
      for (const i of left) {
        const c = cols[i];
        const dL = c.lch[0] - cur.lch[0];
        if (dL <= 0.02 || dL > 0.3) continue;
        const grey = cur.lch[1] < 0.03 || c.lch[1] < 0.03;
        const dh = grey ? (Math.abs(cur.lch[1] - c.lch[1]) < 0.05 ? 0 : 90) : hueGap(cur.lch[2], c.lch[2]);
        if (dh > 50) continue;
        const score = dL * 2 + dh / 90 + Math.abs(c.lch[1] - cur.lch[1]);
        if (score < bs) { bs = score; best = i; }
      }
      if (best < 0) break;
      ramp.push(best); left.delete(best);
    }
    ramps.push(ramp.map((i) => cols[i].hex));
  }
  return ramps.sort((a, b) => b.length - a.length);
}

// How much a ramp's hue drifts from shadow to light. Good ramps shift
// (shadows cooler/more saturated, lights warmer); "straight" ramps read flat.
export function rampHueShift(ramp) {
  const l = ramp.map((h) => lch(oklab(...rgb(h))));
  const chromatic = l.filter((c) => c[1] > 0.04);
  if (chromatic.length < 2) return null;
  return hueGap(chromatic[0][2], chromatic[chromatic.length - 1][2]);
}
