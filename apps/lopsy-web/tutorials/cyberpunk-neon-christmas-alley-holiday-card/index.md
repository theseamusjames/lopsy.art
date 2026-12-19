---
title: Design a Cyberpunk Neon Christmas Card
description: Paint a cyberpunk Christmas card in Lopsy, with a neon-tube tree, glowing Japanese blade signs, paper lanterns, snow and wet-street reflections.
published: 2026-12-19 17:00
updated: 2026-12-19
level: Advanced
duration: 120
tags: holiday card, christmas card, cyberpunk, neon, perspective, layer effects, outer glow, symmetry, vertical text, japanese text, distort, reflections, layer mask, magic wand, spray, filters, blend modes, groups, text
related: cyberpunk-neon-dragon-logo, cyberpunk-robotaxi-app-mockup, balsam-fir-botanical-plate-holiday-card
cover: cover.jpg
coverAlt: Lopsy with the finished Alley Yuletide card open. A neon green Christmas tree stands in a purple back alley under a pink neon Merry Christmas sign, with red paper lanterns, a pink 聖夜酒場 sign on the left and a cyan ホテル sign on the right. The Layers panel lists Grain, Vignette, Footer, HUD Frame and the snow layers.
finished: finished-alley-yuletide-christmas-card.webp
finishedAlt: The finished card. A narrow alley runs back to a violet city glow, with dark towers and scattered amber windows at the far end. A neon-tube Christmas tree in white-green light fills the middle, with magenta, cyan and amber baubles, a warm fairy-light garland, a pale gold star and three neon-outlined gifts at its foot. Four red paper lanterns hang from a cable across the alley. The word Merry Christmas glows in pink neon script across the top, hung on two thin wires and tilted slightly. A tall pink sign reading 聖夜酒場 hangs off the left wall, a small amber ラーメン sign further back, and a cyan ホテル sign on the right. A lit doorway glows on the left wall and a strip of coloured windows runs along the right wall. Snow falls over everything and settles on the tops of the signs and gifts. The tree and the signs reflect in the wet purple street. Thin cyan corner brackets frame the card, and the footer reads PEACE ON EARTH · GOODWILL TO ALL SYSTEMS.
project: tutorials/cyberpunk-neon-christmas-alley-holiday-card/7dadf0371559/cyberpunk-neon-christmas-alley-holiday-card.lopsy
---

A Christmas card doesn't have to be a snowy village. This one is set in a cyberpunk back alley on Christmas Eve: wet asphalt, a far city glowing through the end of the street, vertical Japanese signs, paper lanterns and a Christmas tree bent out of neon tubing. I've called it **Alley Yuletide**.

The look comes from two things. The first is a single **vanishing point**. Every wall edge, window strip and pipe runs to one spot, so the alley feels deep even though everything is flat colour. The second is **neon**: each tube is a pale, almost white core with a coloured **Stroke** and a big soft **Outer Glow** in a saturated version of the same hue. Paint the core pale and let the effects add the colour. That's what makes it read as light rather than paint.

Wet streets sell the night. You'll copy the lit tree, flip it upside down under itself and blur it, then streak coloured light under each sign. The card is 1500 × 2100 px, a 5 × 7 card.

Along the way you'll use:

- the **Gradient** tool and the **Gradient Editor**, in linear and radial modes, and a gradient on a **layer mask**
- **Filter → Clouds...**, **Add Noise...**, **Threshold...**, **Pixelate...**, **Texture...** (Rough, Grain and Streaks), **Motion Blur...**, **Gaussian Blur...**, **Hue/Saturation...**, **Bloom...** and **Chromatic Aberration...**
- the **Lasso**, **Rectangular Marquee** and **Elliptical Marquee**, **Select → Shrink...**, **Grow...** and **Feather...**, and the **Magic Wand** with and without **Contiguous**
- the **Move** tool's **Distort** mode and **Flip Vertical**, and live text rotation
- the **Pencil** with [[Shift]]-click straight lines, **Symmetry**, the **Brush** with wide spacing, the **Spray** tool and **Burn**
- the **Stroke**, **Outer Glow**, **Inner Glow** and **Color Overlay** effects, with **Copy effects** and **Paste effects**
- **Screen**, **Overlay** and **Multiply** blend modes, **Copy** and **Paste**, **Copy Merged**, and layer groups
- vertical Japanese text, **Letter spacing** in the Text panel, and guides placed from the rulers

The fonts are **Neonderthaw** for the neon script, **Noto Sans JP** for the signs and **Orbitron** for the footer.

The palette:

