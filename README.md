# pixel-emboss

Turn a **front-view pixel-art sprite** into an **animated 3D voxel character** that runs on any web page — no WebGL, no build step, no dependencies.

**Sketch a character right in the editor** — or draw it in [Piskel](https://www.piskelapp.com/p/create/sprite) and drop the PNG in — and it is turned into 3D, split into parts (head, ears, wings, legs, feet, hat…) and animated automatically. Every guess can be fixed by hand, then exported for your website.

| Philus | Flokus_Calicus | Jojo | Octopus |
| :---: | :---: | :---: | :---: |
| ![](examples/philus.png) | ![](examples/flokus.png) | ![](examples/jojo.png) | ![](examples/octopus.png) |

These four 32×32 sprites are the built-in examples — [see them move in the live demo](https://motisobat.github.io/pixel-emboss/demo.html).

## How it works

0. **Auto-rig.** From the drawing alone the editor guesses the parts, using shape and colour:
   - **hat** — a band at the top made of colours not found in the lower body
   - **tall ears** — narrow pieces at the top (bunny, cat); they tilt side to side
   - **legs / feet** — the bottom rows where the outline splits: 2 pieces are feet, 3 or more are legs or tentacles
   - **head / body** — split at the *neck*, the narrowest row in the middle of the figure
   - **big ears** — pieces of the head sticking out sideways (they swing front to back)
   - **wings / arms** — pieces of the body sticking out sideways beyond the neck
   - **features** — small interior colours on the head or body (eyes, glasses, nose) stand out at the front

   It then picks a motion loop that shows those parts off (ears → think + flap ears, wings → flap + hop, tentacles → swim + wiggle, hat → tip hat…). It reruns after every stroke while *Auto-rig* is on; editing a part by hand turns it off, and the ✨ *Auto-rig* button redoes it.

1. **Emboss.** Every opaque pixel becomes a column of cubes running front to back. The front of the model is your drawing, pixel for pixel; how far back each column goes depends on the part it belongs to.
2. **Parts and roles.** Each part has a *role* that decides how motions move it: `body`, `head`, `ear`, `wing`, `leg`, `foot`, `tail`, `hat` or `other`. Ears and hats follow the head; any part can be *attached to* another part to follow it.
3. **Motions.** Presets such as Think, Look around, Flap ears, Flap wings, Hop, Walk, Dance, Wiggle legs, Swim, Swish tail, Tip hat and Spin move parts by role around their *pivots*. A loop chains motions and crossfades between them.
4. **Render.** Only the visible cube faces are kept; every frame they are transformed, sorted back to front and painted on a plain 2D `<canvas>` with simple lighting.

### Depth shapes

| Shape | Depth of each pixel column | Good for |
| --- | --- | --- |
| `round` | `min half-depth + min(distance to the part's edge, bulge)` | heads, bodies (soft, pillowy) |
| `dome` | each row is a disc seen from above, `roundness × √(r² − dx²)` | hats, helmets, round bodies |
| `flat` | a slab `thickness` cubes deep, starting at `offset` (+ is towards you) | ears, wings, horns, tentacles, a trunk hanging in front |

**Feature colours** (eyes, glasses, a nose) stick out a few extra cubes at the front only.

## Using the editor

Try it at **https://motisobat.github.io/pixel-emboss/**, or run it locally: `python3 -m http.server` in this folder, then open http://localhost:8000.

1. **Draw** (✏️ Draw mode): pencil, eraser, fill, colour picker, a 16-colour palette plus every colour in the sprite, *New* blank sprite (16–48 px) and undo (Ctrl+Z). The 3D preview updates as you draw. Or *Open PNG* / drag one in, or start from an example. Sprites up to 128×128 work; 32×32 is the sweet spot.
2. **Parts** (🧩 Parts mode) — only if you want to change what the auto-rig found: add a part, then *Paint part* onto pixels or *Fill colour* to grab a connected area of one colour. Set its role, depth shape and numbers. *Set pivot* and click where the part should turn (where an ear meets the head, the top of a leg…). Pivots for ears, wings, legs and tails start at the top of the part; others start at the bottom.
3. **Preview:** drag to orbit; click a motion to try it.
4. **Loop:** list the motions to play and for how long; add speech-cloud text shown on click.
5. **Export:**
   - *Save project* — a `.pe.json` you can open again later (includes the image).
   - *Export model* — the voxel model as `.model.json` for the player.
   - *Download viewer page* — one self-contained HTML file with the character in it.

## Putting a character on your website

Copy `src/renderer.js`, `src/motions.js`, `src/player.js` and your exported `name.model.json` next to your page:

```html
<script src="renderer.js"></script>
<script src="motions.js"></script>
<script src="player.js"></script>

<div data-pixel-emboss="jojo.model.json" style="width:190px;height:170px"></div>
```

Or from code: `PE.mount(element, model, { say: 'Hi!', loop: [{ motion: 'hop', seconds: 3 }] })`. The speech cloud uses the [VT323](https://fonts.google.com/specimen/VT323) font if the page loads it.

## File formats

**Project (`.pe.json`)**

```js
{
  "version": 1, "name": "Jojo",
  "image": "data:image/png;base64,…",          // the sprite
  "parts": [{ "name": "wing L", "role": "wing", "attach": "",
              "depth": { "mode": "flat", "thick": 3, "offset": -1, "base": 2, "bulge": 3, "scale": 0.8 },
              "pivot": [10.5, 21.5] }],         // [x, row] in sprite pixels
  "assign": [-1, -1, 0, 2, …],                  // part index per pixel, -1 = transparent
  "features": { "#000000": 1 },                 // colour -> extra cubes at the front
  "loop": [{ "motion": "flapWings", "seconds": 2.4 }],
  "say": "Hey, I am Jojo!",
  "view": { "yaw": -0.35, "pitch": 0.18 }
}
```

**Model (`.model.json`)** — what the player needs: `palette` (colours), `voxels` (`[x, y, z, colourIndex, partIndex]`), `parts` (role, pivot, side, attach), `bounds`, `center`, `loop`, `say`, `view`.

## Project layout

```
index.html        the editor
demo.html         the examples, played with the drop-in player
src/core.js       sprite -> voxels (parts, depth shapes, features)
src/renderer.js   voxels -> 2D canvas (face culling, sorting, lighting)
src/motions.js    motion presets, loop crossfading, per-part matrices
src/player.js     drop-in player + pixel-art speech cloud
src/editor.js     editor UI
examples/         example sprites and projects
```

## Credits

- Sprites are meant to be drawn in [Piskel](https://github.com/piskelapp/piskel) (Apache-2.0) or any pixel editor; no Piskel code is included here.
- The "emboss a pixel sprite" idea follows tools like pixemboss, Kenney Shape and Voxelorama; this is an independent implementation focused on rigged, animated characters for the web.

## Licence

[MIT](LICENSE)
