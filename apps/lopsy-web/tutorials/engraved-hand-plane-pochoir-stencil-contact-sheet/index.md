---
title: Engrave a Hand Plane Pochoir Stencil Set in Lopsy
description: Draw a woodworking hand plane as a ruled engraving, colour it through cut stencils, and lay out the key proof and three plates as a contact sheet in Lopsy.
published: 2026-12-21 09:30
updated: 2026-12-21
level: Advanced
duration: 130
tags: engraving, stencil, contact sheet, pochoir, line art, threshold, pattern fill, define pattern, gradients, transforms, groups
related: engraved-zeppelin-stencil-contact-sheet, engraved-quagga-stencil-contact-sheet, americana-crate-stencil-contact-sheet
cover: cover.jpg
coverAlt: Lopsy with the finished hand plane stencil set open. A cream engraved proof of a No. 4 smoothing plane sits on a walnut bench beside three tilted kraft stencil plates, with the Layers panel listing the Proof group
finished: finished-hand-plane-pochoir-stencil-set.webp
finishedAlt: The finished contact sheet. On a dark walnut bench, a cream proof shows a No. 4 smoothing plane engraved in fine sepia lines and coloured with a blue-grey steel body, rosewood tote and knob, a brass adjuster wheel and a pale curled shaving. A plate mark frames the picture, and HAND PLANE is set in a stencil serif below. On the right, three slightly tilted kraft stencil plates labelled A Steel, B Rosewood and C Brass+Shaving show the cut-out shapes, soft overspray and punched registration crosses
project: tutorials/engraved-hand-plane-pochoir-stencil-contact-sheet/6cafce1f8622/engraved-hand-plane-pochoir-stencil-contact-sheet.lopsy
---

Before photographs could be printed, catalogues showed their tools as
*engravings*: thousands of parallel lines, thick where the picture is dark
and thin where it's light. Shops often coloured those prints by hand through
stencils, one stencil per colour. That technique is called *pochoir*.

In this tutorial you'll make both halves. You'll draw a No. 4 smoothing plane,
turn it into a ruled engraving, and colour it through three stencils. Then
you'll lay out the proof and the three cut plates as a 2400 × 1600 px contact
sheet on a walnut bench.

You never draw an engraved line by hand. You paint the plane as soft greys,
lay a pattern of evenly spaced lines over it in **Multiply**, blur them a
little and run **Threshold**. Where the grey is dark the lines come out
thick, and where it's light they thin out. The steps explain why as you go.

Along the way you'll use:

- ruler **guides** and the exact-corners marquee dialog
- **Texture** (Streaks, Grain and Canvas), **Gaussian Blur**, **Brightness/Contrast** and **Threshold**
- the **Lasso** with [[Shift]] to add and [[Alt]] to subtract, and [[Cmd]]-clicking layer thumbnails to load a layer's shape as a selection
- linear and radial **gradients** with several stops
- **Define Pattern** and **Fill with Pattern**
- **Select → Shrink** for outlines, and the **Magic Wand** with **Contiguous** off
- the **Brush** with **Taper**, the **Spray** tool and the **Pencil** with [[Shift]]-click lines
- the **Move** tool's scale and rotate handles, arrow-key nudges, copy and paste
- layer effects (**Drop Shadow**, **Inner Glow**, **Color Overlay**) and the **Multiply** blend mode
- **Text** in Stardos Stencil, Libre Caslon Text and Courier Prime
- groups, including rotating a whole group with live text inside

The palette:

- Walnut bench `#2A1E17`
- Proof paper `#EEE6D2`, plate mark `#E8DFC8`
- Key ink `#2B1D14`
- Steel `#5F7082`, rosewood `#7A3524`, brass `#C9A040`, shaving `#E6C795`
- Kraft card `#A88B60`, card edge `#4A3216`
- Caption brown `#7A4A2E`, margin notes `#5A4636`, plate labels `#3B2A1A`

