---
title: Design a Blueprint Restaurant Menu for an Italian Ice Cart
description: Draw a blueprint-style Italian ice menu in Lopsy, with an exploded cup drawing, a coloured-pencil cutaway, a parts-list price table and a rubber stamp.
published: 2026-12-03 18:30
updated: 2026-12-03
level: Advanced
duration: 180
tags: restaurant menu, blueprint, technical drawing, drafting, typography, text on a path, pattern fill, magic wand, quick mask, layer masks, layer effects, groups, transforms, spray
related: blueprint-waterwheel-invitation, chrome-yakitori-bar-restaurant-menu, blueprint-xebec-birthday-card
cover: cover.jpg
coverAlt: Lopsy at fit-to-screen zoom showing the finished Italian Ice blueprint menu. A white stencil title sits over a gridded blue sheet. Below it are an exploded line drawing of a cup of Italian ice and a colourful cutaway of a layered rainbow ice. Under those is a price table with colour swatches and a title block. The Layers panel on the right shows the layers organised into groups.
finished: finished-italian-ice-menu.webp
finishedAlt: The finished portrait menu on mottled Prussian-blue blueprint paper with a fine white grid and a ruled border marked with zone numbers 1 to 6 and letters A to F. At the top, a small line reads ISOLA BROS. ITALIAN ICE WORKS · ASSEMBLY DRAWING Nº II-07. Under it is ITALIAN ICE in large white stencil capitals with a navy offset shadow, then SHAVED TO ORDER · HAND-CRANKED · SINCE 1946 between two short rules. On the left, FIG. 1 EXPLODED ASSEMBLY shows a tilted wooden taster spoon, a speckled dome of shaved ice and a pleated paper cup, stacked on a dotted centre line, with numbered balloons 1 to 3, an A–A cutting-plane line and dimensions of Ø 212 and 210. On the right, FIG. 2 CUTAWAY AT A–A · ITEM 06 shows the same cup cut open, filled with bands of pistachio green, lemon yellow, mango orange and watermelon pink separated by thin custard layers, topped with a red cherry dome and a spoon, all with diagonal white hatching. A red rubber stamp reading APPROVED, with ISOLA BROS ★ ITALIAN ICE ★ EST. 1946 around the ring, sits between the two figures. Red pencil writing says new! try the rainbow, with an arrow pointing at the cutaway. The lower half is a parts-list table with ITEM, FLAVOUR, PICCOLO and GRANDE columns listing LIMONE, CILIEGIA, MANGO, PISTACCHIO, ANGURIA and ARCOBALENO with colour swatches, short descriptions and prices. ARCOBALENO is circled in red pencil. At the bottom are a NOTES box and a title block reading ISOLA BROS. ITALIAN ICE WORKS, CART Nº 2 · BOARDWALK AT 9TH ST · OPEN 11–10 DAILY, with DRAWN N.R., SCALE NTS, SHEET 1/1 and DWG II-07 cells.
project: tutorials/blueprint-italian-ice-restaurant-menu/dc7fbe1384a4/blueprint-italian-ice-restaurant-menu.lopsy
---

This tutorial designs the menu board for an imaginary boardwalk Italian ice cart, **Isola Bros. Italian Ice Works**, and presents it as an engineering blueprint. The menu becomes a "parts list", the house special gets a cutaway drawing, and the whole sheet is checked off with a rubber stamp and some red pencil. The canvas is 1200 × 1800 px, a 2:3 portrait. Double every number if you want to print it large.

A blueprint has a small vocabulary, and the design only works if you use it properly:

- **white line on Prussian blue**, slightly blotchy, with a fine grid showing through
- an **exploded view**: the parts of an object pulled apart along a dotted centre line, each one tagged with a numbered **balloon**
- **dimensions** with arrowheads, extension lines and the number set in the gap
- a **section** or **cutaway**: the object sliced open, with the cut surface hatched in diagonal lines
- a ruled border with **zone markers**, a **title block** in the corner, and notes added later in red pencil

The twist is colour. Everything on the sheet is white line except the ice itself, which is drawn in soft coloured-pencil fills. The flavours in the cutaway use the same colours as the swatches in the price table, so the drawing doubles as the menu's legend.

Everything is drawn in Lopsy from selections, brushes and type. No photos are needed.

Along the way you'll use:

- ruler **guides**, **Snap to Guides** (and when to switch it off)
- the **Gradient Editor**, **Clouds**, **Add Noise**, **Define Pattern** and **Fill with Pattern**
- a **layer mask** made from a selection, **Select → Shrink** and the [[Delete]] key on a selection
- the **Lasso**, **Elliptical Marquee**, **Magic Wand** and [[Cmd]]-clicking a layer thumbnail to load its pixels as a selection
- the **Brush** (including a dotted brush made with **Spacing**), the **Pencil**, the **Spray**, the **Eraser** and **Quick Mask**
- the **Shape** tool for outlined circles and for drawing a circular **path**
- **Copy**, **Paste**, **Image → Flip Horizontal**, and the Move tool's rotate handle on pixels and on live text
- **Text** in Big Shoulders Stencil, Big Shoulders, Martian Mono and Reenie Beanie, with line height, paragraph spacing, letter spacing and **text on a path** from the **Text** panel
- **Drop Shadow**, **Outer Glow** and **Stroke**, **groups**, **Duplicate Layer**, and **Vignette** and **Saturation & Vibrance** adjustments

The palette:

- Blueprint `#2467B4` → `#17498F` → `#0B2B5E`
- White ink `#EEF4FF`, soft line `#A9CBF2`, glow `#9CC8FF`
- Pistachio `#A3CF7A`, lemon `#F7D046`, mango `#F59E3A`, watermelon `#F48AA0`, cherry `#E5484D`
- Custard `#FFF1C9`
- Red pencil and stamp `#FF5A4E`

> **Tip:** Positions are given as `x, y` in document pixels. The status bar at the bottom left shows where your cursor is. Mac key names are used; on Windows and Linux use Ctrl for Cmd.

> **Tip:** Most of the line work is done with the **Brush** at **Size** 2–3, **Hardness** 100 and **Opacity** 100, by dragging from one point to the next. For a perfectly straight line, drag slowly and steadily, or click the start and [[Shift]]-click the end.

> **Tip:** A new layer appears just above the active one. Each step says which row to click first. **Select a raster layer before you add text**: if a text layer is active, changing the font or size in the options bar restyles that layer instead of the next one.

## Set up the canvas and guides

![A blank 1200 by 1800 canvas in Lopsy with blue guides at x 60, 600 and 1140 and at y 60, 400, 1110, 1590 and 1740](01-canvas-and-guides.webp)

Create a new document `1200` × `1800` px with a white background. If the rulers aren't showing, turn on **View → Show Rulers**. Click the top ruler at x `60`, `600` and `1140`, and the left ruler at y `60`, `400`, `1110`, `1590` and `1740`.

The outer guides are the inside of the border. The centre guide splits the sheet. The horizontal guides mark the end of the masthead, the top of the price table, the title block and the bottom of the sheet.

## Paint the blueprint ground

![The Gradient Editor open over the canvas with three stops: bright blueprint blue on the left, a mid blue at 55% and a deep navy on the right](02-radial-gradient-editor.webp)

Double-click `Layer 1` and rename it `Blueprint`. Pick the **Gradient** tool, set **Type** to **Radial**, and click **Advanced…**. Give it three stops: `#2467B4` at the left end, `#17498F` at about 55%, and `#0B2B5E` at the right end. Click **Done**.

Drag from a point a little above the centre of the canvas (about `600, 760`) out past the bottom-right corner. The middle of the sheet is now lighter and the edges fall off into navy, like paper that caught more light in the middle of the print frame.

## Mottle the paper with Clouds

![The Clouds filter dialog with Scale set to 3, previewing soft black and white cloud shapes over the whole canvas](03-clouds-mottle.webp)

Real blueprint coating goes on unevenly. Click **Add Layer** and rename the new layer `Mottle`. Press [[D]] to reset the colours to black and white, then choose **Filter → Clouds…**. Set **Scale** to `3` and click **Apply**. The pattern is random, so yours will look different.

Open the layer's effects drawer (the sparkle button on its row), set **Blend** to **Overlay**, and close the drawer. Then click the `100%` on the row and drag the opacity down to `28%`. The clouds now just lighten and darken the blue.

## Add paper grain

![The canvas showing mottled blueprint blue with soft lighter and darker patches and a very fine grain](04-paper-grain.webp)

Click the `Blueprint` row. Choose **Filter → Add Noise…**, click **Mono** and **Gaussian**, set **Amount** to `7`, and click **Apply**. The fine grain stops the large flat areas from looking digital.

