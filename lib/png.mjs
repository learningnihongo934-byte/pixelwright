// Minimal PNG codec, no dependencies. Decodes 8-bit greyscale, RGB, RGBA,
// grey+alpha and palette images (non-interlaced and Adam7), 16-bit by dropping
// the low byte. Encodes RGBA8. Images are { width, height, data: Uint8Array RGBA }.
import zlib from 'node:zlib';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

export function decodePNG(buf) {
  if (!buf.subarray(0, 8).equals(SIG)) throw new Error('not a PNG');
  let p = 8, ihdr, plte, trns;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8);
    const body = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') ihdr = { w: body.readUInt32BE(0), h: body.readUInt32BE(4), depth: body[8], ct: body[9], il: body[12] };
    else if (type === 'PLTE') plte = body;
    else if (type === 'tRNS') trns = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  const { w, h, depth, ct, il } = ihdr;
  const chans = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct];
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = Math.max(1, (chans * depth) >> 3);
  const out = new Uint8Array(w * h * 4);
  let off = 0;

  const pass = (x0, y0, dx, dy) => {
    const pw = Math.ceil((w - x0) / dx), ph = Math.ceil((h - y0) / dy);
    if (pw <= 0 || ph <= 0) return;
    const stride = Math.ceil((pw * chans * depth) / 8);
    let prev = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      const f = raw[off++];
      const line = new Uint8Array(raw.subarray(off, off + stride));
      off += stride;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
        let v = line[i];
        if (f === 1) v += a;
        else if (f === 2) v += b;
        else if (f === 3) v += (a + b) >> 1;
        else if (f === 4) {
          const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
          v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        line[i] = v & 255;
      }
      prev = line;
      for (let x = 0; x < pw; x++) {
        const sample = (ch) => {
          if (depth === 8) return line[x * chans + ch];
          if (depth === 16) return line[(x * chans + ch) * 2];
          const bit = (x * chans + ch) * depth, byte = line[bit >> 3];
          const v = (byte >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
          return ct === 3 ? v : Math.round((v * 255) / ((1 << depth) - 1));
        };
        const o = ((y0 + y * dy) * w + (x0 + x * dx)) * 4;
        let r, g, bl, al = 255;
        if (ct === 0) { r = g = bl = sample(0); if (trns && depth <= 8 && r === trns[1]) al = 0; }
        else if (ct === 2) { r = sample(0); g = sample(1); bl = sample(2); }
        else if (ct === 3) { const i = sample(0); r = plte[i * 3]; g = plte[i * 3 + 1]; bl = plte[i * 3 + 2]; al = trns && i < trns.length ? trns[i] : 255; }
        else if (ct === 4) { r = g = bl = sample(0); al = sample(1); }
        else { r = sample(0); g = sample(1); bl = sample(2); al = sample(3); }
        out[o] = r; out[o + 1] = g; out[o + 2] = bl; out[o + 3] = al;
      }
    }
  };
  if (il) for (const [x0, y0, dx, dy] of [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]) pass(x0, y0, dx, dy);
  else pass(0, 0, 1, 1);
  return { width: w, height: h, data: out };
}

function chunk(type, body) {
  const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
  const tb = Buffer.concat([Buffer.from(type, 'latin1'), body]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(tb));
  return Buffer.concat([len, tb, crc]);
}

export function encodePNG({ width, height, data }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const stride = width * 4, raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(data.buffer, data.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Reads PNG directly; other formats (jpg, webp, heic, tiff, gif) go through macOS sips.
export function readImage(file) {
  const buf = fs.readFileSync(file);
  if (buf.subarray(0, 8).equals(SIG)) return decodePNG(buf);
  const tmp = path.join(os.tmpdir(), `gesso-${process.pid}-${Date.now()}.png`);
  try {
    execFileSync('sips', ['-s', 'format', 'png', file, '--out', tmp], { stdio: 'ignore' });
    return decodePNG(fs.readFileSync(tmp));
  } catch {
    throw new Error(`can't read ${file}: only PNG works without macOS sips`);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

export function writeImage(file, img) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, encodePNG(img));
}

export const blank = (width, height, rgba = [0, 0, 0, 0]) => {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { width, height, data };
};

// Box-filter downscale so big screenshots stay fast to analyse.
export function shrink(img, maxSide = 512) {
  const s = Math.max(img.width, img.height) / maxSide;
  if (s <= 1) return img;
  const w = Math.max(1, Math.round(img.width / s)), h = Math.max(1, Math.round(img.height / s));
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor(x * s), x1 = Math.min(img.width, Math.floor((x + 1) * s));
    const y0 = Math.floor(y * s), y1 = Math.min(img.height, Math.floor((y + 1) * s));
    const acc = [0, 0, 0, 0]; let n = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
      const o = (yy * img.width + xx) * 4;
      for (let c = 0; c < 4; c++) acc[c] += img.data[o + c];
      n++;
    }
    for (let c = 0; c < 4; c++) out[(y * w + x) * 4 + c] = Math.round(acc[c] / Math.max(1, n));
  }
  return { width: w, height: h, data: out };
}
