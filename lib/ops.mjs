// The operations behind the MCP tools and the CLI. Each returns
// { text, images: [png paths to show] }.
import fs from 'node:fs';
import path from 'node:path';
import { render } from './engine.mjs';
import { critique, issueText } from './critic.mjs';
import { spriteSheet, stripSheet } from './view.mjs';
import { lookSheet } from './look.mjs';
import { readImage, writeImage, blank } from './png.mjs';
import { animate, packSheet, onion } from './anim.mjs';
import { tileset, preview, fillTiles } from './tiles.mjs';
import { recipe, RECIPES } from './recipes.mjs';
import { PALETTES, paletteColors, rampFor, pickPalette } from './ramps.mjs';
import { Canvas } from './canvas.mjs';
import * as P from './project.mjs';

const abs = (cwd, f) => path.resolve(cwd, f);
const sheetDir = (root, cwd) => path.join(root || cwd, '.pixelwright', 'sheets');
const specPath = (png) => png.replace(/\.png$/i, '') + '.pw.json';

function loadSpec(a, cwd) {
  if (a.spec && typeof a.spec === 'object') return a.spec;
  if (typeof a.spec === 'string' && a.spec.trim().startsWith('{')) return JSON.parse(a.spec);
  const f = abs(cwd, a.spec || a.spec_file);
  if (!fs.existsSync(f)) throw new Error(`spec not found: ${f}`);
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

function upscale(img, s) {
  const out = blank(img.width * s, img.height * s);
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) {
    const o = (((y / s) | 0) * img.width + ((x / s) | 0)) * 4;
    out.data.set(img.data.subarray(o, o + 4), (y * out.width + x) * 4);
  }
  return out;
}

function refImages(a, cwd, spec) {
  const files = [...(a.refs || []).map((f) => abs(cwd, f))];
  if (a.ref_subject) files.push(...P.listReferences(a.ref_subject).slice(0, 4));
  if (a.library !== false) for (const e of P.searchLibrary(a.ref_subject || spec?.name || '', 2)) files.push(path.join(e.dir, 'art.png'));
  return files.filter((f) => fs.existsSync(f)).slice(0, 6).map((f) => { try { return readImage(f); } catch { return null; } }).filter(Boolean);
}

export function draw(a, cwd) {
  const { root, config } = P.loadProject(cwd);
  const spec = loadSpec(a, cwd);
  const out = abs(cwd, a.out || `${config.art || 'art'}/${spec.name || 'sprite'}.png`);
  const r = render(spec, { palette: spec.palette ?? config.palette, light: config.light, outline: config.outline, hideParts: a.show_fx ? [] : ['fx'] });
  P.writeArt(out, r.image, root || cwd);
  fs.writeFileSync(specPath(out), JSON.stringify(spec, null, 1));
  if (a.export_scale > 1) P.writeArt(out.replace(/\.png$/i, `@${a.export_scale}x.png`), upscale(r.image, a.export_scale), root || cwd);
  const c = critique(r.image, { palette: r.palette, light: r.light, outline: spec.outline ?? config.outline, kind: a.kind || 'sprite' });
  const sheet = path.join(sheetDir(root, cwd), `${path.basename(out, '.png')}.png`);
  writeImage(sheet, spriteSheet({ image: r.image, passes: r.passes, issues: c.issues, score: `${c.score}/100`, title: spec.name || path.basename(out), refs: refImages(a, cwd, spec) }));
  const look = lookSheet({ image: r.image, root: root || cwd, name: path.basename(out, '.png'), self: path.relative(root || cwd, out), pixelPart: r.pixelPart, pixelMat: r.pixelMat, spec, issues: c.issues });
  const lookFile = sheet.replace(/\.png$/, '-look.png');
  writeImage(lookFile, look.image);
  const ramps = Object.entries(r.materials).map(([k, m]) => `  ${k}: ${m.ramp.join(' ')} (base ${m.base})`).join('\n');
  return {
    text: `Wrote ${path.relative(cwd, out)} (${r.size.join('x')}) and its spec ${path.relative(cwd, specPath(out))}.\nMetrics ${c.score}/100${c.issues.length ? '\n' + issueText(c.issues) : ' (no metric problems; still judge it by eye)'}\nRamps:\n${ramps}${r.warnings.length ? '\nWarnings:\n  ' + r.warnings.join('\n  ') : ''}\nLook at the sheet: zoom has a pixel grid with coordinates every 4 px. The second image zooms on details, shows what changed since the last pass, and puts the sprite in a game scene:\n  ${look.notes.join('\n  ')}\nNext pass: fix what looks wrong by editing shapes, then tones/pixels.`,
    images: [sheet, lookFile],
  };
}