## Draw one square of graph paper

![A 120 pixel square marquee around a small white grid tile: a thick line along the top and left edges and four thinner lines in each direction](05-grid-tile.webp)

The drafting grid is a pattern, so you only draw one tile. Click **Add Layer** and rename it `Grid Tile`. Pick the **Pencil**, set the foreground to `#EEF4FF` in the **Color** panel's hex field, and set **Size** to `4`.

Somewhere in an empty area (around `240, 240` is fine), draw one vertical and one horizontal line that cross at a corner. These will become the heavy major lines. Set **Size** to `2` and draw four more lines in each direction, 24 px apart, so you end up with a 5 × 5 grid of cells. Let every line run a little past the tile.

Pick the **Rectangular Marquee** and drag a square exactly 120 × 120 px whose top-left corner sits on the thick lines. Choose **Edit → Define Pattern**, then delete the `Grid Tile` layer with the trash button.

## Fill the sheet with the grid

![The Pattern Fill dialog with the new grid tile selected and Scale set to 50%, previewing a fine white grid over the whole blueprint](06-pattern-fill.webp)

Click the `Mottle` row, click **Add Layer**, and rename the new layer `Grid`. Choose **Edit → Fill with Pattern…**, pick your tile, set **Scale** to `50%` (one major square every 60 px, with minor lines every 12 px), and click **Apply**. Set the layer's opacity to `30%`.

The grid should stop at the border. Drag a marquee from the top-left guide intersection (`60, 60`) to the bottom-right one (`1140, 1740`) and click **Add Mask** at the bottom of the Layers panel. With a selection active, the mask reveals only the selection. Press [[Cmd+D]] to deselect.

## Rule the sheet frame

![A rectangular marquee shrunk 5 pixels inside a white filled border, ready for the Delete key to leave a thin white frame](07-sheet-frame.webp)

Click **Add Layer** and rename it `Frame`. Keep the foreground at `#EEF4FF`.

1. Drag a marquee from `36, 36` to `1164, 1764`, a little outside the guides, and choose **Edit → Fill**.
2. Choose **Select → Shrink…**, enter `5`, and click **Apply**. Press [[Delete]]. You're left with a 5 px outer rule.
3. Drag a second marquee from `58, 58` to `1142, 1742`, fill it, shrink it by `2`, and press [[Delete]] again for a hairline inner rule.

With the **Pencil** at **Size** `2`, draw short ticks across the gap between the two rules, every 180 px along the top and bottom and every 300 px down the sides: at x `240`, `420`, `600`, `780` and `960` on the top and bottom edges, and at y `360`, `660`, `960`, `1260` and `1560` on the sides. These split the border into zones, which you'll letter at the end.

## Set the stencil title

![The words ITALIAN ICE in huge white stencil capitals across the top of the blueprint, with the Text options bar showing Big Shoulders Stencil, ExtraBold, size 230 and center alignment](08-stencil-title.webp)

Click the `Frame` row. Pick the **Text** tool. In the options bar, choose **Big Shoulders Stencil**, **ExtraBold**, **Size** `230` and **Align** **Center**, and keep the foreground `#EEF4FF`. Click on the centre guide near the top and type `ITALIAN ICE`. Press [[Tab]] to commit. Rename the layer `Title`.

Switch to the **Move** tool ([[V]]) and nudge the title with the arrow keys until it sits centred in the space above the y `400` guide, leaving room for a line of small type above and below it. Hold [[Shift]] to nudge 10 px at a time. Stencil letters are what you'd find sprayed on a crate of machine parts, and the gaps in the letters echo the cuts in the drawing further down.

## Add the tagline and subtitle

![The masthead: a small monospaced tagline above ITALIAN ICE, and SHAVED TO ORDER · HAND-CRANKED · SINCE 1946 below it between two short white rules](09-tagline-and-subtitle.webp)

Click the `Frame` row again so the next text gets a fresh layer.

- **Tagline:** **Martian Mono** **Light**, **Size** `16`, centred. Type `ISOLA BROS. ITALIAN ICE WORKS  ·  ASSEMBLY DRAWING Nº II-07` (two spaces either side of the dot). Open the **Text** panel from the right-hand toolbar and set **Letter spacing** to `1`. Centre it about 50 px above the title.
- **Subtitle:** **Martian Mono** **Medium**, **Size** `18`, **Letter spacing** `2`. Type `SHAVED TO ORDER  ·  HAND-CRANKED  ·  SINCE 1946` and centre it about 20 px below the title.

