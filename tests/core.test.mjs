import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { render } from '../lib/engine.mjs';
import { rampFor, paletteColors, lightness } from '../lib/ramps.mjs';
import { tileset, preview } from '../lib/tiles.mjs';
import { animate } from '../lib/anim.mjs';
import { recipe, RECIPES } from '../lib/recipes.mjs';
import { pixelLine } from '../lib/raster.mjs';

const BIN = new URL('../bin/pixelwright.mjs', import.meta.url).pathname;

test('ramps are ordered dark to light and stay in the palette', () => {
  const pal = paletteColors('endesga-32');
  for (const c of ['#b86f50', '#63c74d', '#8b9bb4', '#e43b44']) {
    const r = rampFor(c, 4, pal);
    assert.equal(r.length, 4);
    r.forEach((h) => assert.ok(pal.includes(h), `${h} off palette`));
    for (let i = 1; i < r.length; i++) assert.ok(lightness(r[i]) > lightness(r[i - 1]));
    assert.equal(r[2], c, 'base colour sits at the base step');
  }
});

test('render gives the requested size, outline and passes, and leaves the spec alone', () => {
  const spec = { size: 32, materials: { a: { color: '#63c74d' } }, shapes: [{ m: 'a', circle: [16, 16, 10] }] };
  const before = JSON.stringify(spec);
  const r = render(spec);
  assert.equal(r.image.width, 32);
  assert.deepEqual(Object.keys(r.passes), ['silhouette', 'flat', 'lit', 'final']);
  const opaque = (x, y) => r.image.data[(y * 32 + x) * 4 + 3] > 0;
  assert.ok(opaque(16, 16) && !opaque(0, 0));
  assert.equal(JSON.stringify(spec), before);
  // lit side lighter than shadow side
  const L = (x, y) => { const o = (y * 32 + x) * 4; return r.image.data[o] + r.image.data[o + 1] + r.image.data[o + 2]; };
  assert.ok(L(11, 11) > L(21, 21));
});

test('1px lines step without L-corners', () => {
  const pts = pixelLine([[0, 0], [7, 3]]);
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], c = pts[i + 1];
    assert.ok(!(a[0] !== c[0] && a[1] !== c[1] && Math.abs(a[0] - c[0]) === 1 && Math.abs(a[1] - c[1]) === 1 && (a[0] === pts[i][0] || a[1] === pts[i][1]) && (c[0] === pts[i][0] || c[1] === pts[i][1])));
  }
});

test('every recipe renders', () => {
  for (const name of Object.keys(RECIPES)) {
    const p = name === 'item' ? { kind: 'sword' } : name === 'effect' ? { kind: 'slash' } : name === 'ui' ? { kind: 'button' } : {};
    const r = render(recipe(name, p));
    assert.ok(r.image.data.some((v, i) => i % 4 === 3 && v), name);
  }
});

test('dual-grid tiles continue across tile edges', () => {
  const ts = tileset({ size: 16, upper: { color: '#63c74d' }, lower: { color: '#b86f50' }, variants: 0, rough: 0.3 });
  assert.equal(ts.tiles.length, 16);
  const img = preview(ts.tiles, 16, { cols: 10, rows: 8 });
  const up = new Set(ts.materials.upper);
  const isUp = (x, y) => { const o = (y * img.width + x) * 4; return up.has('#' + [0, 1, 2].map((k) => img.data[o + k].toString(16).padStart(2, '0')).join('')); };
  let jumps = 0, n = 0;
  for (let y = 0; y < img.height; y++) for (let x = 15; x < img.width - 1; x += 16) { n++; if (isUp(x, y) !== isUp(x + 1, y) && isUp(x - 1, y) === isUp(x, y) && isUp(x + 1, y) === isUp(x + 2, y)) jumps++; }
  assert.ok(jumps / n < 0.08, `edge breaks at ${jumps}/${n} boundary pixels`);
});

test('animations give the right frame counts', () => {
  const a = animate(recipe('humanoid'), ['idle', 'walk', 'attack', 'hurt', 'death']);
  assert.deepEqual(Object.values(a.actions).map((x) => x.frames.length), [4, 4, 4, 2, 5]);
  assert.equal(a.rig, 'biped');
});

test('hook flags hand-made sprites in a game project, not Pixelwright ones', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-'));
  execFileSync('node', [BIN, 'start', 'fantasy rpg'], { cwd: dir, env: { ...process.env, PIXELWRIGHT_HOME: path.join(dir, '.home') } });
  fs.writeFileSync(path.join(dir, 'a.pw.json'), JSON.stringify(recipe('slime')));
  execFileSync('node', [BIN, 'draw', 'a.pw.json', '--out', 'art/a.png'], { cwd: dir, env: { ...process.env, PIXELWRIGHT_HOME: path.join(dir, '.home') } });
  let r = spawnSync('node', [BIN, 'hook'], { input: JSON.stringify({ cwd: dir }) });
  assert.equal(r.status, 0, r.stderr?.toString());
  fs.copyFileSync(path.join(dir, 'art/a.png'), path.join(dir, 'art/b.png'));
  fs.appendFileSync(path.join(dir, 'art/b.png'), Buffer.from([0]));
  r = spawnSync('node', [BIN, 'hook'], { input: JSON.stringify({ cwd: dir }) });
  assert.equal(r.status, 2);
  assert.match(r.stderr.toString(), /art\/b\.png/);
  r = spawnSync('node', [BIN, 'hook'], { input: JSON.stringify({ cwd: dir }) });
  assert.equal(r.status, 0, 'flags each file once');
});

test('look sheet: close-ups find face and held items, diff counts changes, scene renders', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const { render } = await import('../lib/engine.mjs');
  const { lookSheet, diff } = await import('../lib/look.mjs');
  const spec = JSON.parse(fs.readFileSync(new URL('../examples/testset/hero-a.pw.json', import.meta.url), 'utf8'));
  const r = render(spec, { palette: 'endesga-32', hideParts: ['fx'] });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-look-'));
  const a = lookSheet({ image: r.image, root, name: 'k', pixelPart: r.pixelPart, pixelMat: r.pixelMat, spec });
  assert.ok(a.notes.some((n) => n.startsWith('face')) && a.notes.some((n) => n.startsWith('shield')), a.notes.join('|'));
  assert.equal(a.pass, 1);
  const b2 = { ...r.image, data: Uint8Array.from(r.image.data) }; b2.data[(17 * 32 + 15) * 4] ^= 0xff;
  assert.equal(diff(r.image, b2).recoloured.length, 1);
  const b = lookSheet({ image: b2, root, name: 'k', spec });
  assert.equal(b.pass, 2);
  assert.ok(b.notes.some((n) => /1 px changed/.test(n)));
});
