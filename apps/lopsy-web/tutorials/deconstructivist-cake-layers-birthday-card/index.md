---
title: Design a Deconstructivist Birthday Card: an Exploded Cake
description: Make a deconstructivist birthday card in Lopsy: explode a layer cake into skewed slabs, crack the type apart, add halftone, labels and a Difference slash.
published: 2026-12-25 18:00
updated: 2026-12-25
level: Intermediate
duration: 90
tags: deconstructivist, birthday card, greeting card, typography, transforms, skew, perspective, mesh warp, halftone, drop shadow, blend modes, difference blend, copy and paste, groups, text
related: deconstructivist-yeti-xylophone-birthday-card, deconstructivist-magazine-cover, abstract-expressionist-80th-birthday-card
cover: cover.jpg
coverAlt: Lopsy with the finished Cake Layers card open. An exploded layer cake of tilted pink, ochre and brown slabs with five black candles floats over a red halftone field, with HAPPY in cream on a cracked black slab and a sliced BIRTHDAY below, and the Layers panel on the right
finished: finished-cake-layers-card.webp
finishedAlt: The finished Cake Layers birthday card. On a warm concrete-grey card, a layer cake is pulled apart into six floating slabs: a pink icing cap with drips, an ochre sponge in perspective, a pink cream strip, a skewed cocoa slab, a zigzag jam ribbon and a tilted ochre sponge base, each with a darker side face. Five black candles stand at clashing angles with orange flames. A red halftone field fades in from the top-right corner, a thin red circle and axis cross the cake, and black spec labels 01 ICING to 06 SPONGE sit on the right with leader lines. CAKE LAYERS runs up the left edge in tall red letters under a small caption. Below, HAPPY is set in cream on a tilted black slab that is cracked in two between the A and the P, a dark slash inverts everything it crosses, and BIRTHDAY has its middle band slipped sideways. A dedication runs along the bottom
project: tutorials/deconstructivist-cake-layers-birthday-card/0a7e02269dca/deconstructivist-cake-layers-birthday-card.lopsy
---

Deconstructivism takes something orderly and shows you how it's put
together by pulling it apart. Architects like Daniel Libeskind tilt and
fracture whole buildings. Designers like Wolfgang Weingart and David Carson
did the same to type, with sliced and shifted letters, halftone dots blown up
into pattern, and layers that overlap on purpose. A layer cake is the perfect
victim. In this tutorial you'll make *Cake Layers*, a 5 × 7 birthday card at
1250 × 1750 px:

- a cast-concrete card with an embossed grain
- an ink slab that's skewed, tilted and cracked in two
- a layer cake exploded into six skewed, warped and foreshortened slabs, with candles and flames
- HAPPY set on the slab and split along its crack, and BIRTHDAY sliced and slipped
- spec labels, a construction circle and a Difference-blend slash that inverts what it crosses

Along the way you'll use:

- **Add Noise**, **Gaussian Blur**, **Emboss**, **Threshold** and **Halftone**
- the **Move** tool's **Skew**, **Perspective** and **Mesh Warp** modes, plus free rotate
- the **Shape** tool, marquees, the **Lasso**, the **Eraser** and the **Pencil** with [[Shift]]-click lines
- **Drop Shadow**, **Color Overlay** and **Outer Glow**, with **Copy effects** and **Paste effects**
- the **Multiply**, **Overlay** and **Difference** blend modes
- copy and paste in place, live text rotated by its handles, **Rotate 90° CCW** and **Rasterize Layer**
- groups, the grid with **Snap to Grid**, and undo and redo

The palette:

- Card `#F4EEE2` → `#D9D4CA` → `#A39D92`
- Ink `#16151A`
- Vermilion `#F2421B`
- Frosting `#F6A9C6`, jam `#E2789F`
- Sponge `#E9B248` / `#C98C2A`
- Cocoa `#80492F` → `#4B2A1F`
- Flame `#FF7A1A` / `#FFE35C`

Where a position matters it's given in document pixels. The **Info** panel
shows the pointer's position as you move it. Name each layer as you go, as in
the screenshots: later steps refer to them by name.

> **Tip:** Shortcuts are written for a Mac. On Windows or Linux use [[Ctrl]] wherever it says [[Cmd]].