Add a layer called `Rules`. With the **Brush** at **Size** `2`, draw a short line on each side of the subtitle at the same height, from the margin to about 30 px short of the text. They balance the masthead like the rules on an engineering sheet.

## Draw the spoon

![A flat wooden taster spoon drawn in white outline with a faint white tint, lying horizontally below the masthead](10-spoon-outline.webp)

Now for **Fig. 1**, the exploded view. Each part gets its own layer, with a faint white tint plus a crisp outline.

Click `Frame`, add a layer, and rename it `Spoon`. In the **Color** panel set the foreground to white (`#FFFFFF`) and drag the **A** (alpha) slider down to `14`.

Pick the **Lasso** and draw the spoon. Make a flat oval paddle about 84 × 60 px on the right, and run a straight handle about 170 px long and 18 px wide off to the left, ending in a rounded tip. Choose **Edit → Fill**, then press [[Cmd+D]].

Set the alpha back to `100` and the colour to `#EEF4FF`. Pick the **Brush** (**Size** `3`, **Hardness** `100`) and trace slowly around the edge of the tint.

## Tilt the spoon

![The spoon tilted gently downward towards the right, handle end at the upper left](11-tilted-spoon.webp)

[[Cmd]]-click the `Spoon` thumbnail in the Layers panel to select its pixels, then press [[V]]. Handles appear around the spoon. Drag the round handle just outside the top-right corner a little clockwise, about 11°, so the paddle dips towards the right. Press [[Enter]] to apply and [[Cmd+D]] to deselect.

The handle end should end up near `265, 460`, with the paddle above where the ice dome will go.

## Draw the dome of shaved ice

![A half-dome of ice outlined in white, filled with a faint tint and scattered white speckles, with two curved contour lines across it, sitting under the tilted spoon](12-ice-dome.webp)

Add a layer called `Ice Dome` above `Spoon`.

1. With the **Lasso**, draw a half-dome centred on x `340`. Its flat base is a shallow ellipse 300 px wide and about 52 px deep at y `650`, and the top rises about 108 px above that. Fill it with the 14% white tint as before.
2. Keep the selection. Pick the **Spray** tool and set **Size** `70`, **Density** `12`, **Opacity** `70` and **Softness** `20`. With full-strength `#EEF4FF`, sweep a few strokes across the dome. The selection stops the speckles at the edge, and they read as shaved ice crystals. Deselect.
3. Outline the dome with the **Brush** at **Size** `3`.
4. Set the brush to **Size** `2` and the colour to `#A9CBF2`, then draw two curved contour lines across the front of the dome, each one a narrower copy of the base curve. They give the dome its roundness.

## Draw the pleated paper cup

![A tapered pleated paper cup in white outline below the dome, with a rolled rim and eleven thin pleat lines](13-pleated-cup.webp)

Add a layer called `Cup`. Lasso a tapered cup: a rim ellipse about 304 × 54 px centred at `340, 800`, sides that narrow to a base ellipse about 212 × 38 px at y `1010`. Tint it, then outline it at **Size** `3`.

Inside the outline, draw the front edge of the rim again and a second curve just below it for the rolled lip. Draw a slightly smaller curve across the back to show the opening. Then switch to `#A9CBF2` at **Size** `2` and draw eleven pleats. Each one runs straight from the lip down to the base, spaced so they bunch up towards the sides, as pleats do on a round cup.

## Add the centre line and the cutting plane

![A dotted pale blue centre line running down through the spoon, dome and cup, and a white dashed cutting-plane line across the cup with upward arrows and the letter A at each end](14-center-line-and-cutting-plane.webp)

**Centre line:** Add a layer called `Center Line`. Pick the **Brush** at **Size** `4`, click the brush tip in the options bar to open **Brushes**, and on the **Shape** tab set **Spacing** to `300`. The dabs now separate into dots. Close the dialog, set the colour to `#A9CBF2`, and drag straight down at x `340` from just under the masthead to below the cup. Open **Brushes** again and set **Spacing** back to `10`.

