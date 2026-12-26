# Brush media

The pictures the built-in media brushes draw with (pencil, charcoal,
watercolor and so on), and the sheets that show how a brush looks. It is
data and scripts, not a package: nothing here is installed or built.

| Path | What |
|---|---|
| `recipes/tips/`, `recipes/textures/` | One script per picture. It is where a picture is changed |
| `tips/`, `textures/` | The PNG files those make, committed. Whoever draws loads these |
| `make.mjs` | Runs recipes; `--check` says whether the files match them |
| `picture.mjs` | What a recipe is written with: seeded chance, noise whose edges meet |
| `sheets/` | One JSON file per brush: what its sample sheet shows |
| `sheet/` | The hand that draws a sheet's strokes, and the page they go on |

Every picture is original and made by its recipe. Nothing is downloaded or
taken from another product, and no brush has another product's brush's name.

## A picture

```js
// recipes/tips/round-stub.mjs → tips/round-stub.png
import { drawn, grain, smoothstep } from '../../picture.mjs';

export default function roundStub() {
  const side = 64;
  // x and y are shares of the picture; the value is how much a texel paints, 0 to 1.
  return { width: side, values: drawn(side, side, (x, y) => (1 - smoothstep(0.7, 1, Math.hypot(x - 0.5, y - 0.5) * 2)) * grain(x, y, 20)) };
}
```

`node packages/brush-media/make.mjs round-stub` writes it. A tip's file is
dark where it paints, a texture's is light where it lets paint through; the
recipe gives 0 to 1 in both cases. Names are lowercase with hyphens, and
one that is in `engine/brushes/` is taken.

- **A tip** is read without mipmaps, so one more than twice as large as it is
  drawn sparkles: 64 to 128 texels suit most.
- **A texture** repeats: use `grain`, `noise` and `fractal`, whose edges meet. 256
  texels a side is enough for a grain. Whoever opens the
  Brushes dialog loads every picture, so mind the size `make.mjs` prints.
- Dabs of one stroke keep the strongest of what covers a pixel. A tip's own
  grain is therefore smeared out along the stroke: grain comes from the
  texture, which lies still under it.
- **`isPaper: true`** in a brush's texture fixes it to the canvas. Dry media
  and washes want it: without it each stroke starts on the same part of the
  texture, and strokes side by side show bands.
- **`blendMode: 'height'`** is a dry medium's: the texture is the paper's height,
  covered from its peaks down as far as the brush is pressed, at the brush's
  full opacity. A light touch covers less, not paler. `fill` in the texture
  (10 to 100, 75 if left out) is how much of the height a full press reaches,
  and so how much bare paper a mouse, which always presses fully, leaves.
  Heights count by their order, not their brightness: a press that reaches 30 %
  covers 30 % of the paper, however light or dark the picture is. Three more, in
  percent: `softness` (1 to 100, 12 if left out) gives grains flanks, and from
  about 40 a light touch is paler as well as sparser, which graphite and pastel
  want; `haze` (0 to 100) lays that share of the paint in the pits too;
  `buildUp` (0 to 100) lets strokes over each other fill what one leaves bare.
  `buildUp` works with `overlay` too: pits then fill as layers build.
  `isRanked: false` has the heights as bright as the picture is, for one with few pits.
  Look at light shading at 300 %: with the default softness a speck is all or
  nothing.
- **`startsAnywhere: true`**, for a texture that is not the paper's: each stroke begins
  at a place of its own in it, not at the picture's middle.
- **`isSmooth: true`** draws a curve through the pointer's exact positions. A pen's
  strokes have that anyway if the brush has a `pen`; this gives it to a mouse.
  Every media brush wants it.
- **`isTurnedByStroke: true`** turns the tip to the way the stroke goes. `angle`
  is then from that way: draw the tip as if the stroke goes to the right, a flat
  brush as an upright bar and bristles as rows of specks above each other, and
  leave `angle` 0.
- **`pen`** says what a pen does, in percent: `lightestSize` and `lightestOpacity`
  (0 to 100) are what is left at no pressure, `flatSize` (100 to 500) the size
  with the pen lying down, and `isTurnedByPen` turns the tip to its lean. Half
  pressure is about two thirds of full. A sheet of a brush with a `pen` is drawn by one.
- **`tipVariation`** (0 to 100) gives each stroke the tip a little differently:
  turned over or not, its hairs moved between the picture's upper and lower side.
  Streaks then do not repeat from stroke to stroke. For a tip that turns with the
  stroke.
- **`dryOut`** (0 to 400; 0 is never) is the way until the brush has no paint left,
  in multiples of its size: 14 is a short, dry brush, 60 a well loaded one. After
  its first third its hairs let go one by one, sooner in a fast stroke. A brush
  under 64 px holds as much as one of 64.
  The hairs lie along the stroke; with
  `isTurnedByStroke` the tip's do too.
  Do not fake it with a texture that starts with the stroke.
- **`dryLook`** (0 to 100) is how the last of `dryOut` looks: 0 is ink, whose tracks stay
  whole and strong; 100 thick paint, a field of fine scratches that the paper breaks
  up and that pale. 50 to 100 for gouache, acrylic, oil and a knife; leave ink at 0, as
  even 15 puts crumbs of paper in it.
