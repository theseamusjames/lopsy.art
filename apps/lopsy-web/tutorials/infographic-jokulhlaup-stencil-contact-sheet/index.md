---
title: Make a Jökulhlaup Stencil Infographic Contact Sheet
description: Cut four registered spray-stencil plates from one cross-section in Lopsy, then add a sprayed proof, a hydrograph drawn with the Pen, a timeline and stats.
published: 2026-12-11 12:00
updated: 2026-12-11
level: Advanced
duration: 150
tags: infographic, stencil, contact sheet, data visualization, cross-section, selections, pattern fill, pen tool, layer effects, groups, transforms, text
related: infographic-bonsai-stencil-contact-sheet, photo-to-three-layer-stencil-poster, stencil-street-art-billboard
cover: cover.jpg
coverAlt: Lopsy with the finished Volcanic Jökulhlaup sheet open. Four manila stencil plates sit on a dark cutting mat above a sprayed cross-section of a volcano under a glacier, a discharge chart and a timeline. The Layers panel is on the right.
finished: finished-volcanic-jokulhlaup.webp
finishedAlt: The finished Volcanic Jökulhlaup contact sheet on a dark cutting mat. A big off-white stencil title sits over a row of four manila stencil plates, one each for ice, meltwater, basalt and magma. Each plate has its cut-out, punched corner holes, a halo of its own spray colour and a printed number. Below, a taped paper proof shows all four colours sprayed in register as a cross-section with four numbered callouts. Beside it are a teal discharge chart peaking at about 45,000 cubic metres per second at 23:00, and a card with a two-colour timeline and three big stats. A spray-order legend runs along the bottom.
project: tutorials/infographic-jokulhlaup-stencil-contact-sheet/cd3e534092c1/infographic-jokulhlaup-stencil-contact-sheet.lopsy
---

A jökulhlaup is a glacial outburst flood. In 1996 the Gjálp fissure erupted under Iceland's Vatnajökull ice cap. For five weeks its meltwater ran into the hidden Grímsvötn caldera lake. Then, on 5 November, the lake lifted the ice holding it in and drained out underneath the glacier in a single night. This tutorial turns that story into an infographic built like a stencil kit.

You draw the cross-section once, as four flat colour layers. Then you turn those same layers into four cut plates, one per spray colour. Because the plates come from the artwork itself, they line up with the proof exactly. The rest of the sheet is the data: a hydrograph, a timeline and three numbers.

Along the way you'll use:

- **Define Pattern** and **Fill with Pattern** for the cutting mat
- **guides** with **Snap to Guides**, and **Shift**-added marquees, to lay out the sheet
- the **Lasso** for freehand shapes, and the **Eraser** with **Shift**-click straight lines for stencil bridges
- **⌘-click** on a layer thumbnail to load its shape as a selection
- **Group Layers**, **Duplicate Layer**, and a whole-group scale on the transform handles
- arrow-key nudges, so every plate stays in register
- the **Spray** tool, the **Texture** filter, **Drop Shadow**, **Inner Glow**, **Outer Glow** and **Stroke**
- **Copy effects** / **Paste effects**
- the **Pen** tool, with dragged handles, for a smooth chart curve
- the **Shape** tool for the timeline dots
- copy, paste, **Flip Horizontal**, **Merge Down** and a rotate handle for masking tape
- live text in **Big Shoulders Stencil**, **Saira Condensed**, **Martian Mono** and **Caveat Brush**, including a rotated note

The palette has four spray colours, plus the materials they're sprayed on:

- Cutting mat `#23272C`, grid lines `#30363C` / `#454E57`
- Manila board `#D8B46C`, printed board ink `#4A3618`
- Proof paper `#EEEFEA`, ink `#1A1C20`, chart grey `#7E848B`
- Ice `#A9DCE8`, meltwater `#1F8A9A`, basalt `#2B2F36`, magma `#F0532C`
- Masking tape `#E6DDBE`, mat text `#A3ACB5`

> **Tip:** Rename each new layer as you make it (double-click its name in the Layers panel). The screenshots use the names given in the steps, such as `Callout 2`, `Plate 03 Label` and `Peak Note`. Text tools ignore the arrow keys, so whenever a step says *nudge*, press [[V]] for the **Move** tool first and [[T]] again before the next click with the Text tool.