**Cutting plane:** Add a layer called `Cutting Plane`. With `#EEF4FF` at **Size** `4`, draw a row of 26 px dashes with 14 px gaps across the cup at y `905`, running about 40 px past each side. At each end, draw a short upright line and add a small filled triangle on top for the arrowhead: lasso the triangle and **Edit → Fill**. Finally, add a capital `A` above each arrow in **Big Shoulders** **Bold**, size `34`. This is where the cutaway in Fig. 2 is taken.

## Tag the parts with balloons

![Three white outlined circles numbered 1, 2 and 3 down the left margin, each with a thin leader line ending in a dot on the spoon, dome and cup](15-balloons-and-leaders.webp)

Add a layer called `Balloons`. Pick the **Shape** tool. Set **Shape** to **Ellipse** and **Output** to **Pixels**. Click the **Fill** swatch and choose **Remove fill**. Click the **Stroke** dash, type `EEF4FF` in the hex field, and set **Width** to `3`.

The Shape tool draws from the centre. Drag from `110, 470` about 22 px down and to the right, while holding [[Cmd]] to keep it a circle. Repeat at `110, 600` and `110, 960`.

With the **Brush** at **Size** `2`, draw a leader line from each balloon to its part, and finish each one with a small filled dot on the part. Put a number in each balloon in **Martian Mono** **SemiBold** `22`, and use the arrow keys to centre each digit in its circle.

## Dimension the cup

![The cup with a Ø 212 dimension under its base and a 210 height dimension to its right, the 210 turned to read upward](16-dimensions.webp)

Add a layer called `Dimensions`. With the **Brush** at **Size** `2`:

- **Base diameter:** Draw short extension lines down from each end of the base, then a dimension line between them about 50 px below the cup. Leave a gap in the middle for the number, and fill a small triangle at each end for the arrowheads.
- **Height:** Draw extension lines out to the right from the rim and from the base, then a vertical dimension line between them at about x `570`, also with a gap and two arrowheads.

Type `Ø 212` (on a Mac, [[Option+O]] types Ø) and `210` in **Martian Mono** **Medium** `17`, and centre each one in its gap. To turn the `210` upright, select its layer, press [[V]], drag its rotation handle counter-clockwise, and hold [[Shift]] near the end so it snaps to exactly −90°. Press [[Enter]]. The text stays editable. Where the dotted centre line runs through the `Ø 212`, click the `Center Line` row, pick the **Eraser**, and wipe that short piece away.

## Lay the flavour bands for the cutaway

![A trapezoid cup shape filled from the bottom with bands of pistachio green, lemon, mango and watermelon pink separated by thin cream custard stripes, topped with a red dome, all with fine pencil grain](17-section-bands.webp)

**Fig. 2** shows item 06, the *Arcobaleno*, cut open along A–A. It's a gelati: water ice layered with custard. Add a layer called `Section Ice`, and place the cup on the right half of the sheet, centred on x `900`. Its inside is about 264 px wide at the top (y `720`) and 184 px at the bottom (y `972`).

Working up from the bottom, lasso each band across the full inner width, following the slant of the walls, and fill it:

1. pistachio `#A3CF7A`, about 52 px tall
2. custard `#FFF1C9`, 14 px
3. lemon `#F7D046`, 48 px
4. custard, 14 px
5. mango `#F59E3A`, 48 px
6. custard, 14 px
7. watermelon `#F48AA0`, up to the rim

Lasso a half-ellipse dome on top, 92 px tall, and fill it with cherry `#E5484D`. Press [[Cmd+D]] so the next filter covers the whole layer, then choose **Filter → Add Noise…**, click **Mono**, set **Amount** to `14`, and apply. The grain makes the flat colours read as coloured pencil.

## Hatch the cut surface

![Fine white diagonal hatch lines over every flavour band and the cherry dome](18-section-hatching.webp)

In drafting, anything the cutting plane slices through is hatched. Add a layer called `Section Hatch`, then [[Cmd]]-click the `Section Ice` thumbnail so the hatching can only land on the ice.

With the **Brush** at **Size** `2` in `#EEF4FF`, draw parallel diagonal strokes across the whole cutaway, every 16 px or so, running from the top left down to the bottom right. Deselect and set the layer's opacity to `55%`.

## Add the cup wall and a spoon

![The cutaway cup with thick white walls, small round beads at the rim, a spoon handle sticking out of the cherry dome, and a navy offset shadow to the lower right](19-section-cup-and-spoon.webp)

