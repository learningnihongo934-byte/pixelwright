// Animation from part poses. A sprite spec names its parts (head, body, armL,
// armR, legL, legR, weapon, wingL, wingR, tail, fx...), and each action moves
// those parts frame by frame. Every frame is rendered and shaded from scratch,
// so the light stays consistent while parts move, rotate and squash.
import { render } from './engine.mjs';
import { blank } from './png.mjs';
import { lightness } from './ramps.mjs';
import { hex } from './color.mjs';

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export function rigOf(spec) {
  const parts = new Set((spec.shapes || []).map((s) => s.part).filter(Boolean));
  if (spec.rig) return spec.rig;
  if (parts.has('wingL') || parts.has('wingR')) return 'flyer';
  if (parts.has('legFL') || parts.has('legBL')) return 'quad';
  if (parts.has('legL') || parts.has('legR')) return 'biped';
  return 'blob';
}

const at = (arr, f) => arr[f % arr.length];
const pick = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([p, a]) => [p, Array.isArray(a) && typeof a[0] === 'number' && p !== 'pivot' ? at(a, f) : a]))]));

// Each action: frames, fps, and (rig, view, W, H, f) => { pose, hide, flash, dissolve }
export const ACTIONS = {
  idle: { frames: 4, fps: 5 },
  walk: { frames: 4, fps: 8 },
  attack: { frames: 4, fps: 10 },
  hurt: { frames: 2, fps: 8 },
  death: { frames: 5, fps: 8 },
};

function poseFor(action, rig, view, W, H, f, spec) {
  const ground = { pivot: [W / 2, H] };
  const side = view === 'side' || view === 'left' || view === 'right';
  const fwd = spec.facing === 'left' ? -1 : 1;
  const wArm = spec.weaponArm || 'armR';
  let p = {}, hide = [], flash = false, dissolve = 0;
  const fx = (spec.shapes || []).some((s) => s.part === 'fx');
  if (fx && !(action === 'attack' && (f === 1 || f === 2))) hide.push('fx');
  if (action === 'idle') {
    if (rig === 'biped') p = { body: { dy: [0, 0, 1, 1] }, [wArm]: { dy: [0, 0, 0, 1] } };
    else if (rig === 'flyer') p = { root: { dy: [0, -1, -1, 0] }, wingL: { rot: [-20, 0, 20, 0] }, wingR: { rot: [20, 0, -20, 0] } };
    else if (rig === 'quad') p = { body: { dy: [0, 0, 1, 1] }, head: { dy: [0, 0, 1, 1] }, tail: { rot: [0, 8, 12, 8] } };
    else p = { root: { ...ground, sx: [1, 1.05, 1.1, 1.05], sy: [1, 0.95, 0.9, 0.95] } };
  } else if (action === 'walk') {
    if (rig === 'biped') p = side
      ? { root: { dy: [0, -1, 0, -1] }, legL: { dx: [fwd, 0, -fwd, 0], dy: [0, 0, 0, -1] }, legR: { dx: [-fwd, 0, fwd, 0], dy: [0, -1, 0, 0] }, armL: { rot: [-18 * fwd, 0, 18 * fwd, 0] }, armR: { rot: [18 * fwd, 0, -18 * fwd, 0] } }
      : { root: { dy: [0, -1, 0, -1] }, legL: { dy: [-1, 0, 0, 0] }, legR: { dy: [0, 0, -1, 0] }, armL: { dy: [0, 0, -1, 0] }, armR: { dy: [-1, 0, 0, 0] } };
    else if (rig === 'flyer') p = { root: { dy: [0, -1, -2, -1], dx: [0, fwd, 0, -fwd] }, wingL: { rot: [-30, 0, 30, 0] }, wingR: { rot: [30, 0, -30, 0] } };
    else if (rig === 'quad') p = { root: { dy: [0, -1, 0, -1] }, legFL: { dx: [fwd, 0, -fwd, 0] }, legBR: { dx: [fwd, 0, -fwd, 0] }, legFR: { dx: [-fwd, 0, fwd, 0] }, legBL: { dx: [-fwd, 0, fwd, 0] }, tail: { rot: [-8, 0, 8, 0] } };
    else p = { root: { ...ground, sx: [1.12, 0.9, 1, 1.04], sy: [0.86, 1.12, 1, 0.96], dy: [0, -2, -3, -1] } };
  } else if (action === 'attack') {
    if (rig === 'biped') p = { [wArm]: { rot: [-70 * fwd, 75 * fwd, 75 * fwd, 20 * fwd] }, root: { dx: [-fwd, fwd, fwd, 0] }, body: { dx: [0, fwd, fwd, 0] } };
    else p = { root: { ...ground, dx: [-fwd, 3 * fwd, 3 * fwd, fwd], sx: [0.9, 1.15, 1.05, 1], sy: [1.08, 0.9, 0.95, 1] } };
  } else if (action === 'hurt') {
    p = { root: { dx: [-fwd, -fwd] } }; flash = f === 0;
  } else if (action === 'death') {
    p = { root: { ...ground, dx: [-fwd, -fwd, -fwd, -fwd, -fwd], sy: [1, 0.85, 0.7, 0.55, 0.45], sx: [1, 1.05, 1.1, 1.15, 1.2] } };
    flash = f === 0; dissolve = [0, 0, 0.25, 0.5, 0.75][f];
  }
  const custom = spec.actions?.[action]?.pose;
  return { pose: { ...pick(p, f), ...(custom ? pick(custom, f) : {}) }, hide, flash, dissolve };
}

