---
title: Design an Anatomical Book Cover with a Dissected Adder
description: Make a Victorian natural-history book cover in Lopsy, with a scaled adder, a dissection window of ribs and vessels, a halftone specimen plate and Caslon type.
published: 2026-12-28 18:00
updated: 2026-12-28
level: Advanced
duration: 120
tags: anatomical, scientific illustration, book cover, victorian, natural history, snake, lasso, texture filter, halftone, pen tool, symmetry, layer mask, group transform, text, layer effects, groups, guides, grid
related: hand-tinted-anatomical-plate-album-cover, engraved-ship-in-ice-book-cover, kraken-victorian-plate-tshirt
cover: cover.jpg
coverAlt: Lopsy with the finished Venomous Serpents book cover open. A patterned adder curls down a cream page under the title, with a window cut into its body showing ribs and vessels, a round halftone plate of an adder's head at the lower right, and the Layers panel on the right
finished: finished-venomous-serpents-cover.webp
finishedAlt: The finished Venomous Serpents book cover. On aged cream vellum inside a double ruled border, the small caps line A NATURAL HISTORY IN TWELVE PLATES sits over the title VENOMOUS in dark Caslon capitals and Serpents in red italic, with the subtitle their Anatomy, their Venom, and the Adder of the British Heath. A khaki adder with a black zigzag down its back curls in an S across the page. A window cut into its middle shows pink muscle, pale ribs, a column of vertebrae and a red and a blue vessel, labelled I to IV with ruled leader lines from a list on the left. The adder's head, with copper eyes and a red forked tongue, faces a round sepia halftone plate of a real adder's head, where the venom gland is tinted red and keyed a, and the fang keyed b. Small italic figure captions, a scale bar, and the author and London imprint finish the page
project: tutorials/anatomical-venomous-serpents-book-cover/ef03a8d0b55a/anatomical-venomous-serpents-book-cover.lopsy
---

Victorian natural-history books had a look of their own: cream paper, a
plate drawn as carefully as an engineering diagram, little italic captions,
and a red title that a printer had to run through the press a second time.
In this tutorial you'll design the cover of a made-up one, *Venomous
Serpents*, at 1200 × 1800 px (a 6 × 9 inch book at 200 dpi):

- aged vellum with paper tooth, foxing, darkened edges and fibres
- an adder drawn with the Lasso, painted with its zigzag, shaded and given scales with the Texture filter
- a dissection window cut into its body, with ribs drawn using a mirrored brush, vessels drawn with the Pen, and the whole group rotated onto the body and masked
- a photo of a real adder's head turned into a halftone plate and hand-coloured
- a Caslon and Fell title block, numbered callouts with leader lines, captions and a scale bar

