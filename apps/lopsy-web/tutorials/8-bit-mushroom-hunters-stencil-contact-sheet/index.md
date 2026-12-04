---
title: Design an 8-Bit Pixel Art Stencil Contact Sheet
description: Make a pixel-art spray-stencil sheet in Lopsy. Cut six 8-bit mushroom-foraging icons out of kraft plates on a 32 px grid, then add overspray, tape and labels.
published: 2026-12-04 16:30
updated: 2026-12-04
level: Intermediate
duration: 100
tags: stencil, stencil template, contact sheet, 8-bit, pixel art, retro game, mushrooms, foraging, grid, snapping, guides, marquee, copy and paste, gaussian blur, texture, layer effects, groups, text
related: synthwave-arcade-stencil-kit-contact-sheet, typographic-stencil-contact-sheet, 8-bit-coyote-game-studio-logo
cover: cover.jpg
coverAlt: Lopsy at fit-to-screen zoom showing the finished Mushroom Hunters stencil sheet. Six kraft card plates with stepped pixel corners sit in two rows on a dark green mat, each with a chunky pixel icon cut through it and coloured paint showing in the hole. A cream MUSHROOM HUNTERS title with a red pixel shadow runs across the top, and the Layers panel on the right lists the Footer and Header groups, the Tape layer and the Labels group above the Overspray, Plates, Paint and Background layers.
finished: finished-mushroom-hunters.webp
finishedAlt: A landscape stencil contact sheet on a dark forest-green mat. Across the top, MUSHROOM HUNTERS is set in a chunky cream pixel font with a hard red drop shadow, over a green line reading 8-BIT FORAGER STENCIL KIT // SIX PLATES // CUT ON THE GRID. Below are six oaktag card plates in two rows of three, each with stair-stepped pixel corners, a soft shadow and a strip of cream masking tape across each top corner. Each plate has a chunky 8-bit icon cut through it, with paint showing in the hole and a fine speckled mist of the same colour around the cut. The icons are a red fly agaric mushroom, an orange funnel-shaped chanterelle, a brown morel with a ridged cap, a teal wicker basket with a handle, a pink magnifying glass and a lime oak leaf with a midrib. Each plate carries a small dark pixel label such as MH-01 FLY AGARIC in the bottom left and a crosshair registration mark in the bottom right. Along the bottom are a line of cutting tips and six square colour chips.
project: tutorials/8-bit-mushroom-hunters-stencil-contact-sheet/31cf973d2871/8-bit-mushroom-hunters-stencil-contact-sheet.lopsy
---

Spray stencils and 8-bit pixel art are a natural match. A stencil is a sheet of card with holes cut in it, and a pixel icon is just a grid of squares, so you can cut one straight out of the other. This tutorial makes a **contact sheet** for an imaginary stencil kit called **Mushroom Hunters**: six kraft card plates, each cut with a pixel-art icon from a day of foraging, laid out on a cutting mat with their labels.

The whole piece is built on a **32 px grid**. Every icon pixel is one grid square, so the Rectangular Marquee snaps each pixel into place and the cuts come out perfectly square. The plates are one layer and the paint is another layer underneath. You select an icon, fill it on the paint layer, then delete the same selection from the plates, so the paint shows through a real hole.

Real stencils have one rule you can't break: **no islands**. Any piece of card that's completely surrounded by a cut falls out. In pixel art that means a card square touching the rest of the card only at a corner doesn't count, because a corner has no width. Every icon here was planned so each card square is joined to the rest of the plate along at least one edge.

You'll make a 2560 × 1600 px sheet and use:

- **View → Show Grid** with Snap at 32 px, ruler **guides** and the **Gradient** tool
- the **Rectangular Marquee**, adding with [[Shift]] and cutting away with [[Alt]], **Edit → Fill** and [[Delete]]
- copy and paste in place, **Merge Down**, **Duplicate Layer** and **Flip Horizontal**
- **Texture**, **Add Noise**, **Gaussian Blur** and **Hue/Saturation**, plus **Select → Inverse**
- the **Drop Shadow** effect, the **Pencil**, the **Eraser**, and rotating with the transform handles
- text in **Press Start 2P**, **VT323** and **Silkscreen**, with letter spacing from the **Text** panel
- layer groups, and moving a group as one piece

The palette:

- Mat `#22382A` → `#16261D` → `#0C1510`
- Plate kraft `#D9B77A`, label ink `#3A2812`, tape `#EFE3C2`
- Fly agaric `#E8432E`, chanterelle `#F6A21E`, morel `#7A4E2D`
- Basket `#1FB5A8`, spore lens `#FF5D9E`, oak leaf `#9BD13A`
- Title cream `#F3E6C4` (shadow `#E8432E`), subtitle green `#9BD13A`
- Shadows `#050A07`

> **Tip:** Positions are written as `x, y` in document pixels. The status bar at the bottom of the window shows where the cursor is, so you can hover to find a spot. Key names are Mac keys. On Windows and Linux, use Ctrl for Cmd. With the marquee, hold [[Shift]] to add to a selection and [[Alt]] to cut away from it.

## Lay down the cutting mat

![A 2560 by 1600 canvas filled with a dark forest green gradient that gets darker towards the bottom right](01-cutting-mat.webp)

Choose **File → New**, set the size to **2560 × 1600** px and click **Create**.

Click the `Background` layer. Pick the **Gradient** tool, leave **Type** on **Linear** and click **Advanced…** to open the Gradient Editor. Set three stops: `#22382A` on the left, `#16261D` just past the middle and `#0C1510` on the right, then click **Done**. Drag from the top edge of the canvas, a little in from the left, down to the bottom edge near the right. The mat gets darker towards the bottom right, which looks like light falling from the top left.

A real mat isn't perfectly smooth. Choose **Filter → Add Noise…**, click **Mono**, set **Amount** to `6` and click **Apply**.

## Turn on the grid and place the guides

![The mat covered with a fine 32 pixel grid, with blue guides marking out two rows of three plate cells](02-grid-and-guides.webp)

Choose **View → Show Grid**. A **Grid** slider and a **Snap** checkbox appear at the right of the options bar. Drag the slider to **32px** and make sure **Snap** is ticked. 2560 and 1600 both divide by 32, so the grid lines up exactly with the canvas edges.

Now mark out the plates with guides. Make sure **View → Show Guides** is ticked, then click the top ruler at **160**, **864**, **928**, **1632**, **1696** and **2400** to drop six vertical guides. Click the left ruler at **256**, **832**, **896** and **1472**. That gives you two rows of three cells, each **704 × 576** px, with a 64 px gutter between them.

## Draw the first plate with stepped corners

![A rectangular marquee filling the top-left cell, with small stair-step notches cut out of each of its four corners](03-plate-marquee.webp)

Rename `Layer 1` to `Plates` (double-click its name).

Pick the **Rectangular Marquee** (**M**) and drag from the top-left corner of the first cell to its bottom-right corner. The marquee snaps to the guides, so you don't need to be precise.

Rounded corners would look wrong in a pixel-art piece, so step them instead. Hold [[Alt]] and drag a box two grid squares wide and one square tall in the top-left corner of the marquee. Then [[Alt]]-drag a box one square wide and one square tall just below it. That cuts a two-step staircase out of the corner. Do the same in the other three corners, mirroring the staircase each time.

Set the foreground colour to `#D9B77A` and choose **Edit → Fill**.

## Copy the plate into the other five cells

![A second kraft plate being dragged into the top-middle cell, with the first plate still in place at the top left](04-plate-paste-move.webp)

With the marquee still active, press [[Cmd+C]] and then [[Cmd+V]]. The copy lands in place on a new `Pasted Layer`, and Lopsy switches to the **Move** tool.

Drag the copy to the right until it sits in the top-middle cell. With the grid on, it moves in 32 px steps, so it lands exactly on the guides. Paste four more copies the same way and drag them into the remaining cells.

Press [[Cmd+D]] to deselect. Then choose **Layer → Merge Down** five times, so all six plates end up on the `Plates` layer.

## Add card grain and a shadow

![Six kraft plates with a fibrous card texture, each casting a soft dark shadow down and to the right onto the green mat](05-plates-grain-shadow.webp)

Plain flat colour looks like plastic. Choose **Filter → Texture…**, click **Rough**, and set **Amount** `16`, **Size** `5`, **Detail** `70` and **Stretch** `3`. Click **Apply**. The plates now look like fibrous oaktag card.

Open the layer's effects (the **✦** button on the `Plates` row) and tick **Drop Shadow**. Set the colour to `#050A07`, **Offset X** `10`, **Offset Y** `16`, **Blur** `22`, **Spread** `0` and **Opacity** `70`. This shadow matters later: once the icons are cut, it falls into the holes and makes the card look thick.

## Plan the six icons on paper