export function critiqueFile(a, cwd) {
  const { root, config } = P.loadProject(cwd);
  const f = abs(cwd, a.file);
  const img = readImage(f);
  const c = critique(img, { palette: a.palette ? paletteColors(a.palette) : paletteColors(config.palette), light: config.light, outline: config.outline, kind: a.kind || 'sprite' });
  const sheet = path.join(sheetDir(root, cwd), `critique-${path.basename(f, path.extname(f))}.png`);
  writeImage(sheet, spriteSheet({ image: img, issues: c.issues, score: `${c.score}/100`, title: path.basename(f), refs: refImages(a, cwd, { name: path.basename(f, '.png') }) }));
  const look = lookSheet({ image: img, root: root || cwd, name: path.basename(f, path.extname(f)), self: path.relative(root || cwd, f), issues: c.issues });
  const lookFile = sheet.replace(/\.png$/, '-look.png');
  writeImage(lookFile, look.image);
  return { text: `${path.basename(f)}: ${c.score}/100\n${issueText(c.issues) || '  no metric problems'}\n  ${look.notes.join('\n  ')}`, images: [sheet, lookFile] };
}

export function animateFile(a, cwd) {
  const { root, config } = P.loadProject(cwd);
  const spec = loadSpec(a, cwd);
  const actions = a.actions?.length ? a.actions : ['idle', 'walk', 'attack', 'hurt', 'death'];
  const an = animate(spec, actions, { palette: spec.palette ?? config.palette, light: config.light, outline: config.outline });
  const { image, meta } = packSheet(an);
  const out = abs(cwd, a.out || `${config.art || 'art'}/${spec.name || 'sprite'}-sheet.png`);
  P.writeArt(out, image, root || cwd);
  fs.writeFileSync(out.replace(/\.png$/i, '.json'), JSON.stringify(meta, null, 2));
  const items = [];
  for (const [n, act] of Object.entries(an.actions)) {
    act.frames.forEach((f, i) => items.push({ image: f, label: `${n} ${i}` }));
    onion(act.frames).forEach((f, i) => items.push({ image: f, label: `onion ${i}` }));
  }
  const cols = Math.max(...Object.values(an.actions).map((x) => x.frames.length)) * 2;
  const review = path.join(sheetDir(root, cwd), `${path.basename(out, '.png')}-review.png`);
  writeImage(review, stripSheet(items, { title: `${spec.name || 'sprite'} ${an.rig}`, cols }));
  return { text: `Wrote ${path.relative(cwd, out)} (rows: ${Object.keys(meta.actions).join(', ')}) and ${path.relative(cwd, out.replace(/\.png$/i, '.json'))}. Rig: ${an.rig}. Review each row: frames then onion skins (blue = previous frame). Tweak motion with spec.actions.<name>.pose = {part: {dx:[..], dy:[..], rot:[..]}}.`, images: [review] };
}