Keep the **Info** panel open. It shows the pointer's position, the active
layer's position and the size of the current selection. Lopsy has no numeric
fields for moving or scaling, so the Info panel is how you check a move.

## Set up the sheet and the walnut bench

![A 2400 by 1600 document with blue guides marking the proof and three plate rows, over a dark walnut-grain background](01-guides-and-walnut-bench.webp)

The sheet has one big proof on the left and a column of three plates on the
right. Everything sits 80 px in from the edges.

1. Choose **File → New**, set **Width** `2400` and **Height** `1600`, and click **Create**.
2. Click the top ruler to drop vertical guides at `x 80` and `1340` (the proof) and at `1420` and `2320` (the plate column). Watch **X** in the status bar as you hover so each click lands on the right pixel.
3. Click the left ruler to drop horizontal guides at `y 80` and `1520`, and at the top and bottom of each plate: `490`, `595`, `1005` and `1110`.
4. Click **Background**, set the foreground colour to `#2A1E17` and choose **Edit → Fill**.
5. Run **Filter → Texture…** with **Type** set to **Streaks**, **Amount** `28`, **Size** `5`, **Detail** `60`, **Stretch** `12` and **Angle** `0`. Streaks stretch the noise sideways into wood grain.
6. Run **Texture…** again with **Grain**, **Amount** `8` and **Size** `1.5`, to break up the streaks.

## Lay down the proof paper

![The Rectangular Selection dialog open over a cream sheet of paper, with From 150, 150 and To 1270, 1090 entered](02-plate-mark-dialog.webp)

1. Rename **Layer 1** to `Proof Paper`. Pick the **Rectangular Marquee** (**M**) and drag from the top-left guide corner (`80, 80`) to where the `1340` and `1520` guides cross. The marquee snaps onto the guides.
2. Fill it with `#EEE6D2` and press [[Cmd+D]]. Run **Texture…** with **Grain**, **Amount** `10`, **Size** `1.5` and **Detail** `60` to give it paper tooth.
3. Open the layer's effects drawer (the ✦ button on its row) and turn on **Drop Shadow**: **Offset X** `10`, **Offset Y** `16`, **Blur** `34`, **Opacity** `70`, colour `#0A0604`.
4. Click **Add Layer** and name it `Plate Mark`. With nothing selected, click once on the canvas with the marquee without dragging. The **Rectangular Selection** dialog opens. Enter **From** `150`, `150` and **To** `1270`, `1090`, and click **Select**.

## Press the plate mark

![The cream proof with a slightly darker inset rectangle, shaded at its inner edge like a dent in the paper](03-proof-paper-and-plate-mark.webp)

A printing press leaves a shallow dent the size of the engraved plate. That's
the *plate mark*, and it frames the picture.

1. Fill the selection with `#E8DFC8` and press [[Cmd+D]].
2. In the effects drawer, turn on **Inner Glow** with **Size** `8`, **Opacity** `45` and colour `#7D6C4C`.
3. Turn on **Drop Shadow** with **Offset X** and **Offset Y** both `-2`, **Blur** `2`, **Opacity** `80` and colour `#FFFAF0`. The dark inner edge and the pale rim above and to the left read as a dent.

## Draw the tote with the Lasso