> **Tip:** The positions below are in document pixels. The status bar at the bottom of the window shows the pointer's X and Y while you work, and the guides you add in step 3 do most of the measuring for you. To skip ahead, open the finished project with the **Follow along** button and trace over it.

## Draw one tile of the cutting mat

![A dark 1600 by 1200 canvas with a small square of thin grid lines in its top-left corner, selected with marching ants](01-mat-tile.webp)

Open [Lopsy](/). In the **New Document** dialog, set **Width** to `1600` and **Height** to `1200`, then click **Create**.

Select **Background**, set the foreground colour to `#23272C` and choose **Edit → Fill**. With nothing selected, the whole layer fills.

Now draw one 200 × 200 tile of the mat's grid. You'll repeat it over the whole sheet in the next step.

1. Select **Layer 1** and double-click its name to rename it `Mat Tile`.
2. Pick the **Pencil** ([[N]]) and set **Size** to `1`.
3. Set the foreground to `#30363C`. Inside the top-left 200 px of the canvas, draw four vertical and four horizontal lines, 40 px apart. For each line, click at one end, then hold [[Shift]] and click at the other end.
4. Switch to `#454E57` and draw one line along the top edge of the tile and one down its left edge. These are the darker major lines.
5. With the **Rectangular Marquee** ([[M]]), select exactly the tile, from `0, 0` to `200, 200`. With nothing selected, a single click (no drag) opens a dialog where you can type those corners.

## Repeat the tile with Fill with Pattern

![The whole canvas covered in a faint cutting-mat grid: thin lines every 40 px and slightly brighter lines every 200 px](02-mat-grid-pattern.webp)

Choose **Edit → Define Pattern**. With a selection active, it captures only the pixels inside it.

Press [[Delete]] to clear the tile, then [[Cmd+D]] to deselect. Choose **Edit → Fill with Pattern…**, leave **Scale** at 100% and click **Apply**. The tile repeats across the whole layer. Rename the layer `Mat Grid`.

## Place the guides

![Blue guides dividing the sheet into four plate columns across the top and two wide panels below](03-guides.webp)

Click the top ruler at `48`, `388`, `436`, `776`, `824`, `1164`, `1212` and `1552`. These are the two side margins and the edges of four 340 px columns with 48 px gutters.

Click the left ruler at `48`, `200`, `470`, `510`, `800`, `830`, `1060` and `1152`. The plates go between 200 and 470. The proof and the two data cards go between 510 and 1060.

## Lay out the boards and cards

![Four manila rectangles filling the top row of columns, and marching ants around three paper panels below: a big one on the left and two stacked on the right](04-boards-and-cards.webp)

Add a layer with **Add Layer** at the bottom of the Layers panel and call it `Plates`. With the **Rectangular Marquee**, drag the first plate roughly from the top-left to the bottom-right corner of the first column. **Snap to Guides** is on by default, so both corners land on the guides.

Hold [[Shift]] and drag the other three plates the same way. Fill with `#D8B46C` and deselect.

Add a layer called `Cards` and draw three more boxes with the same snap-and-Shift method:

- the **proof**, across the first two columns, from 510 down to 1060
- the **chart** card, across the right two columns, from 510 down to 800
- the **timeline** card under it, from 830 down to 1060

Fill them with `#EEEFEA` and deselect.

## Lasso the glacier

![A lasso outline on the proof card tracing a wavy ice surface with two dips, a steep snout on the right and a flat base](05-ice-lasso.webp)

The cross-section is built from four flat colour layers, in the order you'd spray them: lightest first, darkest and hottest last. Each colour must be one solid flat area, because each one becomes a stencil plate.

Select `Cards` and add a layer called `Ice`. Pick the **Lasso** ([[L]]) and trace the ice cap in the left two-thirds of the proof:

- Start 16 px in from the card's left edge, about 130 px below its top, and run a gently wavy top surface to the right.
- Make two shallow dips in it. One is the melt cauldron above the eruption, about a third of the way across. The other sits above the hidden lake, a little past the middle.
- Bring the surface steeply down on the right to the glacier's snout, about 120 px from the card's right edge.
- Close the shape along a gently rising and falling line about 130 to 180 px below the surface. That line is the ground the ice rests on.

