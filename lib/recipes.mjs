// Recipes: parametric starting specs. They are a base to refine, not the
// finished sprite: render, look at the sheet, then edit shapes, tones and
// pixels until it's right. Coordinates are drawn on a 32 grid and scaled.

const WHITE = '#ffffff';

export function scaleSpec(spec, k) {
  if (k === 1) return spec;
  const n = (v) => Math.round(v * k * 100) / 100;
  const pt = (p) => p.map(n);
  const s = JSON.parse(JSON.stringify(spec));
  s.size = Array.isArray(s.size) ? s.size.map((v) => Math.round(v * k)) : Math.round(s.size * k);
  for (const sh of s.shapes || []) {
    for (const key of ['circle', 'ellipse', 'rect']) if (sh[key]) sh[key] = pt(sh[key]);
    if (sh.poly) sh.poly = sh.poly.map(pt);
    if (sh.line) { sh.line = sh.line.map(pt); if (sh.w) sh.w = Math.max(1, n(sh.w)); }
    if (sh.path) sh.path = sh.path.replace(/-?\d*\.?\d+/g, (v) => String(n(+v)));
    if (sh.r) sh.r = n(sh.r);
  }
  for (const p of Object.values(s.parts || {})) if (p.pivot) p.pivot = pt(p.pivot);
  if (s.pixels) s.pixels = s.pixels.map(([x, y, v]) => [Math.floor(x * k), Math.floor(y * k), v]);
  return s;
}

// ---------- characters ----------------------------------------------------
const HAIR = {
  short: 'M8.5 11 C8.5 5 12 2.5 16 2.5 C20 2.5 23.5 5 23.5 11 L21.5 8.5 L19 10 L17 7.5 L14.5 10 L12.5 7.5 L10.5 10 Z',
  spiky: 'M8 12 L7 6 L10 7 L10 3 L13 5 L15 1 L17 4.5 L20 2 L21 6 L25 5 L24 12 L21.5 8.5 L19 10 L17 7.5 L14.5 10 L12.5 7.5 L10.5 10 Z',
  long: 'M7.5 21 C7 12 9 2.5 16 2.5 C23 2.5 25 12 24.5 21 L22 21 L22 10 L19 9 L17 7.5 L14.5 9.5 L12 8.5 L10 10 L10 21 Z',
  bob: 'M8 16 C7.5 8 10 2.5 16 2.5 C22 2.5 24.5 8 24 16 L22 16 L21.5 9 L18 8 L16 9.5 L14 8 L10.5 9 L10 16 Z',
};

