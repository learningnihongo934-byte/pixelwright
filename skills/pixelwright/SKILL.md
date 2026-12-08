---
name: pixelwright
description: How Claude draws pixel art (sprites, characters, monsters, items, effects, UI, tilesets, animations) with the Pixelwright tools. Use before making any pixel art or game sprite, and when the Pixelwright hook flags a hand-made sprite.
---

# Pixelwright

You draw pixel art by describing it as a **spec** (vector shapes + materials) and rendering it with `pw_draw`. The engine does the mechanical part perfectly (clean raster, hue-shifted ramps, form lighting, cast shadows, selective outline); you do the art direction: silhouette, proportion, design, and the final hand-placed pixels. You see every pass on two images: the review sheet, and a *look closer* image with close-ups of the face, hands/held items, flagged pixels and changed pixels (absolute coordinates on every cell), before / now / changes against your last pass, and the sprite in a game scene on the project's terrain beside its other sprites. Read the close-ups before judging faces and hands, check the change count matches what you meant to change, and judge the final look in the game scene, not the zoom. Add `"focus": [{"label": "belt", "at": [16, 24]}]` (or `part`, or `rect`) to a spec to zoom somewhere else. Never write PNG sprites pixel by pixel in a script.

## Workflow (every sprite)

1. **Project**: if there's no `pixelwright.json`, call `pw_start` with a one-line description of the game. It picks the palette, so don't fight it. Sizes this tool is built for: 16x16 and 32x32.
2. **Remember**: `pw_library` with the subject. If the user picked something similar before, read its note and start from its spec.
3. **Study**: for a subject you haven't drawn, `pw_refs` with 2-4 reference images (any source, study only). Look at cluster shapes, how few colours they use, how the face reads at 1x. Never copy pixels.
4. **Base**: `pw_recipe` (humanoid, humanoid16, slime, bat, beast, ghost, item, effect, ui), or shapes of your own. Pick the method per subject:
   - shape-building (circles/ellipses/rects): bodies, creatures, round things
   - vector paths (`path` with SVG C/Q curves): hair, capes, leaves, blades, flames, anything flowing
   - `rows` (ASCII pixel rows): faces, tiny icons, 16px details where every pixel is a decision
5. **Passes**: `pw_draw`, then *look at the sheet*. Judge in this order and fix one layer per pass:
   1. silhouette (the SILHOUETTE panel and 1x): is the subject readable as a black shape? Is the pose clear? Does it fill the canvas?
   2. proportions and design: big head for chibi characters (head is 40-50% of the height at 32px), clear shape language, one focal point
   3. colour and light: materials distinct from each other, light from top-left, shadow side darker, a small highlight only where light hits
   4. details and clean-up: eyes, mouth, buckles, glints; remove stray pixels, fix jaggy curves, break banding
   Use the coordinates on the zoom grid to aim fixes (`pixels`, `tones`). Stop when the metrics pass **and** it would not look out of place in a commercial indie game. Max 6 passes.
6. **Finalists**: draw 2-3 *genuinely different* finished versions (different silhouette, palette accent or pose, not a one-pixel tweak), call `pw_finalists`, send the sheet to the user with SendUserFile and ask which one. Small items/tiles in a batch can share one finalist sheet.
7. **Pick**: `pw_pick` the winner with the user's reason as the note. That's how the library learns their taste.

Animation: `pw_animate` on the sprite's `.pw.json` (needs `part` names, see below). Terrain: `pw_tiles`. Review the onion skins and the preview map the same way.

## Spec reference