## Pour the concrete card

![A 1250 by 1750 document with a soft gradient from warm cream at the top left to grey at the bottom right](01-concrete-wash.webp)

1. Choose **File → New**, set **Width** `1250` and **Height** `1750`, and click **Create**.
2. Click **Background**, set the foreground colour to `#D9D4CA` and choose **Edit → Fill**.
3. Rename **Layer 1** (the empty layer File → New adds above Background) to `Concrete Wash`. Pick the **Gradient** tool, set **Type** to **Linear**, click **Advanced…** and make a two-stop gradient from `#F4EEE2` to `#A39D92`.
4. Drag from just right of the top-left corner down to just left of the bottom-right corner. Set the layer's opacity to `70 %`.

## Cast the grain

![A layer of embossed grey grain covering the whole card, rough like the surface of cast concrete](02a-grain-emboss.webp)

1. Add a layer called `Concrete Grain`, set the foreground to mid grey `#808080` and choose **Edit → Fill**.
2. Run **Filter → Add Noise…** with **Amount** `40`, **Mono** and **Gaussian**.
3. Run **Filter → Gaussian Blur…** with **Radius** `1`. The blur clumps the noise into little pits, so the next filter has something to catch.
4. Run **Filter → Emboss…** with **Angle** `120` and **Strength** `70`.

## Blend it into the card

![The card again, now with a fine pitted concrete texture and scattered dark specks](02b-concrete-grain.webp)

1. Open the layer's effects drawer and set the blend mode to **Overlay**. The flat grey vanishes and only the pits and ridges stay.
2. Add a layer called `Aggregate`, fill it with `#808080`, and run **Add Noise…** at **Amount** `100` (**Mono**, **Gaussian**).
3. Run **Filter → Threshold…** with **Level** `40`. Only the darkest noise survives as black specks, like grit in the concrete.
4. Set `Aggregate` to **Multiply** at `22 %` opacity.

## Lay the ink slab and skew it

![A long black rectangle across the lower half of the card, its top edge being dragged to the right in Skew mode so it leans into a parallelogram](03-ink-slab-skew.webp)

1. Add a layer called `Fault Plane` and set the foreground to ink `#16151A`.
2. With the **Rectangular Marquee** ([[M]]), drag a long band across the lower half of the card, starting about a ninth of the way in from the left and running off the right edge, about 270 px tall. Choose **Edit → Fill**.
3. Press [[V]] for the **Move** tool. Transform handles appear around the selection. Click **Skew** in the options bar.
4. Drag the middle handle on the top edge about 240 px to the right. The top slides over and the slab leans into a parallelogram with a sharp point on the left.
5. Click **Free** to commit the skew.

## Tilt the slab

![The black slab rotating counter-clockwise by its corner handle, rising toward the right](04-slab-tilt.webp)

1. Still on the Move tool, drag the round rotation handle off the top-right corner upward until the slab rises about 11° toward the right.
2. Press [[Return]] to commit and [[Cmd+D]] to deselect.

The far end runs off the card, which is what you want: the slab should feel
bigger than the page.

## Crack it apart

![The slab with a thin gap cut through it and the right-hand piece selected with the Lasso, ready to move](05-slab-crack.webp)

1. Pick the **Eraser** ([[E]]) and set **Size** to `16`. Click once just above the slab, a little left of the middle, then [[Shift]]-click just below it, slightly further right. That cuts a straight crack right through.
2. Pick the **Lasso** ([[L]]). Trace a loose shape that starts *in the middle of the crack*, goes round the whole right-hand piece and comes back down the crack.
3. Press [[V]] and drag the selection down and to the right, about 35 px across and 45 px down. Watch the **Info** panel and note the exact distance: you'll repeat it later. Press [[Return]] and [[Cmd+D]].

Now the slab is two pieces, one knocked out of line with the other.

## Screen a halftone field

![A field of black halftone dots, big and dense in the top-right corner and shrinking to nothing toward the middle of the card](06-halftone.webp)

