---
title: Design an Engraved Tulip Magazine Cover
description: Make an engraved magazine cover in Lopsy: turn a 17th-century tulip watercolour into line engraving, with a guilloché rosette and a Bodoni masthead.
published: 2026-12-09 17:00
updated: 2026-12-09
level: Advanced
duration: 150
tags: magazine cover, editorial, engraving, line engraving, threshold, pattern fill, kaleidoscope, lens distortion, magic wand, photo, layer masks, groups, typography, transforms
related: engraved-ship-in-ice-book-cover, baroque-still-life-magazine-cover, engraving-mountain-heights-data-visualization
cover: cover.jpg
coverAlt: Lopsy at fit-to-screen zoom with the finished BOURSE magazine cover on the canvas. An engraved red-and-white striped tulip rises in front of a pale green guilloché rosette under a black Bodoni masthead, with The Tulip Auction in red italic on the left, a red 10,000 guilders seal, a small price chart and a deck paragraph on the right. The Layers panel lists Print Grain, the chart layers and the Price Seal group.
finished: finished-tulip-auction.webp
finishedAlt: The finished BOURSE cover on cream paper. Across the top, a small-caps tagline and issue line, then BOURSE in a huge black Bodoni, a thick-and-thin rule and the red kicker Special Report: Euphoria, Priced. A Semper Augustus tulip, its petals white with crimson flames, is drawn in fine angled engraving lines with crossed hatching in the shadows. Its bloom overlaps the bottom of the masthead and sits in front of a pale banknote-green rosette of wavy concentric rings. A red seal on the right reads One Bulb, 10,000, Guilders, tilted slightly. On the left, The Tulip Auction is stacked in large red italic, clear of the engraved stem. On the right is a small hatched line chart of bulb prices peaking on Feb. 3 and collapsing, an Also line, and a deck reading In February 1637 one striped bulb was worth a canal house in Amsterdam. A week later, nobody would bid at all. A barcode sits bottom left, and the paper has a faint print grain.
project: tutorials/engraved-tulip-auction-magazine-cover/77b60820bf84/engraved-tulip-auction-magazine-cover.lopsy
---

This tutorial makes the front cover of an imaginary financial weekly, **BOURSE**. The cover story is the 1637 Dutch tulip auction, the first famous speculative bubble. The cover is 1500 × 1950 px, close to a US magazine trim. It's printed like an old banknote: black line engraving on cream paper, one crimson hand-tint, and a pale green guilloché rosette.