Fill with `#A9DCE8` and deselect.

## Erase bridges through the ice

![The ice shape crossed by three thin wavy paper-coloured lines that follow its surface, with three small notches cut down from the top near the snout](06-ice-bridges.webp)

A stencil plate falls apart if a cut-out has nothing holding the middle together. The thin strips of board that hold it are called **bridges**. In the ice they can look like the yearly snow layers.

Pick the **Eraser** ([[E]]) and set **Size** to `7`. Draw three thin wavy lines across the ice, about 35, 70 and 105 px under the surface, following its dips. Draw each one as a chain of Shift-clicks: click at the left edge, then [[Shift]]-click every 30 px or so along the line. Run each line out past the snout.

For crevasses, lasso three thin wedges pointing down into the ice near the snout and press [[Delete]] after each one.

## Add the hidden lake and the flood

![A teal lens of water under the ice in the second dip, a thin teal band running along the base of the glacier to the right edge, and a fat teal arrow above it](07-meltwater.webp)

Add a layer called `Meltwater` and set the foreground to `#1F8A9A`.

1. **The lake.** Lasso a lens about 140 px wide and 50 px deep under the second dip in the ice. Fill it.
2. **The flood.** Lasso a thin band, about 10 px thick, from the right side of the lake along the base of the ice. Carry it past the snout and out across the flat ground to the right edge of the proof. Fill it.
3. **The arrow.** Lasso a block arrow about 80 px long above the flat ground to the right of the snout, pointing right. Fill it and deselect.

## Lasso the bedrock

![A near-black bedrock block filling the lower part of the proof, with a bumpy top that has a hollow for the lake, and two pale wavy strata lines erased through it](08-basalt.webp)

Add a layer called `Basalt`. Lasso the rock: start 16 px in from the card's left edge, where the ice meets the ground, and follow that same ground line to the right. Dip it into a hollow under the lake, then let it fall away gently to a flat plain near the right edge. Finish 16 px inside the proof's right and bottom edges, so the whole cross-section sits in a neat block with a paper border. Fill with `#2B2F36` and deselect.

With the **Eraser** still at `7`, Shift-click two wavy strata lines through the rock, about 50 and 100 px under its surface. Let them rise a little under the lake. They are this plate's bridges.

## Feed the eruption with magma

![An orange magma chamber deep in the rock, a narrow orange dyke rising from it to the surface, and a rounded orange bulb melting up into the ice](09-magma.webp)

Add a layer called `Magma` and set the foreground to `#F0532C`.

1. With the **Elliptical Marquee**, drag a flat chamber about 150 × 60 px near the bottom of the rock, under the first dip in the ice. Fill it.
2. Lasso a narrow crack, about 14 px wide, from the chamber up to the rock's surface, right under the cauldron. Fill it.
3. Lasso a rounded bulb about 40 px wide that rises 60 px into the ice from the top of the crack. This is the melt cauldron the eruption bores into the glacier. Fill it and deselect.

## Trim each colour to what shows

![Marching ants around the whole bedrock shape while the Ice layer is selected, ready to delete the ice hidden behind the rock](10-trim-to-what-shows.webp)

The ice and the water both run down behind the rock, where you can't see them. A plate cut from those layers would show the hidden parts too, so trim them now.

1. Hold [[Cmd]] and click the `Basalt` layer's thumbnail. The rock's shape loads as a selection.
2. Click the `Ice` layer's name and press [[Delete]]. Then click `Meltwater` and press [[Delete]] again.
3. Deselect. Hold [[Cmd]] and click the `Meltwater` thumbnail, select `Ice`, press [[Delete]] and deselect. That removes the ice behind the lake.

The magma bulb is sprayed last, over the ice, so the ice under it can stay.

## Group the proof and duplicate it

![The Layers panel with the four colour layers inside a group called Proof, and a second group called Cutters holding copies of all four](11-proof-group-duplicated.webp)

Click `Ice`, then [[Shift]]-click `Magma` to select all four colour layers. Press [[Cmd+G]] to group them, and rename the group `Proof`.

