// Project settings (pixelwright.json), the made-by-Pixelwright registry the
// hook checks, the craft library (~/.pixelwright/library) and references.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { pickPalette, PALETTES } from './ramps.mjs';
import { readImage, writeImage } from './png.mjs';

export const HOME = process.env.PIXELWRIGHT_HOME || path.join(os.homedir(), '.pixelwright');
export const LIB = path.join(HOME, 'library');
export const REFS = path.join(HOME, 'refs');

export function findRoot(from = process.cwd()) {
  let d = path.resolve(from);
  for (let i = 0; i < 20; i++) {
    if (fs.existsSync(path.join(d, 'pixelwright.json'))) return d;
    const up = path.dirname(d); if (up === d) return null; d = up;
  }
  return null;
}

export function loadProject(from) {
  const root = findRoot(from);
  if (!root) return { root: null, config: { palette: 'endesga-32', size: 32, directions: 4, outline: 'selective', light: [-1, -1] } };
  return { root, config: { palette: 'endesga-32', size: 32, directions: 4, outline: 'selective', light: [-1, -1], ...JSON.parse(fs.readFileSync(path.join(root, 'pixelwright.json'), 'utf8')) } };
}

export function startProject(dir, { description = '', palette, size = 32, directions = 4, outline = 'selective', light = [-1, -1], art = 'art' } = {}) {
  const pal = palette || pickPalette(description);
  if (!PALETTES[pal] && pal !== 'free') throw new Error(`unknown palette ${pal}`);
  const config = { name: path.basename(path.resolve(dir)), description, palette: pal, size, directions, outline, light, art };
  fs.writeFileSync(path.join(dir, 'pixelwright.json'), JSON.stringify(config, null, 2) + '\n');
  return config;
}

const sha = (buf) => crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16);
export const hashFile = (f) => sha(fs.readFileSync(f));

// Every PNG Pixelwright writes is registered so the hook knows it was drawn properly.
export function writeArt(file, img, root = findRoot(path.dirname(file)) || path.dirname(path.resolve(file))) {
  writeImage(file, img);
  const reg = path.join(root, '.pixelwright', 'made.json');
  let made = {}; try { made = JSON.parse(fs.readFileSync(reg, 'utf8')); } catch {}
  made[path.relative(root, path.resolve(file))] = hashFile(file);
  fs.mkdirSync(path.dirname(reg), { recursive: true });
  fs.writeFileSync(reg, JSON.stringify(made, null, 1));
  return file;
}

export function madeSet(root) {
  try { return new Set(Object.values(JSON.parse(fs.readFileSync(path.join(root, '.pixelwright', 'made.json'), 'utf8')))); } catch { return new Set(); }
}

// ---------- craft library -------------------------------------------------
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'piece';

export function saveToLibrary({ subject, file, spec = null, note = '', tags = [], size = null, project = '' }) {
  const id = `${slug(subject)}-${Date.now().toString(36)}`;
  const dir = path.join(LIB, id);
  fs.mkdirSync(dir, { recursive: true });
  const img = readImage(file);
  writeImage(path.join(dir, 'art.png'), img);
  if (spec) fs.writeFileSync(path.join(dir, 'spec.json'), JSON.stringify(spec, null, 1));
  const entry = { id, subject, note, tags, size: size || [img.width, img.height], project, saved: new Date().toISOString() };
  fs.writeFileSync(path.join(dir, 'entry.json'), JSON.stringify(entry, null, 2));
  return entry;
}

export function searchLibrary(query = '', limit = 8) {
  if (!fs.existsSync(LIB)) return [];
  const words = String(query).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const entries = fs.readdirSync(LIB).map((id) => { try { return { ...JSON.parse(fs.readFileSync(path.join(LIB, id, 'entry.json'), 'utf8')), dir: path.join(LIB, id) }; } catch { return null; } }).filter(Boolean);
  const score = (e) => { const hay = `${e.subject} ${e.note} ${e.tags.join(' ')}`.toLowerCase(); return words.reduce((s, w) => s + (hay.includes(w) ? 1 : 0), 0); };
  return entries.map((e) => ({ e, s: words.length ? score(e) : 1 })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || b.e.saved.localeCompare(a.e.saved)).slice(0, limit).map((x) => x.e);
}

// ---------- references (study only: never copied into output) --------------
export async function addReference(src, subject = 'misc') {
  const dir = path.join(REFS, slug(subject));
  fs.mkdirSync(dir, { recursive: true });
  let buf;
  if (/^https?:\/\//.test(src)) {
    const res = await fetch(src, { headers: { 'user-agent': 'pixelwright/0.1 (reference study)' } });
    if (!res.ok) throw new Error(`${src}: HTTP ${res.status}`);
    buf = Buffer.from(await res.arrayBuffer());
  } else buf = fs.readFileSync(src);
  const tmp = path.join(dir, `${sha(buf)}${path.extname(new URL(src, 'file:///').pathname) || '.png'}`);
  fs.writeFileSync(tmp, buf);
  const img = readImage(tmp);
  const out = tmp.replace(/\.[a-z]+$/i, '.png');
  writeImage(out, img);
  if (out !== tmp) fs.rmSync(tmp, { force: true });
  return out;
}

export function listReferences(subject) {
  const dir = path.join(REFS, slug(subject));
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.png')).map((f) => path.join(dir, f));
}