export function tilesOp(a, cwd) {
  const { root, config } = P.loadProject(cwd);
  const size = a.size || (config.size <= 16 ? 16 : 16);
  const palette = a.palette || config.palette;
  const out = abs(cwd, a.out || `${config.art || 'art'}/tiles-${a.name || 'terrain'}.png`);
  let images = [], text;
  if (a.fill_only) {
    const fills = fillTiles({ size, material: a.upper, variants: a.variants || 3, palette, light: config.light });
    const strip = blank(size * fills.length, size);
    fills.forEach((t, k) => { for (let y = 0; y < size; y++) strip.data.set(t.data.subarray(y * size * 4, (y + 1) * size * 4), (y * size * fills.length + k * size) * 4); });
    P.writeArt(out, strip, root || cwd);
    const rev = path.join(sheetDir(root, cwd), `${path.basename(out, '.png')}-review.png`);
    const big = blank(size * 6, size * 4);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) { const t = fills[(i * 7 + j * 3) % fills.length]; for (let y = 0; y < size; y++) big.data.set(t.data.subarray(y * size * 4, (y + 1) * size * 4), ((j * size + y) * size * 6 + i * size) * 4); }
    writeImage(rev, stripSheet([{ image: strip, label: 'variants' }, { image: big, label: 'tiled' }], { title: 'fill tiles', scale: 4 }));
    return { text: `Wrote ${path.relative(cwd, out)}: ${fills.length} fill variants that tile without visible seams.`, images: [rev] };
  }
  const ts = tileset({ size, upper: a.upper, lower: a.lower, face: a.face, style: a.style || 'flat', rough: a.rough ?? 0.32, seed: a.seed ?? 3, palette, light: config.light, variants: a.variants ?? 3, rim: a.rim ?? true });
  const sheetImg = blank(size * 4, size * (4 + Math.ceil((ts.fills.upper.length + ts.fills.lower.length) / 4)));
  const put = (t, cx, cy) => { for (let y = 0; y < size; y++) sheetImg.data.set(t.data.subarray(y * size * 4, (y + 1) * size * 4), ((cy * size + y) * size * 4 + cx * size) * 4); };
  ts.tiles.forEach((t, b) => put(t, b & 3, b >> 2));
  [...ts.fills.upper, ...ts.fills.lower].forEach((t, k) => put(t, k % 4, 4 + Math.floor(k / 4)));
  P.writeArt(out, sheetImg, root || cwd);
  fs.writeFileSync(out.replace(/\.png$/i, '.json'), JSON.stringify({ tile: size, layout: 'dual-grid', note: 'tile index = corner bits: 1 top-left, 2 top-right, 4 bottom-left, 8 bottom-right are the upper terrain. Rows 0-3 hold indices 0-15 (x = index & 3, y = index >> 2). Rows below: extra fills, upper then lower.', upperFills: ts.fills.upper.length, lowerFills: ts.fills.lower.length, ramps: ts.materials }, null, 2));
  const rev = path.join(sheetDir(root, cwd), `${path.basename(out, '.png')}-review.png`);
  writeImage(rev, stripSheet([{ image: sheetImg, label: 'set' }, { image: preview(ts.tiles, size, { fills: ts.fills }), label: 'preview map' }], { title: `tiles ${a.name || ''}`, scale: 3 }));
  text = `Wrote ${path.relative(cwd, out)} (dual-grid, 16 tiles + fills) and its layout JSON. Check the preview map for seams, repetition and edge readability.`;
  images = [rev];
  return { text, images };
}

export function finalists(a, cwd) {
  const { root } = P.loadProject(cwd);
  const files = (a.files || []).map((f) => abs(cwd, f));
  if (files.length < 2) throw new Error('give 2-3 finished variants');
  const imgs = files.map((f) => readImage(f));
  const letters = 'ABCDEF';
  const W = Math.max(...imgs.map((i) => i.width)), H = Math.max(...imgs.map((i) => i.height));
  const s = Math.max(3, Math.min(8, Math.floor(200 / Math.max(W, H))));
  const colW = Math.max(W * s, W * 2 * 3 + 40) + 30, pad = 20;
  const c = new Canvas(pad * 2 + colW * imgs.length, pad * 2 + 40 + H * s + 30 + H * 2 + 40);
  c.text(pad, pad, `PICK ONE: ${a.name || ''}`.slice(0, 50), '#222222', 3);
  imgs.forEach((im, k) => {
    const x = pad + k * colW, y = pad + 44;
    c.text(x, y - 2, letters[k], '#222222', 3);
    c.checker(x, y + 18, W * s, H * s, 4); c.blit(im, x, y + 18, s);
    ['#f2efe6', '#3b3a45', '#6d9a5b'].forEach((bg, b) => { c.rect(x + b * (W * 2 + 10), y + 28 + H * s, W * 2 + 8, H * 2 + 8, bg); c.blit(im, x + b * (W * 2 + 10) + 4, y + 32 + H * s, 2); });
  });
  const out = path.join(root || cwd, '.pixelwright', 'finalists', `${(a.name || 'finalists').replace(/[^\w-]+/g, '-')}.png`);
  writeImage(out, c.img);
  return { text: `Finalists sheet: ${out}\n${files.map((f, k) => `  ${letters[k]} = ${path.relative(cwd, f)}`).join('\n')}\nSend this sheet to the user and ask which one (A/B/C). Then call pw_pick with their choice and their reason as the note.`, images: [out] };
}

export function pick(a, cwd) {
  const f = abs(cwd, a.file);
  const sp = specPath(f);
  const spec = fs.existsSync(sp) ? JSON.parse(fs.readFileSync(sp, 'utf8')) : null;
  const e = P.saveToLibrary({ subject: a.subject || path.basename(f, '.png'), file: f, spec, note: a.note || '', tags: a.tags || [], project: path.basename(P.findRoot(cwd) || cwd) });
  if (a.dest) { const d = abs(cwd, a.dest); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(f, d); if (spec) fs.writeFileSync(specPath(d), JSON.stringify(spec, null, 1)); }
  return { text: `Saved to the craft library as ${e.id}${spec ? ' (with its spec)' : ''}. Future drawings of "${e.subject}" will see it as a reference.`, images: [] };
}