The photo is [Vipera Berus2](https://commons.wikimedia.org/wiki/File:Vipera_Berus2.jpg)
by Caudatejake (Jake Scott), on Wikimedia Commons under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Download it
before you start. Any side-on photo of a snake's head will work the same way.
Because of that licence, credit the photographer wherever you share the
finished cover.

Along the way you'll use:

- the **Lasso**, the **Rectangular** and **Elliptical Marquee**, adding with [[Shift]] and subtracting with [[Alt]]
- the **Brush** with [[Shift]]-click lines, soft shading inside a selection, and **Symmetry**
- the **Pencil** for hairlines, the **Eraser**, and the **Pen** tool, which strokes a path when you press [[Enter]]
- **Filter → Texture…** (Rough, Cells and Streaks), **Clouds**, **Fibers**, **Halftone**, **Desaturate** and **Brightness/Contrast**
- **Inner Glow**, **Drop Shadow**, **Stroke** and **Color Overlay**, plus **Copy effects** and **Paste effects**
- **Group Layers**, rotating a whole group, a group **layer mask**, and a grid-snapped group move
- live text in **Libre Caslon Display**, **IM Fell English** and **IM Fell English SC**, and filling a selection of the title's letters

The palette:

- Vellum `#EFE4C8`, foxing umber `#5B4A33`, burnt edge `#8A6A3E`
- Ink `#2A1E14`, sepia `#3A2A1C`
- Adder khaki `#9C8B63` / `#A6956C`, zigzag `#2B2016`, spots `#3A2B1E`, bone `#F4EEDC`
- Oxblood `#8E1F1B`, flesh `#C98C78`, artery `#9A3B30`, vein `#4A5E73`
- Copper eye `#9C4A22`, plate mat `#F6EFDD`

Keep the **Info** panel open: it shows the pointer's position in document
pixels, which is how positions are given below. Name each layer as you go,
as in the screenshots: later steps refer to them by name.

> **Tip:** Shortcuts are written for a Mac. On Windows or Linux use [[Ctrl]] wherever it says [[Cmd]].

> **Tip:** When a text layer is selected, changing the Text tool's font, size, colour or alignment restyles that layer. Before you set up a new piece of type, click a picture layer. Also start new type on an empty part of the page: a Text click inside an existing text box edits that box instead of starting a new one.

## Lay down the vellum

![A tall cream document with a faint rough paper tooth, and two layers, Paper Tooth and Background, in the Layers panel](01-vellum-paper.webp)

1. Choose **File → New**, set **Width** `1200` and **Height** `1800`, and click **Create**.
2. Click **Background**, set the foreground colour to `#EFE4C8` and choose **Edit → Fill**.
3. Click **Layer 1** and rename it `Paper Tooth` (double-click the name). Fill it with mid grey `#808080`.
4. Choose **Filter → Texture…**, pick **Rough**, and set **Amount** `40`, **Size** `6` and **Detail** `70`. Click **Apply**.
5. Open the layer's effects drawer (the sparkle icon on its row), set the blend mode to **Overlay**, and set the layer's opacity to `55 %`. The grey disappears and only the bumps of the paper remain.

## Age the paper

![The cream page now mottled with faint brown clouds and darkening toward its edges and corners](02-foxing-and-edge-burn.webp)

Old paper goes blotchy (collectors call it *foxing*) and darkens where hands
and light reach the edges.

1. Add a layer called `Foxing`, fill it with `#5B4A33` and run **Filter → Clouds…** with **Scale** `6`. Set its blend mode to **Multiply** and its opacity to `9 %`. Keep it faint: at full strength it looks like camouflage.
2. Add a layer called `Edge Burn`. Pick the **Gradient** tool, set **Type** to **Radial**, and click **Advanced…**. Make three stops: `#EFE4C8` at 0 % opacity on the left, the same colour at 0 % opacity at about 62 %, and `#8A6A3E` at full opacity on the right. Click **Done**.
3. Drag from the centre of the page out past the bottom right corner. Set the layer to **Multiply** at `60 %`.

## Set up guides and the border marquee

![Cyan guides at the margins, the centre and the top and bottom of the art area, and a thin rectangular ring marquee just inside the page edge](03-border-ring-marquee.webp)

1. Click in the top ruler at x `70`, `600` and `1130` to drop three vertical guides, and in the left ruler at y `70`, `470`, `1560` and `1730` for horizontal ones. They mark the margins, the centre line, and the top and bottom of the picture area.
2. Click **Edge Burn**, add a layer called `Border`, and set the colour to ink `#2A1E14`.
3. With nothing selected, click once with the **Rectangular Marquee** (don't drag). A dialog opens where you can type exact corners: From `44, 44` To `1156, 1756`. Then hold [[Alt]] and click again, and enter `48, 48` to `1152, 1752`. Alt subtracts the second box, which leaves a 4 px ring.

## Rule the plate border

![A heavy outer rule and a hairline inner rule around the page, with small black diamonds at the four corners](04-plate-border.webp)

1. Choose **Edit → Fill** to fill the ring with ink, then press [[Cmd+D]].
2. Pick the **Pencil** at **Size** `2`. Click the inner rule's top-left corner at (58, 58), then hold [[Shift]] and click the other three corners and back to the start. Shift-clicks draw straight lines between them. A 2 px marquee ring would be thinner than a screen pixel at this zoom, which is why the Pencil is the better tool here.
3. Put a small diamond on each corner where the rules meet: zoom in, drag a diamond about 28 px across with the **Lasso**, fill it, and repeat.

## Lasso the adder's body

![The aged page with a long S-shaped lasso outline: a thin tail at the upper left, a broad loop to the right, a run back across the middle and a curl down to the lower left](05-body-lasso.webp)

The snake is one long shape. Think of an S: the tail starts thin at the upper
left, swings right in a big loop, runs back left across the middle of the
page, then curls down and round to the head at the lower left, facing right.

1. Add a layer called `Body` above **Border** and set the colour to khaki `#9C8B63`.
2. With the **Lasso**, drag slowly round the whole outline in one go. Work down one edge of the snake and back up the other:
   - Start at the tail tip, just inside the left margin a little below the art-area guide (about y `640`).
   - Run the top edge right and gently down into a big loop that almost touches the right margin at around y `900`.
   - Come back left across the middle of the page (about y `1050`), round a bend that nearly reaches the left margin, and curl in to the neck at about (385, 1400).
   - Cut the neck off square, then come all the way back along the other edge.
   - Keep the body about 125 px wide through the middle, narrowing to about 75 px at the neck. Taper it to a point over the first third of the tail.
   It takes a couple of tries to get a smooth curve, so press [[Cmd+D]] and redraw if a bend comes out lumpy.
3. Choose **Edit → Fill**, then press [[Cmd+D]].

## Add the head

![The khaki snake filled in, ending in a broad, rounded triangular head at the lower left pointing right](06-body-and-head.webp)

1. Add a layer called `Head` and set the colour to `#A6956C`.
2. Lasso a viper head at the end of the neck, starting its outline over the square end of the neck so the two overlap. It's a rounded wedge, widest (about 185 px) a third of the way along, then tapering to a blunt snout about 220 px from the neck. Point it right, toward where the specimen plate will go.
3. Fill it and deselect. Adders have heads clearly wider than their necks, so don't be shy with the width.

## Paint the zigzag

![The body with its marching ants on, and a bold dark zigzag running down the middle of the back from tail to neck](07-zigzag.webp)

Painting inside a selection keeps every stroke on the snake.

1. Click **Body**, then [[Cmd]]-click its thumbnail in the Layers panel. That loads the body's shape as a selection.
2. Pick the **Brush**. Open the brush presets (the tip thumbnail at the left of the options bar), choose **Hard Round**, and set **Size** `22`, **Hardness** `100` and **Opacity** `100`.
3. Set the colour to `#2B2016`. Click a point just off the centre line near the tail. Then hold [[Shift]] and click from side to side every 23 px or so, all the way to the neck. Shift-clicking draws straight lines, so you get a crisp zigzag.

## Dot the flanks

![Two rows of dark spots running along both sides of the body, alternating large and small](08-flank-spots.webp)

1. Set the colour to `#3A2B1E` and the brush **Size** to `15`.
2. Click a row of spots down each flank, about a third of the way in from the edge, one pair every 46 px. Skip every other pair.
3. Drop the size to `10` and click the pairs you skipped. Two sizes keep the spots from looking like rivets.

## Shade the body round

![The body with soft dark shading along one edge and a pale sheen along the other, so it looks rounded](09-body-shading.webp)

1. Keep the selection. In the brush presets, set **Size** `70`, **Hardness** `0` and **Opacity** `35`.
2. Set the colour to ink `#2A1E14` and paint one long stroke along the shadow side of the body, the side facing away from the top left of the page. Let the brush hang half off the edge; the selection clips it.
3. Set **Size** `46`, **Opacity** `30` and colour bone `#F4EEDC`, and paint a sheen along the lit side, a little in from the edge.

## Give it scales

![The body covered in a fine network of dark cell edges, like overlapping scales, with the zigzag and spots still crisp](10-cells-scales.webp)

1. Press [[Cmd+D]] to deselect.
2. Choose **Filter → Texture…** and pick **Cells**. Set:
   - **Amount** `45` and **Size** `7`
   - **Detail** `15`, **Stretch** `1.6` and **Contrast** `45`
   - **Mode** **Darken**
3. Click **Apply**. Darken only ever darkens, so the cell edges become scale outlines without washing out the zigzag. The default Light & Dark mode would lighten it to grey.

## Lift it off the page

![The adder now looks rounded and slightly raised off the paper, with a soft shadow under it and its tail tip fading out](11-body-effects.webp)

1. In the effects drawer, turn on **Inner Glow**: **Size** `22`, **Opacity** `65`, colour `#1F150D`. It darkens every edge inward, which rounds the body.
2. Turn on **Drop Shadow**: **Offset X** `5`, **Offset Y** `8`, **Blur** `24`, **Opacity** `24`, colour `#3A2A1C`. Keep it soft. A dark, hard shadow makes the snake look like a sticker.
3. Close the drawer. Pick the **Eraser** at **Size** `70` and **Opacity** `45`, and brush once over the last 100 px or so of the tail so it fades instead of ending in a hard point.

## Mark the head

![A close view of the head with a dark V on the crown, dark stripes running back from the eyes, and the marching ants around it](12-head-markings.webp)

1. Click **Head** and [[Cmd]]-click its thumbnail to select it.
2. Pick the **Brush** with the **Hard Round** preset at **Size** `16`, colour `#3E2D1F`. Click on the crown near the back of the head, [[Shift]]-click a point at the middle of the head, and [[Shift]]-click back to the other side. That's the adder's dark V.
3. At **Size** `11`, draw a stripe on each side from just behind where the eye will be, back to the angle of the jaw.
4. With the soft brush (Hardness `0`), shade the side away from the light in ink and sheen the other side in bone, as you did on the body. Paint a short pale brow ridge over each eye position at **Size** `12`, **Opacity** `45`.
5. Deselect and run **Texture…** with **Cells** again: **Amount** `45`, **Size** `7`, **Detail** `30`, **Contrast** `30`, **Darken**.

## Eyes, nostrils and tongue

![The finished head with copper eyes set inside the head, slit pupils, two nostrils at the snout, and a red forked tongue](13-eyes-and-tongue.webp)

1. Set the colour to copper `#9C4A22`. With the **Elliptical Marquee**, drag a 20 px circle on each side of the head, set well inside the outline about two-thirds of the way to the snout, and fill each one.
2. Deselect, pick the **Pencil** at size `3` in near-black `#0D0906`, and draw a short slit pupil across each eye. At size `5`, click two nostril dots at the snout.
3. Click **Body**, open its effects drawer and click **Copy effects** in the drawer header. Click **Head**, open its drawer and click **Paste effects**. The head gets the same glow and shadow.
4. Click **Body** again and add a layer called `Tongue` (it sits under the head). With the **Pencil** at size `4` in oxblood `#8E1F1B`, draw the tongue out from the snout. Then draw two short size `3` lines for the fork.

## Mark out the dissection window

![A long, slightly rounded lasso outline with uneven sides, drawn along the middle run of the body](14-window-lasso.webp)

The dissection goes on the long, fairly straight run of body across the
middle of the page, where it's widest.

1. Click **Body**. With the **Lasso**, draw a long window on the body from about x `500` to x `870`.
   - Keep about 13 px of skin on each side.
   - Let the edges wobble a little, like a cut.
   - Round the two ends a little, so it's a long window with soft corners.

## Cut the skin away

![The window now empty, showing the cream paper through a hole in the snake's skin](15-skin-cut.webp)

Press [[Delete]]. The hole goes through the zigzag and scales too, and the
body's Inner Glow and Drop Shadow now run around the cut edge as well,
which is exactly what gives it depth.

## Lay flesh under the cut

![Pink, finely streaked flesh showing through the window, darker toward its edges](16-flesh.webp)

1. Click **Border** and add a layer called `Flesh`. It sits under **Body**, so it only shows through the hole.
2. Lasso the same window again, about 10 px bigger all round, and fill it with flesh pink `#C98C78`. Deselect.
3. Run **Texture…** with **Streaks**: **Amount** `30`, **Size** `3`, **Detail** `40`. Set **Angle** to the slope of the body there (about `174°`), so the fibres run along the snake.
4. Turn on **Inner Glow**: **Size** `16`, **Opacity** `70`, colour `#5A1410`.

## Draw the vessels with the Pen

![A dull red artery and a slate blue vein drawn as two gently wavy horizontal lines across the window](17-pen-vessels.webp)

You'll draw the insides level (horizontal) first and rotate them onto the
body afterwards. Level is much easier to draw.

1. Click **Flesh** and add a layer called `Vessels`.
2. Set the colour to `#9A3B30`. Pick the **Pen** tool and set **Stroke** to `7`.
3. Click a point just past the left end of the window, slightly below its middle. Then click-drag two anchors across the window, so the line waves gently. Click a last point just past the right end.
4. Press [[Enter]]: the Pen saves the path and strokes it in the foreground colour. That's the aorta.
5. Click an empty corner of the canvas and press [[Escape]] to deselect the path. Then draw the vein the same way, slightly above the centre, in `#4A5E73` with **Stroke** `6`.

## Draw the ribs with a mirror

![Pale curved ribs fanning out above and below a centre line across the window, each top rib mirrored below, with the symmetry centre marker showing](18-mirrored-ribs.webp)

1. Add a layer called `Ribs`. Pick the **Brush**, choose **Hard Round** at **Size** `4`, and in the brush presets' **Shape** tab set **Taper** `60` so each rib thins out.
2. Turn on **Symmetry Horizontal** in the options bar, then [[Cmd]]-click the centre of the window to move the mirror line there.
3. Set the colour to bone `#F4EEDC`. Starting just above the centre line, draw one rib curving up and back toward the tail. The mirror draws its partner below.
4. Repeat every 18 px along the window. Draw a few extra past each end; anything outside the window gets masked later.
5. Turn **Symmetry Horizontal** off.

## Stack the vertebrae

![A row of small square marquees along the centre line, added one after another into a single selection](19-vertebra-marquees.webp)

1. Add a layer called `Vertebrae` and press [[Cmd+D]].
2. Zoom in to about 200 %. With the **Rectangular Marquee**, drag a 12 × 16 px box on the centre line at the first rib. Hold [[Shift]] and drag another at each rib, so they add up into one selection of evenly spaced little blocks.

## Finish the spine

![The window with pale vertebrae outlined in sepia along the centre, ribs outlined the same way, and the red and blue vessels showing between them](20-anatomy-flat.webp)

1. Fill the blocks with bone and deselect. With the **Pencil** at size `2` in sepia `#3A2A1C`, draw a line through the middle of them.
2. Give **Vertebrae** a **Stroke** of `2` in `#3A2A1C` and a **Drop Shadow** of **Offset X** `2`, **Offset Y** `4`, **Blur** `4`, **Opacity** `55` in `#5A1410`.
3. Click **Copy effects** in the drawer, click **Ribs**, and click **Paste effects**. Both now look engraved.

## Rotate the anatomy onto the body

![The Vessels, Ribs and Vertebrae grouped as Anatomy, framed by one set of transform handles and being turned a few degrees anticlockwise](21-rotate-anatomy-group.webp)

1. Click **Vessels**, [[Shift]]-click **Vertebrae**, and press [[Cmd+G]] to group them. Rename the group `Anatomy`.
2. Press [[Cmd+D]] so nothing is selected, and pick the **Move** tool. With the group selected, one set of handles frames all three layers.
3. Drag the round rotate handle at the top right anticlockwise about 6°, until the spine lines up with the run of the body. Press [[Enter]].

## Mask it to the window

![The finished dissection: ribs, vertebrae and vessels visible only inside the window, with the skin rim and shadow around it](22-masked-dissection.webp)

1. [[Cmd]]-click the **Flesh** thumbnail to load its shape as a selection.
2. Click the **Anatomy** group and click **Add Mask** at the bottom of the Layers panel. With a selection active, the new mask shows only what's inside it, so the extra ribs disappear under the skin.
3. Click the group's own row to leave mask editing, and press [[Cmd+D]].

## Make the plate mat

![A cream circle with a dark ruled edge and a soft shadow at the lower right of the page, inside the snake's lower bend](23-medallion-mat.webp)

1. Click **Head** and add a layer called `Medallion Mat`.
2. With the **Elliptical Marquee**, drag a circle about 390 px across, centred near (850, 1296) in the space inside the lower bend. Fill it with `#F6EFDD` and deselect.
3. Turn on **Stroke** `3` in ink `#2A1E14` and **Drop Shadow** **Offset X** `6`, **Offset Y** `10`, **Blur** `18`, **Opacity** `40`.

## Place and scale the photo

![The adder photo dropped onto the page, selected, with a corner handle being dragged inward to shrink it](24-scale-photo.webp)

1. Drag the downloaded photo onto the canvas. It lands as a new layer, fitted to the page width; rename it `Adder Photo`.
2. [[Cmd]]-click its thumbnail to select it. With the **Move** tool, hold [[Cmd]] and drag the bottom-right corner handle inward until the photo is a bit over half its size. Cmd keeps the proportions. Press [[Enter]] and deselect.
3. Drag the photo so the adder's eye sits just left of the centre of the mat.

## Trace the adder

![A lasso outline around the snake in the photo: its head and neck and the coils behind it, leaving out the grass](25-trace-adder.webp)

1. With the **Lasso**, trace round the snake: along the top of the coil, over the head and snout, back under the jaw and throat, and down round the lower coil to the bottom of the photo.
2. Choose **Select → Feather…** and feather by `2` px so the edge isn't sharp.

## Fade the grass

![The grass around the snake lifted to a pale, washed-out green, while the snake keeps its full colour](26-lift-grass.webp)

Busy grass would drown the head once it's turned into dots, but deleting it
leaves a hard wedge in the circle. Fade it instead.

1. Choose **Select → Inverse** ([[Cmd+Shift+I]]) so the grass is selected.
2. Run **Filter → Brightness/Contrast…** with **Brightness** `45` and **Contrast** `-40`. Deselect.

## Print it as a halftone

![The photo turned into fine black dots on a 45 degree screen, the snake dark and the faded grass only faintly dotted](27-halftone.webp)

1. Choose **Filter → Desaturate**.
2. Run **Brightness/Contrast…** again with **Contrast** `45`.
3. Run **Filter → Halftone…** with **Dot Size** `3`, **Angle** `45` and **Softness** `0.5`. White prints nothing, so the light grass becomes sparse dots and the snake stays solid.

## Tint it and crop to the circle

![The halftone head tinted sepia and cropped to a circle inside the cream mat, like a photogravure plate](28-circle-mask.webp)

1. In the effects drawer, turn on **Color Overlay** in `#3A2A1C` and set the blend mode to **Multiply**. The black dots turn sepia and the white between them drops out.
2. With the **Elliptical Marquee**, drag a circle about 356 px across on the centre of the mat, inside the ruled edge.
3. Click **Add Mask**. Click the layer's row to leave mask editing, and deselect.

## Hand-colour the venom gland

![An almond-shaped red venom gland, finely hatched, behind the eye in the halftone, with a thin red duct running forward to the snout](29-venom-gland.webp)

Plates like this were often coloured by hand, one tint at a time.

1. Add a layer called `Venom Gland` above the photo. Lasso an almond about 165 px long behind and below the eye, where the head bulges at the jaw, and fill it with oxblood `#8E1F1B`.
2. Run **Texture…** with **Streaks**: **Amount** `70`, **Size** `2`, **Angle** `45`, **Contrast** `70`, mode **Lighten**. The fill turns into diagonal hatching.
3. Set the blend mode to **Multiply** at `70 %` opacity, so the dots show through.
4. With the **Brush** (Hard Round, size `4`), [[Shift]]-click a thin duct from the front of the gland along the upper lip to the snout.

## Add the fang and the keys

![A small curved white fang under the snout, the eye tinted copper, and italic letters a and b in the cream space with hairline leaders to the gland and fang](30-fang-and-keys.webp)

1. Add a layer called `Fang`. Lasso a slim curved tooth hanging from the upper jaw near the snout, fill it with bone and give it a **Stroke** of `1` in ink.
2. Click **Venom Gland**, set a soft brush (Hardness `60`, Opacity `80`) at size `22` in copper `#9C4A22`, and click once on the eye.
3. Set the key letters in **IM Fell English** italic, size `32`, in ink: an *a* in the clear paper below the jaw and a *b* beside the fang. Name the layers `Key a` and `Key b`.
4. On a new layer called `Key Leader`, draw a size `1` **Pencil** hairline from each letter to its part.

## Set VENOMOUS

![The top of the page with A NATURAL HISTORY IN TWELVE PLATES in small caps and VENOMOUS in large thin-and-thick Caslon capitals, with transform handles around it](31-venomous-title.webp)

1. Click **Edge Burn** so the type goes under the snake layers.
2. Pick the **Text** tool. Set **IM Fell English SC**, **Size** `26`, **Align** center and sepia `#3A2A1C`. Click on the centre guide and type `A NATURAL HISTORY IN TWELVE PLATES`. Press [[Tab]] to commit, and rename the layer `Kicker`. In the **Text** panel, set **Letter spacing** `5`.
3. With the **Move** tool, drag it so its top sits at about y `98`.
4. Click **Edge Burn** again. Set **Libre Caslon Display**, **Size** `150`, ink `#2A1E14`. Type `VENOMOUS`, commit, rename it `Title Venomous`, set **Letter spacing** `8`, and move it to sit about 50 px under the kicker.

## Finish the title block

![VENOMOUS over a red italic Serpents, the italic subtitle below, and a thin rule with a centre diamond between the kicker and the title](32-title-block.webp)

1. Click **Edge Burn**. Set **IM Fell English**, **Font style** italic, **Size** `160`, oxblood `#8E1F1B`, and set **Letter spacing** back to `0`, because the Text tool remembers the last spacing you used. Type `Serpents` in an empty part of the page, commit, and move it to sit 16 px under VENOMOUS.
2. Do the same for the subtitle, italic at **Size** `31` in sepia: `their Anatomy, their Venom, & the Adder of the British Heath`. Leave about 26 px under the *p* of Serpents so the descender has room.
3. Add a layer called `Title Rules`. With the **Pencil** at size `2` in ink, draw a rule either side of the centre between the kicker and VENOMOUS. Leave a gap in the middle and lasso a small diamond into it.

## Select the title's letters

![VENOMOUS with marching ants running round every letter](33-title-letters-selected.webp)

[[Cmd]]-click the **VENOMOUS** layer's thumbnail. That loads the shapes of
its letters as a selection, just like a picture layer's. The text stays live
and editable underneath.

## Ink them with a gradient

![VENOMOUS now inked with a gradient from near-black at the top to warm brown at the base, with a faint worn texture](34-title-ink.webp)

1. Add a layer called `Title Ink` above the text.
2. Pick the **Gradient** tool (**Linear**). In **Advanced…**, set `#120C08` on the left, ink `#2A1E14` at about 55 % and `#6A4428` on the right.
3. Drag from the top of the letters straight down to their baseline, then deselect.
4. Run **Texture…** with **Rough**: **Amount** `35`, **Size** `2`, **Detail** `60`, **Contrast** `40`, mode **Lighten**. It nibbles the ink like a worn piece of type.

## Label the dissection

![Four labels, I. Costae, the ribs, II. Vertebrae, III. Aorta dorsalis and IV. Vena cava, on the left, with leader lines that run across to a common column and then down to dots on each part inside the window](35-callout-leaders.webp)

1. Click **Title Ink**. Set **IM Fell English**, roman, **Size** `24`, **Align** left, sepia. Click at x `120`, y `806` and type `I.  Costae, the ribs`. Commit, then add three more lines below it, 38 px apart: `II.  Vertebrae`, `III.  Aorta dorsalis` and `IV.  Vena cava`. Name the four layers `Callout I` to `Callout IV`.
2. Add a layer called `Leaders`. With the **Pencil** at size `2` in sepia, draw a leader from each label:
   - Click just after the label, and [[Shift]]-click straight across to a common column about 16 px past the longest label.
   - Then [[Shift]]-click diagonally down onto that part inside the window: a rib, a vertebra, the red artery, the blue vein.
   - Order the targets from right to left as you go down the list, so no two leaders cross.
3. Switch to the **Brush** at size `7` in ink and click a dot on the end of each leader.
4. Select **Callout I** to **Leaders**, group them as `Callouts` and collapse the group.

## Caption the figures

![The italic caption Fig. 1 under the subtitle, and Fig. 2 Head of the Adder: a, venom gland; b, fang under the plate](36-figure-captions.webp)

1. Click the **Callouts** group. Set italic **IM Fell English** at size `21` and, on an empty part of the page, type `Fig. 1.  Vipera berus, Linn., the common Adder; dorsal aspect`. Name it `Fig 1 Caption` and move it to be centred, about 24 px under the subtitle and well clear of the tail.
2. At size `20`, type `Fig. 2.  Head of the Adder:  a, venom gland;  b, fang` name it `Fig 2 Caption` and centre it under the plate.

## Set the imprint

![A rule with a centre diamond near the bottom, then BY EDMUND V. SALTMARSH, F.L.S. and LONDON: HOLLOWAY & STRAND, MDCCCXCI in small caps](37-footer.webp)

1. Add a layer called `Footer Rule` and draw a rule with a centre diamond at y `1584`, as you did under the kicker.
2. In **IM Fell English SC**, set `BY EDMUND V. SALTMARSH, F.L.S.` at size `30`, letter spacing `4`, in ink, and move it so its top is at y `1610`.
3. Set `LONDON:  HOLLOWAY & STRAND,  MDCCCXCI` at size `20` in sepia and seat it about 22 px below.
4. Group the rule and the two lines as `Footer`.

## Move the plate as one piece

![The page with the grid showing, and the specimen plate group moved a little down and right, snapped to the grid](38-plate-grid-move.webp)

1. Click **Medallion Mat**, [[Shift]]-click the topmost of the plate's layers (the keys and **Key Leader**), and group them as `Specimen Plate`. Leave **Fig 2 Caption** out of the group.
2. Turn the grid on with [[Cmd+']].
3. With the **Move** tool, drag the plate slightly down and to the right. It snaps to the grid and gains a little more breathing room from the body.
4. Turn the grid off and re-centre **Fig 2 Caption** under the plate.

## Add a scale bar

![A small black and white scale bar with the italic label Scale of inches in the empty lower left corner](39-scale-bar.webp)

Scientific plates usually carry a scale, and the empty lower left corner
needs something small.

1. Click **Footer** and add a layer called `Scale Bar`. With the **Rectangular Marquee**, drag four 40 × 7 px boxes side by side from about (110, 1528), holding [[Shift]] for each one after the first. Fill them with vellum.
2. Select the first and third boxes the same way and fill them with ink. Then give the layer a **Stroke** of `1` in ink.
3. Set `Scale of inches` in italic Fell at size `18` and centre it under the bar.

## Finish with paper fibres

![The finished cover in Lopsy, now with very fine vertical paper fibres across the vellum](40-paper-fibres.webp)

1. Click **Edge Burn** and add a layer called `Paper Fibres`. The fibres belong to the paper, so they go under all the ink.
2. Fill it with white and run **Filter → Fibers…** with **Variance** `20` and **Strength** `12`.
3. Set it to **Multiply** at `14 %`.
4. Choose **View → Show Guides** to hide the guides, and export with **File → Quick Export PNG**. Save the project too, with **File → Save Project**.