1. Click `Concrete Grain`, then add a layer above it called `Dot Field`.
2. Drag a marquee from about x `360` at the top edge to the right edge at about y `1100`.
3. Pick the **Gradient** tool, set **Type** to **Radial**, and make the stops black `#000000` to white `#FFFFFF`. Drag from the top-right corner straight down to about y `960`. Press [[Cmd+D]].
4. Run **Filter → Halftone…** with **Dot Size** `22`, **Angle** `45` and **Softness** `0.4`.

White prints no dot at all, so the dots shrink to nothing before they reach
the edges of your marquee. No hard edge, no masking needed.

## Tint the dots vermilion

![The effects drawer open with Color Overlay set to vermilion and the blend mode on Multiply, and the dot field now red](07-dot-tint.webp)

1. Open `Dot Field`'s effects drawer and turn on **Color Overlay** with the colour `#F2421B`.
2. Set the blend mode to **Multiply** so the dots sink into the concrete like printed ink.

## Draw the sponge base

![An ochre rectangle with a speckled texture being rotated clockwise by its corner handle above the black slab](08-sponge-base.webp)

1. Click `Fault Plane` and add a layer above it called `Sponge Base`.
2. Pick the **Shape** tool ([[U]]), set **Shape** to **Rectangle**, the fill to `#E9B248` and no stroke.
3. A shape grows outward from where you press, so press in the centre of where the slab goes, just above the ink slab, and drag out until it's about 640 px wide and 130 px tall.
4. [[Cmd]]-click the layer's thumbnail to select its pixels, then run **Add Noise…** at **Amount** `22` (**Mono**) for a crumb texture.
5. Press [[V]] and rotate the slab about 6° clockwise with the corner handle. Press [[Return]] and [[Cmd+D]].

## Warp the jam into a ribbon

![The Mesh Warp grid laid over a thin pink strip, with alternate columns of handles pulled up and down so the strip zigzags](09-jam-mesh-warp.webp)

1. Add a layer called `Jam` and draw a thin Shape rectangle in `#E2789F`, about 600 × 38, sitting just above the sponge and slid a little to the left. Select its pixels and rotate it about 3° the other way.
2. Draw a marquee around the strip with about 50 px spare above and below. The warp can't push pixels outside its box.
3. Press [[V]] and click **Mesh Warp** in the options bar. Set **Grid size** to **6 × 6** and tick **Preview**.
4. The grid has four inner columns of handles, four handles in each. Drag every handle in the first and third inner columns up about 15 px, and every handle in the second and fourth down about 15 px. The strip folds into a zigzag.
5. Click **Apply**, then [[Cmd+D]].

## Skew the cocoa slab

![A rectangle filled with a brown gradient, its top edge sliding to the left in Skew mode](10-cocoa-skew.webp)

1. Add a layer called `Cocoa`. Drag a marquee about 600 × 135 above the jam.
2. With the **Gradient** tool set to **Linear**, make the stops `#80492F` to `#4B2A1F` and drag a short diagonal from the top-left corner of the marquee. The slab is lit from one side.
3. Press [[V]], click **Skew**, and drag the top edge's middle handle about 90 px to the *left*, so it leans the opposite way to the ink slab.
4. Click **Free**, then press [[Return]] and [[Cmd+D]].

## Foreshorten the top sponge

![A thin pink buttercream strip and, above it, an ochre slab in Perspective mode with its top-left corner dragged inward so the top edge is shorter than the bottom](11-sponge-perspective.webp)

1. Add a layer called `Frosting` for the buttercream (its label will say CREAM). Draw a thin Shape rectangle in `#F6A9C6`, about 590 × 36, above the cocoa. Select its pixels and rotate it about 4° clockwise.
2. Add a layer called `Sponge Top` and draw an ochre `#E9B248` rectangle, about 610 × 122, above the frosting. Select its pixels and run **Add Noise…** again at **Amount** `22`, **Mono**.
3. Press [[V]], click **Perspective**, and drag the top-left corner handle about 70 px to the right. The top-right corner moves in to match, and the slab tips away from you.
4. Click **Free**, then press [[Return]] and [[Cmd+D]].

## Cap it with icing

![Six floating slabs stacked up the card: the ochre base, zigzag jam, skewed cocoa, pink buttercream strip, foreshortened sponge and a pink icing cap tilted the other way](12-icing.webp)