With the group selected, press [[Cmd+J]] to duplicate it. Rename the copy `Cutters`. Its four layers will become the shapes you cut out of the plates.

## Shrink the cutters onto the first plate

![The Cutters group shrinking on its transform handles, partway between proof size and plate size, over the proof](12-scaling-the-cutters.webp)

Keep `Cutters` selected and press [[V]] for the **Move** tool. With no marquee and a group selected, the transform handles frame everything in the group.

Hold [[Cmd]] and drag the bottom-right corner handle up and to the left until the box is about 292 px wide, a little over 40%. Watch the X readout in the status bar: the box starts at x 64, so stop with the pointer near x 356. **Cmd** keeps the proportions, so all four layers shrink together and stay in register. Then drag from inside the box to move the whole cutter set onto the first plate. Put its top-left corner at about `72, 226`: 24 px of board on the left and 26 px on top, with room at the bottom for a label. Press [[Enter]].

## Slide each cutter onto its own plate

![Four plates, each holding one colour's cut shape: the ice on the first, the lake and flood on the second, the rock on the third and the magma on the fourth](13-cutters-on-plates.webp)

The plates are exactly 388 px apart, so nudge the cutters with the arrow keys rather than dragging them. With the **Move** tool, [[Shift+→]] moves 10 px and [[→]] moves 1 px, and a nudge moves every selected layer.

1. Click `Meltwater copy`, then [[Shift]]-click `Magma copy` to select the three cutters that aren't on plate 1. Press [[Shift+→]] 38 times and [[→]] 8 times: 388 px.
2. Click `Basalt copy` and [[Cmd]]-click the *name* of `Magma copy` (not its thumbnail). Nudge 388 px again.
3. Click `Magma copy` alone and nudge it a last 388 px.

Every cutter now sits at the same spot on its own plate. That is what keeps the four sprays in register.

## Punch the registration holes

![Sixteen small circular marching-ants selections, four in the corners of each plate](14-registration-holes.webp)

Select `Plates` and pick the **Elliptical Marquee**. Drag a 10 px circle 18 px in from the top-left corner of the first plate. Hold [[Shift]] and add the same circle in the other three corners, then in all four corners of the other three plates.

Press [[Delete]] to punch them out and deselect. On a real stencil, pins through these holes keep every plate in the same place on the wall.

## Cut the plates

![Four manila plates with their shapes cut out so the dark mat shows through, crossed by thin manila bridges](15-plates-cut.webp)

For each cutter:

1. [[Cmd]]-click its thumbnail in the `Cutters` group.
2. Click `Plates`.
3. Press [[Delete]], then deselect.

Then click the eye on the `Cutters` group to hide it. The holes in the board show the dark mat, and the erased lines have become thin bridges of board.

## Give the board texture and thickness

![Close look at the plates: the manila now has a fibrous texture, soft shadows under each board, and a thin dark edge inside every cut](16-plate-thickness.webp)

With `Plates` selected, choose **Filter → Texture…**. Pick **Rough** and set **Amount** to `10`, **Size** to `3` and **Detail** to `60`. That gives the board a fibrous tooth.

Open the layer's effects with the **fx** button on its row:

- **Drop Shadow**: Offset X `5`, Offset Y `7`, Blur `9`, Opacity `60`, colour `#0B0D10`. The boards now sit up off the mat.
- **Inner Glow**: Size `3`, Opacity `55`, colour `#6B4F22`. This darkens the inside edge of every cut, so the board looks thick.

## Spray each plate's overspray

![Each plate now has a speckled halo of its own colour around its cut: pale blue round the ice, teal round the water, black round the rock and orange round the magma](17-overspray.webp)

A used stencil has a fuzzy halo of paint around every opening. Add a layer called `Overspray` just above `Plates`, then [[Cmd]]-click the `Plates` thumbnail. The spray will now land only on board, never in the holes.

Pick the **Spray** tool ([[J]]) and set **Size** `26`, **Density** `45` and **Opacity** `75`, leaving **Softness** at its default `70`. For each plate, set the foreground to that plate's colour and drag slowly once around the whole outline of its cut. Deselect when you've done all four.

## Spray the ash plume by hand

![A loose grey plume of spray dots rising from the cauldron on the proof and drifting up and to the right](18-ash-plume.webp)

The layout is done, so press [[Cmd+;]] to hide the guides. From here on, small marquees would otherwise snap to them.

Select `Magma` inside `Proof` and add a layer called `Ash Plume`. With the **Spray** tool, set **Size** `40`, **Density** `60` and **Opacity** `40`, and use the basalt colour `#2B2F36`. Drag a wobbling column up from the top of the cauldron, widening it and drifting it to the right as it rises. Switch to **Size** `64` and scrub a billow at the top. This is a light freehand mist from the basalt can, so it needs no plate of its own.

## Draw the callout markers and leaders

![Four thin leader lines on the proof, each running from a small black disc to a dot on the feature it labels: the cauldron, the lake, the base of the snout and the flood plain](19-callout-leaders.webp)

Add a layer called `Leaders`. Each callout gets a 26 px disc, a 2 px line, and a small dot where the line ends. Draw the lines with the **Pencil** at **Size** `2` and Shift-click, the dots and discs with the **Elliptical Marquee** and **Edit → Fill**. Use ink `#1A1C20` on paper and `#EEEFEA` on the rock:

1. Disc at the top-left of the proof. Its line drops straight down for 40 px, then angles to the top of the magma bulb.
2. Disc a little right of the middle, at the same height. Its line runs down to the lake.
3. Disc in the open paper to the right of the glacier. Its line runs down to where the water leaves the snout.
4. Disc on the rock, lower middle (in paper colour). Its line goes up 40 px, then across to the flood on the plain.

The bends in lines 1 and 4 keep them clear of the text that goes beside each disc.

## Set the callout type

![The four callouts labelled: numbers reversed out of the discs and short condensed labels set flush-left beside each one, the fourth on a small paper chip over the rock](20-callout-type.webp)

Every callout uses the same layout: the number in the disc, and the text flush-left just to its right.

Pick the **Text** tool ([[T]]). Before each click, select the `Leaders` layer first. If a text layer is selected, the Text tool's options change that layer instead of the new text.

- **Numbers**: **Saira Condensed**, **ExtraBold**, size `17`, in paper colour (ink for disc 4). Type the number, press [[Tab]] to commit, then press [[V]] and nudge it with the arrow keys until it sits in the middle of its disc.
- **Labels**: **Saira Condensed**, **Bold**, size `15`, ink. Plain [[Enter]] starts a new line.
  1. `GJÁLP ERUPTS 30 SEP` / `UNDER 500 m OF ICE`
  2. `MELTWATER FILLS GRÍMSVÖTN` / `FIVE WEEKS · THE LAKE RISES`
  3. `5 NOV · THE LAKE` / `LIFTS THE ICE DAM` / `AND DRAINS OUT` / `BENEATH IT`
  4. `SKEIÐARÁRSANDUR` / `THE FLOOD REACHES THE SEA`

Label 4 sits on the dark rock. Select `Leaders`, add a layer called `Label Chip`, and fill a rectangle in `#EEEFEA` behind the text with about 8 px to spare all round. The new layer sits under the type, so the label reads as a paper tag.

## Add the stencil title

![The sheet's header: VOLCANIC JÖKULHLAUP in a huge off-white stencil face, a pale blue subtitle under it, and a three-line right-aligned spec block in grey mono](21-title.webp)

Select `Cards` first, so the new text layers land at the top level, outside the `Proof` group.

- **Title**: **Big Shoulders Stencil**, **Black**, size `104`, `#EEEFEA`. Click near the top-left and type `VOLCANIC JÖKULHLAUP`. Nudge it until the letters start at the left margin, about 50 px from the top. Add an **Outer Glow** in the same colour, Size `7`, Opacity `30`, for a soft spray edge.
- **Subtitle**: **Saira Condensed**, **SemiBold**, size `21`, `#A9DCE8`: `HOW AN ERUPTION UNDER VATNAJÖKULL EMPTIED A HIDDEN LAKE IN ONE NIGHT`. Click well below the title, not inside its line box. A click there would edit the title instead. Then nudge the subtitle up to 18 px under the title. In the **Text** panel, set **Letter spacing** to `1.5`.
- **Spec block**: **Martian Mono**, size `12`, `#A3ACB5`, **Align** Right. Click at the right margin and type three lines: `JÖKULHLAUP — ICELANDIC FOR A GLACIAL OUTBURST FLOOD`, `GRÍMSVÖTN · VATNAJÖKULL · ICELAND · 5–6 NOV 1996` and `SPRAY STENCIL KIT · 4 PLATES · 1 PROOF · SHEET 1/1`. Set **Line height** to `1.7` in the Text panel.

## Label the plates

![Each plate now carries a big stencil number, the colour name with a spray note, and a square test patch of its colour in the bottom-right corner](22-plate-labels.webp)

Add a layer called `Test Patches` above `Overspray`. In each plate's bottom-right corner, between the two lower holes, fill a 24 px square with that plate's spray colour.

With `Test Patches` selected each time, add the printed board ink, all in `#4A3618`:

- the plate number (`01` to `04`) in **Big Shoulders Stencil**, **ExtraBold**, size `38`, about 32 px in from the plate's left edge
- two lines beside it in **Saira Condensed**, **Bold**, size `14`: the colour name, then its spray note. They are `ICE` / `SPRAY FIRST · GLACIER BLUE`, `MELTWATER` / `SPRAY SECOND · DEEP TEAL`, `BASALT` / `SPRAY THIRD · NEAR BLACK` and `MAGMA` / `SPRAY LAST · HOT ORANGE`.

Nudge the number and its label so both sit on the same baseline, just above the bottom holes.

## Build the chart grid

![The chart card with a light grid, two dotted reference lines, a faint grey band between them, and dark axes on the left and bottom](23-chart-grid.webp)

Select `Cards` and add a layer called `Chart Grid`. The plot runs from `884` to `1520` across and from `580` down to `770`. That is 48 hours wide and 50,000 m³/s tall, so each 10,000 m³/s is 38 px.

1. **Pencil**, size `1`, `#CDD0C9`: Shift-click horizontal lines at the 10k, 20k, 40k and 50k levels, and vertical lines every 12 hours.
2. **Pencil**, size `2`, ink: draw the left and bottom axes as one chain of Shift-clicks.
3. **Brush** ([[B]]): open the brush settings and set **Size** `3`, **Spacing** `200` (the maximum) and **Hardness** `100`. Spacing that wide turns a stroke into a row of dots. In `#7E848B`, Shift-click across the plot at 30k and again at 35k.
4. Add a layer called `Reference Band`, fill a rectangle between the two dotted lines with the same grey, and set the layer's opacity to `15%`.

## Draw the hydrograph with the Pen

![The teal-filled area under a smooth flood curve that creeps along, climbs steeply to a peak just before 24 h and tails off, with the Pen's anchors and handles still showing](24-pen-hydrograph.webp)

The curve rises slowly from midnight, climbs steeply through the afternoon to a peak of about 45,000 m³/s at 23:00, and then falls back over the next day. To place a point, x = 884 + 13.25 × hours and y = 770 − 3.8 × thousands of m³/s:

- **0 h** 0.4k → `884, 768` · **8 h** 1.2k → `990, 765` · **13 h** 5k → `1056, 751` · **17 h** 18k → `1109, 702` · **20 h** 34k → `1149, 641`
- **23 h** 45k → `1189, 599` · **26 h** 36k → `1229, 633` · **31 h** 19k → `1295, 698` · **38 h** 8k → `1388, 740` · **48 h** 2.5k → `1520, 761`

1. Add a layer called `Hydrograph Fill`. **Lasso** through the ten points and close the shape along the bottom axis. Fill it with `#1F8A9A` and set the layer's opacity to `35%`.
2. Add a layer called `Hydrograph`, pick the **Pen** ([[P]]) and set **Stroke** to `4`. At each of the ten points, press and drag a little along the curve's direction before letting go. That pulls out a pair of handles (the extra small circles in the screenshot) and makes the curve smooth through the anchor. After the last point, press [[Enter]] to stroke the path in the foreground colour, teal. The path stays selected, so its anchors keep showing until the last step.
3. With the **Elliptical Marquee** on the `Hydrograph` layer, fill a 12 px magma circle on the peak.

## Type the chart's labels

![The chart with its heading, the y-axis values, hour labels along the bottom, the reference band's label and an orange handwritten peak note](25-chart-type.webp)

Select the `Hydrograph` layer before each new piece of text.

- **Heading**: **Saira Condensed**, **Bold**, size `18`, ink: `DISCHARGE AT THE GLACIER SNOUT`. On the right, in **Martian Mono** size `10`, grey and right-aligned: `m³/s · HOURS FROM 00:00, 5 NOV · ROUNDED`.
- **Hour labels**: **Martian Mono** size `10`, centred under each 12 h line. Left-align `0 h` at the axis and right-align `48 h` at the plot's end, so neither runs past the plot.
- **Y axis**: one right-aligned text layer, `50k` to `10k` on five lines. In the Text panel, set **Line height** to `3.8`. At 10 px type that is 38 px per line, exactly the grid spacing. Nudge the layer until each value sits beside its line.
- **Reference**: `1934 · 1938 FLOODS ≈ 30–35k` in **Martian Mono** size `9`, nudged into the middle of the band.
- **Peak note**: **Caveat Brush** size `22` in magma: `peak ≈ 45,000 m³/s` / `at 23:00`, set to the right of the peak with **Line height** `1`.

## Draw the timeline

![The timeline card: an orange bar for the eruption, a teal bar for the lake filling, and three dots with white rings at 30 Sep, 13 Oct and 5 Nov](26-timeline-nodes.webp)

The timeline runs from 30 September to 5 November at about 17.3 px a day, from `868` to `1491` across, along `y 934`.

1. Add a layer called `Timeline`. Fill a 10 px tall bar in magma from `868` to `1093` for the eruption, then a teal bar from `1093` to `1491` for the weeks the lake filled. Draw a 2 px ink line along their centre with the Pencil.
2. Add a layer called `Timeline Nodes` and pick the **Shape** tool ([[U]]) with **Shape** set to **Ellipse**. Click the **Fill** swatch in the options bar to set each dot's colour: magma at 30 Sep, basalt at 13 Oct and teal at 5 Nov. Hold [[Cmd]] and drag out from each point, about 10 px each way. The Shape tool grows from the centre and **Cmd** keeps it round.
3. Give the layer a **Stroke** effect, Width `3`, in paper colour, so each dot gets a clean ring.

## Label the timeline

![Dates in bold mono centred over each dot, the two bar captions centred under the bars, and the card heading FIVE WEEKS, THEN ONE NIGHT](27-timeline-type.webp)

Select `Timeline Nodes` before each new text layer.

- Dates in **Martian Mono**, **Bold**, size `12`, **Align** Center, clicked straight above each dot: `30 SEP`, `13 OCT` and `5 NOV`.
- Bar captions in **Saira Condensed**, **SemiBold**, size `13`, centred under each bar: `ERUPTION · 14 DAYS` and `MELTWATER COLLECTS · 23 DAYS`.
- The card heading `FIVE WEEKS, THEN ONE NIGHT` at top-left, styled like the chart's heading.

## Add the three stats

![Three stats spaced evenly along the bottom of the timeline card: ≈3 km³ in teal, −165 m in ink and a red 2, each with a two-line caption](28-stats.webp)

Each stat is a big number in **Big Shoulders Stencil**, **ExtraBold**, size `44`, with a two-line caption in **Saira Condensed** **SemiBold** size `13` beside it:

- `≈3 km³` in teal: `ICE MELTED` / `BY THE ERUPTION`
- `−165 m` in ink: `LAKE LEVEL DROP` / `AT GRÍMSVÖTN`
- `2` in magma: `BRIDGES LOST` / `ON ROUTE 1`

Nudge each number and caption so their bottoms sit 24 px above the card's bottom edge. To space the three blocks evenly, click a number's name in the Layers panel, [[Cmd]]-click its caption's *name* so both are selected, then press [[V]] and nudge them together with the arrow keys.

## Add the spray-order footer

![The bottom of the mat: SPRAY ORDER in grey mono, then four colour chips with ringed edges and their labels, evenly spaced, and two lines of fine print on the right](29-footer.webp)

The footer sits on the mat, centred about 80 px below the bottom of the cards.

- `SPRAY ORDER` in **Martian Mono**, **Bold**, size `12`, `#A3ACB5`.
- Four labels in **Saira Condensed**, **Bold**, size `16`, paper colour: `1  ICE`, `2  MELTWATER`, `3  BASALT` and `4  MAGMA`. Leave 40 px between each label and the next chip.
- On a new layer, `Spray Chips`, draw a 24 px dot of each colour in front of its label with the Shape tool. Give the layer a 2 px **Stroke** in `#A3ACB5` so the black basalt dot still shows on the black mat.
- On the right, two right-aligned lines of **Martian Mono** size `10` with **Line height** `1.7`: `CROSS-SECTION NOT TO SCALE · VERTICAL EXAGGERATION ≈ 10×` and `FIGURES ROUNDED FROM PUBLISHED ESTIMATES · PEAKS VARY BY SOURCE`.

## Add spray grain to the proof

![The proof's colours now look sprayed: a fine speckle over every colour and a soft fuzz along every edge](30-spray-grain.webp)

Paint from a can is never perfectly flat. Select each of the four colour layers in `Proof` in turn and run **Filter → Texture…** with **Grain**, **Amount** `16`, **Size** `1.5` and **Detail** `40`.

For the soft edge, open `Ice`'s effects and turn on **Outer Glow**: Size `5`, Spread `0`, Opacity `40`, colour `#A9DCE8`. Click **Copy effects** at the top of the drawer. Then, for each of the other three layers, open its effects, click **Paste effects**, and change the glow colour to that layer's own colour.

## Tape the proof down

![A strip of cream masking tape being turned on its rotate handle across the proof's top-left corner](31-tape-rotating.webp)

Select `Spray Chips` and add a layer called `Tape` at the top of the stack.

1. Draw a 96 × 28 px rectangle centred on the proof's top-left corner (a click with the Rectangular Marquee lets you type it) and fill it with `#E6DDBE`.
2. Run **Filter → Texture…** with **Streaks**, **Amount** `22`, **Size** `2`, **Detail** `60` and **Stretch** `6` for a papery grain.
3. Press [[V]], point just outside a corner of the selection until the cursor turns into the rotate arrow, and turn the strip about 38° anticlockwise. Press [[Enter]] and deselect.

## Copy the tape to the other corners

![Three strips of tape: one on each top corner of the proof, and one on the chart card's top-right corner, each with a faint shadow](32-tape-copies.webp)

1. [[Cmd]]-click the `Tape` thumbnail, then press [[Cmd+C]] and [[Cmd+V]]. The copy pastes in place on its own layer, selected, with the **Move** tool active.
2. Click **Flip Horizontal** in the options bar, so the strip leans the other way.
3. Drag it right to the proof's top-right corner. Press [[Enter]], deselect, and choose **Layer → Merge Down**.
4. Draw a marquee around just that right-hand strip, copy and paste it, and nudge the copy 776 px right onto the chart card's corner. Merge it down too.

Set `Tape` to `90%` opacity and add a small **Drop Shadow** (Offset `2` / `3`, Blur `4`, Opacity `35`).

## Tilt the peak note

![The orange handwritten peak note on the chart being rotated on its handles, a few degrees anticlockwise](33-note-rotating.webp)

Select the peak note's layer and press [[V]]. A live text layer gets its own transform handles, with no selection needed. Drag just outside a corner to turn it about 6° anticlockwise, like a quick note on a proof. It stays editable text.

## Circle the peak in grease pencil

![The chart with a loose hand-drawn orange loop around the peak dot, next to the tilted peak note](34-grease-pencil.webp)

Select `Hydrograph` and add a layer called `Grease Pencil`. Pick the **Brush**, set **Size** `3`, **Hardness** `85` and **Spacing** `10`, and use magma. Draw one quick loop around the peak dot, overshooting where the ends meet, like a grease pencil on a contact sheet.

The Pen path from the chart is still selected, and its anchors still show. To hide them, open the **Paths** panel and click the path's row a second time, which deselects it. Save with **File → Save Project** and export with **File → Quick Export PNG**.
