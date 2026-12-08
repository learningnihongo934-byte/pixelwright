# Pixelwright

A Claude Code plugin that makes Claude draw pixel art the way a pixel artist does: silhouette, flat colour, light, then finish, with a review sheet it can see after every pass.

Showcase: https://pixelwright.rennko.tech

![Test set](examples/testset/testset-sheet.png)

Everything above was drawn by Claude with Pixelwright: three 32px heroes, three monsters, ten 16px items, four effects and two auto-tiling terrains, in the Endesga 32 palette.

## How it works

Claude doesn't place pixels in a script. It writes a **spec**: shapes (circles, ellipses, rects, polygons, SVG paths, pixel-perfect lines, or ASCII pixel rows) with materials. The engine renders it in four passes:

1. **Silhouette**: shapes rasterised at pixel centres, with nubs removed and 1px lines stepped cleanly
2. **Flat colour**: every material gets a 4-5 step ramp picked from the palette, hue-shifted (cooler shadows, warmer lights)
3. **Light**: per-pixel normals (exact for round shapes, a domed height field for free shapes), one light, cast shadows from parts above, seams between touching parts, textures
4. **Finish**: selective outline (darkest tone of each material, lighter on the lit side), clean-up of lone pixels, then Claude's hand-placed tones and pixels

After each render, Claude gets a review sheet: a zoom with a coordinate grid, all four passes, a values view, problem pixels, the silhouette, the sprite at 1x/2x/4x on three backgrounds, and references beside it. A second image zooms in close on the face, hands, weapon, flagged pixels and whatever just changed (with exact coordinates), shows before / now / changed pixels against the last pass, and puts the sprite on the project's own terrain beside its other sprites at 3x. A critic built on Gesso's linter scores it. Claude fixes one layer per pass (silhouette, proportion, light, details) for up to six passes, then draws two or three finalists for you to pick from.

## What's in it

| Part | What it does |
| --- | --- |
| Engine (`lib/engine.mjs`, `raster.mjs`, `ramps.mjs`, `texture.mjs`) | Spec to sprite in four passes. 12 textures that wrap at the tile size (grass, dirt, cobble, stone, bricks, planks, wood, leaves, scales, water, sand, speckle). |
| Review sheets (`lib/view.mjs`, `lib/look.mjs`) | What Claude looks at after every pass: the main sheet, plus close-ups, the change since the last pass, and an in-game scene. |
| Critic (`lib/critic.mjs`) | Gesso's pixel linter plus checks for 16/32px: canvas use, doubled outline corners, banding. |
| Recipes (`lib/recipes.mjs`) | Starting specs: humanoid (front, back, side; hair styles; sword or staff; skeleton), 16px hero, slime, bat, four-legged beast, ghost, 12 items, 4 effects, UI button/panel/bar. |
| Animation (`lib/anim.mjs`) | Idle, walk, attack, hurt and death from part poses (biped, flyer, quadruped, blob rigs), re-lit every frame, with onion skins. Sheet + JSON. |
| Tiles (`lib/tiles.mjs`) | Dual-grid auto-tile sets (16 tiles + fill variants), flat or raised with a cliff face, plus a preview map. |
| Craft library | `~/.pixelwright/library`: the sprites you picked, with their specs and your reasons, shown to Claude next time it draws that subject. |
| References | `~/.pixelwright/refs`: images Claude studies for technique, never copies. |
| Hook | After Claude edits files or runs commands in a game project, any new sprite PNG that Pixelwright didn't make is flagged so Claude redraws it. |
| MCP tools | `pw_start`, `pw_palette`, `pw_recipe`, `pw_draw`, `pw_animate`, `pw_tiles`, `pw_critique`, `pw_refs`, `pw_finalists`, `pw_pick`, `pw_library`. |
| Skill + `/pixelwright` | The workflow, the spec reference and the craft rules. |

## Install

```bash
git clone https://github.com/learningnihongo934-byte/pixelwright ~/Pixelwright
cd ~/Pixelwright && ./build.sh install
```

Needs Node 22+ and Claude Code. No npm dependencies. On macOS, JPG/WebP references are read through `sips`; elsewhere use PNG.

## Use

Ask Claude for a sprite, or run `/pixelwright a 32px frost wolf`. From a shell:

```bash
pixelwright start "cozy farming game"        # pixelwright.json; palette picked for the game
pixelwright recipe humanoid --params '{"view":"side","weapon":"staff"}' --out mage.pw.json
pixelwright draw mage.pw.json --out art/mage.png
pixelwright animate art/mage.pw.json
pixelwright tiles --upper '{"color":"#63c74d","texture":"grass"}' --lower '{"color":"#b86f50","texture":"dirt"}'
pixelwright finalists art/a.png art/b.png art/c.png --name hero
pixelwright pick art/b.png --subject "hero" --note "the hood reads best at 1x"
```

Set `PIXELWRIGHT_HOOK=off` to silence the hook.

## Build

```bash
./build.sh            # validate the plugin, run the tests
./build.sh showcase   # rebuild the test-set sheet and site images from examples/testset
./build.sh deploy     # publish site/ to pixelwright.rennko.tech
```

Made by **Virat Reddy Kaukuntla** ([@learningnihongo934-byte](https://github.com/learningnihongo934-byte))