- Night sky `#06041A` → `#1C0A42` → `#5A1680` → `#FF4FA0` → `#3A0D46` → `#0A0714`
- Walls `#150F27`, `#1B1430`, pipes `#2A2140`, sign boxes `#120A1E`
- Street `#33204A` → `#0A0810`
- Neon pink `#FF2BD6`, pink core `#FFD0F4`
- Neon cyan `#19E6FF`, cyan core `#D2FCFF`
- Neon green `#22FF7A`, green core `#D8FFE8`
- Amber `#FFB020`, window light `#FFC46B`, lantern red `#E3203B`, star `#FFF2B8`

> **Tip:** Positions are given in canvas pixels, with 0, 0 at the top left. The **Info** panel shows where the pointer is. To fill a selection with a flat colour, set the foreground colour in the **Color** panel's hex field and choose **Edit → Fill**.

> **Tip:** New layers are added above the active layer, and inside its group if it's in one. Before adding a layer, click the layer you want it to sit above.

> **Tip:** To select a layer's pixels, hold [[Cmd]] ([[Ctrl]] on Windows and Linux) and click the layer's thumbnail in the Layers panel.

## Set up the canvas and the vanishing point

![An empty white 1500 by 2100 canvas with a vertical blue guide down the middle and a horizontal guide just over halfway down](01-guides-vanishing-point.webp)

Open [Lopsy](/). In the **New Document** dialog, set **Width** to `1500` and **Height** to `2100` and click **Create**.

Guides are placed by clicking a ruler. Click the top ruler at `750` for a centre line, then click the left ruler at `1150` for the horizon. Where they cross, at 750, 1150, is the **vanishing point**. Everything in the alley will run towards it.

Leave the empty **Layer 1** at the top of the Layers panel. It marks the top of the stack, and you'll click it later whenever a layer needs to go on top.

## Paint the night sky

![The Gradient Editor with six stops running from near-black blue through violet to a hot pink band and back to dark plum](02-sky-gradient-editor.webp)

Select **Background** and pick the **Gradient** tool. Set **Type** to **Linear** and click **Advanced...** to open the **Gradient Editor**. Click the bar to add stops, and colour them:

- 0%: `#06041A`
- 40%: `#1C0A42`
- 62%: `#5A1680`
- 74%: `#FF4FA0`
- 82%: `#3A0D46`
- 100%: `#0A0714`

Click **Done**. Drag from the top of the canvas straight down to about y 1560. The hot pink band lands just above the horizon, which will be the glow at the far end of the alley.

## Add smog with Clouds

![The Clouds dialog at Scale 6 with Preview on, filling the canvas with soft black and white cloud shapes](03-smog-clouds.webp)

Add a layer above **Background** with the **Add Layer** button and double-click its name to rename it `Smog`. Choose **Filter → Clouds...**, set **Scale** to `6` and click **Apply**.

Open the layer's effects with the sparkle icon on its row. The **Blend** menu at the top of that drawer sets the layer's blend mode: choose **Overlay**, and close the drawer. Click the layer's opacity and set it to `45%`. Overlay mixes the clouds into the sky gradient as a dirty haze.

## Block in the far city

![Dark purple tower silhouettes of different heights standing in the gap at the end of the alley, against the pink glow](04-far-city-towers.webp)

Add a layer called `Far City`. These towers sit at the far end of the alley, so they only need to fill the middle strip, from x 560 to x 940. Draw each with the **Rectangular Marquee** and fill it, all down to y 1270:

- x 560–640 from y 560, in `#1A0D33`
- x 630–700 from y 760, in `#22103E`
- x 690–760 from y 430, in `#150A2B`, with a narrow cap at x 706–744 from y 380
- x 750–830 from y 680, in `#1F0F3A`
- x 820–900 from y 520, in `#180B30`
- x 880–940 from y 820, in `#241242`

Overlapping towers in slightly different shades read as buildings at different depths. Pick the **Pencil**, set **Size** to `3` and colour `#150A2B`, then click at 725, 382 and [[Shift]]-click at 725, 300 to add an antenna.

## Scatter window light with noise

![The Threshold dialog at Level 165 previewing a few white square specks on black inside the tower shapes](05-window-noise-threshold.webp)

[[Cmd]]-click the **Far City** thumbnail to select the towers. Choose **Select → Shrink...** and shrink by `5` px, so no windows land on the tower edges. Add a layer called `Far Windows`, set the foreground to `#808080` and choose **Edit → Fill**.

Now turn grey into random windows:

1. **Filter → Add Noise...**: **Amount** `100`, **Mono**.
2. **Filter → Threshold...**: **Level** `128`. This gives a fine black and white speckle.
3. **Filter → Pixelate...**: **Block Size** `7`. Each block becomes a grey square, brighter where more of the speckle was white.
4. **Filter → Threshold...** again at **Level** `165`. Only the brightest squares stay white, a few lit windows per tower.

