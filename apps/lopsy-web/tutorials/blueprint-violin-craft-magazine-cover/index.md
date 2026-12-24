---
title: Design a Blueprint Magazine Cover with a Pen-Drawn Violin
description: Draw a violin as a blueprint in Lopsy with the Pen tool, then build a magazine cover around it with a cyanotype photo, dimension lines, a stamp and a title block.
published: 2026-12-24 18:00
updated: 2026-12-24
level: Advanced
duration: 120
tags: blueprint, magazine cover, editorial, technical illustration, pen tool, paths, selection to path, text on path, layer mask, define pattern, shape tool, text, transforms, groups, guides
related: blueprint-italian-ice-restaurant-menu, blueprint-waterwheel-invitation, maximalist-andean-yarns-magazine-cover
cover: cover.jpg
coverAlt: Lopsy with the finished Violin Craft cover open. A white technical drawing of a violin on a Prussian-blue grid sheet, a round cyanotype photo of a carved violin head with a red stamp, and cover lines and a title block on the right, with the Layers panel open
finished: finished-violin-craft-cover.webp
finishedAlt: The finished Violin Craft cover. Under a huge white stencil masthead reading VIOLIN CRAFT and a strap line, a blueprint drawing of a violin fills the left of a mottled Prussian-blue grid sheet. Its outline is drawn in chalk white with double purfling, arching contour lines, f-holes, a dark fingerboard, tailpiece, pegs and a chain centre line, with dimension lines marked 356 and 208 and handwritten notes on the pegs, top, f-hole and purfling. A lettered bubble A leads to a circular cyanotype photo of a carved violin head, stamped with a red APPROVED seal. On the right, the cover lines THE CREMONA METHOD and VARNISH, DECODED, a red FULL-SIZE PLAN INSIDE tag and a drawing title block
project: tutorials/blueprint-violin-craft-magazine-cover/6cc483f1d407/blueprint-violin-craft-magazine-cover.lopsy
---

A blueprint is the most honest kind of cover art for a craft magazine. It
shows the object, how it's built and how big it is, and the white-on-blue
look of an old cyanotype print is instantly recognisable. In this tutorial
you'll make the cover of a made-up luthiers' quarterly, *Violin Craft*, at
1200 × 1600 px:

- a Prussian-blue cyanotype sheet with paper texture and a drafting grid
- a violin drawn with the Pen tool, with purfling and arching contours made from its own selection
- f-holes, scroll, pegs and strings, and a chain-line centre line made from a pattern
- a cyanotype photo masked into a "Detail A" callout
- dimension lines, draftsman's notes, a title block and a red stamp with lettering on a circular path