**Wall:** Add a layer called `Section Cup`. Lasso the outer trapezoid of the cup, 280 px across the top and 200 px across the bottom, and fill it with `#EEF4FF`. Then lasso the inner trapezoid 8 px inside it and press [[Delete]]. You're left with a solid white wall, which is how a cut wall is shown. Use the **Elliptical Marquee** to add a 16 px filled bead at each corner of the rim for the rolled lip.

**Spoon:** Click the `Spoon` row, [[Cmd]]-click its thumbnail, and press [[Cmd+C]] then [[Cmd+V]]. Rename the pasted layer `Section Spoon` and choose **Image → Flip Horizontal**, so the handle now points up and to the right. Drag it over with the **Move** tool so the paddle disappears into the cherry dome and the handle sticks out at the top right. Tilt it about 14° counter-clockwise with the rotation handle. The pasted layer lands among the Fig. 1 layers; drag its row by the grip to just below `Section Ice`, so the ice hides the paddle.

**Lift it off the page:** Open the effects drawer for `Section Ice` and turn on **Drop Shadow** with **Offset X** and **Offset Y** `7`, **Blur** `0`, **Opacity** `45` and the colour `#0b2b5e`. Do the same for `Section Cup`. A hard offset shadow sets the cutaway apart from the white line work.

## Label the figures

![The middle band of the sheet with FIG. 1 EXPLODED ASSEMBLY over the left drawing and FIG. 2 CUTAWAY AT A–A · ITEM 06 over the right one, each with an underline](20-figure-labels.webp)

Click the `Rules` row. In **Big Shoulders** **Bold** `28`, add `FIG. 1  EXPLODED ASSEMBLY` left-aligned on the margin just below the masthead. Add `FIG. 2  CUTAWAY AT A–A  ·  ITEM 06` right-aligned against the right margin at the same height. On the `Rules` layer, draw a 2 px underline under each, as wide as its label.

If the dotted centre line pokes up through the label, erase its top end on the `Center Line` layer.

## Rule the parts list and fill the swatches

![A white header band across the price table, rows ruled every 65 pixels, and small colour swatches in yellow, red, orange, green, pink and a rainbow stripe down the second column](21-table-grid-and-swatches.webp)

The menu itself is laid out as a **parts list**. Add a layer called `Table`.

1. Drag a marquee from the left margin plus 30 px (`90`) to `1110`, between y `1130` and `1180`, and fill it with `#EEF4FF` for the header band.
2. With the **Brush** at **Size** `2`, draw the two outer sides down to y `1570`, seven row lines, 65 px apart, from y `1180` down to `1570`, and column lines at x `190`, `250`, `820` and `965`.

The swatches go in the narrow second column. Add a layer called `Swatches`, then click back on `Table`. Pick the **Magic Wand**, set **Tolerance** to `10`, and click inside the first swatch cell. The wand selects exactly the space between the rules. Choose **Select → Shrink…** by `9`, click the `Swatches` row, set the foreground to lemon, and **Edit → Fill**. Repeat down the column for cherry, mango, pistachio and watermelon. For row 06, use the wand and **Shrink** the same way, then drag five thin marquees about 9 px tall inside that cell and fill them top to bottom with watermelon, mango, lemon, pistachio and cherry. Press [[Cmd+D]], then finish with **Add Noise**, **Mono** `14` on the `Swatches` layer, so they match the pencil grain in the cutaway.

## Set the table type

![The finished table: navy header labels ITEM, FLAVOUR, PICCOLO and GRANDE on the white band, then six rows with item numbers, flavour names in condensed capitals, pale blue descriptions and right-aligned prices](22-table-text.webp)

The trick here is to set each column as **one** text layer and let the line spacing do the rows.