Press [[Cmd+D]] to deselect.

## Knock out the dark squares with the Magic Wand

![The Magic Wand selection with marching ants around every black square inside the towers, leaving the white windows unselected](06-magic-wand-specks.webp)

Pick the **Magic Wand**, set **Tolerance** to `20` and untick **Contiguous**. With Contiguous off, one click selects every pixel of that colour on the layer, wherever it is. Click any black area on **Far Windows** and press [[Delete]], then deselect.

Only the white windows are left, on a transparent layer.

## Tint the windows and add haze

![The far city with scattered amber windows, washed with a violet haze that brightens towards street level](07-windows-and-haze.webp)

Open **Far Windows**' effects, enable **Color Overlay** and set its colour to `#FFC46B`. Set the layer's opacity to `60%`.

Add a layer called `City Haze`. In the Gradient Editor, set two stops: `#6A2C8C` at 0% opacity and `#B0409C` at 60% opacity. Drag a linear gradient from 750, 300 down to 750, 1270, then set the layer to **Screen**. The towers now fade into a glow near the ground, so they read as far away.

## Build the alley walls

![The Texture dialog set to Rough, Amount 14, Size 14, Detail 60, previewing a dark purple wall wedge on the left of the canvas](08-walls-rough-texture.webp)

The walls are two wedges whose edges all point at the vanishing point. Add a layer called `Left Wall`, pick the **Lasso**, and trace through these corners: top-left of the canvas, along the top to x 531, in to 590, 300, straight down to 590, 1260, and back out to the left edge at y 1673. Fill it with `#150F27`.

Choose **Filter → Texture...**, pick **Rough** and set **Amount** to `14`, **Size** to `14` and **Detail** to `60`. That gives the wall a subtle concrete surface.

Add a layer called `Right Wall` and do the same with the corners 949, 0, the top-right corner, the right edge at y 1673, 910, 1260 and 910, 220. Fill it with `#1B1430` and apply the same texture. The right wall is a touch lighter and taller than the left, which keeps the alley from looking mirrored.

## Lay the wet street

![A purple street floor that is lighter at the far end of the alley and darkens toward the bottom of the card](09-wet-street.webp)

Add a layer called `Street`. Lasso the floor through 0, 1673, 590, 1260, 910, 1260, 1500, 1673 and the two bottom corners, and fill it with `#0B0816`.

With the floor still selected, set a two-stop linear gradient from `#33204A` to `#0A0810` and drag it from 750, 1260 down to 750, 2000. Deselect, then apply **Filter → Texture...** with **Grain**, **Amount** `20` and **Size** `2`. The floor is now lighter than the walls where it meets the glow, so the ground plane separates from the buildings.

## Bounce pink light onto the walls

![Both walls lit with a soft pink radial glow near the far end of the alley, with marching ants around the right wall](10-wall-glow-gradient.webp)

Click **Street** and add a layer called `Wall Glow`. Then [[Cmd]]-click the **Left Wall** thumbnail to load its shape as a selection. Set the gradient to **Radial** with three stops: `#FF3FA4` at full opacity, `#7A1E8C` at 35% opacity at 55%, and `#7A1E8C` at 0% at the end. Drag from 600, 1000 to 160, 1000.

[[Cmd]]-click the **Right Wall** thumbnail, click **Wall Glow** again, and drag from 900, 1000 to 1340, 1000. Deselect, set the layer to **Screen** at `55%`. The far end of each wall now catches the city's pink light.

## Draw a flat window grid

![A flat grid of five columns and six rows of windows near the top right, some dark, some warm orange, teal or pink](11-flat-window-grid.webp)

Rather than drawing windows in perspective, draw them flat and distort them onto the wall afterwards. Add a layer called `Facade Windows`. In the empty area at x 1000–1400, y 120–600, lay out a grid of five columns by six rows of 80 × 80 cells. The first window runs from 1014, 134 to 1066, 184; step 80 px across and down for the others.

Fill most windows `#0C0818` (dark), and a few each in `#FFB25E` (warm), `#3FD8E6` (teal) and `#E04AC4` (pink). Scatter the lit ones so no two rows look the same, or copy the layout from the screenshot. Hold [[Shift]] while dragging with the **Rectangular Marquee** to add several windows to one selection, then fill them all at once. Add a 5 px ledge in `#2E2548` under each row.

## Distort the grid onto the wall

![The window grid in Distort mode, its four corner handles pulled into a long trapezoid that runs along the right wall toward the vanishing point](12-distort-window-grid.webp)

