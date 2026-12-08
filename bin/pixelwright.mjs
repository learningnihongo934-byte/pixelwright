#!/usr/bin/env node
// pixelwright CLI: the same operations as the MCP tools, plus the hook.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as O from '../lib/ops.mjs';

const HELP = `pixelwright: draw pixel art in passes and review it

  pixelwright start "<game description>" [--palette p] [--size 16|32]
  pixelwright draw <spec.pw.json> [--out art/x.png] [--export 4]
  pixelwright recipe [name] [--params '{"view":"side"}'] [--out x.pw.json]
  pixelwright animate <spec.pw.json> [--actions idle,walk] [--out art/x-sheet.png]
  pixelwright tiles --upper '{"color":"#63c74d","texture":"grass"}' --lower '{"color":"#b86f50","texture":"dirt"}' [--style raised]
  pixelwright critique <file.png>
  pixelwright finalists <a.png> <b.png> [c.png] [--name hero]
  pixelwright pick <file.png> --subject "knight" [--note "why"]
  pixelwright library [query]
  pixelwright palette [name]
  pixelwright hook            (Claude Code PostToolUse hook; reads JSON on stdin)`;

function args(argv) {
  const pos = [], o = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) { const k = argv[i].slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; o[k] = v; } else pos.push(argv[i]);
  }
  return { pos, o };
}
const json = (v) => (typeof v === 'string' && /^[[{]/.test(v.trim()) ? JSON.parse(v) : v);

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { pos, o } = args(rest);
  const cwd = process.cwd();
  let r;
  switch (cmd) {
    case 'start': r = O.start({ description: pos.join(' '), palette: o.palette, size: o.size && +o.size, directions: o.directions && +o.directions }, cwd); break;
    case 'draw': r = O.draw({ spec: pos[0], out: o.out, export_scale: o.export && +o.export }, cwd); break;
    case 'recipe': r = O.recipeOp({ name: pos[0], params: json(o.params) || {}, out: o.out }, cwd); break;
    case 'animate': r = O.animateFile({ spec: pos[0], actions: o.actions ? String(o.actions).split(',') : null, out: o.out }, cwd); break;
    case 'tiles': r = O.tilesOp({ name: o.name, upper: json(o.upper), lower: json(o.lower), face: json(o.face), style: o.style, size: o.size && +o.size, out: o.out, fill_only: !!o['fill-only'] }, cwd); break;
    case 'critique': r = O.critiqueFile({ file: pos[0] }, cwd); break;
    case 'finalists': r = O.finalists({ files: pos, name: o.name }, cwd); break;
    case 'pick': r = O.pick({ file: pos[0], subject: o.subject, note: o.note, dest: o.dest }, cwd); break;
    case 'library': r = O.library({ query: pos.join(' ') }, cwd); break;
    case 'palette': r = O.palette({ name: pos[0] }, cwd); break;
    case 'hook': return hook();
    default: console.log(HELP); return;
  }
  console.log(r.text);
  for (const f of r.images || []) console.log(`sheet: ${f}`);
}

// ---------- hook: sprites must come from Pixelwright ------------------------
const SKIP_DIRS = new Set(['node_modules', '.git', '.pixelwright', '.gesso', 'dist', 'build', '.wrangler', '.next', '.cache', 'vendor', 'Library', 'build.noindex', 'dist.noindex']);
const SKIP_NAMES = /(icon|favicon|og|apple-touch|logo|screenshot|shot|preview|cover|banner|thumb|sheet-review)/i;

function isGameProject(root) {
  const has = (f) => fs.existsSync(path.join(root, f));
  if (['pixelwright.json', 'gesso.json', 'project.godot', 'default.project.json'].some(has)) return true;
  try { const p = fs.readFileSync(path.join(root, 'package.json'), 'utf8'); if (/"(phaser|pixi\.js|kaplay|kaboom|excalibur|three|littlejsengine)"/.test(p)) return true; } catch {}
  try { const h = fs.readFileSync(path.join(root, 'index.html'), 'utf8'); if (/<canvas/i.test(h)) return true; } catch {}
  return false;
}

function projectRoot(cwd) {
  let d = cwd;
  for (let i = 0; i < 12; i++) {
    if (['pixelwright.json', 'gesso.json', 'package.json', 'project.godot', 'default.project.json', '.git'].some((f) => fs.existsSync(path.join(d, f)))) return d;
    const up = path.dirname(d); if (up === d) break; d = up;
  }
  return cwd;
}

function pngSize(f) {
  try { const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(24); fs.readSync(fd, b, 0, 24, 0); fs.closeSync(fd); if (b.readUInt32BE(12) !== 0x49484452) return null; return [b.readUInt32BE(16), b.readUInt32BE(20)]; } catch { return null; }
}

function recentPngs(root, since) {
  const out = [];
  const walk = (d, depth) => {
    if (depth > 7) return;
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name.startsWith('.') && e.isDirectory()) continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(f, depth + 1); continue; }
      if (!/\.png$/i.test(e.name) || SKIP_NAMES.test(e.name)) continue;
      try { if (fs.statSync(f).mtimeMs >= since) out.push(f); } catch {}
    }
  };
  walk(root, 0);
  return out;
}

function hook() {
  let input = '';
  process.stdin.on('data', (c) => (input += c));
  process.stdin.on('end', () => {
    let ev = {}; try { ev = JSON.parse(input); } catch {}
    const cwd = ev.cwd || process.cwd();
    const root = projectRoot(cwd);
    if (process.env.PIXELWRIGHT_HOOK === 'off' || !isGameProject(root)) process.exit(0);
    const sinceMs = Date.now() - 1000 * 120;
    const made = new Set();
    try { Object.values(JSON.parse(fs.readFileSync(path.join(root, '.pixelwright', 'made.json'), 'utf8'))).forEach((h) => made.add(h)); } catch {}
    const flaggedFile = path.join(root, '.pixelwright', 'flagged.json');
    let flagged = {}; try { flagged = JSON.parse(fs.readFileSync(flaggedFile, 'utf8')); } catch {}
    const bad = [];
    for (const f of recentPngs(root, sinceMs)) {
      const s = pngSize(f); if (!s) continue;
      const [w, h] = s;
      if (Math.max(w, h) > 512 || Math.min(w, h) < 8) continue;
      const hash = crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 16);
      if (made.has(hash) || flagged[hash]) continue;
      flagged[hash] = path.relative(root, f);
      bad.push(`${path.relative(root, f)} (${w}x${h})`);
    }
    if (!bad.length) process.exit(0);
    fs.mkdirSync(path.dirname(flaggedFile), { recursive: true });
    fs.writeFileSync(flaggedFile, JSON.stringify(flagged, null, 1));
    process.stderr.write(`Pixelwright: these sprites were not drawn with Pixelwright:\n  ${bad.join('\n  ')}\nRedraw each one as a spec with pw_draw (start from pw_recipe or the craft library), review the sheet, refine it in passes, then replace the file. If one is not game art (a photo, a screenshot, an icon from a pack), ignore this.\n`);
    process.exit(2);
  });
}

main().catch((e) => { console.error(`pixelwright: ${e.message}`); process.exit(1); });