- **Headers:** Martian Mono **Bold** `18` in `#0B2B5E`. Add `ITEM`, `FLAVOUR`, `PICCOLO` and `GRANDE`, each as its own small layer. Right-align the two price headers against the right side of their columns.
- **Item numbers:** switch the colour back to `#EEF4FF`. Martian Mono **Medium** `20`, left edge at x `112`. Type `01` to `06`, pressing [[Enter]] after each. In the **Text** panel, set **Line height** to `3.25` (65 px ÷ 20 px).
- **Flavours:** Big Shoulders **ExtraBold** `34`, left edge at x `270`, **Line height** `1.91`: `LIMONE`, `CILIEGIA`, `MANGO`, `PISTACCHIO`, `ANGURIA`, `ARCOBALENO`.
- **Descriptions:** Martian Mono **Regular** `16` in `#A9CBF2`, **Letter spacing** `1`, left edge at about x `470` (no rule marks it). Type `AMALFI LEMON & ZEST`, `BLACK CHERRY · PITS OUT`, `ALPHONSO MANGO PUREE`, `SICILIAN PISTACHIO`, `WATERMELON & MINT` and `ALL FIVE + VANILLA CUSTARD`, one per line. Line height tops out at 4×, which isn't enough for a 65 px row at this size, so set **Line height** to `1` and **Paragraph spacing** to `49` instead. Each line is its own paragraph, and 16 + 49 = 65.
- **Prices:** switch back to `#EEF4FF`. Martian Mono **Medium** `22`, right-aligned, **Line height** `2.95`, one layer per column with its right edge 20 px inside the column. Piccolo: `3.50`, `3.50`, `3.75`, `4.25`, `3.75`, `4.75`. Grande: `5.00`, `5.00`, `5.25`, `5.75`, `5.25`, `6.50`. Set **Paragraph spacing** back to `0`: the Text panel remembers your last value.

Nudge each column with the arrow keys until its first and last lines sit in the middle of their rows. Because the spacing is exact, every row in between lines up too. Leave at least 15 px between the text and each rule.

## Fill in the title block

![The bottom of the sheet with a NOTES box on the left and a title block on the right reading ISOLA BROS. ITALIAN ICE WORKS, an address line, and four small cells for DRAWN, SCALE, SHEET and DWG](23-title-block.webp)

Add a layer called `Title Block` and draw two boxes with the **Brush** at **Size** `2`, both between y `1592` and `1722`: **Notes** from x `90` to `590`, and the **title block** from `610` to `1110`. Split the title block with horizontal lines at y `1640` and `1680`, and split the bottom strip into four cells at x `735`, `860` and `985`.

- `NOTES` in Martian Mono **Bold** `14`, with three notes under it in Regular `12`, `#A9CBF2`, **Line height** `1.9`: `1. SHAVED TO ORDER.`, `2. FIG. 2 CUT AWAY AT A–A.`, `3. CUPS ONLY · NO CONES.`
- `ISOLA BROS. ITALIAN ICE WORKS` in Big Shoulders **ExtraBold** `30`, centred in the top cell.
- `CART Nº 2 · BOARDWALK AT 9TH ST · OPEN 11–10 DAILY` in Martian Mono `11`. Set **Letter spacing** to `0` so it fits the cell with margin to spare.
- `DRAWN  N.R.`, `SCALE  NTS`, `SHEET  1/1` and `DWG II-07` in Martian Mono **Medium** `12`, one centred in each cell. *NTS* means "not to scale", which is honest for a menu.

## Stamp it APPROVED

![A distressed red rubber stamp in the space between the two figures, with a double ring, ISOLA BROS ★ ITALIAN ICE ★ EST. 1946 running around it, and APPROVED in stencil capitals in the middle](24-approved-stamp.webp)

The stamp sits in the open space between the two figures, centred at about `665, 700`. First turn off **View → Snap to Guides**: near a guide, marquee edges snap to it and a circle comes out lopsided.

1. Add a layer called `Stamp` and set the foreground to `#FF5A4E`. With the **Elliptical Marquee**, hold [[Cmd]] and drag a 144 px circle, fill it, **Shrink** by `5`, and press [[Delete]]. Draw a second circle 102 px across at the same centre, fill it, shrink it by `3`, and delete again. That gives a double ring.
2. Pick the **Shape** tool and set **Output** to **Path**. Drag from the stamp's centre out about 57 px, holding [[Cmd]]. This makes a circular path halfway between the rings.
3. Click the `Stamp` row and add text in Martian Mono **Bold** `11`: `ISOLA BROS ★ ITALIAN ICE ★ EST. 1946 ★ `. In the options bar, set **Path** to the new path, and the text wraps around the ring. Adjust **Letter spacing** until the end of the text meets the start.
4. Add `APPROVED` in Big Shoulders Stencil **ExtraBold** `20` and centre it.
5. **Distress it:** Click the `Stamp` row and press [[Q]] for **Quick Mask**. With the **Spray** (**Size** `60`, **Density** `10`, **Opacity** `100`) in white, spray around the ring. Press [[Q]] again to turn the spray into a selection, then press [[Delete]]. Gaps open in the ring like a stamp that didn't quite meet the paper. Only the ring breaks up; the lettering stays crisp, which is how a well-inked stamp looks.