Drag a **Rectangular Marquee** around the whole grid, from 1000, 120 to 1400, 600. Switch to the **Move** tool and click **Distort** in the options bar. In Distort mode, each corner handle moves on its own. Drag the corners to:

- top-left to 970, 930
- top-right to 1440, 460
- bottom-right to 1440, 943
- bottom-left to 970, 1084

The left edge is the far end of the wall, so it's short; the right edge is near you, so it's tall. Each pair of corners sits on a line through the vanishing point. Press [[Enter]] to apply, deselect, and set the layer's opacity to `85%`. The windows foreshorten correctly because Distort is a true perspective warp.

## Add pipes and a conduit

![Two vertical downpipes on the left wall with thin pink rim lights, and a dark conduit running along the wall toward the vanishing point](13-pipes-and-conduit.webp)

Add a layer called `Pipes` and pick the **Pencil**. Click a point, then [[Shift]]-click the next to draw a straight line between them.

- **Size** `14`, colour `#2A2140`: a downpipe at x 250 from the top of the canvas to where the wall meets the floor, at about y 1490.
- **Size** `8`: a thinner pipe at x 470 from y 200 down to about y 1340.
- **Size** `10`: a conduit from 0, 820 to 585, 1077. It runs exactly towards the vanishing point.
- **Size** `2`, colour `#B44AA8`: a rim light down the right side of each pipe, at x 257 from the top to y 1490, and at x 474 from y 200 to 1340.

## Light a doorway and hang an AC unit

![A glowing orange doorway low on the left wall and a small dark AC unit on the right wall, below the window strip](14-doorway-and-ac-unit.webp)

Add a layer called `Doorway`. Lasso a tall four-sided shape on the left wall with corners at 372, 1205, 446, 1194, 446, 1359 and 372, 1410. Fill it with a linear gradient from `#FFE2B0` at the top to `#E0602A` at the bottom. Add an **Outer Glow** in `#FF8A3A`, **Size** `60`, **Opacity** `70`. A lit doorway explains where the warm light on the street comes from.

Add a layer called `AC Unit`. Lasso a box on the right wall with corners at 1170, 1083, 1272, 1067, 1272, 1181 and 1170, 1175, and fill it with `#2E2548`. With the **Pencil** at **Size** `3` and colour `#120C22`, draw three slats across it, each sloping like the box. Give it a 2 px cyan **Inner Glow** (`#19E6FF`, **Opacity** `90`) so its edges catch the sign light.

## Hang a vertical neon sign

![A tall dark sign box on the left wall with a pink neon outline and glow, holding the vertical characters 聖夜酒場 in pale pink](15-seiya-blade-sign.webp)

Signs that stick out from the wall face you directly, so they're plain rectangles. Add a layer called `Sign Seiya Box`, marquee 60, 520 to 210, 1160 and fill it `#120A1E`. In its effects, enable **Stroke** (**Width** `5`, colour `#FF2BD6`) and **Outer Glow** (**Size** `30`, **Spread** `10`, **Opacity** `80`, colour `#FF2BD6`). With the **Pencil** at **Size** `6` in `#2A2140`, draw two brackets from the left edge of the canvas to the box, 30 px in from its top and bottom.

Pick the **Text** tool, set the font to **Noto Sans JP**, **Size** `112` and the colour to `#FFD0F4`, and click the **Toggle vertical text** button (**AB**) in the options bar. Click inside the box and type `聖夜酒場` ("holy night tavern"). Press [[Tab]] to commit. With the **Move** tool, nudge it with the arrow keys until it's centred in the box ([[Shift]]+arrow moves 10 px). Then give it an **Outer Glow** in `#FF2BD6`, **Size** `22`, **Spread** `20`, **Opacity** `95`.

## Hang the hotel sign

![The cyan ホテル blade sign hanging off the right wall, its box outlined and glowing in cyan, next to the pink sign on the left](16-hotel-sign.webp)

Make the second sign the same way, on the right wall:

1. Add a layer called `Sign Hotel Box`, marquee 1300, 600 to 1440, 1080 and fill it with `#120A1E`, like the first box.
2. Give it a **Stroke** and an **Outer Glow** with the same settings as before, but in cyan `#19E6FF`.
3. Draw the two brackets from the right edge of the canvas to the box.
4. With vertical text still on, type `ホテル` at **Size** `110` in `#D2FCFF`, centre it in the box, rename the layer `Sign Hotel` and give it a cyan `#19E6FF` **Outer Glow**.

## Hang the ramen sign further back

![Three blade signs in place: pink 聖夜酒場 on the left, a small amber ラーメン sign further back on the left wall, and cyan ホテル on the right wall](16b-ramen-sign.webp)