export function humanoid(o = {}) {
  const view = o.view || 'down';
  const skin = o.skin || '#e8b796', hair = o.hair || '#733e39', tunic = o.outfit || '#0099db', pants = o.pants || '#3a4466', boots = o.boots || '#733e39';
  const weapon = o.weapon ?? 'sword', style = o.hairStyle || 'short', skeleton = o.skeleton;
  const materials = {
    skin: { color: skeleton ? '#ead4aa' : skin }, hair: { color: hair }, tunic: { color: tunic }, pants: { color: pants }, boots: { color: boots },
    belt: { color: '#3e2731' }, eye: { color: skeleton ? '#181425' : '#262b44', flat: true, tone: 0 }, shine: { color: WHITE, flat: true, tone: 3 },
    metal: { color: '#c0cbdc', shine: true }, wood: { color: '#b86f50' }, gem: { color: '#e43b44' },
  };
  const parts = {
    body: { pivot: [16, 25] }, head: { parent: 'body', pivot: [16, 18] },
    armL: { parent: 'body', pivot: [10.5, 18.5] }, armR: { parent: 'body', pivot: [21.5, 18.5] },
    weapon: { parent: 'armR', pivot: [23, 25] }, legL: { pivot: [13.5, 24] }, legR: { pivot: [18.5, 24] }, fx: {},
  };
  const shapes = [];
  const side = view === 'side';
  // legs and boots
  if (side) {
    shapes.push({ m: 'pants', rect: [13, 24, 3, 5], part: 'legL', bias: -0.3 }, { m: 'boots', rect: [12.5, 28, 4, 3], r: 1, part: 'legL', bias: -0.3 });
    shapes.push({ m: 'pants', rect: [16, 24, 3, 5], part: 'legR' }, { m: 'boots', rect: [16, 28, 4.5, 3], r: 1, part: 'legR' });
    shapes.push({ m: 'tunic', line: [[15, 19], [14, 24]], w: 3, part: 'armL', bias: -0.35 });
  } else {
    shapes.push({ m: 'pants', rect: [12, 24, 3.5, 5], part: 'legL' }, { m: 'boots', rect: [11.5, 28, 4.5, 3], r: 1, part: 'legL' });
    shapes.push({ m: 'pants', rect: [16.5, 24, 3.5, 5], part: 'legR' }, { m: 'boots', rect: [16, 28, 4.5, 3], r: 1, part: 'legR' });
  }
  // body
  shapes.push({ m: 'tunic', rect: side ? [12, 17, 8, 9] : [10, 17, 12, 9], r: 2, form: 'cyl', part: 'body' });
  shapes.push({ m: 'belt', rect: side ? [12, 23, 8, 1.6] : [10, 23, 12, 1.6], form: 'cyl', part: 'body', seam: false });
  // arms
  if (side) {
    shapes.push({ m: 'tunic', line: [[17, 19], [18, 24]], w: 3, part: 'armR' }, { m: 'skin', circle: [18.5, 25, 1.6], part: 'armR' });
  } else {
    shapes.push({ m: 'tunic', line: [[10.5, 18.5], [9.5, 24]], w: 3, part: 'armL' }, { m: 'skin', circle: [9.5, 25, 1.6], part: 'armL' });
    shapes.push({ m: 'tunic', line: [[21.5, 18.5], [22.5, 24]], w: 3, part: 'armR' }, { m: 'skin', circle: [22.5, 25, 1.6], part: 'armR' });
  }
  // head
  if (view === 'up') {
    shapes.push({ m: 'skin', circle: [16, 11, 7], part: 'head' });
    shapes.push({ m: 'hair', circle: [16, 10.5, 7.3], part: 'head' });
  } else if (side) {
    if (!skeleton && style !== 'bald') shapes.push({ m: 'hair', ellipse: [15, 10, 7.8, 7.2], part: 'head' });
    shapes.push({ m: 'skin', circle: [16.5, 11, 6.8], part: 'head' });
    if (!skeleton && style !== 'bald') shapes.push({ m: 'hair', path: 'M9 13 C8.5 5 12 3 16.5 3 C21 3 23.5 6 23.5 9 L19 8.5 L17.5 10 L15 9 L13.5 13 Z', part: 'head' });
    shapes.push({ m: 'eye', rect: [19.5, 11, 1.6, 3], part: 'head' });
  } else {
    if (!skeleton && (style === 'long' || style === 'bob')) shapes.push({ m: 'hair', ellipse: [16, 11, 8.2, 7.6], part: 'head', bias: -0.25 });
    shapes.push({ m: 'skin', circle: [16, 11, 7], part: 'head' });
    if (!skeleton && style !== 'bald') shapes.push({ m: 'hair', path: HAIR[style] || HAIR.short, part: 'head' });
    if (skeleton) {
      shapes.push({ m: 'eye', rect: [11.5, 10.5, 3, 3.5], r: 1, part: 'head' }, { m: 'eye', rect: [17.5, 10.5, 3, 3.5], r: 1, part: 'head' }, { m: 'eye', rect: [15.5, 15, 1, 1.5], part: 'head' });
    } else {
      shapes.push({ m: 'eye', rect: [12, 11.5, 2, 3], part: 'head' }, { m: 'eye', rect: [18, 11.5, 2, 3], part: 'head' });
      shapes.push({ m: 'shine', rect: [12, 11.5, 1, 1], part: 'head' }, { m: 'shine', rect: [18, 11.5, 1, 1], part: 'head' });
    }
  }
  // weapon
  if (weapon === 'sword' && view !== 'up') {
    const x = side ? 19 : 23;
    shapes.push({ m: 'metal', rect: [x - 0.5, 12, 2, 11], form: 'cyl', part: 'weapon', z: 1 });
    shapes.push({ m: 'metal', poly: [[x - 0.5, 12], [x + 1.5, 12], [x + 0.5, 10]], part: 'weapon', z: 1 });
    shapes.push({ m: 'wood', rect: [x - 2.5, 23, 6, 1.6], part: 'weapon', z: 1 }, { m: 'wood', rect: [x, 24.5, 1, 2.5], part: 'weapon', z: 1 });
  } else if (weapon === 'staff' && view !== 'up') {
    const x = side ? 19 : 23;
    shapes.push({ m: 'wood', line: [[x, 9], [x, 30]], w: 1.6, part: 'weapon', z: 1 }, { m: 'gem', circle: [x, 8, 2.3], part: 'weapon', z: 1 });
  }
  if (weapon) shapes.push({ m: 'shine', path: side ? 'M20 8 C28 10 30 18 26 26 C27 18 25 12 20 8 Z' : 'M24 8 C31 11 32 19 28 27 C29 19 28 13 24 8 Z', part: 'fx', z: 2, nooutline: true });
  return { name: o.name || 'hero', size: 32, view, rig: 'biped', palette: o.palette, outline: 'selective', materials, parts, shapes, facing: side ? 'right' : undefined };
}

