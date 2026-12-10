---
title: Make an Etching-Style Gargoyle Flier from a Photo
description: Turn a gargoyle photo into an etched print in Lopsy. Cross-hatch it with filters, rule a sky with the Pencil, then add blackletter type and a rubber stamp.
published: 2026-12-10 16:00
updated: 2026-12-10
level: Advanced
duration: 150
tags: etching, intaglio, gothic, flier, walking tour, photo to illustration, threshold, texture, emboss, layer masks, text on path, copy and paste, groups, transforms
related: etching-porcupine-zipper-shop-flier, gothic-belfry-midnight-poster, etching-style-lighthouse-illustration
cover: cover.jpg
coverAlt: Lopsy with the finished Stone Gargoyles flier on the canvas. A cross-hatched sepia gargoyle leans out of a pointed Gothic window under a ruled grey-blue sky with a pale moon, sitting on a stone ledge, with the blackletter title Stone Gargoyles below the plate, a blue Admit One stamp beside it, and the Layers panel open on the right
finished: finished-stone-gargoyles.webp
finishedAlt: The finished Stone Gargoyles flier on cream rag paper. A slightly darker printing plate with a pressed edge holds a pointed lancet window framed by two thin ink rings, with a quatrefoil in each top corner. Inside the window, a sepia gargoyle etched in line and cross-hatching leans in from the left with its mouth open, looking toward a cream moon in a sky of fine horizontal rules tinted dusk blue. A small hatched spire with three bare windows rises behind its jaw, and it sits on a ruled stone ledge. Tiny italic captions read The North Tower, St. Gervase and Drawn & etched from the stone. Below the plate, Stone Gargoyles is set in large blackletter with a rough blue stamp reading Admit One and St. Gervase Cathedral Admittance tilted beside it, then the italic line An evening walk among the grotesques of St. Gervase Cathedral, a small ornamental rule, Lantern-lit Tours · Every Friday in October in blue small capitals, and Seven o'clock at the West Door · Tickets £8 · Children free
project: tutorials/etching-stone-gargoyles-walking-tour-flier/289e6c4b32d0/etching-stone-gargoyles-walking-tour-flier.lopsy
---

Before photographs could be printed, pictures of buildings came off **etched copper plates**. The etcher scratched lines through a waxy ground, the acid bit them into the copper, and the printer wiped ink into the lines and pressed damp paper onto the plate. Three things give the print away: everything is built from **lines and hatching**, a faint haze of **plate tone** is left where the plate was wiped, and the edge of the plate is **pressed into the paper** as a bevelled rectangle. The lettering sits below that plate mark.

This tutorial makes a 1200 × 1600 px flier in that style for an evening walking tour, **Stone Gargoyles**, at the imaginary St. Gervase Cathedral. The gargoyle is not drawn by hand. You'll start from a photo and let filters do the etching: **Find Edges** for the outline, and two passes of the **Texture** filter's streaks plus **Threshold** for the cross-hatching. The sky is ruled with the **Pencil**, eight lines at a time, then doubled with copy and paste.

