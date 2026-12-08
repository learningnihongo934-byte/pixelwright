#!/usr/bin/env node
// Pixelwright MCP server (stdio JSON-RPC, no dependencies).
import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import * as O from '../lib/ops.mjs';

const VERSION = JSON.parse(fs.readFileSync(new URL('../.claude-plugin/plugin.json', import.meta.url))).version;

const INSTRUCTIONS = `Pixelwright is how Claude draws pixel art. Never place sprite pixels by hand in a script; describe the sprite as a spec and let pw_draw render it in passes, then look at the sheet and refine.
Workflow for every sprite:
1. pw_library with the subject (reuse what the user picked before), pw_refs to study references if useful.
2. Start from pw_recipe (humanoid, slime, bat, beast, ghost, item, effect, ui) or write shapes yourself (circle, ellipse, rect, poly, path, line, rows).
3. pw_draw. Look hard at the sheet: silhouette first, then light, then details. Fix one thing per pass, using the pixel coordinates on the grid. Repeat until the metrics pass AND it looks like commercial pixel art, max 6 passes.
4. Draw 2-3 genuinely different finalists, call pw_finalists, send the sheet to the user, and pw_pick their choice.
Animation: pw_animate on the sprite's .pw.json. Terrain: pw_tiles. Read the pixelwright skill for the craft rules.`;

const txt = (text) => ({ type: 'text', text });
const img = (file) => ({ type: 'image', data: fs.readFileSync(file).toString('base64'), mimeType: 'image/png' });
const CWD = { type: 'string', description: 'Project folder (default: the session folder)' };
const SPEC = { description: 'Sprite spec object, JSON string, or path to a .pw.json file' };

const TOOLS = {
  pw_start: { description: 'Set up a project: writes pixelwright.json with a palette picked for the game (or the one you pass), sprite size, facing directions and outline style.', input: { description: { type: 'string' }, palette: { type: 'string' }, size: { type: 'number', enum: [16, 32] }, directions: { type: 'number', enum: [1, 4, 8] }, outline: { type: 'string', enum: ['selective', 'dark', 'color', 'inner', 'none'] }, art: { type: 'string', description: 'Folder for sprites (default art)' }, cwd: CWD }, run: O.start },
  pw_palette: { description: 'List palettes, or show one with the ramps it gives common materials.', input: { name: { type: 'string' } }, run: O.palette },
  pw_recipe: { description: 'Get a starting spec from a recipe (list them by calling with no name). Renders it so you can see the base before refining.', input: { name: { type: 'string' }, params: { type: 'object' }, out: { type: 'string', description: 'Optional .pw.json path to save the spec' }, cwd: CWD }, run: O.recipeOp },
  pw_draw: {
    description: 'Render a sprite spec in passes (silhouette, flat, lit, final), write the PNG + its .pw.json, and return the review sheet (zoom with coordinate grid, passes, values, problems, 1x/2x/4x on three backgrounds, references). Call again after each fix.',
    input: { spec: SPEC, out: { type: 'string', description: 'PNG path (default art/<name>.png)' }, refs: { type: 'array', items: { type: 'string' }, description: 'Reference images to show beside it' }, ref_subject: { type: 'string', description: 'Show references saved under this subject' }, export_scale: { type: 'number', description: 'Also write an upscaled copy (e.g. 4)' }, kind: { type: 'string', enum: ['sprite', 'tile', 'ui'] }, cwd: CWD },
    required: ['spec'], run: O.draw,
  },
  pw_animate: { description: 'Animate a sprite from its spec parts: idle, walk, attack, hurt, death (or a subset / custom actions). Writes a sprite sheet + JSON and returns frames with onion skins.', input: { spec: SPEC, actions: { type: 'array', items: { type: 'string' } }, out: { type: 'string' }, cwd: CWD }, required: ['spec'], run: O.animateFile },
  pw_tiles: {
    description: 'Make an auto-tiling terrain set (dual-grid, 16 tiles + fill variants) for an upper terrain over a lower one, with a preview map. Or fill_only for repeating fill tiles.',
    input: { name: { type: 'string' }, upper: { type: 'object', description: '{color, texture?: speckle|grass|dirt|cobble|stone|bricks|planks|wood|leaves|scales|water|sand, steps?}' }, lower: { type: 'object' }, face: { type: 'object', description: 'Cliff face material for style raised' }, style: { type: 'string', enum: ['flat', 'raised'] }, size: { type: 'number' }, rough: { type: 'number', description: 'Edge raggedness 0-0.6' }, seed: { type: 'number' }, variants: { type: 'number' }, rim: { type: 'boolean' }, fill_only: { type: 'boolean' }, palette: { type: 'string' }, out: { type: 'string' }, cwd: CWD },
    required: ['upper'], run: O.tilesOp,
  },
  pw_critique: { description: 'Review any PNG sprite: metrics and a review sheet.', input: { file: { type: 'string' }, palette: { type: 'string' }, kind: { type: 'string', enum: ['sprite', 'tile', 'ui'] }, refs: { type: 'array', items: { type: 'string' } }, cwd: CWD }, required: ['file'], run: O.critiqueFile },
  pw_refs: { description: 'Collect and view reference images for a subject (URLs or files). Study only: technique, never copied pixels.', input: { subject: { type: 'string' }, add: { type: 'array', items: { type: 'string' } }, cwd: CWD }, required: ['subject'], run: O.refs },
  pw_finalists: { description: 'Put 2-3 finished variants side by side (A/B/C, zoomed and in game on three backgrounds) for the user to pick.', input: { files: { type: 'array', items: { type: 'string' } }, name: { type: 'string' }, cwd: CWD }, required: ['files'], run: O.finalists },
  pw_pick: { description: "Record the user's pick in the craft library (art + spec + their reason), and optionally copy it to its final path.", input: { file: { type: 'string' }, subject: { type: 'string' }, note: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, dest: { type: 'string' }, cwd: CWD }, required: ['file', 'subject'], run: O.pick },
  pw_library: { description: 'Search the craft library: sprites the user picked before, with their specs and notes. Check it before drawing a subject.', input: { query: { type: 'string' }, limit: { type: 'number' } }, run: O.library },
};

function send(msg) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n'); }
const schema = (t) => ({ type: 'object', properties: t.input || {}, ...(t.required ? { required: t.required } : {}) });

async function handle({ id, method, params }) {
  if (method === 'initialize') return send({ id, result: { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'pixelwright', version: VERSION }, instructions: INSTRUCTIONS } });
  if (method === 'tools/list') return send({ id, result: { tools: Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.description, inputSchema: schema(t) })) } });
  if (method === 'tools/call') {
    const tool = TOOLS[params?.name];
    if (!tool) return send({ id, error: { code: -32602, message: `Unknown tool ${params?.name}` } });
    try {
      const a = params.arguments || {};
      const cwd = path.resolve(a.cwd || process.cwd());
      const out = await tool.run(a, cwd);
      return send({ id, result: { content: [txt(out.text), ...(out.images || []).map(img)] } });
    } catch (e) {
      return send({ id, result: { content: [txt(`Error: ${e.message}`)], isError: true } });
    }
  }
  if (method === 'ping') return send({ id, result: {} });
  if (id !== undefined) send({ id, error: { code: -32601, message: `Method not found: ${method}` } });
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => { let m; try { m = JSON.parse(line); } catch { return; } handle(m).catch((e) => console.error('pixelwright:', e)); });
rl.on('close', () => process.exit(0));