![A lasso outline of the plane's rear handle on the proof, leaning forward with a rounded horn curling back at the top](04-tote-lasso.webp)

The plane faces right, with the rear handle, the *tote*, at the heel. For
reference, the finished plane's sole runs along `y 917`, from the heel at
`x 213` to the toe at `x 1214`.

1. Select **Plate Mark** and add a layer called `Wood Tint`. Set the foreground colour to `#7A3524`.
2. Pick the **Lasso** (**L**) and trace the tote. Its base is about 260 px long and hides behind the body. The back edge, where your palm sits, rises in a long convex curve. Near the top it pinches in slightly and swells into a rounded *horn* that pokes back a little toward the heel, with its top about 575 px above the sole. The front edge, where your fingers wrap, comes down in a gentle concave curve. Lean the whole handle slightly forward.
3. Choose **Edit → Fill**, then press [[Cmd+D]].

> **Tip:** Don't worry about matching the screenshot exactly. If you'd rather start from the finished shapes, open the project with the **Follow along** button at the top of this page. The tint layers hold every shape.

## Block in the flat colours

![The plane as flat colour shapes: a rosewood tote and knob, a brass wheel, and a blue-grey body with the iron leaning up at 45 degrees](05-flat-tints.webp)

These flat shapes are the stencil colours. You'll use them again later to cut
the plates.

1. On `Wood Tint`, lasso the front *knob* and fill it with the same rosewood. It's a mushroom shape about 150 px wide and 250 px tall, centred near `x 1060`, with a narrow waist and a domed top.
2. Add a layer called `Brass Tint` and fill the depth-adjuster wheel with `#C9A040`. It's a rounded slab about 100 px long, tilted at 45° just behind the iron, and it peeks over the top of the body.
3. Add a layer called `Steel Tint` and set the colour to `#5F7082`. Lasso and fill, in this order:
   - the *frog*, the casting that holds the iron, low down behind it;
   - the *iron stack*, a bar about 50 px thick that runs up and back at 45° from the middle of the sole to about `y 600`. It's three layers: the thin iron underneath, then the *chipbreaker*, a 12 px strip that stops just short of the iron's top end, and on top the *lever cap*, a 30 px thick wedge covering the middle two-thirds with a small cam bump at its upper end. Lasso the whole stack as one outline here. You'll lasso the three layers separately for the shading in a moment;
   - the *body*, last, so it covers the bottoms of everything else. It's about 160 px tall, with an almost flat top that dips at each end and rounded toe and heel.

## Paint the background tone

![A white layer with a soft grey oval in the middle and a darker grey ellipse along the bottom for the cast shadow](06-tone-vignette.webp)

Now paint the plane again, as greys only. These greys decide how thick every
engraved line will be.

1. Add a layer called `Tone` above `Steel Tint`. Press [[Cmd+A]], fill it with white, and press [[Cmd+D]].
2. Pick the **Elliptical Marquee** and drag an oval from `190, 258` to `1230, 982`. This is the engraved background, the oval *vignette* that catalogue engravings sit in.
3. Pick the **Gradient** tool and switch **Type** to **Radial** in the options bar. Click **Advanced…** to open the **Gradient Editor**. Click the bar to add a stop and set three stops: `#D2D2D2`, `#DEDEDE` at 70%, and `#FFFFFF`. Drag from the oval's centre (`710, 620`) to its right edge. The oval fades to white at the rim, so its lines will taper away there.
4. Drag a flat oval from `175, 884` to `1255, 952` for the shadow under the sole. Fill it with a radial gradient from `#7A7A7A` to `#E4E4E4`, dragged from its centre to its right end. Press [[Cmd+D]].

## Shade every part with gradients

![The plane painted in greys: a cylindrical light band down the tote and knob, a body bright along the top and dark at the sole, and a pale lever cap](07-tone-study.webp)

Light comes from the upper left. Lasso each part again on `Tone` and drag a
**Linear** gradient across it. Press [[Cmd+D]] between parts.

- **Frog:** `#3A3A3A` to `#707070`, from its back edge to the iron.
- **Iron:** `#4A4A4A` to `#8A8A8A`, across its thickness.
- **Chipbreaker:** `#9A9A9A` to `#D2D2D2`, across its thickness.
- **Lever cap:** `#8E8E8E`, `#E8E8E8` at 55%, then `#FAFAFA`, dragged from its bottom up to the cam at the top. This is the brightest part of the plane.
- **Knob:** `#383838`, `#E4E4E4` at 30%, `#9A9A9A` at 62%, then `#282828`, dragged straight across from left to right. A bright band a third of the way across makes it look round.
- **Tote:** the same four greys (`#343434`, `#E0E0E0` at 30%, `#999999` at 60%, `#262626`), dragged across the grip.
- **Brass wheel:** a **Radial** gradient from `#F4F4F4` to `#606060`, starting near its top-left corner.
- **Body,** last: `#F6F6F6`, `#C8C8C8` at 12%, `#828282` at 70%, `#505050` at 86%, then `#262626`, dragged from the top of the body straight down to the sole. The bright top edge is the light catching the side's rim.

> **Tip:** Keep the light parts above about `#C0C0C0` and the shadows below `#505050`. Mid greys give medium lines, and anything darker than about `#454545` will print solid.

## Make two ruling patterns

![The background oval selected with marching ants, with the plane's parts cut out of the selection and the body added back](08-horizontal-ruling-selection.webp)

The lines come from a pattern tile 10 px square with a 3 px black band.

1. Add a temporary layer. Use the exact-corners dialog to select `0, 0` to `10, 10` and fill it white. Select `0, 4` to `10, 7` and fill it black. Select `0, 0` to `10, 10` again and choose **Edit → Define Pattern**.
2. Fill the same square white again, select `4, 0` to `7, 10`, fill it black, select the square and **Define Pattern** again. Now you have a horizontal tile and a vertical one. Delete the temporary layer.
3. Add a layer called `Rule H` above `Tone`. Drag the background oval again with the **Elliptical Marquee**.
4. Take the plane out of the selection: [[Cmd]]+[[Alt]]-click the thumbnails of `Wood Tint`, `Steel Tint` and `Brass Tint` in the Layers panel. Then hold [[Shift]] and lasso the body to add it back. The body gets horizontal lines, like the background.
5. Choose **Edit → Fill with Pattern…**, pick the horizontal tile and click **Apply**. Press [[Cmd+D]].

## Turn a ruling square for the iron

![A diamond of diagonal lines being rotated 45 degrees with the Move tool's corner handle, over the horizontal rulings](09-diagonal-ruling-rotate.webp)

The rosewood gets vertical lines and the iron gets lines that run along its
length, at 45°.

1. Add a layer called `Rule V`. [[Cmd]]-click the `Wood Tint` thumbnail, then [[Alt]]-lasso the body to take away the hidden bottoms of the tote and knob. Fill with the vertical pattern and press [[Cmd+D]].
2. Add a layer called `Rule D`. Select a 600 × 600 square from `330, 420` and fill it with the horizontal pattern.
3. Press **V** for the **Move** tool. Hold [[Cmd]] and drag the rotation handle, the small circle just outside the selection's top-right corner, clockwise. [[Cmd]] snaps the angle in 15° steps, so stop at the third snap: 45°. Press [[Enter]], then [[Cmd+D]].

## Clip the diagonal lines to the iron

![All three rulings in place: horizontal lines in the oval and on the body, vertical lines on the tote and knob, diagonal lines on the iron and brass wheel](10-three-rulings.webp)

1. On `Rule D`, lasso the iron stack, then [[Shift]]-lasso the frog and [[Cmd]]+[[Shift]]-click the `Brass Tint` thumbnail.
2. [[Alt]]-lasso the body so nothing hides behind it.
3. Choose **Select → Inverse** and press [[Delete]], then [[Cmd+D]]. Only the diagonal lines over the iron, frog and wheel are left.

## Lighten, blur and multiply the lines

![The rulings set to Multiply over the grey tone study, with softened lines that darken toward the shadows](11-ruling-multiply.webp)

1. Background lines should be finer than the plane's, so the plane stands out. Select `Rule H`, drag the oval again, and [[Cmd]]+[[Alt]]-click the three tint thumbnails to take the plane out. Run **Filter → Brightness/Contrast…** with **Brightness** `47`. The background's black bands turn mid-grey, so after the threshold step they come out as hairlines while the plane's lines stay bold. Press [[Cmd+D]].
2. Select `Rule D` and choose **Layer → Merge Down** twice. Rename the result `Ruling`.
3. Run **Gaussian Blur…** with **Radius** `2`. Each hard band becomes a soft valley, dark in the middle and fading at the sides.
4. In the effects drawer, set the blend mode to **Multiply**. The tone study now shows through, darkening the soft lines where the grey is dark.

## Threshold the engraving

![The Threshold dialog with Preview on, turning the plane into crisp black lines that thicken in the shadows](12-threshold.webp)

1. Choose **Layer → Merge Down** to merge `Ruling` into `Tone`, and rename the layer `Key Plate`.
2. Run **Filter → Threshold…**, tick **Preview**, set **Level** to `118` and click **Apply**.

Threshold cuts every soft line at the same grey level. In a light area only the
dark centre of each line falls below the level, so the line comes out thin. In a
dark area the whole valley falls below it, so the line comes out fat. That's the
engraver's trick, done in one step.

## Set up a tapering brush for the shaving

![The Brushes modal open on the Shape tab with Size 36, Hardness 100 and Taper 440, and a preview stroke that thins to a point](13-shaving-brush-taper.webp)

A curl of wood coming out of the plane makes it look like it's working.

1. Select `Steel Tint` and add a layer called `Shaving Tint` above it. Set the colour to `#E6C795`.
2. Pick the **Brush** (**B**) and click the brush-tip thumbnail at the left of the options bar to open the **Brushes** modal. On the **Shape** tab set **Size** `36`, **Hardness** `100` and **Taper** `440`, then close it. Taper is a distance: the stroke thins along its first 440 px, so a stroke about that long ends in a fine point.

## Paint the shaving

![The flat-colour plane with the Key Plate layer hidden, and a pale tapering curl of wood rising out of the top of the body in front of the iron](14-shaving-stroke.webp)

`Shaving Tint` sits under `Key Plate`, which is still solid white, so you
couldn't see what you paint.

1. Hide `Key Plate` with its eye icon and click `Shaving Tint` again.
2. Start in the *throat*, the gap in the top of the body just in front of the lever cap. Drag up and forward, then wind the stroke into a spiral that tightens to about a third of its starting size. Do it in one stroke, about 350 px long. The taper makes the tail of the curl thin.
3. Show `Key Plate` again.

## Outline the shapes

![A new Contour layer with the plane's whole silhouette filled black and a shrunken selection inside it](15-contour-shrink.webp)

Engravers cut a firmer line around each form. You'll make the outlines from the
shapes you already have.

1. Select `Key Plate` and add a layer called `Contour` above it.
2. [[Cmd]]-click the `Steel Tint` thumbnail, then [[Cmd]]+[[Shift]]-click `Wood Tint` and `Brass Tint`. Fill black.
3. Choose **Select → Shrink…** with `3` px and press [[Delete]]. That leaves a 3 px outline around the whole plane.
4. Repeat for the inner edges with a 2 px shrink: the body, the lever cap, the chipbreaker, the iron stack, and the knob, tote and wheel. For the last five, [[Alt]]-lasso the body out of the selection first so no line runs behind the body.
5. Lasso the body, shrink it by `2` and press [[Delete]] to clear any stray line inside it.
6. [[Cmd]]-click `Shaving Tint`, select `Key Plate` and press [[Delete]], so no background lines cross the shaving. Then outline the shaving on `Contour` the same way, with a 2 px shrink.
7. **Merge Down** the `Contour` layer onto `Key Plate`.

## Knock out the white

![The Magic Wand selection covering every white pixel of the Key Plate layer, shown by marching ants around each line](16-wand-white.webp)

The key is black lines on white paper. The white has to go so the tints show
through.

1. Pick the **Magic Wand** (**W**). In the options bar untick **Contiguous** and set **Tolerance** to `40`.
2. Click any white area of `Key Plate`. Every white pixel is selected, even the gaps between lines.
3. Press [[Delete]] and [[Cmd+D]].

## Ink the key and knock it off register

![The proof with the plane coloured in: sepia lines over blue-grey steel, rosewood tote and knob, brass wheel and a pale shaving](17-key-inked.webp)

1. In the `Key Plate` effects drawer, turn on **Color Overlay** with `#2B1D14`, a warm sepia rather than pure black.
2. Hand-coloured prints are never quite in register. Select `Wood Tint`, press **V**, and nudge it `4` px right and `3` px up with the arrow keys. Nudge `Steel Tint` `3` px left and `2` px down. A sliver of paper and a little overlap at the edges is what sells the hand-made look.

## Set the title block

![The proof's title block: small italic notes under the plate mark, HAND PLANE in a heavy stencil serif, an italic subtitle and a small line in brown capitals](18-title-block.webp)

> **Tip:** With the Text tool active, changing the font or size while a text layer is selected restyles that layer. Click a non-text layer, such as `Key Plate`, before you set up each new line of type.

Set **Align** to **Center** for the first three lines. Point text then centres
on the spot you click, so click at `x 710`, the middle of the paper.

1. **Title:** **Stardos Stencil**, **Bold**, **Size** `132`, colour `#2B1D14`. Click so the capitals start about `110` px below the plate mark and type `HAND PLANE`. Click the ✓ to commit.
2. **Subtitle:** **Libre Caslon Text**, **Italic**, `36`, same colour: `No. 4 Smoothing Plane — Cast Iron, Rosewood & Brass`. Leave about `40` px between the bottom of the title and the top of the capitals.
3. **Meta line:** **Courier Prime**, **Bold**, `22`, colour `#7A4A2E`: `POCHOIR SET · ENGRAVED KEY + THREE STENCILS · PROOF 1 OF 3`. Again leave about `40` px above it. That leaves about 95 px of paper below the last line.
4. **Margin notes:** **Libre Caslon Text**, **Italic**, `22`, colour `#5A4636`, about `40` px under the plate mark. Set `Engraved at the bench` with **Left** align at the plate mark's left edge (`x 152`), and `Coloured through three stencils` with **Right** align at its right edge (`x 1268`).

## Cut the first stencil card

![A kraft-brown card filling the top plate area to the right of the proof, with a faint canvas texture](19-kraft-card.webp)

1. Select the top text layer and add a layer called `Card A`.
2. Marquee from the `1420, 80` guide corner to `2320, 490`. Fill with `#A88B60` and press [[Cmd+D]].
3. Run **Texture…** with **Canvas**, **Amount** `10`, **Size** `2` and **Detail** `50`. It reads as oiled card.
4. Turn on **Drop Shadow** (**Offset** `6`, `10`, **Blur** `18`, **Opacity** `65`, colour `#0A0604`) and **Inner Glow** (**Size** `10`, **Opacity** `60`, colour `#4A3216`). The inner glow darkens every cut edge as you cut, like paint built up on a used stencil.

## Duplicate the card down the column

![Three identical kraft cards stacked in the plate column, each snapped between its pair of guides](20-three-cards.webp)

1. Press [[Cmd+J]] to duplicate `Card A` and rename the copy `Card B`.
2. With the **Move** tool, drag it straight down until its top edge snaps to the `595` guide. Check that the layer's **Y** in the Info panel reads `595`, and nudge it with the arrow keys if not.
3. Duplicate again, rename it `Card C`, and drag it down to the `1110` guide.

## Shrink a cutting guide

![A blue-grey copy of the steel shapes selected with the Move tool's handles, being scaled down from its bottom-right corner](21-cutting-guide-scale.webp)

Each stencil is the shape of one tint. You'll copy each tint, shrink it to fit
its card and cut it out. The plates are shown smaller than the proof, as on any
contact sheet.

1. Select `Card B`, the top card in the Layers panel, so the guide sits above all three cards. Add a layer called `Guide A`. [[Cmd]]-click the `Steel Tint` thumbnail, fill the selection with any colour, and keep it selected.
2. Press **V**. Hold [[Cmd]] and drag the selection's bottom-right corner handle up and to the left until the **Info** panel shows the selection about 580 px wide, 58% of its 1000 px. [[Cmd]] keeps the scale uniform.

## Place the guide on the card

![The shrunken steel shape sitting on the top card, to the right of the space left for its label](22-cutting-guide-placed.webp)

1. Drag the shape onto `Card A` and press [[Cmd+D]] to drop it. Its top-left corner should sit at about `1661, 261`, which puts the body's heel about 240 px in from the card's edge and the sole about 45 px above the card's bottom. Check the layer's **X** and **Y** in the Info panel and nudge with the arrow keys.

Every guide has to land in the same place relative to its card, or the
stencils won't line up with each other. All three guides come from the same
drawing at the same 58% scale, so once the steel is placed you can work out
the others. On plate B the rosewood guide's top-left corner goes at about
`1676, 626`. That puts the top of the tote about 30 px below the card's top. On
plate C the brass-and-shaving guide goes at about `1824, 1304`.

## Cut the three plates

![All three cards with their shapes cut out: the steel body and iron on A, the tote and knob on B, the brass wheel and shaving on C, showing the walnut bench through the holes](23-plates-cut.webp)

1. [[Cmd]]-click the `Guide A` thumbnail, select `Card A` and press [[Delete]]. The bench shows through the hole, and the inner glow darkens its edge.
2. Press [[Cmd+D]] and hide `Guide A` with its eye icon.
3. Make `Guide B` from `Wood Tint` the same way: above the cards, scaled to 58% with [[Cmd]], and placed at `1676, 626`. Cut it out of `Card B`.
4. Make `Guide C` from `Brass Tint` plus `Shaving Tint` ([[Cmd]]-click one thumbnail and [[Cmd]]+[[Shift]]-click the other). Scale it to 58%, place it at `1824, 1304`, and cut it out of `Card C`.
5. Delete the three guide layers.

## Add the overspray

![The top plate with a soft speckled haze of blue-grey paint around the cut-out body and iron](24-overspray.webp)

Paint dabbed through a stencil always spills a little onto the card around
the hole.

1. Add a layer called `Spray A` above `Card A` and [[Cmd]]-click the `Card A` thumbnail, so the spray only lands on the card.
2. Pick the **Spray** tool (**J**) and set **Size** `56`, **Density** `50`, **Opacity** `40` and **Softness** `85`. Set the colour to `#4E5D6E`.
3. Trace once slowly around the outline of the body and the iron, then press [[Cmd+D]].
4. Repeat on plate B with rosewood `#7A3524` around the tote and knob, on a layer called `Spray B`.
5. Plate C gets two inks. Spray brass `#C9A040` around the wheel on `Spray C`, then add a second layer, `Spray C Shaving`, and spray `#E6C795` around the shaving. Raise **Density** to `70` for both, so the thin shapes still get a visible haze.

## Letter the plates

![Large stencil letters A, B and C in the lower-left corner of each card, with small typewriter captions Steel, Rosewood and Brass plus Shaving](25-plate-labels.webp)

1. Click a non-text layer. Pick **Text** with **Stardos Stencil**, **Bold**, **Size** `150`, colour `#3B2A1A` and **Center** align.
2. In the lower-left corner of each card, click about `95` px in from the card's left edge and type `A`, `B` or `C`.
3. Under each letter, set a caption in **Courier Prime**, **Bold**, `18`: `STEEL`, `ROSEWOOD` and `BRASS+SHAVING`. Keep about 30 px of card below the caption.

## Draw a registration mark

![A small crosshair in a circle drawn on the top card, to the left of the cut-out body](26-registration-mark.webp)

Registration marks let you line each stencil up on the proof. They must sit in
the same place on the proof and on every plate.

1. Select the top layer in the Layers panel and add a layer called `Reg Marks`, so the marks sit above everything.
2. With the **Elliptical Marquee**, drag a 26 px circle centred at `1611, 274` on `Card A`, to the left of the cut-out body. Fill it with `#2B1D14`, **Shrink** the selection by `3` and press [[Delete]]. That leaves a ring.
3. Pick the **Pencil** (**N**) at **Size** `3`. Click 22 px left of the ring's centre and [[Shift]]-click 22 px right of it to draw a straight line. Do the same vertically.

## Copy the mark to every corner

![A pasted copy of the registration mark being dragged to the right-hand side of the top card with the Move tool](27-registration-paste.webp)

The proof gets two marks in its side margins, level with the middle of the
picture: `125, 620` and `1295, 620`. Each card gets two, where those spots
land after the 58% shrink: one 190 px in from the left, one 30 px in from the
right, both 194 px down from the card's top.

1. Marquee a small square around the mark, then press [[Cmd+C]] and [[Cmd+V]]. The copy pastes in place on a new layer, selected, with the **Move** tool active.
2. Drag the copy to the next position and choose **Layer → Merge Down**.
3. Repeat until each card has two marks and the proof has two.

## Punch the marks through the cards

![The three cards with their registration crosses punched through as holes, and two printed marks in the proof's margins](28-registration-holes.webp)

On a stencil the marks are holes, not ink.

1. [[Cmd]]-click the `Reg Marks` thumbnail, select `Card A` and press [[Delete]]. Do the same on `Card B` and `Card C`.
2. Select `Reg Marks`, marquee the whole plate column and press [[Delete]], so only the two printed marks on the proof remain.

## Group the proof and each plate

![The Layers panel showing Proof, Plate A, Plate B and Plate C groups, with the proof's layers listed inside its group](29-groups.webp)

1. Click the `A` text layer, then [[Cmd]]-click `STEEL`, `Spray A` and `Card A`. Press [[Cmd+G]] and name the group `Plate A`.
2. Group plates B and C the same way. Plate C has five layers: `C`, `BRASS+SHAVING`, `Spray C Shaving`, `Spray C` and `Card C`.
3. Select every proof layer, from `Proof Paper` up to the title text and `Reg Marks`, and group them as `Proof`.

## Tilt the plates

![The Plate A group selected with the Move tool and rotated slightly counter-clockwise by its corner handle, the letter and caption turning with the card](30-rotate-plate.webp)

Real stencils never lie perfectly square.

1. Click the `Plate A` group's row and press **V**. The handles frame the whole group.
2. Drag the rotation handle outside the top-right corner up by about 5 px, so the card's right end rises by roughly its own border's width. That's a turn of about half a degree counter-clockwise. The text inside the group turns with the card and stays editable.
3. Drag `Plate B`'s handle down by about the same amount, and `Plate C`'s up by a little less. Keep the tilts small, so the corners stay inside the guides.

> **Tip:** To test a group move, drag `Plate B` somewhere else, then press [[Cmd+Z]]. It goes back exactly where it was, and [[Shift+Cmd+Z]] brings the move back.

## Save and export

![The finished contact sheet in Lopsy with the guides hidden and the Proof group selected](31-final-canvas.webp)

1. Choose **View → Show Guides** to hide the guides and check the whole sheet.
2. Choose **File → Save Project** to keep the layers, then **File → Quick Export PNG** for the finished image.

Try the same steps on any tool with a strong side view: a spokeshave, a brace
and bit, or an old egg beater. Paint the greys, rule the lines, threshold, and
cut one stencil for each colour.