The photo is a carved violin head from a violin by Joachim Tielke (Hamburg,
c. 1685): [Violin MET DP163305](https://commons.wikimedia.org/wiki/File:Violin_MET_DP163305.jpg),
released into the public domain (CC0) by the Metropolitan Museum of Art.
Download it before you start. Any instrument photo on a plain background will
do. A front view of a violin is handy as a tracing reference too.

Along the way you'll use:

- **Clouds**, **Gaussian Blur**, **Texture**, **Desaturate**, **Brightness/Contrast** and **Add Noise**
- the **Pen** tool, **Path to Selection**, **Select → Shrink** and **Selection → Path**
- the **Shape** tool in Pixels and Path output, and the **Pencil** with [[Shift]]-click lines
- **Define Pattern** and **Fill with Pattern**
- live text with a recoloured line, **Rotate 90° CCW**, and text bound to a path
- **Add Mask**, the **Reference** drawer, copy and paste, **Flip Horizontal** and **Merge Down**
- layer effects copied from one layer to others, group adjustments, and a grid-snapped group move

The palette:

- Prussian blue `#082247` → `#0E3A6E` → `#1F5A9C`
- Line cyan `#8FD3FF`, note blue `#CFE6FF`
- Chalk `#EEF6FF`
- Redline `#E8392B`

The drawing is laid out like a real plan, at **1.88 px per millimetre**. The
centre line of the violin runs down x `460` and the top of its body sits at
y `836`. Keep the **Info** panel open: it shows the pointer's position in
document pixels, which is how the positions below are given. Name each
layer as you go, as in the screenshots: later steps refer to them by name.

> **Tip:** Shortcuts are written for a Mac. On Windows or Linux use [[Ctrl]] wherever it says [[Cmd]].

## Lay down the cyanotype blue

![A 1200 by 1600 document filled with Prussian blue, lighter in the middle and darker toward the edges](01-cyanotype-wash.webp)

1. Choose **File → New**, set **Width** `1200` and **Height** `1600`, and click **Create**.
2. Click **Background**, set the foreground colour to `#0E3A6E` and choose **Edit → Fill**.
3. Click **Layer 1** and rename it `Cyanotype Wash` (double-click the name).
4. Pick the **Gradient** tool, set **Type** to **Radial** and click **Advanced…**. Make three stops: `#1F5A9C` at the left, `#0E3A6E` just past the middle and `#082247` at the right. Click **Done**.
5. Drag from a little above the centre of the page out past the bottom-right corner. The sheet now glows faintly in the middle, the way a print fades toward its edges.

## Age the paper

![The blue sheet with soft, blotchy light and dark patches and a fine paper grain](02-paper-texture.webp)

Real cyanotypes are never flat. The blue pools unevenly and the paper has a tooth.

1. Add a layer called `Paper Mottle`. Run **Filter → Clouds…** with **Scale** `4`, then **Filter → Gaussian Blur…** with **Radius** `24` to soften the blotches.
2. Open the layer's effects drawer, set the blend mode to **Overlay**, and set the layer's opacity to `16 %`.
3. Add a layer called `Paper Tooth`. Set the foreground to mid grey `#808080` and choose **Edit → Fill**.
4. Run **Filter → Texture…**. Choose **Rough**, set **Amount** `30`, **Size** `2` and **Detail** `70`, and click **Apply**.
5. Set its blend mode to **Soft Light** and its opacity to `45 %`. Mid grey disappears in Soft Light, so only the grain is left.

## Start the drafting grid

![Four thin cyan vertical lines near the left edge of the blue sheet](03-grid-doubled.webp)

You need about 30 vertical and 40 horizontal grid lines. Drawing each one is
slow, so draw one and keep doubling it.

1. Add a layer called `Grid Fine`. Pick the **Pencil**, set **Size** to `1` and the colour to `#8FD3FF`.
2. Click at the top of the page at x `40`, hold [[Shift]] and click at the bottom. That's one straight line.
3. Press [[V]]. Click **Duplicate Layer**, nudge the copy 40 px right ([[Shift]]+[[→]] four times moves it 40 px), and press [[Cmd+E]] to **Merge Down**. Now you have two lines.
4. Duplicate again and nudge 80 px, then merge. Four lines.

For the bigger jumps coming up, hold [[Shift]]+[[→]] (or [[↓]]) and watch the
**Info** panel rather than counting presses.

## Finish the grid

![The whole sheet covered by a fine cyan grid every 40 px and a stronger grid every 200 px](03-drafting-grid.webp)

1. Keep doubling: duplicate, nudge 160 px, merge; then 320 px, then 640 px. The lines now run right across the page.
2. Add a layer called `Grid Rows` and do the same with one horizontal line at y `40`, doubling down by 40, 80, 160, 320, 640 and 1280 px. Press [[Cmd+E]] to merge the rows into `Grid Fine`, then set its opacity to `22 %`.
3. Add `Grid Major`. With the Pencil at size `2` in cyan `#8FD3FF`, draw a vertical line at x `200` and double it by 200, 400 and 800 px. Do the same for rows on a layer called `Grid Major Rows`, starting at y `200`, then press [[Cmd+E]] to merge it into `Grid Major` and set the opacity to `30 %`.

## Drop guides and set the masthead

![Guides on the margins, the violin's centre line and the right-hand column, and a huge white stencil VIOLIN CRAFT across the top](04-masthead.webp)

1. Click the top ruler at x `60`, `460`, `730` and `1140` to drop vertical guides: the left margin, the violin's centre line, the start of the right-hand column and the right margin. Click the left ruler at y `60` and `1540`.
2. Turn off **View → Snap to Guides**. You'll draw circles near the margin later, and snapping would pull their edges onto the guide and squash them into ovals.
3. Pick the **Text** tool. Choose **Big Shoulders Stencil**, weight **ExtraBold**, size `230`, align **Center**, colour `#EEF6FF`. Click at the top centre of the page, type `VIOLIN CRAFT` and press [[Tab]] to commit.
4. Press [[V]] and nudge the text with the arrow keys until it's centred and its cap tops sit on the 60 px guide.

## Add the strap line

![The masthead with a faint cyan glow, two thin white rules under it and a mono strap line between them](05-masthead-kicker.webp)

1. Open the masthead's effects drawer and turn on **Outer Glow**: colour `#8FD3FF`, **Size** `8`, **Opacity** `30`. It's just enough bleed to look printed.
2. Add a layer called `Masthead Rules`. With the Pencil at size `2` in chalk, [[Shift]]-click two rules from the left margin to the right: one about 20 px under the masthead and one 44 px below that.
3. Click a raster layer first (so the next text settings don't change the masthead), then make two lines of text in **Share Tech Mono**, size `22`, colour `#8FD3FF`: `THE LUTHIER'S QUARTERLY` aligned left on the left margin, and `Nº 47 · WINTER 2026 · $14.95` aligned right on the right margin. Centre both between the rules.
4. In the **Text** panel, set **Letter spacing** to `4` on both.

> **Tip:** With the Text tool active, changing the font or size restyles the selected text layer. Always click a non-text layer before you set up a new piece of type.

## Open a reference

![The Reference drawer floating beside the canvas, showing a photo of a violin's carved pegbox and fingerboard](06-reference-drawer.webp)

Click **Reference** in the panel toolbar on the right and drop in a violin
photo. The drawer floats beside the canvas and doesn't become part of the
document, so you can keep glancing at the real instrument while you draw.
You'll close it once the pegs are drawn.

## Pen the right half of the body

![The Pen tool's blue path running from the top of the body down the right side, round the bottom and to the left lower bout, with handles showing](06-pen-half.webp)

Add a layer called `Body Outline`. Pick the **Pen** tool, set **Stroke** to
`4` and the colour to chalk. Clicking places a sharp anchor. Dragging places
a smooth one, and the direction you drag is the direction the line leaves in.

Work clockwise from the top of the body:

1. At the top (x `460`, y `836`), drag to the right.
2. At the widest point of the upper bout (x `618`, y `971`), drag straight down.
3. Just above the upper corner (x `605`, y `1063`), drag a short way down.
4. **Click** the corner tip (x `614`, y `1088`). A plain click keeps it pointed.
5. At the waist of the C-bout (x `567`, y `1178`), drag straight down.
6. **Click** the lower corner tip (x `637`, y `1261`).
7. Just below it (x `629`, y `1285`), drag a little down and out.
8. At the widest point of the lower bout (x `656`, y `1366`), drag straight down.
9. At the bottom (x `460`, y `1505`), drag to the left.

## Close the outline and stroke it

![The finished violin body outline in white, with pointed corners and round bouts](06-body-stroked.webp)

1. Come back up the left side with the same anchors mirrored, dragging up instead of down: lower bout, below the lower corner, **click** the corner tip, the waist, **click** the upper corner tip, above it, the upper bout.
2. Click the first anchor to close the path.
3. Press [[Enter]]. The Pen strokes the path onto the layer in the foreground colour, 4 px wide.

The violin's corners are what make it a violin rather than a guitar, so take
your time with them. If an anchor is off, [[Cmd+Z]] steps back through the
path one edit at a time.

## Inset the purfling

![A double white line running just inside the body outline, following it into the corners](07-purfling.webp)

Purfling is the inlaid strip just inside a violin's edge. Instead of drawing
it again, make it from the outline.

1. Add a layer called `Purfling`.
2. Open the **Paths** panel, click `Path 1` and click **Path to Selection**. Marching ants trace the body.
3. Choose **Select → Shrink…** with `9` px. Then choose **Select → Selection → Path**: the shrunken selection becomes a new path. Pick the Pen, set **Stroke** to `2`, and with that new path selected press [[Enter]] to stroke it.
4. Shrink by another `5` px, turn it into a path and stroke it again. That's the double line.

## Draw the arching contours

![Four thin cyan contour lines nested inside the purfling, like a topographic map of the violin's top](07-arching-contours.webp)

Violin plans show the arching of the top as contour lines, like a map.

1. Add a layer called `Arching Contours`. Set the Pen **Stroke** to `1` and the colour to cyan.
2. With the selection still active, shrink it by `20` px, choose **Select → Selection → Path** and press [[Enter]].
3. Repeat three more times, so you have four rings, each 20 px inside the last.
4. Press [[Cmd+D]] and set the layer's opacity to `60 %`.

## Draw the right f-hole

![One S-shaped f-hole with round eyes at each end, a thicker middle and a nick across it](08-fhole-right.webp)

1. Add a layer called `f-hole Right`. Set the Pen **Stroke** to `6`.
2. Drag a smooth anchor at the upper eye (x `501`, y `1197`) slightly down and left. Drag the middle anchor (x `528`, y `1263`) down and to the right. Drag the lower eye (x `554`, y `1329`) down. Press [[Enter]]. You get a gentle S.
3. Fill the eyes: an **Elliptical Marquee** circle about 18 px across on the upper end and 22 px across on the lower one, filled with **Edit → Fill**.
4. Pick the Pencil at size `8` and [[Shift]]-click a few points along the middle third of the S. This thickens the stem the way a real f-hole widens in the middle.
5. Set the size to `3` and draw a short horizontal nick straight across the middle of the stem. The bridge will stand on this line.

## Mirror it to the left

![Both f-holes in place, mirror images of each other either side of the centre line](08-fholes.webp)

1. Click **Duplicate Layer** and rename the copy `f-hole Left`.
2. Choose **Image → Flip Horizontal**. The copy mirrors in place.
3. Press [[V]] and drag it across the centre line, then nudge it with the arrow keys. Use the Info panel: the right f-hole's upper eye is at x `501`, so the left one's should be at x `419`, and both lower eyes sit on y `1329`.

## Add the fingerboard and tailpiece

![A long dark fingerboard running from the neck onto the body, and a dark tapered tailpiece near the bottom, both outlined in white](09-tailpiece.webp)

Both are closed Pen shapes, filled and then outlined.

1. Add a layer called `Fingerboard`. The board is 46 px wide at the nut (y `592`) and widens to 78 px where it ends over the body (y `1099`), with a rounded tip. With the Pen, click the two nut corners (x `437` and `483`), click the right end corner (x `499`), drag a smooth anchor to the left at the middle of the tip (x `460`, y `1110`), click the left end corner (x `421`), and click the first anchor to close it.
2. In the Paths panel, click **Path to Selection**, set the colour to `#082247` and choose **Edit → Fill**. Press [[Cmd+D]].
3. Set the colour to chalk and the Pen **Stroke** to `3`, then press [[Enter]] to outline it.
4. Add a layer called `Tailpiece` and make it the same way: click the top corners at x `422` and `498` on y `1381`, click the right bottom corner at x `483`, y `1483`, drag a smooth anchor at x `460`, y `1496` to the left for the rounded end, click the left bottom corner at x `437`, y `1483`, and close it. Fill it with `#082247` and outline it in chalk at `3` px.

## Stand up the bridge

![A thin dark rounded rectangle across the body at the f-hole nicks: the bridge, seen edge-on](09-bridge.webp)

1. Add a layer called `Bridge` and pick the **Shape** tool. Set **Shape** to **Rectangle**, **Fill** to `#082247`, **Stroke** to chalk, **Width** `2` and **Corner Radius** `4`.
2. Shapes grow out from where you press. So press in the middle of the bridge, on the centre line level with the f-hole nicks, and drag out to about 40 px right and 8 px down.

## Build the pegbox and scroll

![The pegbox drawn above the fingerboard with a dark cavity inside, and the scroll at the top as three stacked ovals](10-scroll.webp)

1. Add a layer called `Pegbox`. Pen a closed shape from the nut (x `437` to `483`, y `592`) up to a slightly narrower top at y `462`. Fill it with `#0E3A6E` and outline it at `3` px.
2. Inside it, pen a narrow slot for the cavity, fill it with the darker `#082247` and outline it at `2` px.
3. Add a layer called `Scroll`. Pick the Shape tool, set **Shape** to **Ellipse**, leave **Fill** at `#082247` and **Stroke** at chalk, and set **Width** to `3`. From the centre of the scroll (x `460`, y `428`), drag out about 28 px across and 38 px down. Seen from the front, a scroll is tall and narrow.
4. Set **Width** to `2` and draw two smaller ovals inside it, nudged slightly upward: the turns of the spiral and the eye.

## Add the pegs

![Four pegs, two on each side, each with a shaft through the pegbox, a collar and a dark oval thumb piece](10-pegs.webp)

Add a layer called `Pegs`. Pegs alternate sides, two on each.

1. With the Pencil at size `4` in chalk, [[Shift]]-click each shaft right through the pegbox, poking out a few pixels on the far side. Left pegs go at y `560` and `496`, right pegs at y `535` and `473`.
2. Add a short vertical collar line where each shaft meets its thumb piece.
3. With the Shape tool (same settings: fill `#082247`, chalk stroke, **Width** `2`), draw an oval thumb piece on the end of each shaft, about 38 × 28 px, from its centre.

Close the Reference drawer now.

## String it

![Four white strings running from the pegbox over the fingerboard and bridge to the tailpiece, plus the saddle and end button](11-end-button.webp)

1. Add a layer called `Strings`. With the Pencil at size `2` in chalk, draw each string as one [[Shift]]-click line in four clicks: from its peg, to the nut, to the top of the bridge, to the tailpiece. The strings fan out from about 10 px apart at the nut to about 21 px apart at the bridge.
2. At size `3`, draw the saddle across the bottom of the body. Then draw a tiny circle with the Shape tool for the end button.

## Make a chain centre line from a pattern

![A thin long-dash, short-dash cyan centre line running the whole length of the violin](11-centre-line.webp)

Draftsmen mark centre lines with a "chain" of long dashes and dots. Lopsy
doesn't have dashed strokes, but a pattern does the job.

1. Add a layer called `Centre Line`. In the top-left corner, fill a cyan rectangle 3 px wide and 18 px tall, and a 3 × 3 px square 5 px below it.
2. Drag a **Rectangular Marquee** 3 px wide and 31 px tall from the very top-left corner, so it includes the gap under the dot. Choose **Edit → Define Pattern**, then press [[Delete]] to clear the tile.
3. Drag a 3 px wide marquee straight down the centre line, from above the scroll to just below the body.
4. Choose **Edit → Fill with Pattern…**, pick your tile and click **Apply**. Press [[Cmd+D]] and set the layer's opacity to `80 %`.

## Place the photo

![The carved violin head photo shrunk to half size in the top-left corner of the cover, its bounding box and handles showing](12-photo-scaled.webp)

1. Drag the Tielke photo from your folder onto the canvas. It arrives as a new layer, fitted to the page, with transform handles. Rename it `Tielke Head`.
2. Hold [[Cmd]] and drag the bottom-right handle up and in until the photo is half its size.
3. Drag it to the right so its centre is at about x `940` and the carved head sits just above y `548`, where the callout circle will be centred. It's fine for it to run off the right edge. Press [[Enter]] to commit.

## Print it as a cyanotype

![The photo turned blue and white over the blue sheet: highlights pale, shadows taking on the Prussian blue](13-screen.webp)

1. Choose **Filter → Desaturate**.
2. Run **Filter → Brightness/Contrast…** with **Brightness** `-22` and **Contrast** `55`. This darkens the grey backdrop and gives the carving some snap.
3. Run **Filter → Add Noise…** with **Amount** `6` for a little print grain.
4. Set the layer's blend mode to **Screen**. The dark parts fall back into the blue sheet and the highlights print pale, which is exactly how a cyanotype works.

## Mask it into a circle

![The cyanotype photo clipped to a neat circle in the upper right of the cover](13-detail-masked.webp)

1. Pick the **Elliptical Marquee**. Hold [[Cmd]] and drag a circle 376 px across, from x `752`, y `360` to x `1128`, y `736`. Its centre lands on x `940`, y `548`.
2. Click **Add Mask** in the Layers panel. The mask copies the selection, so everything outside the circle disappears.
3. Press [[Cmd+D]]. Then click the layer's own thumbnail (not the mask) to leave mask edit mode.

## Ring it and call it out

![A white ring and a thin cyan ring around the photo, and a small lettered bubble A beside the scroll with leader lines to the scroll and to the ring](14-bubble-leader.webp)

1. Add a layer called `Detail Ring`. With the Shape tool set to **Ellipse**, click the **Fill** swatch and choose **Remove fill**. Set the stroke to chalk and **Width** to `4`, then drag from the photo's centre out to its edge.
2. Set the stroke to cyan, **Width** `1`, and draw a second ring 8 px larger, from the same centre.
3. Set the fill to `#082247`, stroke chalk, width `2`, and draw a small circle about 38 px across just above and right of the scroll: the detail bubble.
4. With the Pencil at size `2`, draw one leader from the bubble to the outer ring and a short one from the bubble to the scroll.
5. Type `A` in **Share Tech Mono**, size `24`, chalk, and centre it in the bubble.

## Caption the detail

![The caption DETAIL A · THE CARVED HEAD in small mono capitals and a credit in italic serif under the photo, both flush left with the right-hand column](14-detail-caption.webp)

Under the circle, flush left on the column guide at x `730`:

1. `DETAIL A · THE CARVED HEAD` in **Share Tech Mono**, size `19`, chalk, with **Letter spacing** `2`.
2. About 40 px below it, `after Joachim Tielke, Hamburg, c. 1685` in **Instrument Serif**, **Italic**, size `24`, colour `#CFE6FF`.

Name the layers `Detail Caption` and `Detail Credit`. Keep the credit close to the caption, so it reads as belonging to the photo and
not to the cover line below.

## Write the lead cover line

![THE CREMONA METHOD in big condensed capitals with an italic two-line standfirst beneath it, in the right-hand column](15-cover-line-1.webp)

1. Click a raster layer. Then make `THE CREMONA` / `METHOD` (press [[Enter]] between them) in **Big Shoulders**, **ExtraBold**, size `78`, chalk, flush left at x `730`. Set **Line height** to `0.95` and **Letter spacing** to `1` in the Text panel.
2. Below it, `Graduating a spruce top` / `to 2.8 mm, step by step` in Instrument Serif Italic, size `29`, colour `#CFE6FF`, **Line height** `1.1`.

## Rule it off and add the second line

![Two cyan rules across the column, with VARNISH, DECODED and its italic standfirst between them](15-cover-lines.webp)

1. Add a layer called `Column Rules`. With the Pencil at size `2` in cyan, [[Shift]]-click a rule across the column under the standfirst.
2. Press [[Cmd+A]], [[Cmd+C]] and [[Cmd+V]] to paste a copy. Press [[V]] and nudge it 120 px down. Press [[Cmd+D]], then [[Cmd+E]] to merge it back.
3. Between the rules, set `VARNISH, DECODED` in Big Shoulders ExtraBold, size `44`, chalk, and `Ground, colour and the 1720 recipe` in Instrument Serif Italic, size `27`, colour `#CFE6FF`.

## Add the red tag

![A solid red bar under the second rule with FULL-SIZE PLAN INSIDE being nudged into place, the text's transform handles showing](16-plan-tag.webp)

1. Add a layer called `Plan Tag`. Draw a rectangular marquee from the column guide to x `1070`, from y `1240` to `1284`, just under the second rule. Fill it with `#E8392B`.
2. Type `FULL-SIZE PLAN INSIDE` in Share Tech Mono, size `20`, chalk, align **Center**, with **Letter spacing** `3`. Nudge it until the space at both ends of the bar is the same and it sits in the middle vertically.

## Rule up the title block

![A white-outlined box at the bottom right divided into a full-width top row and two rows of two cells](16-title-block-grid.webp)

Every engineering drawing has a title block in the corner.

1. Add a layer called `Title Block`. Pick the Shape tool, **Rectangle**, no fill, chalk stroke at **Width** `2` and **Corner Radius** `0`. Press at the centre of the block (x `935`, y `1423`) and drag to the bottom-right corner at the guides, so it runs from x `730` to `1140` and from y `1306` to `1540`.
2. With the Pencil at size `1`, [[Shift]]-click two rows across it at y `1384` and `1462`, and a divider from the first row line down to the bottom at x `960`.

## Fill in the first cell

![The word TITLE selected in the title block's top cell while editing, ready to be recoloured, with VIOLIN, AFTER J. TIELKE 1685 underneath](16-label-selected.webp)

Each cell has a small label over its value. Type both lines in one text layer
and recolour the label.

1. Click the `Title Block` layer, pick the Text tool, **Share Tech Mono**, size `18`, chalk, align **Left**, **Letter spacing** `3`.
2. Click in the top cell, about 13 px in from the left edge. Type `TITLE`, press [[Enter]], and type `VIOLIN, AFTER J. TIELKE 1685`.
3. Press [[↑]] to go back up to the label line, then [[Home]], then [[Shift+End]]. That selects just `TITLE`.
4. Set the colour to cyan `#8FD3FF` in the Color panel, press [[→]] and [[Tab]] to commit. In the Text panel, set **Line height** to `1.45`.

## Fill in the rest of the block

![The finished title block with cyan labels SCALE, DWG Nº, TONEWOOD and SHEET over white values, each set flush left in its cell](16-title-block.webp)

Repeat for the other four cells, clicking the `Title Block` layer before each one:
`SCALE` / `1 : 2`, `DWG Nº` / `VC-047`, `TONEWOOD` / `SPRUCE / MAPLE` and
`SHEET` / `1 OF 1`. Leave about the same space above the label as below the
value in every cell.

## Draw the dimension lines

![Dimension lines for the body length on the right and the lower bout width underneath, with extension lines and solid white arrowheads](18-arrowheads.webp)

1. Add a layer called `Dimensions`. With the Pencil at size `2` in chalk, draw extension lines out to the right from the top and bottom of the body, then the body-length dimension line between them at x `690`.
2. For the lower bout, draw extension lines down from the two widest points, starting a few pixels below the outline, then the dimension line between them at y `1556`.
3. Make each arrowhead with the **Lasso**: draw a small, narrow triangle at the end of the line and choose **Edit → Fill**.
4. Where each number will go, drag a marquee across the line and press [[Delete]] to break it.

## Letter the dimensions

![The figure 356 turned on its side in the gap of the vertical dimension line, and 208 in the gap of the horizontal one](18-dimensions.webp)

1. Click `Dimensions`, then type `356` in **Share Tech Mono**, size `22`, chalk, align **Center**.
2. Press [[V]] and click **Rotate 90° CCW** in the options bar. The text turns on its side and stays editable.
3. Nudge it into the gap in the vertical line.
4. Type `208` the same way, without rotating it, and nudge it into the gap in the horizontal line.

## Write the draftsman's notes

![Handwritten notes on the left about the pegs, the top, the f-holes and the purfling, each with a thin leader line ending in a dot on the drawing](19-notes-leaders.webp)

1. Click `Dimensions` and set a figure label on the left margin, just under the strap line: `FIG. 1 — FRONT ELEVATION` in **Share Tech Mono**, size `18`, chalk, **Letter spacing** `2`.
2. Click `Dimensions` again before each note, and write four two-line notes down the left margin in **Architects Daughter**, size `23`, colour `#CFE6FF`, **Line height** `1.25`, **Letter spacing** `2`. The notes are listed below.
3. Add a layer called `Leaders`. With the Pencil at size `1` in cyan, draw a line from just past the end of each note's first line to the part it describes. Put a small filled dot on each target (an elliptical marquee about 8 px across, filled).
4. Give the first note a **Stroke** effect, `2` px in `#082247`, so it stands out on the mottled paper. Click **Copy effects** in the drawer, then select each of the other notes and click **Paste effects**.

The four notes:

- `pegs: ebony,` / `reamed to a 1:30 taper` beside the pegs
- `top: spruce, graduated` / `2.8 mm → 2.5 mm` above the upper bout
- `f-hole: 72 mm,` / `eyes 9 & 11 mm` beside the C-bout
- `purfling:` / `three strips` beside the lower corner

## Draw the stamp rings and their path

![Two concentric red rings on the upper right edge of the photo circle, with the blue outline of a circular path between them](20-stamp-rings-path.webp)

1. Click `Detail Credit` and add a layer called `Stamp Rings`. With the Shape tool, no fill, stroke `#E8392B` at **Width** `4`, drag a circle out 74 px from x `1058`, y `404`, so it overlaps the photo's ring.
2. Set **Width** `1` and draw an inner ring 53 px out from the same centre.
3. Set **Output** to **Path** and draw one more circle, 57 px out. Nothing is painted. It's added to the Paths panel for the lettering to follow. Set **Output** back to **Pixels**.

## Run the lettering round the ring

![SPECIAL PLANS ISSUE • CREMONA METHOD • in small red capitals following the circle between the two rings](20-text-on-path.webp)

1. Click an empty part of the canvas with the Text tool, away from other text. Type `SPECIAL PLANS ISSUE • CREMONA METHOD • ` in Share Tech Mono, size `15`, red, with **Letter spacing** `1`, and press [[Tab]].
2. In the options bar, set **Path** to the circle you just drew. The letters jump onto the ring, sitting between the two red lines.
3. Click **Rasterize Layer** in the Layers panel. Text on a path can't be rotated along with other layers, and you're about to rotate the whole stamp.
4. Click `Stamp Rings` and type `APPROVED` in Big Shoulders ExtraBold, size `20`, red, centred in the middle of the stamp. Name the lettering layer `Stamp Ring Text`.

## Group and tilt the stamp

![The stamp grouped and being rotated with the Move tool's rotation handle, its transform box tilted about 14 degrees](20-stamp-rotating.webp)

1. Click `Stamp Rings`, then [[Cmd]]-click the ring lettering and `APPROVED`. Press [[Cmd+G]] and name the group `Stamp`.
2. Press [[V]]. Drag the rotation handle outside the top-right corner of the box anticlockwise by about 14°, and press [[Enter]]. `APPROVED` stays live text, just rotated.

## Ink the drawing

![The violin linework with a fine cyan bleed around every outlined part](21-glow-pasted.webp)

A contact print bleeds very slightly. Give the linework a hint of that.

1. Click `Body Outline` and turn on **Outer Glow**: cyan, **Size** `3`, **Opacity** `35`. Keep it small, or the lines look like neon tubes.
2. Click **Copy effects**. Then select `Purfling`, both f-holes, `Fingerboard`, `Tailpiece`, `Pegbox`, `Scroll` and `Pegs` in turn, and click **Paste effects** on each.

## Group the drawing and test a move

![The whole violin drawing shifted right as one group on the visible grid, its transform box around it](21-group-moved.webp)

1. Click `Body Outline`, [[Shift]]-click `Centre Line` to select every violin layer, press [[Cmd+G]] and name the group `Violin Drawing`.
2. Turn on **View → Show Grid** and make sure **Snap to Grid** is ticked. Press [[V]] and drag the group a little to the right. It moves as one piece and jumps in whole grid cells.
3. Press [[Cmd+Z]] to put it back. [[Cmd+Shift+Z]] would move it again, and Lopsy restores the pixels exactly either way. Turn the grid off.

## Vignette the sheet

![The Sheet group's adjustments drawer with Vignette and Contrast nodes, and the cover's edges slightly darker](22-sheet-adjustments.webp)

1. Click `Cyanotype Wash`, [[Shift]]-click `Grid Major`, press [[Cmd+G]] and name the group `Sheet`.
2. Open the group's drawer (the same button that opens a layer's effects). Click **Add Adjustment → Vignette** and set it to `55`. Add **Contrast** at `12`.

Because the adjustments sit on the `Sheet` group, only the paper and grid are
darkened at the edges. The drawing and type stay crisp.

## Save and export

![The finished Violin Craft cover in Lopsy with guides hidden and the Layers panel on the right](99-final-editor.webp)

1. Turn off **View → Show Guides**.
2. Choose **File → Save Project** to keep every path, mask, group adjustment and live text layer.
3. Choose **File → Quick Export PNG** for the cover.

The same sheet works for any instrument or object with a strong silhouette: a
cello, a guitar, a bicycle or a chair. Draw the outline once with the Pen and
let **Shrink** and **Selection → Path** give you the purfling and contours for
free.