// A 16x16 hero designed at 16 (scaling the 32 one down loses the face).
export function humanoid16(o = {}) {
  const skin = o.skin || '#e8b796', hair = o.hair || '#733e39', tunic = o.outfit || '#0099db';
  return {
    name: o.name || 'hero16', size: 16, view: o.view || 'down', rig: 'biped', palette: o.palette, outline: 'selective',
    materials: { skin: { color: skin }, hair: { color: hair }, tunic: { color: tunic }, pants: { color: o.pants || '#3a4466' }, eye: { color: '#181425', flat: true, tone: 0 }, metal: { color: '#c0cbdc' } },
    parts: { body: { pivot: [8, 13] }, head: { parent: 'body', pivot: [8, 9] }, armL: { parent: 'body', pivot: [5, 9.5] }, armR: { parent: 'body', pivot: [11, 9.5] }, weapon: { parent: 'armR' }, legL: { pivot: [6.5, 12.5] }, legR: { pivot: [9.5, 12.5] } },
    shapes: [
      { m: 'pants', rect: [5.5, 12, 2, 3], part: 'legL' }, { m: 'pants', rect: [8.5, 12, 2, 3], part: 'legR' },
      { m: 'tunic', rect: [4.5, 8.5, 7, 4.5], r: 1, form: 'cyl', part: 'body' },
      { m: 'tunic', line: [[4.5, 9.5], [4, 12]], w: 1.5, part: 'armL' }, { m: 'tunic', line: [[11.5, 9.5], [12, 12]], w: 1.5, part: 'armR' },
      { m: 'skin', circle: [8, 5.5, 4.1], part: 'head' },
      { m: 'hair', path: 'M3.8 6 C3.8 2.5 5.5 1.2 8 1.2 C10.5 1.2 12.2 2.5 12.2 6 L11 4.6 L9.5 5.3 L8 4 L6.5 5.3 L5 4.6 Z', part: 'head' },
      { m: 'eye', rect: [6, 6, 1, 1.6], part: 'head' }, { m: 'eye', rect: [9, 6, 1, 1.6], part: 'head' },
      ...(o.weapon === false ? [] : [{ m: 'metal', rect: [12.5, 6, 1, 6], part: 'weapon', z: 1, form: 'flat' }]),
    ],
  };
}

