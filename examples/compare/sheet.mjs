// Side-by-side: Pixeter only vs Pixeter + Gesso fix vs Pixelwright. Scores are Gesso check on one Endesga 32 bible.
import { Canvas } from '../../lib/canvas.mjs';
import { readImage, writeImage } from '../../lib/png.mjs';
const dir = new URL('.', import.meta.url).pathname;
const cols = [['PIXETER ONLY', 'pixeter'], ['PIXETER + GESSO FIX', 'gesso'], ['PIXELWRIGHT', 'pixelwright']];
const rows = [['KNIGHT 32PX', 'knight', [46, 74, 92]], ['SLIME 32PX', 'slime', [65, 64, 100]], ['SWORD 16PX', 'sword', [82, 70, 100]]];
const CELL = 224, PAD = 24, LEFT = 150, TOP = 70, W = LEFT + cols.length * (CELL + PAD) + PAD, H = TOP + rows.length * (CELL + 54) + 30;
const c = new Canvas(W, H, '#f4f1ea');
c.text(PAD, 18, 'SAME SPRITES THREE WAYS - GESSO SCORE OUT OF 100', '#222222', 3);
cols.forEach(([t], i) => c.text(LEFT + PAD + i * (CELL + PAD), TOP - 22, t, '#222222', 2));
rows.forEach(([label, f, sc], r) => {
  const y = TOP + r * (CELL + 54);
  c.text(PAD, y + CELL / 2 - 6, label, '#222222', 2);
  cols.forEach(([, d], i) => {
    const x = LEFT + PAD + i * (CELL + PAD), img = readImage(`${dir}${d}/${f}.png`), s = Math.floor(CELL / img.width);
    c.checker(x, y, CELL, CELL, 8); c.frame(x - 1, y - 1, CELL + 2, CELL + 2, '#bbb5a8');
    c.blit(img, x + (CELL - img.width * s) / 2, y + (CELL - img.height * s) / 2, s);
    c.blit(img, x + CELL - img.width - 4, y + CELL - img.height - 4, 1);
    c.text(x, y + CELL + 10, String(sc[i]), sc[i] >= 90 ? '#3e8948' : '#a22633', 3);
  });
});
writeImage(`${dir}compare.png`, c.img);
console.log('wrote', `${dir}compare.png`, W, H);