```json
{
  "name": "knight", "size": 32,            // or [w, h]
  "palette": "endesga-32",                  // default: the project's
  "light": [-1, -1], "lightZ": 1.5,         // light direction (x, y), z = how frontal
  "outline": "selective",                   // selective | dark | color | inner | none
  "mirror": false,                          // true: every shape also drawn mirrored (symmetric front views)
  "cast": 1,                                // cast-shadow length in px (0 = off)
  "materials": {
    "armor": { "color": "#8b9bb4", "shine": true },          // shine: 5 steps, sharper highlight (metal, glass)
    "cloth": { "color": "#0099db", "texture": "speckle", "dither": false },
    "eye":   { "color": "#181425", "flat": true, "tone": 0 }, // flat: one tone, no lighting
    "skin":  { "color": "#e8b796", "steps": 4, "bias": 0 }    // bias shifts the whole material lighter/darker
  },
  "parts": { "body": { "pivot": [16, 25] }, "head": { "parent": "body", "pivot": [16, 18] } },
  "shapes": [
    { "m": "armor", "rect": [10, 17, 12, 9], "r": 2, "form": "cyl", "part": "body" },
    { "m": "skin", "circle": [16, 11, 7], "part": "head" },
    { "m": "cloth", "ellipse": [16, 20, 6, 3], "rot": 20 },
    { "m": "cloth", "poly": [[4, 4], [10, 4], [7, 9]] },
    { "m": "cloth", "path": "M4 28 C4 18 9 9 16 9 C23 9 28 18 28 28 Z" },
    { "m": "armor", "line": [[5, 5], [12, 12]], "w": 2 },          // w 1 = pixel-perfect line
    { "rows": ["..aa..", ".abba."], "at": [10, 4], "key": { "a": "armor", "b": "eye" } },
    { "erase": true, "circle": [10, 10, 2] },                     // cut a hole
    { "m": "cloth", "rect": [8, 20, 16, 2], "only": true }        // only paint over existing pixels (stripes, markings)
  ],
  "tones": [{ "at": [12, 14], "rows": ["3+", "-d"] }],             // manual light: digit = ramp step, + / - relative, h highlight, d darkest
  "pixels": [[13, 12, "eye:0"], [14, 12, "#ffffff"], [3, 3, null]] // final touches: material:tone, palette hex, or null to clear
}
```

Shape options: `z` (draw order), `form` (sphere | cyl | cylh | soft | bevel | box | flat), `tilt` [x, y] (lean the surface), `bias`, `blob` (0-1, how round soft shapes read), `tone` (fixed ramp step), `flat`, `seam: false` (no dark seam against same-material parts), `cast: false`, `nooutline`, `contour` (dark line where it overlaps other parts), `texture`, `mirror`, `part`.
Textures: speckle, dirt, grass, cobble, stone, bricks, planks, wood, leaves, scales, water, sand (options: scale, density, w, h, seed).

Animation parts the built-in actions move: biped = body, head, armL, armR, legL, legR, weapon (child of armR), fx (slash shown on strike frames only); flyer = wingL, wingR, body; quad = body, head, tail, legFL, legFR, legBL, legBR; anything else = blob (squash and stretch on the whole sprite). Override motion with `"actions": { "walk": { "frames": 6, "fps": 10, "pose": { "legL": { "dx": [1,1,0,-1,-1,0] } } } }`.

## Craft rules that make 16/32px art look professional

- **Silhouette first.** If the black shape isn't instantly readable at 1x, no shading will save it. Exaggerate: big heads, big hands and weapons, chunky feet.
- **Use the canvas.** A 32px character should be 28-31 px tall. Leave 1px for the outline.
- **Few colours, deliberate ramps.** 3-5 tones per material, max ~16 colours in a 16px sprite, ~24 at 32px. Hue-shift ramps (shadows cooler, lights warmer); the engine does this, so don't add off-ramp colours.
- **One light.** Top-left by default. Shadow side and the underside get the shadow tone; core shadow only in creases and contact points; highlights tiny (1-3 px clusters) where the form faces the light.
- **No pillow shading** (dark ring all round, light centre), **no banding** (parallel 1px stripes of each tone), **no noise** (lone pixels that aren't a deliberate glint).
- **Clean lines.** Curves step in consistent runs (1-1-2-3, not 1-3-1-2). Remove doubled outline corners. 1px lines use `line` with w 1.
- **Selective outline.** Darkest tone of each material, lighter on the lit side; only use pure dark outlines when the style demands it (readability on busy backgrounds).
- **Faces.** 16px: eyes are single dark pixels or 1x2, no mouth unless expressive. 32px: eyes 2x3 with a 1px highlight, mouth optional 1-2 px. Eye placement sets age and cuteness: lower on the head = cuter.
- **Contrast between parts.** Neighbouring materials need different values, not just different hues (check the VALUES panel).
- **Items read at icon size.** Strong diagonal for weapons, thick shapes, one glint.
- **Effects** use flat bright tones and no outline (or a dark one for readability), with a shape that implies motion (crescents, tapered tails).
- **Animation**: anticipation before the strike, overshoot after, 1px bobs for idle, contact poses for walks, hold the impact frame. Check the onion skins for jitter (parts popping more than 1-2 px between frames without reason).
- **Tiles**: look at the preview map, not the single tile. If you can see the grid, add fill variants or lower texture density. Edges need a dark side and a lit side.

## When the hook fires

The hook lists PNG sprites in a game project that Pixelwright didn't make. Redraw each one as a spec with this workflow and overwrite the file. If a file isn't game art (a photo, a screenshot, a licensed asset pack), say so and move on.
