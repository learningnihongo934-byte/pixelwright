// Renders the test-set contact sheet and the site images from examples/testset.
import fs from 'node:fs';
import path from 'node:path';
import { readImage, writeImage, blank } from '../lib/png.mjs';
import { Canvas } from '../lib/canvas.mjs';
import { render } from '../lib/engine.mjs';

const T = new URL('./testset/', import.meta.url).pathname;
const SITE = new URL('../site/img/', import.meta.url).pathname;
fs.mkdirSync(SITE, { recursive: true });
const art = (f) => readImage(path.join(T, 'art', f));

// contact sheet of the whole test set
const rows = [
  ['HEROES', ['hero-a.png', 'hero-b.png', 'hero-c.png'], 6],
  ['MONSTERS', ['slime.png', 'bat.png', 'ghost.png'], 6],
  ['ITEMS 16PX', ['sword', 'potion', 'shield', 'key', 'coin', 'gem', 'chest', 'heart', 'staff', 'apple'].map((k) => `items/${k}.png`), 6],
  ['EFFECTS', ['slash', 'burst', 'fireball', 'sparkle'].map((k) => `fx/${k}.png`), 5],
];
const c = new Canvas(1200, 1150, '#f2efe6');
let y = 24;
for (const [label, files, s] of rows) {
  c.text(24, y, label, '#3b3a45', 3); y += 30;
  let x = 24, h = 0;
  for (const f of files) {
    const im = art(f);
    if (x + im.width * s > 1176) { x = 24; y += h + 16; h = 0; }
    c.blit(im, x, y, s); x += im.width * s + 18; h = Math.max(h, im.height * s);
  }
  y += h + 30;
}
c.text(24, y, 'TERRAIN', '#3b3a45', 3); y += 30;
const tiles = [art('tiles-grass-dirt.png'), art('tiles-grass-water.png')];
let x = 24;
for (const t of tiles) { c.blit(t, x, y, 3); x += t.width * 3 + 24; }
writeImage(path.join(T, 'testset-sheet.png'), c.img);

// site images (the page scales them with image-rendering: pixelated)
for (const f of ['hero-a', 'hero-b', 'hero-c', 'slime', 'bat', 'ghost']) writeImage(path.join(SITE, `${f}.png`), art(`${f}.png`));
for (const k of ['sword', 'potion', 'shield', 'key', 'coin', 'gem', 'chest', 'heart', 'staff', 'apple']) writeImage(path.join(SITE, `item-${k}.png`), art(`items/${k}.png`));
for (const k of ['slash', 'burst', 'fireball', 'sparkle']) writeImage(path.join(SITE, `fx-${k}.png`), art(`fx/${k}.png`));
for (const f of ['hero-a-sheet', 'slime-sheet', 'bat-sheet']) { writeImage(path.join(SITE, `${f}.png`), art(`${f}.png`)); fs.copyFileSync(path.join(T, 'art', `${f}.json`), path.join(SITE, `${f}.json`)); }
// passes strip for the knight
const spec = JSON.parse(fs.readFileSync(path.join(T, 'hero-a.pw.json'), 'utf8'));
const r = render(spec, { hideParts: ['fx'] });
const strip = blank(32 * 4 + 6 * 3, 32);
['silhouette', 'flat', 'lit', 'final'].forEach((k, i) => { const im = r.passes[k]; for (let yy = 0; yy < 32; yy++) strip.data.set(im.data.subarray(yy * 128, (yy + 1) * 128), (yy * strip.width + i * 38) * 4); });
writeImage(path.join(SITE, 'passes.png'), strip);
// terrain preview maps
for (const n of ['grass-dirt', 'grass-water']) {
  const rev = path.join(T, '.pixelwright', 'sheets', `tiles-${n}-review.png`);
  if (fs.existsSync(rev)) fs.copyFileSync(rev, path.join(SITE, `tiles-${n}-review.png`));
  writeImage(path.join(SITE, `tiles-${n}.png`), art(`tiles-${n}.png`));
}
console.log('showcase: wrote', path.join(T, 'testset-sheet.png'), 'and site/img');
