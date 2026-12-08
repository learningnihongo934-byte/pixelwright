// Palettes and material ramps. A ramp is the 4-5 colours one material is
// shaded with, dark to light. Good ramps shift hue (shadows cooler and more
// saturated, lights warmer) instead of just getting darker.
import fs from 'node:fs';
import { oklab, fromOklab, lch, rgb, hex, hueGap } from './color.mjs';

export const PALETTES = JSON.parse(fs.readFileSync(new URL('./palettes.json', import.meta.url), 'utf8'));

// Which palette suits which kind of game. The tool picks one per project.
const MOODS = [
  ['endesga-32', 'general fantasy adventure rpg bright colourful platformer action'],
  ['resurrect-64', 'rich detailed rpg fantasy jrpg tactics large cast'],
  ['apollo', 'natural earthy soft painterly cozy farming nature'],
  ['sweetie-16', 'retro arcade cute 16 color small simple'],
  ['dawnbringer-32', 'classic 16-bit snes console warm'],
  ['vinik24', 'muted moody story adventure melancholy'],
  ['journey', 'desert warm sunset exploration'],
  ['steam-lords', 'steampunk industrial brass grim'],
  ['oil-6', 'minimal 6 color tiny gameboy-like'],
  ['twilight-5', 'tiny twilight dusk night'],
  ['hollow', 'dark gloomy horror gothic'],
  ['nyx8', 'night dark spooky purple'],
  ['rust-gold-8', 'western rust gold old'],
  ['island-joy-16', 'tropical beach island sunny sea'],
  ['pear36', 'vibrant saturated bubbly modern indie'],
  ['lost-century', 'faded historical medieval parchment'],
  ['fantasy-24', 'fantasy medieval knights dragons'],
  ['aap-64', 'big flexible general many colours detailed'],
  ['zughy-32', 'roguelike dungeon crawler'],
  ['mulfok32', 'pastel soft cute'],
  ['shido-cyberneon', 'cyberpunk neon scifi'],
  ['kirokaze-gameboy', 'gameboy green monochrome'],
  ['2bit-demichrome', '2-bit monochrome minimal'],
  ['cc-29', 'cozy warm life sim'],
  ['taffy-16', 'candy sweet bright'],
  ['pineapple-32', 'cartoon bright friendly'],
];

export function pickPalette(description = '') {
  const words = new Set(String(description).toLowerCase().split(/[^a-z0-9-]+/).filter(Boolean));
  let best = MOODS[0][0], bs = -1;
  for (const [id, tags] of MOODS) {
    const s = tags.split(' ').reduce((n, t) => n + (words.has(t) ? 1 : 0), 0);
    if (s > bs) { bs = s; best = id; }
  }
  return best;
}

export function paletteColors(spec) {
  if (Array.isArray(spec)) return spec.map((h) => h.toLowerCase());
  if (spec === 'free' || !spec) return null;
  const p = PALETTES[spec];
  if (!p) throw new Error(`unknown palette ${spec}. Known: ${Object.keys(PALETTES).join(', ')}, or "free", or an array of hex colours.`);
  return p.colors.map((h) => h.toLowerCase());
}

const toLch = (h) => lch(oklab(...rgb(h)));
const fromLch = (L, C, H) => hex(...fromOklab(L, C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)));

// A hue-shifted ramp synthesised from one base colour (used when the project
// is on a free palette, and as the target a palette ramp is matched against).
export function synthRamp(base, steps = 4, basePos = null) {
  const [L, C, H] = toLch(base);
  const grey = C < 0.03;
  // positions relative to the base: shadows drop ~0.13 a step, lights rise ~0.1
  const bp = basePos ?? baseIndexOf(steps);
  const offs = Array.from({ length: steps }, (_, i) => (i < bp ? -0.135 * (bp - i) : 0.1 * (i - bp)));
  return offs.map((o, i) => {
    const t = o / 0.3; // -1 .. +0.6
    const Lt = Math.min(0.97, Math.max(0.12, L + o));
    // shadows lean toward blue/purple (~280), lights toward yellow (~95)
    const target = t < 0 ? 285 : 95;
    const pull = grey ? 0 : Math.min(1, Math.abs(t)) * (t < 0 ? 28 : 18);
    const d = ((target - H + 540) % 360) - 180;
    const Ht = H + Math.sign(d) * Math.min(Math.abs(d), pull);
    const Ct = grey ? C + (t < 0 ? 0.01 : 0) : C * (t < 0 ? 1 + 0.12 * -t : 1 - 0.25 * t) * (i === 0 ? 0.9 : 1);
    return fromLch(Lt, Math.max(0, Ct), Ht);
  });
}

