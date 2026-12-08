// Tiny raster canvas for review sheets: rects, a 3x5 pixel font, nearest-neighbour blits.
import { rgb } from './color.mjs';
import { blank, shrink } from './png.mjs';

const G = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111', F: '111100110100100',
  G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010', K: '101101110101101', L: '100100100100111',
  M: '101111111101101', N: '110101101101101', O: '010101101101010', P: '110101110100100', Q: '010101101110011', R: '110101110101101',
  S: '011100010001110', T: '111010010010010', U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101',
  Y: '101101010010010', Z: '111001010100111', 0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
  4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001110',
  '.': '000000000000010', '-': '000000111000000', ':': '000010000010000', '/': '001001010100100', '%': '101001010100101', ' ': '000000000000000', x: '000101010101000', '+': '000010111010000',
};

export class Canvas {
  constructor(w, h, bg = '#f4f1ea') { this.img = blank(w, h, [...rgb(bg), 255]); }
  get w() { return this.img.width; }
  get h() { return this.img.height; }
  px(x, y, c, a = 255) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const o = (y * this.w + x) * 4, d = this.img.data, t = a / 255;
    d[o] = d[o] * (1 - t) + c[0] * t; d[o + 1] = d[o + 1] * (1 - t) + c[1] * t; d[o + 2] = d[o + 2] * (1 - t) + c[2] * t; d[o + 3] = 255;
  }
  rect(x, y, w, h, hexC, a = 255) { const c = rgb(hexC); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c, a); }
  frame(x, y, w, h, hexC) { this.rect(x, y, w, 1, hexC); this.rect(x, y + h - 1, w, 1, hexC); this.rect(x, y, 1, h, hexC); this.rect(x + w - 1, y, 1, h, hexC); }
  checker(x, y, w, h, s = 4) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, ((i / s) ^ (j / s)) & 1 ? [220, 216, 208] : [238, 235, 228]); }
  text(x, y, str, hexC = '#222222', s = 2) {
    const c = rgb(hexC);
    [...String(str).toUpperCase()].forEach((ch, k) => {
      const g = G[ch] ?? G[' '];
      for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (g[j * 3 + i] === '1') for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) this.px(x + (k * 4 + i) * s + a, y + j * s + b, c);
    });
    return x + String(str).length * 4 * s;
  }
  // Draws img scaled by integer s (nearest) with an optional per-pixel map.
  blit(img, x, y, s = 1, map) {
    for (let j = 0; j < img.height; j++) for (let i = 0; i < img.width; i++) {
      const o = (j * img.width + i) * 4;
      let c = [img.data[o], img.data[o + 1], img.data[o + 2]], a = img.data[o + 3];
      if (map) [c, a] = map(c, a, i, j);
      if (!a) continue;
      for (let b = 0; b < s; b++) for (let q = 0; q < s; q++) this.px(x + i * s + q, y + j * s + b, c, a);
    }
  }
  // Smooth fit for photos/screens.
  fit(img, x, y, maxW, maxH) {
    const sc = Math.min(maxW / img.width, maxH / img.height);
    const sm = shrink(img, Math.max(1, Math.round(Math.max(img.width, img.height) * Math.min(1, sc))));
    for (let j = 0; j < sm.height; j++) for (let i = 0; i < sm.width; i++) {
      const o = (j * sm.width + i) * 4; this.px(x + i, y + j, [sm.data[o], sm.data[o + 1], sm.data[o + 2]], sm.data[o + 3]);
    }
    return { w: sm.width, h: sm.height };
  }
}

const grey = (c) => { const l = Math.round(oklab(...c)[0] * 255); return [l, l, l]; };