export function library(a, cwd) {
  const found = P.searchLibrary(a.query || '', a.limit || 12);
  if (!found.length) return { text: `Library has nothing for "${a.query || ''}" yet (${P.LIB}).`, images: [] };
  const items = found.map((e) => ({ image: readImage(path.join(e.dir, 'art.png')), label: e.subject }));
  const out = path.join(P.HOME, 'library-view.png');
  writeImage(out, stripSheet(items, { title: `library: ${a.query || 'all'}` }));
  return { text: found.map((e) => `${e.id}: ${e.subject}${e.note ? ' - ' + e.note : ''}${fs.existsSync(path.join(e.dir, 'spec.json')) ? `\n    spec: ${path.join(e.dir, 'spec.json')}` : ''}`).join('\n'), images: [out] };
}

export async function refs(a, cwd) {
  const added = [];
  for (const s of a.add || []) added.push(await P.addReference(/^https?:/.test(s) ? s : abs(cwd, s), a.subject || 'misc'));
  const all = P.listReferences(a.subject || 'misc');
  if (!all.length) return { text: `No references for "${a.subject}". Add image URLs or files with add: [...].`, images: [] };
  const out = path.join(P.REFS, `${(a.subject || 'misc').replace(/[^\w-]+/g, '-')}-sheet.png`);
  writeImage(out, stripSheet(all.slice(0, 16).map((f) => ({ image: readImage(f), label: path.basename(f).slice(0, 8) })), { title: `refs: ${a.subject}` }));
  return { text: `${added.length ? `Added ${added.length}. ` : ''}${all.length} reference(s) for "${a.subject}" in ${path.dirname(all[0])}. Study them for technique (cluster shapes, ramps, how they read at 1x). Never copy their pixels.`, images: [out] };
}

export function palette(a, cwd) {
  if (!a.name) return { text: Object.entries(PALETTES).map(([k, p]) => `${k}: ${p.name} (${p.colors.length})`).join('\n') + `\nPick by mood: pw_start picks automatically from a description.`, images: [] };
  const cols = paletteColors(a.name);
  const probes = { skin: '#e8b796', hair: '#733e39', cloth: '#0099db', leaf: '#63c74d', stone: '#8b9bb4', wood: '#b86f50', gold: '#feae34', blood: '#e43b44', violet: '#b55088' };
  const c = new Canvas(560, 60 + Object.keys(probes).length * 26);
  c.text(16, 14, a.name, '#222222', 3);
  cols.forEach((h, i) => c.rect(16 + (i % 32) * 16, 40 + Math.floor(i / 32) * 16, 16, 16, h));
  let y = 40 + Math.ceil(cols.length / 32) * 16 + 14;
  for (const [k, h] of Object.entries(probes)) { c.text(16, y + 4, k, '#555555', 2); rampFor(h, 4, cols).forEach((r, i) => c.rect(110 + i * 22, y, 22, 20, r)); y += 26; }
  const out = path.join(P.HOME, `palette-${a.name}.png`);
  writeImage(out, c.img);
  return { text: `${a.name}: ${cols.join(' ')}`, images: [out] };
}

export function start(a, cwd) {
  const dir = abs(cwd, a.dir || '.');
  const cfg = P.startProject(dir, { description: a.description || '', palette: a.palette, size: a.size || 32, directions: a.directions || 4, outline: a.outline || 'selective', light: a.light || [-1, -1], art: a.art || 'art' });
  const p = palette({ name: cfg.palette }, cwd);
  return { text: `Wrote pixelwright.json: palette ${cfg.palette}${a.palette ? '' : ` (picked for "${a.description}")`}, ${cfg.size}px, ${cfg.directions} directions, ${cfg.outline} outline, light from top-left. Sprites go in ${cfg.art}/.`, images: p.images };
}

export function recipeOp(a, cwd) {
  if (!a.name) return { text: Object.entries(RECIPES).map(([k, v]) => `${k}: ${v}`).join('\n'), images: [] };
  const { config } = P.loadProject(cwd);
  const spec = recipe(a.name, { palette: config.palette, ...(a.params || {}) });
  if (a.out) fs.writeFileSync(abs(cwd, a.out), JSON.stringify(spec, null, 1));
  const r = render(spec, { palette: config.palette, hideParts: ['fx'] });
  const { root } = P.loadProject(cwd);
  const sheet = path.join(sheetDir(root, cwd), `recipe-${spec.name}.png`);
  writeImage(sheet, spriteSheet({ image: r.image, passes: r.passes, title: `recipe ${spec.name}` }));
  return { text: `${a.out ? `Wrote ${a.out}. ` : ''}Starting spec (refine it, don't ship it as is):\n${JSON.stringify(spec)}`, images: [sheet] };
}

export { pickPalette };