// The best palette ramp for a material: one colour per synthesised target,
// each lighter than the last, scored on lightness and hue closeness.
export function rampFor(base, steps, palette) {
  if (!palette) return synthRamp(base, steps);
  // try the base at its usual step, then one lower/higher (palettes short on darks or lights)
  const def = baseIndexOf(steps);
  let best = null;
  for (const bp of [def, def - 1, def + 1]) {
    if (bp < 0 || bp >= steps) continue;
    const r = rampAt(base, steps, palette, bp);
    if (!r) continue;
    const exact = r.ramp[bp] === base.toLowerCase();
    const score = r.cost + (bp === def ? 0 : bp > def ? 2.5 : 1.5) - (exact ? 3 : 0);
    if (!best || score < best.score) best = { ...r, score, bp };
  }
  if (!best) {
    const cols = palette.map((h) => ({ h, l: toLch(h) }));
    const near = (h) => { const l = toLch(h); return cols.slice().sort((a, b) => Math.abs(a.l[0] - l[0]) * 3 + hueGap(a.l[2], l[2]) / 60 - (Math.abs(b.l[0] - l[0]) * 3 + hueGap(b.l[2], l[2]) / 60))[0].h; };
    return synthRamp(base, steps).map(near);
  }
  const out = best.ramp.slice(); out.base = best.bp; return out;
}

function rampAt(base, steps, palette, bp) {
  const target = synthRamp(base, steps, bp);
  const cols = palette.map((h) => ({ h, l: toLch(h) })).sort((a, b) => a.l[0] - b.l[0]);
  const tl = target.map(toLch);
  const baseL = toLch(base);
  const cost = (i, c) => {
    const [L, C, H] = tl[i];
    // hue matters less the greyer either colour is
    const w = Math.min(1, Math.min(C, c.l[1]) / 0.06);
    const dh = hueGap(H, c.l[2]) * w;
    if (dh > 75) return Infinity;
    const isBase = i === bp;
    return Math.abs(L - c.l[0]) * (isBase ? 6 : 3) + (dh / 40) ** 2 * (isBase ? 2 : 1) + Math.abs(C - c.l[1]) * 6 + (i < bp && c.l[1] > Math.max(C, baseL[1]) * 1.2 + 0.01 ? 1.5 : 0) + (isBase && c.h === base.toLowerCase() ? -4 : 0);
  };
  // DP over palette colours sorted by lightness: pick one per step, each lighter than the last
  const n = cols.length, S = tl.length;
  const dp = Array.from({ length: S }, () => new Float64Array(n).fill(Infinity)), from = Array.from({ length: S }, () => new Int32Array(n).fill(-1));
  for (let j = 0; j < n; j++) dp[0][j] = cost(0, cols[j]);
  for (let i = 1; i < S; i++) for (let j = 0; j < n; j++) {
    const cj = cost(i, cols[j]); if (cj === Infinity) continue;
    for (let k = 0; k < j; k++) {
      if (dp[i - 1][k] === Infinity || cols[j].l[0] - cols[k].l[0] < 0.035) continue;
      const v = dp[i - 1][k] + cj;
      if (v < dp[i][j]) { dp[i][j] = v; from[i][j] = k; }
    }
  }
  let bj = -1, bv = Infinity;
  for (let j = 0; j < n; j++) if (dp[S - 1][j] < bv) { bv = dp[S - 1][j]; bj = j; }
  if (bj < 0) return null;
  const out = [];
  for (let i = S - 1, j = bj; i >= 0; j = from[i][j], i--) out.unshift(cols[j].h);
  return { ramp: out, cost: bv };
}

export const lightness = (h) => toLch(h)[0];
export function darkest(palette) {
  const p = palette || ['#181425'];
  return p.slice().sort((a, b) => lightness(a) - lightness(b))[0];
}

export const baseIndexOf = (n) => (n <= 3 ? 1 : n <= 5 ? 2 : 3);