The ramen sign hangs further down the alley, so it's smaller:

1. Add a layer called `Sign Ramen Box`, marquee 404, 830 to 488, 1150 and fill it with `#120A1E`.
2. Give it a **Stroke** and an **Outer Glow** in amber `#FFB020`, and one short bracket from its top-left corner back to the wall.
3. Type `ラーメン` at **Size** `56` in `#FFE3B0`, centre it, rename the layer `Sign Ramen` and give it an amber **Outer Glow**.

Notice how vertical text turns the long-vowel mark ー upright, the way it's written in vertical Japanese.

## String a cable across the alley

![A thin dark cable sagging across the alley from the left wall to the right, about a quarter of the way down](17-lantern-cable.webp)

Click **Sign Ramen** so the new layer goes on top, and add a layer called `Cable`. Pick the **Brush**, open **Brush presets** and set **Size** `5`, **Hardness** `100`, **Spacing** `5`. With `#08050F`, drag one smooth stroke from the left edge at about y 380, sagging to about y 550 in the middle, and back up to y 380 at the right edge.

## Make one paper lantern

![A single red paper lantern hanging from the cable on the left, with dark caps, fine ribs, an amber tassel and a warm glow](18-first-lantern.webp)

Add a layer called `Lantern 1`. Draw an **Elliptical Marquee** from 260, 536 to 340, 640, which is 80 px wide and 104 px tall, and fill it with `#E3203B`.

Add the detail on the same layer:

- **Ribs**: with the **Pencil** at **Size** `3` in `#9A1328`, drag freehand curves from the top of the body to the bottom, two on each side, bowing outwards like the paper ribs.
- **Caps**: marquee 278, 528 to 322, 542 and 278, 634 to 322, 648, and fill both with `#1A0B10`.
- **String**: a 3 px `#08050F` line from the cable at 300, 490 down to the top cap.
- **Tassel**: a 4 px `#FFB020` line from 300, 648 down to 300, 680.

Add an **Inner Glow** in `#FFD36B` (**Size** `18`, **Opacity** `85`) and an **Outer Glow** in `#FF4A2A` (**Size** `40`, **Spread** `5`, **Opacity** `70`). The inner glow makes the paper look lit from inside. Click **Copy effects** in the drawer's header and close it. Finally, apply **Filter → Hue/Saturation...** with **Saturation** `-15`, so the red doesn't fight the neon.

## Copy the lantern

![A rectangular marquee drawn around the first lantern and its string, ready to copy](19-lantern-marquee.webp)

Draw a **Rectangular Marquee** around the lantern and its string, from the cable down past the tassel, and press [[Cmd+C]] to copy it.

## Paste three more along the cable

![Four red lanterns hanging along the cable, two on each side of the alley](20-lanterns-pasted.webp)

Press [[Cmd+V]]. The copy pastes in place as a new layer and switches to the **Move** tool. Drag it right until it hangs from the cable at x 505. Deselect, open its effects and click **Paste effects** so it glows like the first. Rename it `Lantern 2`.

Repeat for x 995 and x 1200. Because the cable sags, each lantern sits at a slightly different height; drag each one until its string touches the cable. Select all four lantern layers ([[Cmd]]-click their names), choose **Layer → Group Layers** and name the group `Lanterns`.

## Draw half a tree and let Symmetry do the rest

![The neon tree outline drawn in pale green with the Pencil, mirrored around the centre line by Symmetry](21-tree-symmetry.webp)

Click **Cable** so the next layer lands outside the group, and add a layer called `Tree Neon`. Pick the **Pencil**, **Size** `9`, colour `#D8FFE8`, and click **Symmetry Vertical** in the options bar. Everything you draw now mirrors across the centre of the canvas.

Click the tip at 750, 830, then [[Shift]]-click down the left side of the tree. Each tier is a branch tip and then a notch back in:

- first tier: tip 645, 995, notch 695, 990
- second tier: tip 590, 1175, notch 662, 1166
- third tier: tip 530, 1380, notch 630, 1370
- base: 465, 1580, then 750, 1580 on the centre line

The right half draws itself. Turn **Symmetry** off.

## Make the tube glow

![The tree outline now a glowing green neon tube, with a white-green core and a soft green halo](22-tree-neon-glow.webp)

Open **Tree Neon**'s effects and enable **Stroke** (**Width** `3`, `#22FF7A`) and **Outer Glow** (`#22FF7A`, **Size** `45`, **Spread** `15`, **Opacity** `90`).

This is the neon recipe for the whole card: a pale core, a thin stroke in the saturated hue, and a wide glow in the same hue.

## Add baubles