export function slime(o = {}) {
  const c = o.color || '#63c74d';
  return {
    name: o.name || 'slime', size: 32, rig: 'blob', palette: o.palette, outline: 'selective',
    materials: { goo: { color: c }, eye: { color: '#181425', flat: true, tone: 0 }, shine: { color: WHITE, flat: true, tone: 3 }, core: { color: o.core || '#feae34' } },
    shapes: [
      { m: 'goo', path: 'M3 29 C3 19 8 9 16 9 C24 9 29 19 29 29 Z' },
      ...(o.core ? [{ m: 'core', circle: [16, 23, 2.5], seam: false }] : []),
      { m: 'eye', rect: [11, 16, 2.5, 4] }, { m: 'eye', rect: [18.5, 16, 2.5, 4] },
      { m: 'shine', rect: [11, 16, 1, 1] }, { m: 'shine', rect: [18.5, 16, 1, 1] },
      { m: 'shine', rect: [8, 14, 1, 3], nooutline: true }, { m: 'shine', rect: [9, 12, 1, 1] },
    ],
  };
}

export function bat(o = {}) {
  const c = o.color || '#68386c';
  return {
    name: o.name || 'bat', size: 32, rig: 'flyer', palette: o.palette, outline: 'selective',
    materials: { fur: { color: c }, wing: { color: o.wing || '#3e2731' }, eye: { color: '#fee761', flat: true, tone: 2 }, fang: { color: WHITE, flat: true, tone: 3 } },
    parts: { wingL: { pivot: [12, 15] }, wingR: { pivot: [20, 15] }, body: { pivot: [16, 16] } },
    shapes: [
      { m: 'wing', path: 'M12 14 C8 9 3 9 1 12 L3 13 L2 17 L5 16 L6 20 L9 17 L12 19 Z', part: 'wingL' },
      { m: 'wing', path: 'M20 14 C24 9 29 9 31 12 L29 13 L30 17 L27 16 L26 20 L23 17 L20 19 Z', part: 'wingR' },
      { m: 'fur', poly: [[11.5, 12], [12.5, 6], [15, 11]], part: 'body' }, { m: 'fur', poly: [[20.5, 12], [19.5, 6], [17, 11]], part: 'body' },
      { m: 'fur', ellipse: [16, 16, 5.5, 5.5], part: 'body' },
      { m: 'eye', rect: [13, 14, 2, 2], part: 'body' }, { m: 'eye', rect: [17, 14, 2, 2], part: 'body' },
      { m: 'fang', rect: [14, 19, 1, 1.5], part: 'body' }, { m: 'fang', rect: [17, 19, 1, 1.5], part: 'body' },
    ],
  };
}

export function beast(o = {}) {
  const c = o.color || '#8b9bb4';
  return {
    name: o.name || 'wolf', size: 32, rig: 'quad', view: 'side', facing: 'right', palette: o.palette, outline: 'selective',
    materials: { fur: { color: c }, belly: { color: o.belly || '#c0cbdc' }, eye: { color: '#e43b44', flat: true, tone: 2 }, nose: { color: '#181425', flat: true, tone: 0 } },
    parts: { body: { pivot: [15, 19] }, head: { parent: 'body', pivot: [22, 16] }, tail: { parent: 'body', pivot: [7, 17] }, legFL: { pivot: [21, 22] }, legFR: { pivot: [19, 22] }, legBL: { pivot: [10, 22] }, legBR: { pivot: [8, 22] } },
    shapes: [
      { m: 'fur', rect: [7.5, 21, 2.5, 8], r: 1, part: 'legBR', bias: -0.4 }, { m: 'fur', rect: [18.5, 21, 2.5, 8], r: 1, part: 'legFR', bias: -0.4 },
      { m: 'fur', path: 'M8 18 C4 16 2 12 3 9 C5 12 7 14 10 15 Z', part: 'tail' },
      { m: 'fur', ellipse: [15, 18.5, 9, 5], part: 'body' },
      { m: 'belly', ellipse: [15, 21.5, 6, 1.6], part: 'body', seam: false },
      { m: 'fur', rect: [10, 21, 2.5, 8], r: 1, part: 'legBL' }, { m: 'fur', rect: [21, 21, 2.5, 8], r: 1, part: 'legFL' },
      { m: 'fur', poly: [[21, 10], [22, 5], [24.5, 9.5]], part: 'head' }, { m: 'fur', circle: [24, 14, 4.8], part: 'head' },
      { m: 'fur', ellipse: [28.5, 16, 3, 2.2], part: 'head' },
      { m: 'nose', rect: [30.5, 14.5, 1, 1], part: 'head' }, { m: 'eye', rect: [25, 12.5, 1.6, 1.6], part: 'head' },
    ],
  };
}