The flower is the **Semper Augustus**, the most expensive tulip of the mania. It's traced from an anonymous 17th-century watercolour,
[Semper Augustus Tulip 17th century.jpg](https://commons.wikimedia.org/wiki/File:Semper_Augustus_Tulip_17th_century.jpg),
which is on Wikimedia Commons and in the **public domain**. Download the original file (1182 × 1829). The flower sits on plain paper, so it's easy to cut out.

The engraving isn't drawn by hand. You make a soft grey copy of the flower and lay evenly spaced, blurred black lines over it in **Multiply**. Then you run **Threshold**. Where the grey is dark, the lines come out thick. Where it's light, they thin to hairlines. A second pass at another angle adds crossed hatching in the shadows only. The rosette behind the flower uses the same rules, folded into rings by the **Kaleidoscope** filter.

Along the way you'll use:

- ruler **guides**, the exact-corners marquee dialog and **Select → Grow / Shrink / Feather / Inverse**
- the **Magic Wand**, the **Lasso** and [[Cmd]]-clicking layer thumbnails
- the **Pencil** with [[Shift]]-click straight lines
- **Define Pattern** and **Fill with Pattern**
- **Desaturate**, **Brightness/Contrast**, **Gaussian Blur**, **Lens Distortion**, **Threshold**, **Surface Blur**, **Hue/Saturation**, **Kaleidoscope** and **Texture**
- the **Move** tool's scale and rotate handles on a layer, on a whole canvas of rules, and on a group
- **Layer masks**, the **Multiply** and **Overlay** blend modes, **Color Overlay**, and layer opacity
- **Merge Down**, **Group Layers** and dragging a layer row to reorder it
- **Text** in Bodoni Moda, Playfair Display, Spectral SC, Spectral and Libre Caslon Text, with letter spacing and line height

The palette:

- Paper `#F2EBDC`
- Ink `#1B1A17`
- Crimson `#A8231C`
- Banknote green `#3F6B57` (at 40%)
- Grain grey `#808080` (Overlay at 35%)

> **Tip:** Positions are written as `x, y` in document pixels. The status bar at the bottom left shows the cursor's position, and the **Info** panel shows the active layer's position. Mac key names are used; on Windows and Linux use Ctrl for Cmd. A few pixels either way won't show unless a step says so.

> **Tip:** "Fill with a colour" means type the colour into the hex field of the Color panel, then choose **Edit → Fill**. "Select **From** … **To** …" means the exact-corners dialog: pick the Rectangular or Elliptical Marquee, press [[Cmd+D]] so nothing is selected, and click once on the canvas without dragging.

> **Tip:** **Add Layer** (+), **Add Mask** and **Delete Layer** (bin) are the buttons along the bottom of the Layers panel. A new layer appears just above the active one, and inside a group if a group row is active. Each step says which row to click first.

> **Tip:** Text works the same way. Before you start a new text, click a layer that **isn't** text, at the place in the stack where the text should go. If a text layer is active, the Text tool's options restyle that layer instead of starting a new one. A committed text layer is named after its text; each step says what to rename it to, because later steps refer to those names. To place text exactly, switch to the **Move** tool ([[V]]) and nudge it with the arrow keys ([[Shift]] moves 10 px), then press [[T]] to go back to the Text tool.

## Set up the paper and guides

![A 1500 by 1950 cream canvas with blue guides at x 70 and 1430 and at y 70, 420 and 1880](01-paper-and-guides.webp)

Open [Lopsy](/). In the **New Document** dialog, set **Width** to `1500` and **Height** to `1950` and click **Create**. You get a white `Background` and an empty `Layer 1`.

1. Click the `Background` row and fill it with `#F2EBDC`.
2. Choose **Filter → Texture…**, click **Rough**, and set **Amount** `8`, **Size** `2` and **Detail** `60`. Click **Apply**. It gives the paper a faint tooth.
3. Click the top ruler at **70** and **1430** for the side margins. Click the left ruler at **70**, **420** and **1880**. The guide at 420 marks the bottom of the masthead area.

## Drop in the watercolour

![The tulip watercolour dropped onto the canvas at full size in the top-left corner, with transform handles around it](02-photo-dropped.webp)

Click `Layer 1`, then drag the downloaded watercolour from your file browser onto the canvas. It lands at full size in the top-left corner, on a new layer, with its pixels selected and the Move tool's handles around it. Double-click the new layer's name and rename it `Tulip Photo`. Press [[Cmd+D]] to drop that selection, because the Magic Wand in the next step should start from nothing.

## Select the paper with the Magic Wand

![Marching ants around the paper of the watercolour, closely hugging the tulip's petals, stem and leaves, and running around the page's stained edge](03-wand-paper-selection.webp)

1. Pick the **Magic Wand** ([[W]]). Set **Tolerance** to `28` and leave **Contiguous** on.
2. Click the plain paper to the left of the stem.
3. The paper has stains and specks that the wand skips. Choose **Select → Grow…** with `10` px, then **Select → Shrink…** with `10` px. Growing and shrinking by the same amount fills those little holes but leaves the flower's outline where it was.
4. Choose **Select → Feather…** with `1` px to soften the cut edge.
5. Press [[Delete]], then [[Cmd+D]].

The stained border at the page edges is still there. You'll trim it after placing the flower.

## Scale the flower up and place it

![The tulip layer being scaled by its bottom-right corner handle, with the marching ants of its outline stretched past the bottom of the canvas](04-photo-scale.webp)

1. [[Cmd]]-click the `Tulip Photo` thumbnail to select its pixels, and pick the **Move** tool ([[V]]). The selection puts the transform handles around the layer.
2. Hold [[Cmd]] and drag the bottom-right corner handle down and to the right until the layer is 120% of its size: about 1418 px wide. [[Cmd]] keeps the proportions. Press **Enter**, then [[Cmd+D]].
3. Press [[Shift+Down]] 14 times to move the layer 140 px down. Its top-left corner is now at 0, 140.

The bloom now overlaps the bottom of the masthead area. That's on purpose. Magazines often let the cover subject sit in front of the title.

## Trim the stained page edges

![A lasso outline drawn loosely around the bloom, stem and leaves, inverted so the page border outside it is selected](05-trim-selection.webp)

1. Pick the **Lasso** ([[L]]) and draw a loose loop around the flower with a little margin: around the bloom, in along the stem, and around both leaves down to the bottom of the canvas.
2. Choose **Select → Inverse** and press [[Delete]]. The stained border and the folio number go. Press [[Cmd+D]].
3. Click the empty `Layer 1` and click **Delete Layer** at the bottom of the Layers panel.

## Make a grey tone copy

![The tulip in shades of grey on the cream paper, slightly brightened and softened](06-grey-tone.webp)

This grey copy decides how thick the engraved lines will be.

1. Click `Tulip Photo` and choose **Layer → Duplicate Layer**. Rename the copy `Engraving`.
2. Choose **Filter → Desaturate**.
3. Choose **Filter → Brightness/Contrast…** and set **Brightness** to `20`. The dark crimson flames become a mid grey instead of near black, so they'll get thick lines rather than solid ink.
4. Choose **Filter → Gaussian Blur…** with **Radius** `2`. A little blur keeps the lines from breaking up on fine brush marks.
5. Choose **Layer → Duplicate Layer** again and rename this copy `Shadow Hatch`. You'll use it for the crossed hatching later.

## Make a rule cell

![A white layer with a short black horizontal pencil line near the top and a tiny marquee around part of it](07-rule-cell.webp)

The engraving lines start as a pattern: a 3 px black rule in an 8 px cell.

1. Click `Engraving`, click **Add Layer**, and rename the new layer `Line Screen`. Fill it with white (`#FFFFFF`).
2. Pick the **Pencil** ([[N]]), set **Size** to `3` and the foreground to black. Click at 100, 30, then hold [[Shift]] and click at 400, 30 for a straight line.
3. Select **From** `200`, `26` **To** `208`, `34`. That's an 8 × 8 box with the line through its middle.
4. Choose **Edit → Define Pattern**, then [[Cmd+D]].
5. Choose **Edit → Fill with Pattern…**. The rule cell you just defined is the only swatch and is already selected. Click **Apply**. The whole layer fills with rules 8 px apart.
6. Choose **Filter → Gaussian Blur…** with **Radius** `4`.

The blur is what makes the trick work. A blurred rule is darkest in the middle and fades out. Over a darker grey, more of that fade drops below the threshold, so the line comes out thicker.

## Tilt the rules

![The rule layer being rotated with the Move tool, its transform box turned about 22 degrees anticlockwise with the corners sticking out past the canvas](08-rules-tilted.webp)

Perfectly horizontal lines read as scanlines on a screen. Tilting them makes them cut across the petals the way an engraver's burin would.

1. Press [[Cmd+A]] and pick the **Move** tool.
2. Hover just outside the top-right corner handle until the cursor becomes a crosshair, and drag anticlockwise until the box has turned about 22°.
3. Press **Enter**, then [[Cmd+D]].

The corners of the canvas end up without rules. They're outside the flower, so it doesn't matter.

## Bend the rules

![The tilted rules after Lens Distortion with a negative strength, bowing gently around the middle of the canvas](09-pincushion.webp)

Choose **Filter → Lens Distortion…**, set **Strength** to `-45` and leave **Zoom** at `100`. Click **Apply**. A negative strength is a pincushion: the rules curve slightly, as if they wrapped around a rounded form.

## Multiply and threshold

![The engraving after Threshold: crisp black lines that thicken in the crimson flames and thin to hairlines in the white petals, with plain rules filling the rest of the canvas](10-threshold.webp)

1. With `Line Screen` active, open the layer's drawer (the ✦ button on its row) and set **Blend** to **Multiply**. Close the drawer.
2. Choose **Layer → Merge Down**. The rules merge into `Engraving`.
3. Choose **Filter → Threshold…** with **Level** `92`.

Look at the flower: the white petals now have hairlines, the flames have thick lines, and the deepest folds are almost solid. The rest of the canvas is full of plain rules. You'll mask those away in a moment.

## Cross-hatch the shadows

![A second set of lines at a steeper angle, kept only in the darkest parts of the flower after its own Threshold](11-cross-hatch.webp)

Real engravers darken shadows by crossing a second set of lines over the first. Do the same with the `Shadow Hatch` copy:

1. Click `Shadow Hatch`, click **Add Layer**, and rename it `Cross Screen`.
2. Choose **Edit → Fill with Pattern…**, make sure the rule swatch is selected (it's still the only one) and click **Apply**. Run **Gaussian Blur** with **Radius** `4`.
3. Press [[Cmd+A]], pick the **Move** tool, and rotate the box about 40° **clockwise** this time. Press **Enter**, then [[Cmd+D]].
4. Set its blend mode to **Multiply**, choose **Layer → Merge Down**, and run **Threshold** with **Level** `50`.

The low level keeps lines only where the grey was darkest, so the hatching sits in the shadows and leaves the light petals alone.

## Mask the engraving and tint the flower

![The engraved tulip on cream paper, masked to the flower's outline, with a crimson hand-tint showing between the lines and greener leaves](12-masked-and-tinted.webp)

1. [[Cmd]]-click the `Tulip Photo` thumbnail. That loads the flower's outline as a selection.
2. Click the `Engraving` row and click **Add Mask**. The mask keeps the lines inside the flower and hides the rest. Press [[Cmd+D]].
3. Open the `Engraving` drawer and set its **Blend** to **Multiply**, so the white between the lines drops out.
4. Repeat 1–3 for `Shadow Hatch`: [[Cmd]]-click the `Tulip Photo` thumbnail, click `Shadow Hatch`, click **Add Mask**, press [[Cmd+D]], and set it to **Multiply**.

Now the hand-tint:

1. Click `Tulip Photo` and choose **Filter → Surface Blur…** with **Radius** `12` and **Threshold** `40`. It flattens the brushwork into smooth washes but keeps the edges sharp.
2. Choose **Filter → Hue/Saturation…** with **Saturation** `20` and **Lightness** `5`.
3. The leaves are a muddy khaki. With the **Lasso**, draw a loose loop around the stem and both leaves below the bloom, then run **Hue/Saturation** with **Hue** `25` and **Saturation** `-10` to cool them towards green. Press [[Cmd+D]].
4. Set `Tulip Photo` to **Multiply** and rename it `Hand Tint`.

## Fold fine rules into rings

![Concentric rings of fine black lines around the centre of the canvas, made by the Kaleidoscope filter, behind the tinted tulip](13-kaleidoscope-rings.webp)

The rosette is the banknote-style pattern behind the bloom.

1. Click `Background`, click **Add Layer**, and rename it `Guilloche`.
2. With the **Pencil** at **Size** `3`, black, click at 30, 100 and [[Shift]]-click at 30, 400 for a vertical line.
3. Select **From** `25`, `200` **To** `35`, `210` and choose **Edit → Define Pattern**. Then press [[Cmd+A]] and [[Delete]] to clear the line, and [[Cmd+D]]. This cell is transparent apart from the line, so the rosette won't need its white removed later.
4. Choose **Edit → Fill with Pattern…**, click the **new** pattern (the last swatch) and click **Apply**. The layer fills with vertical rules.
5. Run **Filter → Lens Distortion…** with **Strength** `70` and **Zoom** `140`. This time it's a barrel, and it bows the rules.
6. Run **Filter → Kaleidoscope…** with **Segments** `32` and **Rotation** `0`. Vertical rules fold into rings around the centre of the canvas, and the bowing turns into a gentle scallop.

## Cut the rosette into a ring

![An elliptical marquee in the middle of the rings, ready to punch out the centre of the rosette](14-rosette-ring-selection.webp)

1. With the **Elliptical Marquee**, select **From** `280`, `505` **To** `1220`, `1445`. That's a circle 940 px across around the canvas centre.
2. Choose **Select → Inverse** and press [[Delete]] to clear everything outside it.
3. Select **From** `660`, `885` **To** `840`, `1065` and press [[Delete]] to clear the small knot in the middle. Press [[Cmd+D]].

## Colour and place the rosette

![The rosette tinted pale banknote green and moved up so it sits behind the bloom](15-rosette-placed.webp)

1. Open the `Guilloche` drawer, tick **Color Overlay** and set its colour to `#3F6B57`. Close the drawer.
2. Click the opacity readout on the `Guilloche` row and set it to `40%`.
3. Pick the **Move** tool and press [[Shift+Up]] 29 times and [[Shift+Right]] 4 times. That moves the rosette 290 px up and 40 px right, so its centre sits behind the bloom at about 790, 685.

## Set the masthead

![BOURSE in black Bodoni Moda across the top between the side margins, with a small-caps tagline and issue line above it](16-masthead.webp)

Click `Guilloche`, so the new text starts just above it, and pick the **Text** tool ([[T]]).

1. Set **Spectral SC**, **SemiBold**, **Size** `26`, colour `#1B1A17`. Click near the top-left corner and type `The Weekly of Money, Markets & Manias`. Press [[Tab]] to commit.
2. Rename the layer `Tagline`, and in the **Text** panel set **Letter spacing** to `2`.
3. Switch to the **Move** tool and nudge the tagline so its left edge sits on the 70 guide and its top at about y 76.
4. Click `Guilloche` again, press [[T]], and type `No. 49 · December 9, 2026 · €9.50` with the same settings. Rename it `Issue Line`. Nudge it so its right edge sits on the 1430 guide, level with the tagline.
5. Click `Guilloche` again. Set **Bodoni Moda**, **Black**, **Size** `306`, and type `BOURSE`. Rename the layer `BOURSE`.
6. In the **Text** panel set **Letter spacing** to `4`. The word now spans the gap between the side guides almost exactly. Nudge it so it runs from guide to guide, with the tops of the capitals at about y 118.

## Add the rule and the kicker

![The thick-and-thin rule under the masthead and a red small-caps italic kicker below it, with the masthead layers grouped](17-rules-and-kicker.webp)

1. Click `BOURSE`, **Add Layer**, and rename it `Masthead Rules`. With the **Pencil** in ink `#1B1A17`, draw a straight line at **Size** `6` from the left margin to the right margin at y 382. Click one end and [[Shift]]-click the other. Then draw a **Size** `2` line under it at y 394.
2. Keep `Masthead Rules` active and pick the **Text** tool. Set **Spectral SC**, **Bold**, **Italic**, **Size** `28`, colour `#A8231C`, and type `Special Report: Euphoria, Priced`. Rename it `Kicker` and set **Letter spacing** to `3`. Place it on the left margin just under the rules, at about y 408.
3. Click the `Tagline` row, [[Cmd]]-click `Issue Line`, `BOURSE`, `Masthead Rules` and `Kicker`, and choose **Layer → Group Layers**. Name the group `Masthead`.

## Put the flower in front of the type

![The bloom now opaque in front of the masthead letters and the rule, so the BOURSE letters no longer show through the petals](18-paper-knockout.webp)

`Hand Tint` and the engraving layers are in **Multiply**, so the masthead still shows through the petals. A paper-coloured copy of the flower's shape underneath fixes that.

1. Click `Hand Tint`, then [[Cmd]]-click `Engraving` and `Shadow Hatch`, and choose **Layer → Group Layers**. Name the group `Tulip`.
2. Click `Hand Tint` and [[Cmd]]-click its thumbnail to select the flower. Click **Add Layer**, name it `Paper Knockout`, and fill it with `#F2EBDC`. Press [[Cmd+D]].
3. Drag the `Paper Knockout` row by its grip until the line appears under `Hand Tint`, and let go.

Now the bloom covers the bottom of the U and R, but the R keeps its leg and the word still reads as BOURSE.

## Set the headline and the deck

![The Tulip Auction stacked in large red italic on the left, clear of the stem, and a six-line deck flush left in the right column, with the temporary layer still in the Layers panel before grouping](19-headline-and-deck.webp)

The headline goes at the very top of the stack, where there's no plain layer to click. So click the top `Project` row and click **Add Layer** to make a temporary empty layer. Click it before each text in this step, and delete it at the end.

1. Set **Playfair Display**, **Black**, **Italic**, **Size** `180`, colour `#A8231C`. Type `Tulip`, rename the layer `Tulip Word`, and place it on the left margin with its top at about y 1160.
2. Click the temporary layer and type `Auction` with the same settings and rename it `Auction`. Place it on the left margin just under `Tulip`, about 10 px below the tail of the p. At 180 px it ends about 50 px before the stem, so the stem never cuts through a letter.
3. Click the temporary layer. Set **Spectral SC**, **SemiBold**, **Italic**, **Size** `48`, ink, and type `The`. Rename it `The`, set **Letter spacing** to `2` and place it over `Tulip` with a gap of about 26 px, lined up with the left margin.
4. Click the temporary layer. Set **Libre Caslon Text**, **Regular**, **Normal**, **Size** `28`, ink. Type the deck, pressing **Enter** at the end of each line: `In February 1637 one` / `striped bulb was worth` / `a canal house in` / `Amsterdam. A week` / `later, nobody would` / `bid at all.` Rename it `Deck` and set **Line height** to `1.35`. Place it flush left at x 1100, with its last line ending on the 1880 guide.
5. Click the temporary layer and delete it. Click `Tulip Word`, [[Cmd]]-click `Auction`, `The` and `Deck`, and choose **Layer → Group Layers**. Name it `Headline`.

## Make the price seal

![A red disc at the right of the bloom with a thin paper-coloured ring selection inside it](20-seal-ring.webp)

1. Click the top `Project` row, **Add Layer**, and name it `Seal`. Set the foreground to `#A8231C`.
2. With the **Elliptical Marquee**, select **From** `1204`, `594` **To** `1428`, `818` and choose **Edit → Fill**. The seal's right edge lines up with the masthead.
3. Keep the circle selected and choose **Select → Shrink…** with `10`.
4. Click **Add Layer**, name it `Seal Ring`, and fill the shrunken circle with `#F2EBDC`.
5. Choose **Select → Shrink…** with `4` and press [[Delete]]. That leaves a 4 px paper-coloured ring inside the red. Press [[Cmd+D]].
6. Click `Seal` and set it to **Multiply**, so the rosette's lines print faintly through the red.
7. Click `Seal Ring` before each of these three texts, all in paper colour `#F2EBDC`, and rename each one as you go:
   - `One Bulb` in **Spectral SC Bold** `21` with **Letter spacing** `3`, named `Seal Top`
   - `10,000` in **Bodoni Moda ExtraBold** `46`, named `Seal Price`
   - `Guilders` in **Spectral SC Bold** `21` with **Letter spacing** `3`, named `Seal Bottom`
8. With the **Move** tool, nudge `Seal Price` until it sits in the middle of the disc, with equal red on the left and right. Then nudge `Seal Top` and `Seal Bottom` so each is centred over or under the number with about 13 px between them. Check that every line keeps a clear margin inside the ring.

## Tilt the seal as a group

![The Price Seal group's transform box turned about 12 degrees anticlockwise with the Move tool's rotation handle](21-seal-tilt.webp)

1. Click `Seal`, [[Cmd]]-click `Seal Ring`, `Seal Top`, `Seal Price` and `Seal Bottom`, and choose **Layer → Group Layers**. Name it `Price Seal`.
2. Press [[Cmd+D]] so nothing is selected. A group only transforms as a whole when there's no marquee. Pick the **Move** tool.
3. Hover just outside the top-right corner of the box until the cursor becomes a crosshair, then drag anticlockwise about 12°. Press **Enter**. The disc, the ring and all three lines of text turn together.

## Draw the price chart

![A small line chart in the right column: a black axis, a thick red line that climbs to a dot on Feb. 3 and drops sharply, and fine red hatching under the curve](22-price-chart.webp)

The chart sits in the right column between the seal and the deck. It runs from x 1100 to 1390, with its baseline at y 1381.

1. Click the top `Project` row, **Add Layer**, and name it `Chart Hatch`.
2. Make a finer hatch cell: draw a **Size** `2` black vertical pencil line from 30, 100 to 30, 400. Select **From** `27`, `200` **To** `33`, `206`, and choose **Edit → Define Pattern**. Press [[Cmd+A]], [[Delete]] and [[Cmd+D]] to clear the line.
3. With the **Lasso**, draw the area under the price curve. Start on the baseline at x 1110 and rise slowly at first, then more and more steeply up to the peak at 1278, 1224 (Feb. 3). Drop almost straight down to about y 1340, ease off into a flat tail ending at 1382, 1372, and close the loop along the baseline. Choose **Edit → Fill with Pattern…**, click the **last** swatch (the fine cell you just made) and **Apply**. Press [[Cmd+D]].
4. Give `Chart Hatch` a **Color Overlay** of `#A8231C` and set its opacity to `55%`.
5. **Add Layer** `Chart Lines`. With the **Pencil** at **Size** `2` in ink, draw the axis. Click 1100, 1210, [[Shift]]-click 1100, 1381, then [[Shift]]-click 1388, 1381. Add 7 px ticks down from the baseline at x 1110, 1278 and 1382.
6. Switch to `#A8231C` at **Size** `5` and draw the curve along the top edge of the hatching. Click its start at 1110, 1366, then [[Shift]]-click your way along: a few clicks up the slow rise, the peak at 1278, 1224, the foot of the drop at about 1292, 1338, and the end of the tail at 1382, 1372.
7. Add a dot on the peak. With the **Elliptical Marquee**, select **From** `1271`, `1217` **To** `1285`, `1231`, choose **Edit → Fill**, and press [[Cmd+D]].

## Label the chart and add the barcode

![The chart with its small-caps title, Feb. 3 label and month labels, an Also line below it, and a white barcode box at the bottom left](23-labels-and-barcode.webp)

Click `Chart Lines` before each text:

1. `Bulb prices, 1636–37` in **Spectral SC Bold** `20`, named `Chart Title`,, ink, **Letter spacing** `2`, left at 1100 and top at about y 1180.
2. `Feb. 3` in **Spectral Italic** `18`, just right of the peak dot.
3. `Nov.`, `Feb.` and `May` in **Spectral Italic** `18`, each centred under its tick.
4. `Also: how a tavern back room` / `invented the futures market  52` in **Libre Caslon Text Italic** `21` with **Line height** `1.3`, left at 1100 and top at about y 1452.

Then the barcode:

1. **Add Layer** `Barcode`, select **From** `72`, `1784` **To** `262`, `1880`, and fill with white.
2. With the **Pencil** in black, draw about 18 vertical bars from y 1794 to y 1852. Click the top, then [[Shift]]-click the bottom. Vary **Size** in an irregular rhythm, such as 2, 6, 2, 4, 2, 6, 4, 2, with gaps of 1 to 6 px. Keep the whole group centred in the box.
3. Type `9 771234 567003` in **Spectral Medium** `15`, black, with **Letter spacing** `3`, and centre it under the bars.

## Add the print grain

![The finished cover with a faint even print grain over everything, the Print Grain layer at the top of the stack in Overlay at 35 percent](24-print-grain.webp)

1. Click the top `Project` row, **Add Layer**, and name it `Print Grain`. Fill it with `#808080`.
2. Choose **Filter → Texture…**, click **Grain**, and set **Amount** `45`, **Size** `1.5` and **Detail** `40`.
3. Set the layer to **Overlay** and its opacity to `35%`. Mid grey disappears in Overlay, so only the grain remains. It ties the flat type and the engraving together as one print.

Choose **File → Save Project** to keep every layer, mask and effect editable, then **File → Quick Export PNG** for the finished cover.

To take it further, try a second spot colour. Put a **Color Overlay** of the rosette green on the `Engraving` layer, and the flower prints in banknote green instead of black.