![Six 14 by 13 pixel maps on a dark background, one per icon, with coloured squares marking the cuts and kraft squares marking card: a fly agaric, a funnel-shaped chanterelle, a ridged morel, a basket with a handle, a magnifying glass and an oak leaf](06-pixel-maps.webp)

Each icon is **14 squares wide and 13 squares tall**, so it is 448 × 416 px on the canvas. Draw them on squared paper first, or copy the maps above. The coloured squares are holes and the kraft squares stay as card.

As you design, check every enclosed area of card for a bridge back to the rest of the plate:

- The **morel's** ridges are card, so its two vertical ridges run all the way down to the gap above the stem.
- The **basket's** handle has a two-square gap at the top. Without it, the card inside the handle would drop out.
- The **magnifying glass** has the same kind of gap: one square at the top of the ring.
- The **oak leaf's** midrib runs out through the tip of the leaf, so it stays joined to the plate.
- The **fly agaric's** spots are bites taken out of the edge of the cap.

## Select the fly agaric, square by square

![The top-left plate with marching ants around a mushroom made of grid squares: a stepped cap with four bites out of it, a gap, then a stem with a skirt and a wide base](07-fly-agaric-selection.webp)

Each icon sits **4 squares in from the left** of its plate and **1 square down from the top**. That centres it across the plate and leaves room for a label underneath. So the top-left square of each icon sits at **288, 288**, **1056, 288** and **1824, 288** on the top row, and at **288, 928**, **1056, 928** and **1824, 928** on the bottom row. Zoom in so the squares are easy to count.

With the Rectangular Marquee, drag the first block of squares from the top row of the map. Then hold [[Shift]] and drag each of the other blocks. Work row by row, and wherever several rows have the same run of squares, drag them as one tall block. The grid snaps every edge, so each square lands exactly where it should. The fly agaric takes about fifteen drags.

> **Tip:** If a drag lands in the wrong place, press [[Cmd+Z]]. Every add to the selection is its own undo step, so only that one block is removed.

## Fill the paint, then cut the plate