Select the three stamp layers by [[Cmd]]-clicking their rows, click **Group Layers**, name the group `Stamp Group`, and set its opacity to `88%`.

## Mark it up in red pencil

![Red pencil markings: a loose loop around ARCOBALENO in the table, and the handwritten note new! try the rainbow with a curved arrow pointing up at the rainbow cutaway](25-red-pencil-notes.webp)

Every real blueprint has someone's red pencil on it. Click the `Title` row and add a layer called `Red Pencil`. Pick the **Brush** with **Size** `4`, **Hardness** `45`, **Opacity** `90` and `#FF5A4E`.

- Draw a quick loop around `ARCOBALENO`. Overshoot the start a little, as a real hand does, and keep it clear of the swatch and the row lines.
- Draw a curved arrow that starts below the cutaway's lower-right corner and sweeps up to point at the rainbow layers, and add two short strokes for the arrowhead.

Add the note `new! try the rainbow` in **Reenie Beanie** at size `58`, and set its right end just before the start of the arrow. Reenie Beanie is very thin, so open its effects and turn on **Stroke** with **Width** `1` in the same red to thicken it. Then tilt the note about 6° counter-clockwise with the Move tool's rotation handle.

## Letter the zones

![The top-left corner of the sheet with zone numbers 1, 2 and 3 between the ticks in the border and the letter A on the left edge](26-zone-markers.webp)

Click the `Frame` row. In Martian Mono **Medium** `11`, add the numbers `1` to `6`, one centred between each pair of ticks along the top border (x `150`, `330`, `510`, `690`, `870` and `1050`). Add the letters `A` to `F` down the left border (y `210`, `510`, `810`, `1110`, `1410` and `1650`).

[[Cmd]]-click the six number rows and click **Group Layers**. Name the group `Zones Top`, then click **Duplicate Layer**. Rename the copy `Zones Bottom` and move it straight down 1702 px to the bottom border: with the **Move** tool, drag it down while watching the status bar so the x position doesn't drift, then fine-tune with the arrow keys. Do the same with the letters, dragging the copy across to the right border.

## Give the line work a little glow

![The Title layer's effects drawer open on Drop Shadow, with Offset X and Y 5, Blur 0, Opacity 55 and a navy colour, while the Layers panel shows the drawing organised into collapsed groups](27-title-drop-shadow.webp)

White lines on a blueprint bleed slightly into the blue. Open the effects for `Spoon`, `Ice Dome` and `Cup` in turn and turn on **Outer Glow** with **Size** `10`, **Spread** `0`, **Opacity** `45` and the colour `#9cc8ff`.

For the title, turn on **Drop Shadow** with **Offset X** and **Offset Y** `5`, **Blur** `0`, **Opacity** `55` and `#0b2b5e`, plus a wide, faint **Outer Glow** (**Size** `18`, **Opacity** `22`).

Now tidy the Layers panel. [[Cmd]]-click the rows for each block and click **Group Layers**:

- `Fig 1 Exploded`: the spoon, dome and cup, plus their lines, balloons, dimensions and labels
- `Fig 2 Section`: the four cutaway layers
- `Parts List`: the table and its text
- `Title Block Group`: the boxes and their text

Leave `Rules`, the figure labels, the masthead type and the red pencil outside the groups, at the top of the stack. If a new group lands in the wrong place in the stack, drag its row by the grip. To shift a whole figure, select its group and drag it with the **Move** tool. Everything inside moves together.

## Finish with a vignette

![The root Project group's Adjustments drawer listing Levels, Curves, Exposure, Hue / Saturation, Color Grading, Vignette and Saturation & Vibrance, over the finished menu](28-vignette-adjustment.webp)

Click the effects button on the top `Project` row. Its drawer holds the document's adjustments. Click **Add Adjustment → Vignette** and set it to `35`, to darken the corners as a sun-printed sheet would. Then add **Saturation & Vibrance** with **Vibrance** `12` to bring up the pencil colours without pushing the blue.

Choose **File → Quick Export PNG** to export the menu, and **File → Save Project** to keep a `.lopsy` you can reopen and edit.