- **`streakiness`** (0 to 100) gives some hairs less paint than others: tone that changes
  hair by hair along the stroke, where `fade`, `opacityJitter` and a wide texture change
  all of it at once. 20 to 40 is much. The stroke stays as dark on the whole, but one that is
  opaque already cannot make up for its bare hairs and pales by up to a third of the number.
- **`edgeVariation`** (0 to 100) draws a picture tip's hairs in at both ends of the
  stroke, differently for each, so that not every stroke lifts with the same edge. The ends are
  the picture's left and right: on a tip at a fixed angle they are its corners, not the long
  edge it lands with.
- **`fineLines: true`** lets a line under two pixels thin and pale; without it a line is
  never under 1.6 px. For every pen and pencil, and any brush that comes to a point.
- **`pooling`** (0 to 100) gathers ink where a stroke starts and the hand rests.
- **`liftPooling`** (0 to 100) leaves a darker bead where the brush lifts. Like `pooling`
  it takes up to 30 % off the rest of the stroke, so that there is something to be darker than.
- **`isWash: true`** merges strokes of one colour laid within four seconds of each other into
  one wash: no seams, and `wetEdge` only round all of them. Going over it at once then no
  longer darkens it. On a sheet, strokes of one context follow each other in 0.3 s, but in
  those that show passes over each other (`passes`, `area`, `long-fill`, `layers`), which wait.
- **`body`** (0 to 100) is thick paint, lit from the upper left: furrows of hairs, a rim. Its
  light is in the stroke's colours and shows best on middle tones. **`push`** (0 to 100) is
  how much the tool pushes it aside: about 20 for a bristle brush, 80 to 100 for a knife,
  whose middle is smooth between two ridges and which leaves a lip where it lifts.
- **A mouse** presses fully unless the brush's `pen` says otherwise, and most people
  draw with one. `mousePressure` (1 to 100) is what it is taken to press with: the
  level at which the brush looks most like itself. `mouseSpeed` (0 to 100) presses
  harder when slow and lighter when fast. `mouseTaper` (0 to 100) presses the stroke
  in and lifts it off, over `mouseTaperLength` (20 to 400 % of its size, 150 if
  left out) at each end; the mark trails the pointer by that, so keep it short. With
  `isPointed` its ends are points, as long as `mouseTaper` says: 80 is a brush pen's, 50 a
  loaded brush's blunt one. A short stroke is a leaf, and a tap a whole mark. Look at them with `--mouse`.
- **`pen.mouseTurns: true`** turns the tip with the stroke for a mouse, which has no lean,
  while a pen's lean turns it by `isTurnedByPen`: a knife. `mouseAngle` (0 to 360, 0 if
  left out) is added to the brush's `angle` then: with `angle: 338`, 22 has the
  picture's right side lead squarely.
- **`pen.curve`** (20 to 300, 60 if left out) is how pressure is felt: over 100, the
  ends of a stroke are pointed.
- **`pen.isPointed: true`** closes a pen's strokes to a point at both ends: pressure is
  evened out, its last 8 % leaves no width whatever `lightestSize` says, and a pen lifted
  on its way comes off within 0.6 of its size. Not for a pen on its side. For every brush that comes to a point; with `fineLines`.
- **`wetEdge`** (0 to 100) darkens a stroke's rim. A tip whose own rim is soft
  hides it: let the coverage fall within the outer tenth.

## A brush in Lopsy

One file, `apps/lopsy-web/src/tools/brush/media/<brush>.ts`, whose default
export is a `MediaBrush` (`media-brushes.ts` says what is in it). It is found
by being there; no list names it. Tips and textures are named by file.

The Brushes dialog shows it by a stroke the editor drew. Draw that when the brush
is new, and again when its look has changed (a second or two; `all` draws every built-in preset's
and deletes those of presets that are gone):

```bash
node apps/lopsy-web/scripts/preset-strokes.mjs builtin-<brush>
```

## A sheet

`sheets/<brush>.json`:

| Field | What |
|---|---|
| `layout` | `fine` (pencils, pens), `dry` (charcoal, chalk, pastel), `wet` (paints), or rows of its own: `[[height, [context, share, paper], ...], ...]`, with a paper of `white`, `toned` or `dark` |
| `width` | How wide the brush marks at its own size, in pixels: what gaps between strokes are measured by |
| `side` | How many times wider it is with the pen lying down (1 if left out): the brush's `pen.flatSize` by 100. For a brush without that the harness takes one that much larger there, and fainter by the root of it |
| `colors` | Two, `#rrggbb` |
| `sizes` | By context, the share of the brush's size a person would take for it |
| `onToned` | `{ "colors": [...] }` for the papers that are not white |

The contexts are in `sheet/contexts.mjs`. Then:

```bash
node apps/lopsy-web/scripts/brush-sheets.mjs <brush>     # or all; --out <folder>
node apps/lopsy-web/scripts/brush-sheets.mjs <brush> --mouse   # as a mouse draws it, into the folder's mouse/
```

It needs the engine built once (`npm run wasm:build`), not again for a new
brush or picture. A sheet takes 3 to 10 seconds. They go to
`apps/lopsy-web/test-results/brush-sheets/`, which git ignores.
`npx vitest run src/tools/brush` in `apps/lopsy-web/` checks every brush.