![All six plates now cut through, showing the fly agaric in red, the chanterelle in orange, the morel in brown, the basket in teal, the magnifying glass in pink and the oak leaf in lime green, each with the plate's shadow falling into the hole](08-six-icons-cut.webp)

Click the `Background` layer and click **Add Layer**. Name the new layer `Paint`. It sits between the mat and the plates.

With the fly agaric still selected:

1. Click the `Paint` layer, set the foreground to `#E8432E` and choose **Edit → Fill**.
2. Click the `Plates` layer and press [[Delete]]. The card inside the selection disappears, and you can see the red paint through the hole.

Select and cut the other five icons the same way, each in its own plate and colour: the chanterelle `#F6A21E`, the morel `#7A4E2D`, the basket `#1FB5A8`, the magnifying glass `#FF5D9E` and the oak leaf `#9BD13A`. Deselect when you're done.

## Copy the paint to start the overspray

![With the plates and paint layers hidden, a soft blurred copy of all six coloured icons floats over the green mat](09-overspray-blurred.webp)

When you spray through a stencil, a fine mist of paint lands on the card around each hole. To fake it, start with a copy of the paint.

Click the `Paint` layer and press [[Cmd+C]] with nothing selected, which copies the whole layer. Click the `Plates` layer and press [[Cmd+V]]. The copy lands in place, above the plates. Deselect and rename it `Overspray`.

Choose **Filter → Gaussian Blur…**, set **Radius** to `48` and click **Apply**. It's easier to see what you're doing if you hide `Plates` and `Paint` for a moment (click their eye icons). Then run **Filter → Texture…** with **Grain**, **Amount** `80`, **Size** `1.5`, **Detail** `80` and **Contrast** `90`. The high contrast breaks the blur up into speckles, like spray paint.

## Keep the mist on the card

![The overspray layer on its own after trimming: thin speckled coloured outlines around where each icon's hole is, with the hole shapes themselves empty](10-overspray-trimmed.webp)

Mist should only land on the card. It shouldn't float over the holes or the mat.

[[Cmd]]-click the `Plates` thumbnail in the Layers panel. That loads the card as a selection, holes and all. Choose **Select → Inverse**, so now the holes and the mat are selected. Make sure `Overspray` is still the active layer and press [[Delete]]. Deselect.

Show `Plates` and `Paint` again. What's left is a speckled halo that's densest right at the edge of each cut.

## Build up the mist

![The plates with a saturated speckled halo of paint around every cut, red around the mushroom, orange around the chanterelle, brown around the morel, teal, pink and green around the bottom three](11-overspray-mist.webp)

One pass is a little faint. With `Overspray` active, choose **Layer → Duplicate Layer**. On the copy, run **Gaussian Blur** at `40` and the same **Texture** settings again. Then trim it the same way: [[Cmd]]-click the `Plates` thumbnail, **Select → Inverse**, [[Delete]], and deselect. Choose **Layer → Merge Down** to fold it back into `Overspray`.

The grain dulls the colours, so bring them back with **Filter → Hue/Saturation…**. Set **Saturation** to `70` and click **Apply**.

## Label each plate

![Each top-row plate now has a small dark pixel-font label in its bottom-left area: MH-01 FLY AGARIC, MH-02 CHANTERELLE and MH-03 MOREL](12-plate-labels.webp)

Pick the **Text** tool (**T**). Set the foreground to `#3A2812`, choose **Silkscreen** in the font list and set **Size** to `36`.

Click on the first plate, **2 squares in from its left edge** and about one square below the icon's bottom row (y ≈ 730 on the top row, 1370 on the bottom row), and type `MH-01  FLY AGARIC` (with two spaces after the number). Press [[Tab]] to commit. Label the other plates the same way, each 2 squares in from the left and at the same height on its plate. Use `MH-02  CHANTERELLE`, `MH-03  MOREL`, `MH-04  BASKET`, `MH-05  SPORE LENS` and `MH-06  OAK LEAF`.

Click in an empty spot of each plate, not on an existing label, or you'll edit that label instead. Keeping all the clicks at the same distance from each plate's top edge puts every label in a row on the same baseline.

## Add registration marks

![A small crosshair in a square drawn in dark ink at the right end of each plate's label line](13-registration-marks.webp)

Printers use registration marks to line plates up. Add a layer called `Marks`, pick the **Pencil** (**N**), set **Size** to `4` and keep the label colour.

On the first plate, find the right end of the label line, about **3 squares in from the plate's right edge**. Click a little to the left of that point, then hold [[Shift]] and click the same distance to the right: the Pencil draws a straight line between the two clicks. Draw a vertical line through the same point in the same way, then draw a small square around the crossing: click one corner, and [[Shift]]-click each of the other three corners in turn, ending back where you started. Line the crosshair up with the middle of the label text, then repeat on the other five plates.

## Tape the first corner

![A strip of cream masking tape across the top-left corner of the first plate, tilted slightly with transform handles around it](14-tape-rotate.webp)

From here on the grid snap gets in the way. Untick **Snap** in the options bar.

Add a layer called `Tape` at the top of the stack. With the Rectangular Marquee, drag a strip about 6½ grid squares long and a little under 2 squares tall across the top-left corner of the first plate. Let it hang a little off the plate's left edge and straddle its top edge. Fill it with `#EFE3C2`. Run **Filter → Texture…** with **Streaks**, **Amount** `20`, **Size** `2`, **Stretch** `8` and **Angle** `90` to give it the fine paper grain of masking tape.

Switch to the **Move** tool. With the strip still selected, transform handles appear around it. Drag the round handle just outside a corner to rotate the strip about **4°** anticlockwise, so its right end rises slightly. Press [[Enter]] to commit.

> **Tip:** With Snap on, the rotate handle jumps in 15° steps. That's why Snap goes off first.

## Flip a copy for the other corner

![The first plate now has a second, mirrored tape strip on its top-right corner, still selected, tilted the opposite way to the left strip](15-tape-flipped-copy.webp)

Deselect, then [[Cmd]]-click the `Tape` thumbnail to select the strip. Press [[Cmd+C]] and [[Cmd+V]]. With the Move tool still active, click **Flip Horizontal** in the options bar. The copy now tilts the other way.

Drag the copy across to the plate's top-right corner, so it mirrors the first strip. Deselect and choose **Layer → Merge Down**.

## Tape every plate

![All six plates now held down by two tape strips each, one on each top corner, with soft shadows under the tape](16-tape-every-plate.webp)

[[Cmd]]-click the `Tape` thumbnail again to select both strips, then copy. Paste five times, and drag each copy onto the next plate, matching the first plate's corners. The plates are exactly 768 px apart across and 640 px apart down, so move each copy by those amounts; the status bar shows the cursor position while you drag. Merge the five pasted layers down into `Tape`.

Set the layer's opacity to `92%` (click the `100%` on its row) so a little card shows through. Then give it a **Drop Shadow**: colour `#050A07`, **Offset X** `3`, **Offset Y** `5`, **Blur** `8` and **Opacity** `45`.

## Set the title and subtitle

![MUSHROOM HUNTERS in chunky cream pixel capitals with a hard red offset shadow across the top, with a smaller green subtitle line centred beneath it, and the title's transform box showing](17-title-and-subtitle.webp)

Set the foreground to `#F3E6C4`. With the Text tool, choose **Press Start 2P**, set **Size** to `84`, click near the top of the canvas and type `MUSHROOM HUNTERS`. Press [[Tab]].

Press Start 2P has wide gaps between its letters, so tighten them a little. Open the **Text** panel (the **T** icon in the right-hand panel bar) and set **Letter spacing** to `-6`.

Give the title a hard pixel shadow: open its effects, tick **Drop Shadow** and set the colour to `#E8432E`, **Offset X** `10`, **Offset Y** `10`, **Blur** `0`, **Spread** `0` and **Opacity** `100`. A blur of zero keeps the shadow edges crisp, like a sprite.

Switch to the Move tool and click **Align center horizontally** in the options bar to centre the title on the canvas.

For the subtitle, set the foreground to `#9BD13A`. Click the `Background` layer so the title isn't selected, then set **Letter spacing** back to `0` in the Text panel: it carries over to the next text you type. Then choose **VT323**, set **Size** to `42` and click just under the title. Type `8-BIT FORAGER STENCIL KIT  //  SIX PLATES  //  CUT ON THE GRID` and press [[Tab]]. Centre it the same way. Then nudge it with the arrow keys until it sits closer to the title than to the tape below. Hold [[Shift]] to nudge 10 px at a time.

## Add the footer and colour chips

![Along the bottom of the sheet, a cream line of small monospace text on the left and six small coloured squares on the right, one for each paint colour](18-footer-swatches.webp)

Set the foreground to `#F3E6C4`, choose **VT323** at `40` and click below the bottom-left plate, lined up with its left edge. Type `CUT ON A 32 PX GRID  *  EVERY ISLAND NEEDS A BRIDGE  *  SPRAY LIGHT COATS` and press [[Tab]].

Add a layer called `Swatches`. Turn **Snap** back on for a moment. Drag a one-square marquee under the bottom-right plate, level with the footer text, and fill it with the fly agaric red. Make five more, each two squares to the right of the last, and fill them with the other five paint colours in plate order. The last chip should line up with the right edge of the plates. Untick **Snap** again when you're done.

## Tidy up the labels and group the layers

![The Layers panel showing three new groups, Footer, Header and Labels, with the Labels group sitting above the Overspray, Plates, Paint and Background layers](19-layer-groups.webp)

A few specks of mist can land on the label line. Click `Overspray`, pick the **Eraser** (**E**) with **Size** `60` and **Opacity** `60`, and make one light pass along each label line.

Now group the layers so you can move them together:

1. Click `Marks`, then [[Cmd]]-click each of the six label layers to add them to the selection. Choose **Layer → Group Layers** and name the group `Labels`.
2. Do the same with the title and subtitle, and name the group `Header`.
3. Do the same with the footer text and `Swatches`, and name the group `Footer`.

To check a group, click it and drag with the Move tool. The whole group moves as one piece. Press [[Cmd+Z]] to put it back.

## Trim the tape in the gutters

![Four narrow marquee strips selected in the gutters between the plates, cutting through the ends of the tape strips that meet there](20-tape-trim.webp)

The tape strips on neighbouring plates meet in the gutters and run together. Untick **View → Show Grid** and press [[Cmd+;]] to hide the guides, so you can see the tape clearly. Click the `Tape` layer and use the Rectangular Marquee to drag a narrow strip down the middle of each gutter, across the tape ends. Hold [[Shift]] for the second, third and fourth strips. Press [[Delete]], and each plate's tape now ends with a clean cut edge.

## Save and export

![The finished Mushroom Hunters sheet on the canvas with the grid and guides hidden](21-finished-sheet.webp)

Look the sheet over at full size: zoom in on each plate and check that every label sits on the same line and no mist has crept onto the tape.

Choose **File → Save Project** to keep the layered version. To export it, choose **File → Quick Export PNG** or press [[Shift+Cmd+E]].

> **Tip:** To make your own kit, keep the plates, paint and overspray layers. Draw a new 14 × 13 icon on squared paper, check every enclosed patch of card for a bridge, then select, fill and cut it into a fresh plate.