![Magenta, cyan and amber dots placed symmetrically on the tree](23-baubles.webp)

Add a layer called `Baubles`. Pick the **Brush** with **Size** `26` and **Hardness** `100`, and turn **Symmetry Vertical** back on. Click to place a few baubles on the left half of the tree, and each one appears on the right too:

- `#FF2BD6` at 660, 1010, 560, 1395 and 700, 1250
- `#19E6FF` at 612, 1190, 500, 1590 and 690, 1460
- `#FFB020` at 720, 930, 650, 1300 and 600, 1510

Turn Symmetry off. Add a white **Outer Glow** (**Size** `24`, **Spread** `10`, **Opacity** `85`) and a white **Inner Glow** (**Size** `8`, **Opacity** `70`).

## Top it with a star

![A pale gold five-pointed star at the top of the tree with a strong amber glow](24-star.webp)

Add a layer called `Star`. With the **Lasso**, click round a five-pointed star centred at 750, 800 through these points: 750, 738 → 765, 779 → 809, 781 → 775, 808 → 786, 850 → 750, 826 → 714, 850 → 725, 808 → 691, 781 → 735, 779. Fill it with `#FFF2B8` and give it an amber **Outer Glow** (`#FFB020`, **Size** `55`, **Spread** `20`, **Opacity** `95`).

## Select the inside of the tree

![Marching ants inside the neon tree outline, selected with the Magic Wand](25-tree-interior-wand.webp)

Click **Tree Neon**, pick the **Magic Wand** and tick **Contiguous** this time. Click inside the tree, at 750, 1300. The wand stops at the neon outline, so it selects just the inside. Choose **Select → Grow...** and grow by `3` px, so the fill tucks under the tube.

## Fill it like a hologram

![The tree filled with faint green horizontal scanlines that get stronger toward its base](26-hologram-fill.webp)

Click **Cable**, then add a layer called `Hologram`. Set a linear gradient from `#22FF7A` at 5% opacity to `#22FF7A` at 55% opacity and drag it from the tip of the tree (750, 850) to its base (750, 1580).

Choose **Filter → Texture...**, pick **Streaks**, and set **Amount** `60`, **Size** `3`, **Stretch** `20` and **Contrast** `80`. Streaks stretched along 0° become horizontal scanlines. Deselect and set the layer to **Screen**.

## Drape a fairy-light garland

![Three swags of small warm dots draped across the tree from upper left to lower right](27-garland.webp)

Click **Star** and add a layer called `Garland`. Pick the **Brush**, open **Brush presets** and set **Size** `10`, **Hardness** `100` and **Spacing** `200`. At that spacing a stroke lays down separate dots instead of a line.

With `#FFF1C4`, drag three sagging swags across the tree: from 690, 955 to 815, 1000, from 625, 1150 to 860, 1215, and from 560, 1355 to 930, 1430. Let each dip in the middle. Add an amber **Outer Glow** (`#FFB020`, **Size** `14`, **Spread** `30`, **Opacity** `90`).

## Outline a neon gift

![A solid magenta rectangle at the foot of the tree with marching ants shrunk five pixels inside it](28-gift-shrink.webp)

Add a layer called `Gift Magenta`. Marquee 545, 1488 to 685, 1600 and fill it with `#FF2BD6`. Choose **Select → Shrink...** by `5` px and fill the smaller selection with `#120A1E`. That leaves a 5 px neon outline round a dark box.

## Tie the ribbons

![Three neon gift boxes at the foot of the tree, magenta, cyan and amber, each with a ribbon cross and a bow](29-neon-gifts.webp)

Deselect. With the **Pencil** at **Size** `5` in the same magenta, draw a vertical and a horizontal ribbon across the box, and two small loops for a bow on top. Add an **Outer Glow** in the gift's colour (**Size** `26`, **Spread** `15`, **Opacity** `85`).

Make two more the same way: `Gift Cyan` at 700, 1446 to 826, 1600 in `#19E6FF`, and `Gift Amber` at 842, 1520 to 954, 1600 in `#FFB020`. Group the three as `Gifts`.

## Ground the tree with a contact shadow

![A soft dark shadow on the street under the tree and gifts](30-contact-shadow.webp)

Click **Cable** and add a layer called `Contact Shadow`. Draw an **Elliptical Marquee** 660 × 48 px centred at 750, 1600, fill it black, deselect, and apply **Filter → Gaussian Blur...** at **Radius** `12`. Set the layer to `75%`. Without it, the tree and gifts look pasted onto the street.

## Type the headline

![The words Merry Christmas typed in white Neonderthaw script across the top of the card, still in edit mode](31-headline-typed.webp)