function post(img, { flash, dissolve }, palette) {
  const out = { width: img.width, height: img.height, data: img.data.slice() };
  const light = palette ? palette.slice().sort((a, b) => lightness(b) - lightness(a))[0] : '#ffffff';
  const lr = [1, 3, 5].map((i) => parseInt(light.slice(i, i + 2), 16));
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const o = (y * img.width + x) * 4;
    if (!out.data[o + 3]) continue;
    if (dissolve && BAYER[(y % 4) * 4 + (x % 4)] / 16 < dissolve) { out.data[o + 3] = 0; continue; }
    if (flash && lightness(hex(out.data[o], out.data[o + 1], out.data[o + 2])) > 0.3) out.data.set(lr, o);
  }
  return out;
}

export function animate(spec, actions = Object.keys(ACTIONS), opts = {}) {
  const rig = rigOf(spec);
  const [W, H] = Array.isArray(spec.size) ? spec.size : [spec.size || 32, spec.size || 32];
  const view = spec.view || 'down';
  const result = { rig, view, actions: {}, size: [W, H] };
  for (const a of actions) {
    const def = { ...ACTIONS[a], ...(spec.actions?.[a] || {}) };
    if (!ACTIONS[a] && !spec.actions?.[a]) throw new Error(`unknown action ${a}. Built in: ${Object.keys(ACTIONS).join(', ')}; or define spec.actions.${a} = {frames, fps, pose}`);
    const frames = [];
    for (let f = 0; f < (def.frames || 4); f++) {
      const p = poseFor(a, rig, view, W, H, f, spec);
      const r = render(spec, { ...opts, pose: p.pose, hideParts: p.hide });
      frames.push(post(r.image, p, r.palette));
    }
    result.actions[a] = { frames, fps: def.fps || 8 };
  }
  return result;
}

// One sheet: a row per action. Returns { image, meta }.
export function packSheet(anim) {
  const [W, H] = anim.size, names = Object.keys(anim.actions);
  const cols = Math.max(...names.map((n) => anim.actions[n].frames.length));
  const img = blank(W * cols, H * names.length);
  const meta = { frameWidth: W, frameHeight: H, actions: {} };
  names.forEach((n, row) => {
    const { frames, fps } = anim.actions[n];
    meta.actions[n] = { row, frames: frames.length, fps };
    frames.forEach((fr, c) => {
      for (let y = 0; y < H; y++) img.data.set(fr.data.subarray(y * W * 4, (y + 1) * W * 4), ((row * H + y) * W * cols + c * W) * 4);
    });
  });
  return { image: img, meta };
}

// Onion skin: each frame over a faint copy of the one before.
export function onion(frames) {
  return frames.map((fr, i) => {
    const prev = frames[(i - 1 + frames.length) % frames.length];
    const out = blank(fr.width, fr.height);
    for (let k = 0; k < fr.data.length; k += 4) {
      if (prev.data[k + 3]) { out.data[k] = 120; out.data[k + 1] = 160; out.data[k + 2] = 230; out.data[k + 3] = 110; }
      if (fr.data[k + 3]) out.data.set(fr.data.subarray(k, k + 4), k);
    }
    return out;
  });
}