export function ghost(o = {}) {
  return {
    name: o.name || 'ghost', size: 32, rig: 'blob', palette: o.palette, outline: 'selective',
    materials: { ecto: { color: o.color || '#c0cbdc' }, eye: { color: '#262b44', flat: true, tone: 0 } },
    shapes: [
      { m: 'ecto', path: 'M6 28 L6 15 C6 8 10 4 16 4 C22 4 26 8 26 15 L26 28 L23 25 L20.5 28.5 L18 25.5 L16 28.5 L14 25.5 L11.5 28.5 L9 25 Z' },
      { m: 'eye', ellipse: [12.5, 14, 1.8, 2.6] }, { m: 'eye', ellipse: [19.5, 14, 1.8, 2.6] }, { m: 'eye', ellipse: [16, 20, 1.6, 1.4] },
    ],
  };
}

// ---------- items ---------------------------------------------------------
const ITEMS = {
  sword: () => ({ materials: { metal: { color: '#c0cbdc', shine: true }, guard: { color: '#feae34' }, grip: { color: '#733e39' }, gem: { color: '#e43b44' } },
    shapes: [{ m: 'metal', path: 'M28 4 L29 3 L28.5 7 L13.5 22 L10.5 19 L25 4.5 Z', form: 'cyl' },
      { m: 'guard', line: [[7, 17], [15, 25]], w: 2.6 }, { m: 'grip', line: [[10, 22], [5.5, 26.5]], w: 2.2 }, { m: 'gem', circle: [4.5, 27.5, 2] }] }),
  potion: () => ({ materials: { glass: { color: '#c0cbdc' }, liquid: { color: '#e43b44' }, cork: { color: '#b86f50' }, shine: { color: WHITE, flat: true, tone: 3 } },
    shapes: [{ m: 'glass', rect: [13, 6, 6, 7], r: 1, form: 'cyl' }, { m: 'cork', rect: [12.5, 3, 7, 4], r: 1, form: 'cyl' },
      { m: 'glass', circle: [16, 20, 9.2] }, { m: 'liquid', circle: [16, 20.5, 8], only: true }, { m: 'glass', rect: [6, 11, 20, 6], only: true, bias: 0.1 },
      { m: 'shine', rect: [10, 16, 1, 4] }, { m: 'shine', rect: [11, 14, 1, 1] }] }),
  shield: () => ({ materials: { rim: { color: '#c0cbdc', shine: true }, face: { color: '#124e89' }, emblem: { color: '#feae34' } },
    shapes: [{ m: 'rim', path: 'M4 5 L28 5 L28 15 C28 22 22 27 16 30 C10 27 4 22 4 15 Z' },
      { m: 'face', path: 'M6.5 7.5 L25.5 7.5 L25.5 15 C25.5 20.5 21 24.5 16 27 C11 24.5 6.5 20.5 6.5 15 Z' },
      { m: 'emblem', path: 'M16 10 L18 15 L23 15 L19 18 L20.5 23 L16 20 L11.5 23 L13 18 L9 15 L14 15 Z', form: 'flat' }] }),
  key: () => ({ materials: { gold: { color: '#feae34', shine: true } },
    shapes: [{ m: 'gold', circle: [10, 10, 6.5] }, { erase: true, circle: [10, 10, 2.6] }, { m: 'gold', line: [[14, 14], [27, 27]], w: 3.2, form: 'cyl' },
      { m: 'gold', line: [[22, 22], [19, 25]], w: 2.4 }, { m: 'gold', line: [[25.5, 25.5], [22.5, 28.5]], w: 2.4 }] }),
  coin: () => ({ materials: { gold: { color: '#feae34', shine: true }, mark: { color: '#feae34' } },
    shapes: [{ m: 'gold', circle: [16, 16, 12] }, { m: 'gold', circle: [16, 16, 8.5], form: 'sphere', bias: -0.25, seam: false }, { m: 'mark', rect: [14.5, 10, 3, 12], form: 'flat', tone: 3 }] }),
  gem: () => ({ materials: { gem: { color: o_gem() } },
    shapes: [{ m: 'gem', poly: [[8, 11], [12, 5], [20, 5], [24, 11], [16, 28]], flat: true, tone: 1 },
      { m: 'gem', poly: [[12, 5], [20, 5], [18, 11], [14, 11]], flat: true, tone: 3 }, { m: 'gem', poly: [[8, 11], [12, 5], [14, 11]], flat: true, tone: 2 },
      { m: 'gem', poly: [[14, 11], [18, 11], [16, 28]], flat: true, tone: 2 }, { m: 'gem', poly: [[18, 11], [24, 11], [16, 28]], flat: true, tone: 0 }],
    cleanup: false, seams: false }),
  chest: () => ({ materials: { wood: { color: '#b86f50', texture: { name: 'planks', w: 4, h: 40 } }, band: { color: '#5a6988', shine: true }, lock: { color: '#feae34' } },
    shapes: [{ m: 'wood', rect: [4, 15, 24, 13], form: 'box' }, { m: 'wood', path: 'M4 15 L4 10 C4 6 8 5 16 5 C24 5 28 6 28 10 L28 15 Z', form: 'cylh' },
      { m: 'band', rect: [4, 14, 24, 2.5], form: 'flat', seam: false }, { m: 'band', rect: [7, 5, 2.5, 23], form: 'flat', seam: false }, { m: 'band', rect: [22.5, 5, 2.5, 23], form: 'flat', seam: false },
      { m: 'lock', rect: [13.5, 13, 5, 6], r: 1 }, { m: 'band', rect: [15.5, 15.5, 1, 2], flat: true, tone: 0 }] }),
  heart: () => ({ materials: { red: { color: '#e43b44' }, shine: { color: WHITE, flat: true, tone: 3 } },
    shapes: [{ m: 'red', path: 'M16 28 C10 23 3 18 3 11 C3 6.5 6.5 4 10 4 C13 4 15 6 16 8 C17 6 19 4 22 4 C25.5 4 29 6.5 29 11 C29 18 22 23 16 28 Z' }, { m: 'shine', rect: [7, 8, 2, 2] }] }),
  staff: () => ({ materials: { wood: { color: '#b86f50' }, orb: { color: '#2ce8f5' }, band: { color: '#feae34' } },
    shapes: [{ m: 'wood', line: [[6, 28], [22, 12]], w: 2.4 }, { m: 'band', line: [[20, 14], [22, 12]], w: 3.4 }, { m: 'orb', circle: [24.5, 8, 5] }] }),
  apple: () => ({ materials: { red: { color: '#e43b44' }, leaf: { color: '#63c74d' }, stem: { color: '#733e39' } },
    shapes: [{ m: 'red', path: 'M16 9 C12 6 5 7 5 15 C5 23 10 29 16 27 C22 29 27 23 27 15 C27 7 20 6 16 9 Z' }, { m: 'stem', line: [[16, 10], [17, 4]], w: 1.6 }, { m: 'leaf', ellipse: [21, 5, 4, 2], rot: -25 }] }),
  scroll: () => ({ materials: { paper: { color: '#ead4aa' }, ink: { color: '#3e2731', flat: true, tone: 0 }, rod: { color: '#b86f50' } },
    shapes: [{ m: 'paper', rect: [7, 6, 18, 20], form: 'cylh' }, { m: 'rod', rect: [5, 4, 22, 3.5], r: 1.5, form: 'cylh' }, { m: 'rod', rect: [5, 25, 22, 3.5], r: 1.5, form: 'cylh' },
      { m: 'ink', line: [[10, 11], [22, 11]] }, { m: 'ink', line: [[10, 15], [20, 15]] }, { m: 'ink', line: [[10, 19], [21, 19]] }] }),
  bow: () => ({ materials: { wood: { color: '#b86f50' }, string: { color: '#ead4aa', flat: true } },
    shapes: [{ m: 'wood', path: 'M8 3 C22 6 27 14 27 16 C27 18 22 26 8 29 L8 26.5 C19 24 24 18 24 16 C24 14 19 8 8 5.5 Z' }, { m: 'string', line: [[8, 4], [8, 28]] }] }),
};
let gemColor = '#0099db';
const o_gem = () => gemColor;