Click **Layer 1**, the top layer. Pick the **Text** tool, turn vertical text off, and set the font to **Neonderthaw** at **Size** `160`. Neonderthaw is drawn as a double-line tube, like bent glass. Type it in plain white first: it's easier to judge the size of the script against the dark wall. Click near the top left, at about 330, 140, type `Merry Christmas`, and press [[Tab]] to commit. The layer takes its name from the text.

## Recolour the lettering

![The headline in edit mode with all of its text highlighted, ready to recolour](32-headline-recolour.webp)

With the **Text** tool, click inside the headline to edit it and press [[Cmd+A]] to select all of the text. Set the colour to `#FFD0F4` in the **Color** panel, and press [[Tab]] to commit.

With the **Move** tool, nudge the headline with the arrow keys until it's centred on x 750, with its middle at about y 235.

## Light the headline

![Merry Christmas glowing in hot pink neon across the top of the alley](33-headline-glow.webp)

Open the headline's effects. Enable **Stroke** (**Width** `3`, `#FF2BD6`) and **Outer Glow** (`#FF2BD6`, **Size** `40`, **Spread** `18`, **Opacity** `95`). Same recipe as the tree: pale core, saturated stroke, wide glow.

## Hang it slightly askew

![The headline in its Move tool frame, part-way through a small counter-clockwise turn from the top-right rotate handle](34-headline-rotating.webp)

Hand-hung signs are never quite level. Deselect and, with the **Move** tool, look for the round rotate handle just off the top-right corner of the headline's frame. A text layer gets its own frame, and stays editable after you turn it. Drag the handle up a little to turn the sign about **4°** counter-clockwise, so the right end sits higher.

## Hang the sign on wires

![A thin lilac wire running from the top edge of the card down to the right end of the neon headline, with the left wire lined up against the downpipe](35-sign-wires.webp)

Click **Cable** and add a layer called `Sign Wires`. With the **Pencil** at **Size** `3` in `#6A5890`, draw two vertical wires from the top edge down to the top of the lettering, at about x 260 and x 1245. The left one runs down just beside the downpipe, so it reads as part of the building; the right one is clearly the sign's wire. Now the sign hangs from something instead of floating.

## Copy the tree for its reflection

![A feathered rectangular marquee around the tree, gifts and star, ready for Copy Merged](36-reflection-feather.webp)

Marquee from 420, 740 to 1080, 1640, around the whole tree, star and gifts. Choose **Select → Feather...** and feather by `30` px, so the copy has soft edges. Choose **Edit → Copy Merged**. Copy Merged copies what you see, every layer at once, instead of just the active layer. It picks up the walls and the ramen sign too; the Screen blend mode in a moment hides the dark parts.

## Flip it under the tree

![The pasted copy flipped upside down with the Flip Vertical button, its handles showing](37-reflection-flip.webp)

Click **Street** and press [[Cmd+V]]. The copy pastes in place above the street. Rename it `Tree Reflection`. Click **Flip Vertical** in the Move tool's options bar.

Drag it straight down until the upside-down gifts sit right under the real ones, base to base, at about y 1602. Deselect.

## Blur and fade the reflection