Add a layer called `Icing` and draw a pink `#F6A9C6` rectangle, about
650 × 46, above the top sponge. Select its pixels and rotate it about 5°
counter-clockwise.

Every slab now sits at its own angle. That clash is the point: the cake still
reads as a cake, but nothing in it is square.

## Give every slab a side face

![The effects drawer for the sponge base with a hard Drop Shadow straight down in dark ochre, which reads as the slab's thickness](13-side-faces.webp)

A drop shadow with no blur, pushed straight down in a darker shade of the
slab, looks exactly like the slab's front edge.

1. Click `Sponge Base`, open its effects drawer and turn on **Drop Shadow**: colour `#C98C2A`, **Offset X** `0`, **Offset Y** `26`, **Blur** `0`, **Spread** `0`, **Opacity** `100`.
2. Click **Copy effects**. Then click `Sponge Top`, `Cocoa`, `Jam`, `Frosting` and `Icing` in turn and click **Paste effects** on each.
3. Change `Cocoa`'s shadow colour to a near-black brown `#2A140C`.
4. On `Jam`, `Frosting` and `Icing`, set **Offset Y** to `12` and the colour to `#B8496F`. The thin layers get thin edges.

## Drip the icing

![Seven pink drips of different lengths running down from the icing cap over the top sponge, each ending in a round bead](14-drips.webp)

1. Click `Icing` and pick the **Brush** ([[B]]). In the brush settings set **Size** `22`, **Hardness** `100` and **Spacing** `5`. Set the colour to `#F6A9C6`.
2. Drag short strokes straight down from the bottom edge of the icing, seven of them, some 40 px long and some 120 px. Uneven lengths look poured. Even ones look like a fence.
3. Set **Size** to `30` and click once at the foot of each drip to give it a bead.

The drips are on the `Icing` layer, so they pick up its side face too.

## Make the first candle

![A single thin black candle with two cream bands standing on the icing](15-first-candle.webp)

1. Click `Sponge Top` and add a layer above it called `Candle 1`. Its foot will tuck behind the icing.
2. Drag a marquee 26 px wide and 190 px tall standing on the left of the icing, with its bottom a little below the icing's top edge. Fill it with ink `#16151A` and deselect.
3. Pick the **Pencil** ([[N]]), set **Size** `5` and colour `#F4EEE2`. Near the top of the candle, click on its left edge and [[Shift]]-click on its right edge for one band, then do the same 12 px lower for a second.

## Copy the candle along the cake

![The fourth pasted candle moved to the right and being turned 17° clockwise by its corner handle, with three candles already standing at different angles](16-candles-pasted.webp)

1. Click `Candle 1` and draw a marquee around the candle with a few pixels to spare. Press [[Cmd+C]], then [[Cmd+V]]. The copy lands exactly on top of the original as a new layer, already selected, with the Move tool active.
2. Drag the copy about 100 px to the right, and up or down so its foot still sits in the icing. Turn it 7° clockwise with the corner handle. Press [[Return]] and [[Cmd+D]], and name the layer `Candle 2`.
3. Do it three more times, each time starting again from `Candle 1`: click `Candle 1`, marquee round it, [[Cmd+C]], [[Cmd+V]], then drag the copy another 100 px along. Turn the third 3° counter-clockwise, the fourth 17° clockwise (the one in the screenshot) and the fifth 9° counter-clockwise. Name them `Candle 3` to `Candle 5`.
4. Finally click `Candle 1`, marquee round it, press [[V]] and turn it 14° counter-clockwise.

## Light the flames

![Five orange flames with yellow cores standing upright on the tilted candles, with a soft orange glow](17-flames.webp)

Flames always point up, however the candle leans.

1. Click `Icing` and add a layer above it called `Flames`.
2. At the tip of each candle, drag an **Elliptical Marquee** about 30 × 60 px, fill it with `#FF7A1A`, then a smaller one about 16 × 34 in its lower half filled with `#FFE35C`.
3. Deselect and turn on **Outer Glow** for the layer: colour `#FF9A2E`, **Size** `22`, **Spread** `10`, **Opacity** `70`.

## Set HAPPY on the slab

![HAPPY typed in large cream letters over the cracked black slab, with its text box showing](18-happy-typed.webp)

1. Click `Fault Plane` so the type lands under the cake.
2. Pick the **Text** tool ([[T]]). Choose **Archivo Black**, size `212`, align **Center**, colour `#F4EEE2`. Click over the slab, type `HAPPY` and press [[Tab]] to commit. Name the layer `Happy`.
3. In the **Text** panel set **Letter spacing** to `6`.

## Tilt the type to the slab

![The live HAPPY text box being rotated by its corner handle to match the slab's angle](19-happy-rotate.webp)

1. Press [[V]]. The text layer shows its own box. Drag the rotation handle off its top-right corner until the type rises about 11°, the same as the slab. The text stays live and editable.
2. Press [[Return]]. Nudge the word with the arrow keys until it sits in the middle of the slab and the crack falls in the gap between the **A** and the **P**.

## Break the word with the slab

![The rasterized HAPPY with the same crack erased through it and the right-hand half selected with the Lasso](20-happy-split.webp)

1. Press [[T]] for the Text tool and click **Rasterize Layer** in the options bar. The type is now pixels, so it can break.
2. Pick the **Eraser** at size `16` and cut the same crack through the word: click above the slab where the slab's crack starts, then [[Shift]]-click below it where the crack ends, so the line runs down the gap between the A and the P.
3. Lasso the right half exactly as you did for the slab, starting and ending in the crack.
4. Press [[V]] and move it by exactly the distance you moved the slab's piece. Press [[Return]] and [[Cmd+D]].

"HA" stays on the left piece, "PPY" drops with the right one, and the word
reads perfectly well. That's the trick of deconstruction: damage that the eye
repairs.

## Slice BIRTHDAY

![BIRTHDAY in big black letters under the slab, with a thin marquee band selected across the middle of the letters](21-birthday-slice.webp)

1. Click `Happy`. It's pixels now, so the Text tool's settings won't restyle it. Pick the **Text** tool. Keep **Archivo Black** and **Letter spacing** `6`, set size `190`, align **Left**, colour `#16151A`. Click below the slab near the left margin, type `BIRTHDAY`, press [[Tab]] and name the layer `Birthday`.
2. Click **Rasterize Layer**.
3. With the **Rectangular Marquee**, select a thin band right across the card through the middle of the letters, about a third of their height.
4. Press [[V]] and press [[Shift]]+[[→]] four times to slip the band exactly 40 px right. Press [[Return]] and [[Cmd+D]].

One clean band, moved a set distance, is the Weingart move. If you slice the
letters in several places, they turn to mush.

## Label the layers

![Six black label blocks on the right reading 01 ICING to 06 SPONGE, joined to the slabs by thin black leader lines that end in small dots](22-labels.webp)

1. Click `Flames` and add a layer called `Label Blocks`. Fill six marquees in ink, each about 125 × 34 px, one level with each slab, with their right edges 64 px in from the right edge of the card.
2. Add a layer called `Leaders`. With the **Pencil** at size `2` in ink, click on each slab's right edge and [[Shift]]-click at its label block. At size `9`, click once on each slab end for a dot.
3. Pick the **Text** tool and set it up once: **Space Mono**, weight **Bold**, size `18`, **Letter spacing** `0`, align **Center**, colour `#F4EEE2`.
4. Click the middle of the top block, type `01 ICING`, press [[Tab]] and name the layer `Label 01`.
5. For each of the other blocks, click `Leaders` first (so the next label isn't typed into the last one), then click the middle of the block, type the label and name the layer: `02 SPONGE`, `03 CREAM`, `04 COCOA`, `05 JAM` and `06 SPONGE`, named `Label 02` to `Label 06`. Each new label lands just above `Leaders`, so `Label 01` ends up on top.
6. Nudge any label with the arrow keys so it sits centred in its block.

## Raise the vertical title

![CAKE LAYERS in tall red condensed letters, turned on its side so it reads bottom to top, with its transform box showing](23-title-rotated.webp)

1. Click `Dot Field`. With the Text tool, choose **Six Caps**, size `280`, align **Left**, colour `#F2421B`, and type `CAKE LAYERS`. Press [[Tab]] and name the layer `Cake Layers Title`.
2. Press [[V]] and click **Rotate 90° CCW** in the options bar. The live text turns on its side.
3. Nudge it into the left column so it starts about 64 px from the left edge and clears the cake.

## Add the figure caption

![A three-line mono caption in the top-left corner above the vertical title: FIG. 40 — EXPLODED VIEW, ONE (1) BIRTHDAY CAKE, SCALE 1:1 · SERVES ALL](24-caption.webp)

Click `Dot Field` (a pixel layer, so the title keeps its style), then type
three lines in **Space Mono** **Bold**, size `19`, colour ink, aligned left at the top-left margin (64 px in from the left
and top): `FIG. 40 — EXPLODED VIEW`, `ONE (1) BIRTHDAY CAKE` and
`SCALE 1:1 · SERVES ALL`. Name the layer `Caption` and set **Line height**
to `1.45` in the Text panel.

## Draw the construction lines

![A thin red axis with tick marks through the middle of the cake, and a red circle around it with a small circle at its centre](25-construction.webp)

1. Click `Label 01` and add a layer called `Construction`. With the **Pencil** at size `3` in `#F2421B`, click near the top of the card just right of the middle candle, then [[Shift]]-click just above the ink slab. The axis leans with the cake.
2. Add a short tick across the axis level with each slab, using the same click and [[Shift]]-click.
3. Pick the **Shape** tool, set **Shape** to **Ellipse**, remove the fill, and set the stroke to `#F2421B` with **Width** `3`. Press in the centre of the cake and drag outward with [[Cmd]] held, which keeps it a perfect circle, until it's about 350 px across from the centre. Draw a tiny circle at the centre the same way, at **Width** `2`.
4. Set the layer to **Multiply** so the red darkens where it crosses the pink and ochre.

## Slash it with a Difference bar

![A long bar being rotated steeply across the HAPPY slab and BIRTHDAY, turning black where it crosses the card and cream where it crosses ink](26-difference-bar.webp)

1. Add a layer called `Difference Bar`. Draw a Shape rectangle about 440 × 62 in `#E2DCD1`, a tone very close to the card itself, crossing the left half of the slab.
2. Set the layer's blend mode to **Difference**. Where the bar is over the card the two tones cancel to near-black. Over ink it flips to cream, and over the cream letters it flips back to dark.
3. Select its pixels, press [[V]], and rotate it about 62° counter-clockwise so it slashes down from the slab to BIRTHDAY, landing between the **I** and the **R**. Press [[Return]] and [[Cmd+D]].

Want to compare? Press [[Cmd+Z]] until the bar disappears (four presses here)
and then [[Cmd+Shift+Z]] the same number of times to bring it back. Both
directions restore the pixels exactly.

## Sign it and group it

![A mono dedication along the bottom margin and the Layers panel showing the Cake and Spec Labels groups](27-groups.webp)

1. Click `Difference Bar`, then type the footer in **Space Mono** **Bold**, size `19`, colour ink, aligned left at the bottom-left margin: `FOR JUNE — FORTY LAYERS DEEP · 27.12.2026`. Name it `Footer`.
2. Click `Sponge Base`, [[Shift]]-click `Flames`, press [[Cmd+G]] and name the group `Cake`.
3. Click `Label Blocks`, [[Shift]]-click `Label 01`, press [[Cmd+G]] and name it `Spec Labels`.

## Try moving the whole cake

![The Cake group shifted left on the visible grid with its transform box around it, the labels and circle left behind](28-group-move.webp)

1. Click the `Cake` group. Turn on **View → Show Grid** and make sure **Snap to Grid** is ticked.
2. Press [[V]] and drag the cake a little to the left. Every slab, candle and flame moves together and lands on the grid.
3. Press [[Cmd+Z]] to put it back. Turn off the grid.

## Save and export

![The finished Cake Layers card in Lopsy with the Layers panel on the right](99-final-editor.webp)

1. Choose **File → Save Project** to keep the live text, effects and groups.
2. Choose **File → Quick Export PNG** for the card.

The same approach works for anything with clear parts: a burger, a bookshelf,
a bicycle. Draw each part on its own layer, knock each one off its axis, and
label it like a technical drawing.