export function item(kind = 'sword', o = {}) {
  if (!ITEMS[kind]) throw new Error(`unknown item ${kind}. Known: ${Object.keys(ITEMS).join(', ')}`);
  if (kind === 'gem') gemColor = o.color || '#0099db';
  const base = ITEMS[kind]();
  if (o.color && kind !== 'gem') { const first = Object.keys(base.materials)[0]; base.materials[first] = { ...base.materials[first], color: o.color }; }
  return scaleSpec({ name: o.name || kind, size: 32, palette: o.palette, outline: 'selective', ...base }, (o.size || 32) / 32);
}

// ---------- effects and UI --------------------------------------------------
const FX = {
  slash: () => ({ materials: { core: { color: WHITE, flat: true, tone: 3 }, glow: { color: '#2ce8f5', flat: true, tone: 2 } },
    shapes: [{ m: 'glow', path: 'M4 26 C10 10 20 4 30 4 C22 8 13 16 8 28 Z' }, { m: 'core', path: 'M6 25 C12 12 20 7 28 5 C21 9 14 16 9 26 Z' }], outline: 'none' }),
  burst: () => ({ materials: { core: { color: WHITE, flat: true, tone: 3 }, glow: { color: '#feae34', flat: true, tone: 2 } },
    shapes: [{ m: 'glow', poly: [[16, 1], [19, 12], [31, 16], [19, 20], [16, 31], [13, 20], [1, 16], [13, 12]] }, { m: 'core', poly: [[16, 7], [17.5, 14.5], [25, 16], [17.5, 17.5], [16, 25], [14.5, 17.5], [7, 16], [14.5, 14.5]] }], outline: 'none' }),
  fireball: () => ({ materials: { fire: { ramp: ['#a22633', '#be4a2f', '#f77622', '#feae34'] }, core: { color: '#fee761', flat: true, tone: 2 }, hot: { color: '#ffffff', flat: true, tone: 3 } },
    shapes: [{ m: 'fire', path: 'M3 5 C8 9 11 10 14 11 C13 8 14 6 16 5 C16 8 18 9 20 10 C25 9 29 13 28.5 19 C28 25 22 28.5 17 26.5 C13 25 11.5 21.5 12.5 18 C9 16 5 11 3 5 Z', blob: 0.9 },
      { m: 'fire', path: 'M7 13 C10 15 12 16 13 17 C11 17 9 16 7 13 Z' },
      { m: 'core', ellipse: [21, 18.5, 5, 4.2], rot: 35 }, { m: 'hot', ellipse: [21.5, 18, 2.4, 2], rot: 35 }], outline: 'dark' }),
  sparkle: () => ({ materials: { core: { color: WHITE, flat: true, tone: 3 }, glow: { color: '#fee761', flat: true, tone: 2 }, deep: { color: '#feae34', flat: true, tone: 2 } },
    shapes: [{ m: 'deep', poly: [[16, 2], [18.5, 13.5], [30, 16], [18.5, 18.5], [16, 30], [13.5, 18.5], [2, 16], [13.5, 13.5]] },
      { m: 'glow', poly: [[16, 6], [17.6, 14.4], [26, 16], [17.6, 17.6], [16, 26], [14.4, 17.6], [6, 16], [14.4, 14.4]] },
      { m: 'core', poly: [[16, 10], [17, 15], [22, 16], [17, 17], [16, 22], [15, 17], [10, 16], [15, 15]] },
      { m: 'glow', poly: [[25, 4], [25.8, 6.2], [28, 7], [25.8, 7.8], [25, 10], [24.2, 7.8], [22, 7], [24.2, 6.2]] },
      { m: 'glow', poly: [[7, 22], [7.6, 23.4], [9, 24], [7.6, 24.6], [7, 26], [6.4, 24.6], [5, 24], [6.4, 23.4]] }], outline: 'none' }),
};