The photo is [Gargoyle, St. Paul Cathedral, Oakland, Pittsburgh, 2021-10-07, 01.jpg](https://commons.wikimedia.org/wiki/File:Gargoyle,_St._Paul_Cathedral,_Oakland,_Pittsburgh,_2021-10-07,_01.jpg) by Cbaile19, on Wikimedia Commons, released under **CC0** (public domain). Download the 1920 px version to follow along.

Along the way you'll use:

- **Filter → Texture…** for rag paper, hatching and a worn rubber stamp, and **Emboss** for the plate mark
- a **layer mask** painted with a radial gradient, and another with a linear one
- **Desaturate**, **Surface Blur**, **Find Edges**, **Invert**, **Posterize**, **Gaussian Blur** and **Threshold**
- the **Lasso**, the **Rectangular** and **Elliptical Marquee**, **Select → Inverse / Shrink / Feather**, and the **Magic Wand** with Contiguous off
- the **Pencil** with [[Shift]]-click straight lines, inside and outside a selection
- **Copy**, **Paste** and **Merge Down** to multiply a few ruled lines into a whole sky
- **Image → Flip Horizontal**, a scaled and moved selection, groups, a **group mask**, and dragging a layer out of a group
- **UnifrakturMaguntia**, **IM Fell English** (roman and italic) and **IM Fell English SC**, and text bound to a circular **path**
- rotating a **group** with the Move tool's rotate handle, then checking it with undo and redo

The palette:

- Paper `#F1E9D6`, plate tone `#D9CAAA`, wiped edge `#8A7356`
- Ink `#3B2A1F` / `#2A1D15`
- Dusk wash `#5B7593` → `#8BA0B4` → `#DDD5C2`
- Sky rules `#1F2A3A`, distant ink `#3D4A5C`, distant stone `#E6DCC6`
- Stamp blue `#3D5A78`

> **Tip:** Positions are written as `x, y` in document pixels. The status bar at the bottom of the window shows where the cursor is, so you can hover to find a spot. Key names are Mac keys: on Windows and Linux use Ctrl for Cmd. A new layer lands just above the one you have selected, so each step says which layer to click first. Rename layers by double-clicking their names; later steps refer to them by the names in backticks.

## Make the rag paper

![A tall cream document with a faint, even paper grain](01-rag-paper.webp)

Choose **File → New**, set the size to **1200 × 1600** px and click **Create**. Click the `Background` layer, set the foreground to `#F1E9D6` and choose **Edit → Fill**. Rename the layer `Paper`.

Etching paper is soft rag, not smooth card, so give it some tooth with **Filter → Texture…** twice:

1. **Type** **Rough**, **Amount** `7`, **Size** `5`, **Detail** `60`, then **Apply**.
2. **Type** **Grain**, **Amount** `5`, **Size** `1.5`, **Detail** `40`, then **Apply**.

Keep both subtle. At this zoom the paper should look almost plain.

## Set up guides and the plate

![Three vertical and two horizontal guides, with a rectangular marquee snapped inside the plate rectangle they make](02-plate-marquee.webp)

With **View → Show Rulers** on, click the top ruler at **110**, **600** and **1090** to drop three vertical guides, and click the left ruler at **100** and **1130** for two horizontal ones. The outer four mark the copper plate. The middle one is the centre line you'll use for all the type.

Click `Layer 1` and rename it `Plate`. Pick the **Rectangular Marquee** and drag from the top-left guide corner to the bottom-right one. The marquee snaps to the guides. Fill it with `#D9CAAA` and press [[Cmd+D]].

Set the layer's **Opacity** to **60%**. Open its effects and turn on **Inner Glow** in `#8A7356` with **Size** `70`, **Spread** `0` and **Opacity** `30`. That darker rim is the ink the printer couldn't wipe out of the edges.

## Wipe the plate tone lighter in the middle

![The plate in mask edit mode, with a soft blue radial overlay showing a lighter wipe in the centre](03-wiped-plate-tone.webp)

A printer wipes the middle of the plate cleaner than the edges. With `Plate` selected, click **Add Mask**. Pick the **Gradient** tool, set **Type** to **Radial**, click **Advanced…** and make two stops: `#7A7A7A` at the left end and white at the right, then **Done**. Drag from the middle of the plate (**600, 600**) straight down to **600, 1240**.

The grey centre of the mask lets less of the plate show there, so the tone thins out toward the middle. Click the layer's own thumbnail (not the mask) to leave mask edit mode.

## Press in the plate mark

![The plate now has a faint bevelled edge, lit on one side and shaded on the other](04-embossed-plate-mark.webp)

Click **Add Layer** and name it `Plate Mark`. Set the foreground to `#808080`, choose **Select → All** and fill. Then marquee the plate again between the guides, fill it with `#727272` and deselect. The plate is now a very slightly darker grey rectangle on a mid-grey layer.

Choose **Filter → Emboss…** with **Angle** `135` and **Strength** `100`. Emboss adds a highlight on one side of the step between the two greys and a shadow on the other. Set the layer's blend mode to **Overlay**. Mid-grey disappears in Overlay, so only the bevel is left, pressed into the paper around the plate.

## Cut the lancet window and wash in the dusk

![A pointed Gothic arch traced as a lasso selection inside the plate](05-lancet-window.webp)

Click **Add Layer** and name it `Sky`. With the **Lasso**, trace a pointed arch: start at the bottom left at **190, 1060**, go straight up to **190, 686**, curve up to a point at **600, 170**, curve down to **1010, 686**, and drop straight to **1010, 1060**. Both curves should bulge outward, like a church window. A hand-drawn arch is fine. Two ink rings will tidy its edge later.

Pick the **Gradient** tool, set it to **Linear** and build three stops in **Advanced…**: `#5B7593`, `#8BA0B4` at about 60% and `#DDD5C2`. Drag from the point of the arch down to about **600, 940**, then deselect. Set the layer to **Multiply** at **60%** opacity. This is the one colour wash in the picture, the kind a printer added by hand-wiping blue ink into one part of the plate.

## Drop in the gargoyle photo

![The gargoyle photo dropped onto the document, scaled to the canvas width, with the Move tool's handles around it](06-gargoyle-photo.webp)

Drag the downloaded photo from your desktop onto the canvas. It lands on its own layer, scaled to the width of the document. Rename it `Gargoyle`.

The photo shows the gargoyle's head, wing and front leg jutting from the left side of a pillar, with a carved statue base on the right. You only want the gargoyle.

## Lasso the gargoyle out of the photo

![A lasso selection traced around the gargoyle's head, ears, wing and front leg, leaving the statue on the right outside it](07-lasso-gargoyle.webp)

Pick the **Lasso** and trace around the gargoyle. Go round the brow and the pointed ear, over the back and up the curled wing, then down where the body meets the pillar. Come back along the bottom of the photo, up the front leg and under the open jaw. Leave the statue and pillar on the right outside the line.

Then:

1. **Select → Feather…** `2` px, so the cut edge isn't razor sharp.
2. **Select → Inverse** to select everything except the gargoyle.
3. Press [[Delete]], then [[Cmd+D]].

## Check the cut-out

![The gargoyle on its own, cut out of the photo and sitting over the dusk window](08-cut-out.webp)

Only the gargoyle is left, sitting over the window. The flat block of wall at the bottom of the cut doesn't matter: a stone ledge will cover it later.

## Flip it and scale it up

![The flipped gargoyle, now facing right, inside a marquee whose box has been dragged larger from the bottom-right handle](09-flip-and-scale.webp)

The gargoyle is looking out of the page. Choose **Image → Flip Horizontal** so it faces right, into the window.

Drag a **Rectangular Marquee** around the whole gargoyle with a little room to spare. Switch to the **Move** tool, hold [[Cmd]] and drag the bottom-right handle outward until the box is about **15%** bigger. Holding [[Cmd]] keeps the proportions.

## Move it into the window

![The larger gargoyle dragged left so its wing reaches the left edge of the plate and its head sits under the moon's future position](10-into-the-window.webp)

With the **Move** tool, drag from inside the box to the left and slightly up, until the wing tip almost touches the left edge of the plate (about **x 120**). The gargoyle now leans in from the left jamb, as if it were carved onto the building. Press [[Cmd+D]].

## Trace the line work

![The gargoyle as a crisp black-on-white line drawing made by Find Edges, Invert and Threshold](11-line-work.webp)

First prepare the photo, still on `Gargoyle`:

1. **Filter → Desaturate**.
2. **Filter → Brightness/Contrast…**: **Brightness** `8`, **Contrast** `45`.
3. **Filter → Surface Blur…**: **Radius** `6`, **Threshold** `30`. This smooths the stone's pitting but keeps its edges, so the next filters trace the carving rather than every speck.

Press [[Cmd+J]] to duplicate the layer and name the copy `Gargoyle Lines`. On the copy, run **Filter → Find Edges**, then **Filter → Invert**, so the edges become dark lines on white. Run **Gaussian Blur…** at `1`, then **Threshold…** at `172`. The blur joins up broken strokes, and Threshold turns everything into pure ink or pure paper.

Click the eye on `Gargoyle Lines` to hide it for now.

## Cross-hatch the tones

![The gargoyle rebuilt from black crossing diagonal lines, dense in the shadows and sparse in the light](12-cross-hatching.webp)

Click `Gargoyle` and rename it `Gargoyle Hatch`. Then:

1. **Filter → Posterize…** `4` levels. The photo collapses into four flat tones.
2. **Filter → Texture…**: **Type** **Streaks**, **Amount** `40`, **Size** `1.5`, **Detail** `0`, **Stretch** `4`, **Angle** `35`, **Contrast** `40`. Fine diagonal streaks now run across the tones.
3. **Texture…** again with the same settings but **Angle** `140`. The second set crosses the first.
4. **Gaussian Blur…** `1`, then **Threshold…** `72`.

Threshold keeps the streaks only where the tone underneath was dark. The shadows become dense cross-hatching, the mid-tones a few crossing lines and the lights bare paper. That is how an etcher builds tone.

## Knock out the white with the Magic Wand

![The hatch layer with the Magic Wand active and its selection box around the gargoyle, and a new Stone Ground layer already in the Layers panel](13-wand-knockout.webp)

Both layers are black ink on white, but only the ink should print. Before you remove the white, give the stone a ground, while `Gargoyle Hatch` is still solid. [[Cmd]]-click its thumbnail to load the gargoyle's whole shape as a selection. Click `Sky`, add a layer called `Stone Ground`, set the foreground to paper `#F1E9D6`, choose **Edit → Fill** and deselect. Without this ground, the sky would show through every gap in the hatching.

Now click `Gargoyle Hatch` again. Pick the **Magic Wand**, set **Tolerance** to `60` and untick **Contiguous**, so one click selects every white pixel on the layer. Click a white patch, press [[Delete]] and deselect.

## Ink it in sepia

![The gargoyle in brown-black line and hatching on its paper-coloured ground, over the dusk window](14-inked-gargoyle.webp)

On `Gargoyle Hatch`, open the effects and turn on **Color Overlay** in `#3B2A1F`.

Show `Gargoyle Lines` again and knock out its white the same way: **Magic Wand**, click a white area, [[Delete]], deselect. Give it a **Color Overlay** in the slightly darker `#2A1D15`. The outline sits over the hatching and holds the shapes together.

## Group the gargoyle and mask it to the window

![The three gargoyle layers in a group whose mask matches the lancet, so the wing is trimmed exactly at the arch](15-group-mask.webp)

Click `Gargoyle Lines`, then [[Cmd]]-click `Gargoyle Hatch` and `Stone Ground`, and press [[Cmd+G]]. Name the group `Gargoyle`.

[[Cmd]]-click the `Sky` layer's thumbnail. That loads the exact lancet shape as a selection, with no tracing. Click the `Gargoyle` group again and click **Add Mask**. The mask applies to the whole group. The wing is now trimmed exactly at the arch, so the gargoyle is seen through the window instead of pasted over it.

## Rule the first eight lines of sky

![Eight thin horizontal pencil rules drawn across the top of the window](16-ruled-lines.webp)

An etched sky is ruled, not painted. Click `Sky` and add a layer named `Sky Hatch`. Pick the **Pencil**, set **Size** to `2` and the colour to `#1F2A3A`.

Click at **190, 176**, then hold [[Shift]] and click at **1010, 176**. [[Shift]]-click draws a perfectly straight line from the last point. Draw seven more lines below it, **9 px** apart: start each one with a plain click on the left and finish it with a [[Shift]]-click on the right.

## Double the lines with copy and paste

![A marquee around the eight rules, pasted and dragged down so the band continues below](17-paste-band.webp)

Drawing nearly ninety lines one at a time would take all afternoon, so copy them:

1. Drag a **Rectangular Marquee** around the eight lines, from just above the first to just below the last (a band **72 px** tall).
2. Press [[Cmd+C]] and [[Cmd+V]]. The copy lands in place on a new layer.
3. With the **Move** tool, press [[Shift+Down]] seven times and [[Down]] twice to move it exactly 72 px down. [[Shift]] makes each press move 10 px.
4. Deselect and press [[Cmd+E]] to merge it down into `Sky Hatch`.

Do it twice more, marqueeing the whole ruled band each time and nudging the copy down by the band's own height: 144 px ([[Shift+Down]] 14 times and [[Down]] 4 times), then 288 px ([[Shift+Down]] 28 times and [[Down]] 8 times). You now have 64 lines. Finally, marquee the top **216 px** (24 lines), copy, paste, nudge the copy down **5 px** so it lands roughly between the lines, and merge. The top of the sky is now twice as dense as the rest.

## Trim the rules and fade them toward the horizon

![Sky Hatch in mask edit mode with a linear gradient fading the lower rules out](18-rules-faded.webp)

`Sky Hatch` should still be the selected layer after the last merge. [[Cmd]]-click the `Sky` thumbnail to load the lancet, choose **Select → Inverse**, click `Sky Hatch`, press [[Delete]] and deselect. The rules now stop at the arch.

Click **Add Mask** on `Sky Hatch`. Pick the **Gradient** tool set to **Linear**, open **Advanced…**, delete the middle stop and set the two ends to white and black. Drag from **600, 560** down to **600, 900**. The rules fade out behind the gargoyle's head, so the sky gets lighter toward the horizon. Click the layer thumbnail to leave mask edit mode.

## Leave the moon unruled

![A round marquee around the moon's position in the upper right of the window, where the rules have been cleared](19-moon.webp)

With the **Elliptical Marquee**, drag a circle from **706, 288** to **834, 416** on `Sky Hatch` and press [[Delete]]. That clears a ring of bare paper around the moon, the way an etcher stops the rules short of a bright shape.

Drag a slightly smaller circle from **716, 298** to **824, 406**. Click `Sky` and press [[Delete]] to clear the blue wash there too. Then add a layer called `Moon`, fill the circle with paper `#F1E9D6` and deselect.

## Add a distant spire

![A lasso selection of a low roofline and a thin spire behind the gargoyle's jaw, with fine horizontal pencil rules inside it](20-distant-spire.webp)

Click `Sky Hatch` and add a layer named `Spires`. With the **Lasso**, trace a low roofline along the bottom of the window from about **672, 985** to **1012, 985**: a few small roofs and a short tower under the gargoyle's jaw, and one thin spire at the right that rises to a point at about **965, 745**. Keep it well clear of the jaw. Fill it with `#E6DCC6`.

Keep the selection. Add a layer named `Spire Hatch`, pick the **Pencil** at **Size** `1` in `#3D4A5C`, and rule horizontal lines **5 px** apart from **y 748** down to the bottom. That is about fifty short lines, each a click and a [[Shift]]-click. The Pencil only paints inside the selection, so you can start and end every line well outside it, at about **x 660** and **x 1020**, and they still stop exactly at the roofline. Deselect.

On `Spires`, add a **Stroke** effect of `1.5` px in `#2A1D15`. Then add a layer named `Lit Windows` and fill three tiny marquees with paper `#F1E9D6`: two on the spire and one on a roof. The paler, bluer ink is what makes the spire look far away.

## Draw the window mouldings

![Two thin ink rings round the lancet: one on the window's edge and one a little way outside it](21-mouldings.webp)

Click `Lit Windows` and add a layer named `Mouldings`. Set the foreground to `#3B2A1F`.

1. Trace the lancet with the **Lasso**, as you did for the sky (the `Sky` layer now has a hole where the moon is, so its thumbnail won't do), fill it, choose **Select → Shrink…** `3` px and press [[Delete]]. That leaves a 3 px ring exactly on the window's edge.
2. Trace a second, larger lancet about **16 px** outside the first, fill it, shrink it by `2` px and delete. That leaves a thin outer ring.

The two rings read as a carved stone moulding and hide any wobble in your lasso.

## Lay the stone ledge

![A ledge across the bottom of the window with ruled faces, heavier joints and a ruled shadow band underneath](22-ledge.webp)

Click the `Gargoyle` group and click **Add Layer**. Because the group is open, the new layer goes inside it. Name it `Ledge`, then drag its grip in the Layers panel up and slightly left, above the `Gargoyle` group row. It has to sit outside the group, above it, or the group mask would clip it.

Marquee from **160, 985** to **1040, 1060**, fill it with paper `#F1E9D6` and deselect. Add a **Stroke** effect of `2` px in `#2A1D15`.

Now marquee the ledge again and keep the selection while you draw with the **Pencil** in `#3B2A1F`. The selection stops every line cleanly at the ends.

- At **Size** `2`: one line across at **y 997**, then lines **4 px** apart from **y 1038** to the bottom, for the shadow under the drip.
- At **Size** `1`: lines **4 px** apart across the face, from **y 1003** to **1034**.
- At **Size** `3`: short vertical joints at **x 300, 470, 640, 810 and 960**, from **y 997** down to **1038**.

Deselect. The ledge covers the flat cut at the bottom of the photo.

## Ornament the corners with quatrefoils

![A quatrefoil outline in the top-left corner of the plate and its pasted copy being placed in the top-right corner](23-quatrefoils.webp)

Click `Mouldings`. With the **Elliptical Marquee**, drag four 40 px circles around the point **178, 196**: from **158, 156** to **198, 196** (top), **178, 176** to **218, 216** (right), **158, 196** to **198, 236** (bottom) and **138, 176** to **178, 216** (left). Hold [[Shift]] for the second, third and fourth circles so they add to the selection. Fill the four-lobed shape with ink, **Shrink** the selection by `2` px and press [[Delete]] to leave just the outline.

Marquee around the ornament, then [[Cmd+C]] and [[Cmd+V]]. With the **Move** tool, move the copy 844 px straight across: press [[Shift+Right]] 84 times and [[Right]] 4 times. It lands in the top-right corner, centred on **1022, 196**. Press [[Cmd+D]] and [[Cmd+E]] to merge it into `Mouldings`.

## Letter the plate

![Two small italic captions inside the plate, below the ledge, one at each side](24-plate-captions.webp)

Etchings carry small lettering inside the plate mark: what the view is, and who made it. Click `Ledge` first. With a text layer selected, the Text tool's options restyle that layer instead of setting up a new one.

Pick the **Text** tool, set the font to **IM Fell English** and **Size** `20`, set the style dropdown (it reads **Normal**) to **Italic**, and set the colour to `#3B2A1F`. Click at **200, 1084** and type *The North Tower, St. Gervase*, then press [[Tab]] to commit. Click `Ledge` again and type *Drawn & etched from the stone* starting at **780, 1084**. Name the layers `Caption Left` and `Caption Right`. Both lines sit just above the plate's bottom edge, clear of the frame lines.

## Set the title block

![Stone Gargoyles in large blackletter under the plate, with an italic subtitle and two centred lines of details](25-title-block.webp)

Set the four lines from the bottom up. That way, each click lands below an empty area and not inside an earlier line's text box. Click `Ledge` before each one, and after committing, switch to the **Move** tool and nudge it with the arrow keys until its ends sit the same distance either side of the middle guide at **x 600**:

1. **IM Fell English**, `28` px, roman, `#3B2A1F`, clicked at **200, 1434**: *Seven o'clock at the West Door · Tickets £8 · Children free*.
2. **IM Fell English SC**, `32` px, `#3D5A78`, at **200, 1386**: *Lantern-lit Tours · Every Friday in October*. Type it in normal upper and lower case. The font turns the lower case into small capitals.
3. **IM Fell English**, `34` px, style **Italic**, `#3B2A1F`, at **200, 1314**: *An evening walk among the grotesques of St. Gervase Cathedral*.
4. **UnifrakturMaguntia**, `120` px, `#3B2A1F`, at **260, 1140**: *Stone Gargoyles*.

Name the layers `Practicals`, `Details`, `Subtitle` and `Title`.

## Open up the spacing and add a divider

![The two bottom lines moved down together, and a thin rule with a small lozenge between the subtitle and the details](26-divider.webp)

The details sit too close to the subtitle. Click `Details`, [[Cmd]]-click `Practicals`, and with the **Move** tool press [[Shift+Down]] three times. Both lines move 30 px together.

Press [[Cmd+Z]] three times and the lines are back where they were. [[Cmd+Shift+Z]] three times puts them down again, in exactly the same place.

Click `Subtitle` and add a layer named `Divider`. With the **Pencil** at `2` px in ink, draw two short lines at **y 1392**: from **450** to **578** and from **622** to **750**. Zoom in, then use the **Lasso** to draw a small diamond between them, centred on **600, 1392** and about 20 px tall, and fill it with **Edit → Fill**. Add two tiny diamonds, about 8 px across, at **584** and **616**.

## Make the stamp's rings

![A blue double ring beside the title with a broken, rubbery edge](27-stamp-rings.webp)

A ticket stamp in the margin gives the flier a used, handled feel. Click `Divider` and add a layer named `Stamp Ring` and set the foreground to `#3D5A78`. With the **Elliptical Marquee**, drag a circle from **1046, 1175** to **1150, 1279**, beside the end of the title. Then:

1. Fill, **Shrink** `3`, [[Delete]]: the outer ring.
2. **Shrink** `14`, fill, **Shrink** `2`, [[Delete]]: the inner ring.
3. Deselect.

Rubber stamps never print solid. Run **Filter → Texture…** with **Type** **Rough**, **Mode** **Lighten**, **Amount** `70`, **Size** `2.5`, **Detail** `60`, **Contrast** `70`. Lighten only pushes pixels lighter, so the rings break up without getting any darker.

## Run the legend round the ring

![Small capitals running clockwise along a circular path between the two rings](28-stamp-legend.webp)

Marquee a circle between the two rings, from **1058, 1187** to **1138, 1267**, and choose **Select → Selection → Path**. Deselect. The circle is now a path.

With `Stamp Ring` selected, pick the **Text** tool: **IM Fell English SC**, `11` px. Click in an empty spot of the margin, type *St. Gervase · Cathedral · Admittance ·* and press [[Tab]]. Name it `Stamp Legend`. Then, with the Text tool still active, set the options bar's **Path** to **Path 1**. The words wrap round the ring.

Text on a path can't be turned along with other layers, so click **Rasterize Layer** in the Layers panel now. Finally, type *Admit* and *One* at `17` px in the same font, as two separate layers named `Stamp Admit` and `Stamp One`, and centre them in the ring. Type *One* first, lower down, so the click for *Admit* doesn't land in its box.

## Group and tilt the stamp

![The stamp group with the Move tool's rotation handle being dragged, turning the whole stamp counter-clockwise](29-rotate-stamp.webp)

Click `Stamp Ring` and [[Cmd]]-click `Stamp Legend`, `Stamp Admit` and `Stamp One`, then press [[Cmd+G]] and name the group `Stamp`. Set the group's blend mode to **Multiply** and its opacity to **85%**, so the paper grain shows through the ink.

With the **Move** tool, drag the round rotation handle outside the top-right corner a little counter-clockwise, about **14°**. Then drag the group up and to the left by about 20 px, so it sits beside the title. Nothing hand-stamped is ever straight.

Undo twice and redo twice to check that the tilt and the move both come back exactly. Then choose **File → Save Project** and **File → Quick Export PNG**.