![The reflection layer's mask being edited, shown with a blue overlay, after a vertical motion blur and a white-to-black gradient on the mask](38-reflection-mask.webp)

Apply **Filter → Motion Blur...** with **Angle** `90` and **Distance** `10`. Wet asphalt smears light vertically. Set the layer to **Screen** at `80%`, so only the light shows.

Click **Add Mask**. Set the gradient back to two stops in the Gradient Editor, white at 0% and black at 100%. With the mask active, drag a linear gradient from white at the waterline (y 1612) to black at the bottom of the card (y 2080). The reflection fades out as it comes towards you. The blue overlay shows you're editing the mask.

## Streak coloured light down the street

![Soft vertical streaks of pink, cyan, amber and green on the street under each sign and the tree](39-street-sheen.webp)

Click **Street** and add a layer called `Street Sheen`. Pick the **Brush** with **Size** `70`, **Hardness** `0` and **Opacity** `60`, and paint short vertical strokes under each light source:

- `#FF2BD6` at x 135, from y 1700 to the bottom
- `#19E6FF` at x 1370, from y 1700 to the bottom
- `#FFB020` at x 447, from y 1420 to 1640, under the ramen sign and the doorway
- `#22FF7A` at x 610 and x 890, from y 1650 to 1980

Apply **Motion Blur** at **Angle** `90`, **Distance** `60`, and set the layer to **Screen** at `50%`.

## Burn the tops of the walls

![The Dodge/Burn tool set to Burn at Exposure 45 and Size 420, with its cursor over the top of the right wall](40-burn-wall-tops.webp)

The walls are evenly lit from top to bottom, which flattens the scene. Click **Left Wall** and pick the **Dodge/Burn** tool. Set **Mode** to **Burn**, **Size** to `420` and **Exposure** to `45`, and drag one stroke along the top of the wall, from just off the left edge at y 120 to 520, 260. On **Right Wall**, drag from just off the right edge at y 120 to 980, 240. Now the light pools low, near the signs and the street.

## Let it snow

![Fine white snow and a few larger, softer flakes falling across the whole card](41-snow.webp)

Click **Layer 1** and add a layer called `Snow Far`. Pick the **Spray** tool and set **Size** `300`, **Density** `2` and **Opacity** `85`, with `#F3EEFF`. Zig-zag across the whole card in three bands, top, middle and bottom. Apply **Gaussian Blur** at **Radius** `1`.

Add a layer called `Snow Near`. Set the spray's **Size** to `500` and **Density** to `1`, and make one long zig-zag from top to bottom. Apply **Gaussian Blur** at **Radius** `2` and set the layer to `65%`. The bigger, softer flakes look closer to the camera.

## Settle snow on the signs and gifts

![Thin marquee strips along the top edges of the three signs and three gifts, with the selection's bounding handles around them](42-snow-cap-marquees.webp)

Click **Snow Far** and add a layer called `Snow Caps`. With the **Rectangular Marquee**, draw a thin strip, about 14 px tall, along the top edge of each sign box and each gift. Hold [[Shift]] to add each strip to the selection.

Pick the **Spray** with **Size** `40`, **Density** `60` and **Opacity** `90`, in `#F6F2FF`, and spray along each strip. The selection keeps the snow in a neat line on top of each object. Deselect.

## Frame it with HUD brackets

![Thin glowing cyan L-shaped brackets in the four corners of the card](43-hud-corners.webp)

Add a layer called `HUD Frame`. With the **Pencil** at **Size** `4` in `#D2FCFF`, draw an L-shaped bracket in each corner, 44 px in from the edges with arms 90 px long. Click the end of one arm, [[Shift]]-click the corner, then [[Shift]]-click the end of the other arm. Give the layer a cyan **Outer Glow** (`#19E6FF`, **Size** `16`, **Spread** `10`, **Opacity** `80`). It frames the card like a heads-up display.

## Set the footer line

![The footer PEACE ON EARTH · GOODWILL TO ALL SYSTEMS in spaced cyan Orbitron capitals, centred above the bottom brackets](44-footer.webp)

Pick the **Text** tool, set the font to **Orbitron**, **Size** `30`, colour `#D2FCFF`. Click near the bottom and type `PEACE ON EARTH  ·  GOODWILL TO ALL SYSTEMS`, with two spaces on each side of the dot. Commit with [[Tab]]. In the **Text** panel, set **Letter spacing** to `6`.

Centre the line on x 750 with its middle at about y 1992. That seats it inside the frame, roughly 45 px above the bottom brackets, so the bracket line never cuts through the letters. Give it a cyan `#19E6FF` **Outer Glow** (**Size** `14`, **Spread** `10`, **Opacity** `85`).

## Bloom the tree

![The Bloom dialog at Threshold 40, Radius 24, Intensity 90, previewing a stronger halo around the neon tree](45-bloom.webp)

Click **Tree Neon** and choose **Filter → Bloom...**. Set **Threshold** `40`, **Radius** `24` and **Intensity** `90` and click **Apply**. Bloom adds light on top of the outer glow, so the tube looks brighter than anything around it.

Then click **Far Windows** and apply **Filter → Chromatic Aberration...** at **Amount** `4`. The colour fringing on the distant windows looks like a cheap camera lens.

## Add a vignette and grain

![The card with darkened corners from a radial vignette and a fine film grain over everything](46-vignette-grain.webp)

Click **HUD Frame** and add a layer called `Vignette`. Set a radial gradient with three stops: black at 0% opacity, black at 0% opacity at 55%, and `#05020E` at 85% opacity at the end. Drag from the centre, 750, 1050, to just past the top edge. Set the layer to **Multiply**.

Add a layer called `Grain`, fill it with `#808080`, and apply **Filter → Texture...** with **Grain**, **Amount** `40`, **Size** `1.5`. Set it to **Overlay** at `35%`. Grain ties the flat colours together so they feel like one photograph.

## Export the card

![Lopsy with the finished Alley Yuletide card open, guides hidden, and the top of the Layers panel](47-final-editor.webp)

Choose **View → Show Guides** to hide the guides. Then choose **File → Quick Export PNG** for the finished card, and **File → Save Project** to keep a `.lopsy` with every layer, effect and live text layer intact.