export function effect(kind = 'slash', o = {}) {
  if (!FX[kind]) throw new Error(`unknown effect ${kind}. Known: ${Object.keys(FX).join(', ')}`);
  return scaleSpec({ name: o.name || kind, size: 32, palette: o.palette, ...FX[kind](), cleanup: false }, (o.size || 32) / 32);
}

export function ui(kind = 'button', o = {}) {
  const c = o.color || '#c28569';
  if (kind === 'button') return { name: 'button', size: [48, 16], palette: o.palette, outline: 'dark', materials: { face: { color: c } }, shapes: [{ m: 'face', rect: [1, 1, 46, 14], r: 2, form: 'bevel', bevel: 1.2 }] };
  if (kind === 'panel') return { name: 'panel', size: [32, 32], palette: o.palette, outline: 'dark', materials: { face: { color: o.color || '#ead4aa' }, trim: { color: '#733e39' } }, shapes: [{ m: 'trim', rect: [1, 1, 30, 30], r: 3, form: 'bevel', bevel: 1.5 }, { m: 'face', rect: [4, 4, 24, 24], r: 1, form: 'flat' }], nine: [6, 6, 6, 6] };
  if (kind === 'bar') return { name: 'bar', size: [48, 10], palette: o.palette, outline: 'dark', materials: { frame: { color: '#5a6988' }, fill: { color: o.color || '#e43b44' }, empty: { color: '#262b44', flat: true, tone: 1 } }, shapes: [{ m: 'frame', rect: [1, 1, 46, 8], r: 1, form: 'bevel' }, { m: 'empty', rect: [3, 3, 42, 4] }, { m: 'fill', rect: [3, 3, 28, 4], form: 'cylh' }] };
  throw new Error('ui kinds: button, panel, bar');
}

export const RECIPES = {
  humanoid: 'hero/villager/knight/mage. o: view down|up|side, skin, hair, hairStyle short|spiky|long|bob|bald, outfit, pants, boots, weapon sword|staff|false, skeleton',
  humanoid16: '16x16 hero. o: skin, hair, outfit, pants, weapon',
  slime: 'o: color, core', bat: 'o: color, wing', beast: 'side-view wolf/dog/fox. o: color, belly', ghost: 'o: color',
  item: `o.kind: ${Object.keys(ITEMS).join('|')}; o: color, size 16|32`,
  effect: `o.kind: ${Object.keys(FX).join('|')}; o: size`,
  ui: 'o.kind: button|panel|bar; o: color',
};

export function recipe(name, o = {}) {
  const f = { humanoid, humanoid16, slime, bat, beast, ghost, item: (p) => item(p.kind, p), effect: (p) => effect(p.kind, p), ui: (p) => ui(p.kind, p) }[name];
  if (!f) throw new Error(`unknown recipe ${name}. Known: ${Object.keys(RECIPES).join(', ')}`);
  return f(o);
}
