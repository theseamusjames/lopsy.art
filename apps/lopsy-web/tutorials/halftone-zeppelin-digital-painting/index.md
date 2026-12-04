---
title: Paint a Pop-Art Halftone Zeppelin Docking Over a Deco City
description: Paint a Ben-Day dot comic panel of an airship mooring at an art deco tower in Lopsy, using the Halftone and Sunburst filters, pattern fill and group transforms.
published: 2026-12-04 09:00
updated: 2026-12-04
level: Intermediate
duration: 120
tags: digital painting, halftone, pop art, ben-day dots, comic, zeppelin, art deco, sunburst, pattern fill, layer effects, groups, transforms
related: cmyk-halftone-bird-poster, halftone-jazz-album-cover, pop-art-iguana-magazine-cover
cover: cover.jpg
coverAlt: Lopsy at fit-to-screen zoom showing the finished Zeppelin Inbound painting inside a cream comic-panel border. A cream airship lettered ZEPHYR IMPERIAL is moored to a deco tower in front of a big lemon sun with magenta dots. The Layers panel on the right lists the frame, grain, mooring line, beacon, windows, city dots, mooring tower and near city layers above the Departing and Zeppelin groups.
finished: finished-zeppelin-inbound.webp
finishedAlt: A pop-art comic panel with a thin black keyline inside a cream border. A cyan sky is covered in fine teal Ben-Day dots, with pale rays fanning out from a big lemon sun at the upper left. The sun's lower half is filled with magenta dots. A long cream airship with a black outline, faint girder lines and dense teal dot shading along its belly tilts slightly down towards the left. Its side reads ZEPHYR IMPERIAL in magenta art deco capitals. It has magenta cruciform tail fins, two magenta teardrop engine pods on struts and a cream gondola with a row of dark windows. Its nose is tied by a short black line to a magenta beacon on the mast of a stepped deco tower, which stands dark against the sun. Below are puffy cream clouds with blue dot shading, a mauve dotted skyline with pink spires, and a dark teal foreground skyline of stepped towers with pale cyan window grids, ending in a dotted dark street band. A small teal airship silhouette flies away in the upper middle sky.
project: tutorials/halftone-zeppelin-digital-painting/8e39bd424a37/halftone-zeppelin-digital-painting.lopsy
---

This is a pop-art digital painting in the style of a Sunday-comics panel: an airship, the *Zephyr Imperial*, nosing in to tie up at the mooring mast on top of an art deco skyscraper. The canvas is 1500 × 1000 px.

Pop art borrowed its look from cheap colour printing. Flat areas of ink are outlined in black, and any shading is printed as **Ben-Day dots**: a regular grid of dots that get bigger where the tone is darker. Lopsy's **Halftone** filter makes exactly that kind of dot from a grey ramp. The method in this tutorial uses it over and over:

1. On a new layer, select the shape you want to shade.
2. Paint a **black → white gradient** inside the selection, black where the shadow should be.
3. Run **Filter → Halftone…**. Dark areas become big dots, white areas become nothing.
4. Recolour the dots with a **Color Overlay** effect.

Two rules keep the dots looking like one print job instead of a collage. Use the same **45°** dot angle everywhere, and only two dot sizes: **6 px** for distant things (sky, clouds, skylines) and **10 px** for the hero (sun, hull, fins). Every ink outline is 4 px `#17161E`, usually as a **Stroke** effect.

Along the way you'll use:

- ruler **guides**, **View → Show Grid** with Snap, and the Rectangular and Elliptical **Marquees** with [[Shift]] to add and [[Shift]]+[[Alt]] to intersect
- the **Lasso**, the **Gradient** tool and its **Gradient Editor**, and [[Cmd]]-clicking a layer thumbnail to select its pixels
- **Filter → Sunburst…**, **Filter → Halftone…** and **Filter → Add Noise…**
- **Stroke**, **Color Overlay** and **Drop Shadow** layer effects, and **Overlay** blending
- the **Shape** tool for a rounded rectangle, the **Pencil** for straight lines, and **Text** in Limelight
- **Group Layers**, the Move tool's rotate handle on a group, [[Cmd]]-dragging a corner to scale, **Flip Horizontal**, **Duplicate Layer** and **Merge Down**
- **Define Pattern** and **Edit → Fill with Pattern**, **Select → Shrink** and **Select → Inverse**

The palette:

- Sky `#0E6F93` → `#2FB4CF` → `#C4EEE8`
- Sun `#FFD447`, sun dots `#E2407C`
- Sky dots `#0C4A5C`, hull shadow `#0C3A4A`
- Hull `#F6EEDD`, hull dots `#0C4A5C`, girders `#8E8A80`
- Fins `#E2407C`, fin dots, engine pods and lettering `#9C2457`
- Clouds `#FBF6EA`, cloud dots `#2C8FB0`
- Far city `#B56FA8`, far city dots `#6E3172`
- Near city `#0C4A5C`, tower `#0A3F4F`, windows `#8FD6E0`, street dots `#03222B`
- Ink `#17161E`, frame `#FBF3E2`, departing airship `#2A7F9A`

> **Tip:** Positions are given as `x, y` in document pixels. The status bar at the bottom left shows where the cursor is, so you can find them, but nothing here needs to be exact. Mac key names are used; on Windows and Linux use Ctrl for Cmd.

> **Tip:** **Filter → Halftone…** opens at its defaults every time (Dot Size 8, Angle 45, Softness 1). Each time you run it, set **Dot Size** to the size the step gives and **Softness** to `0.5`. The angle can stay at 45.

> **Tip:** A new layer appears just above the active one. Each step says which row to click first. If you add a layer while an open group is selected, it goes inside the group.

## Set up the canvas and frame guides

![A blank 1500 by 1000 canvas in Lopsy with four blue guides 30 px in from each edge](01-canvas-and-frame-guides.webp)

Create a new document `1500` × `1000` px. Turn on **View → Show Rulers** if they aren't showing. Click the top ruler at x `30` and `1470`, and the left ruler at y `30` and `970`.

These four guides mark the inside edge of the comic-panel border you'll add at the end. Keep anything important inside them.

## Paint the sky

![The canvas filled with a vertical gradient from deep teal blue at the top through bright cyan to a pale mint near the bottom](02-sky-gradient.webp)

Click the `Background` row. Pick the **Gradient** tool, set **Type** to **Linear** and click **Advanced…**. Give it three stops: `#0E6F93` on the left, `#2FB4CF` at about 55%, and `#C4EEE8` on the right. Click **Done**.

A new document starts with `Background` and an empty `Layer 1` above it; the sky goes on `Background`. Drag from the top edge of the canvas straight down to about three quarters of the way down (y `760`). The sky darkens towards the top, the way a printed sky usually does.

## Fan out rays with Sunburst

![The Sunburst dialog with Rays 32, Length 120, Width 45, Fade 65, Center X 22, Center Y 26, Jitter 20, Seed 7 and Opacity 30, previewing pale rays radiating from the upper left of the canvas](03-sunburst-rays.webp)

The rays radiate from the docking point, the spot where the sun and the mooring mast will be. Everything in the picture points there.

Double-click `Layer 1` and rename it `Rays`. Set the foreground colour to white and choose **Filter → Sunburst…**. Set **Rays** `32`, **Length** `120`, **Width** `45`, **Fade** `65`, **Center X** `22`, **Center Y** `26`, **Jitter** `20`, **Seed** `7` and **Opacity** `30`. Leave **Gaps** on **Keep Layer**. Tick **Preview** to check the rays, then click **Apply**.

## Print the sky in Ben-Day dots

![The sky covered in a fine diagonal grid of teal dots that are biggest at the top and fade out towards the horizon](04-ben-day-sky-dots.webp)

Here's the dot recipe in full. Click **Add Layer** and rename it `Sky Dots`.

1. With the **Gradient** tool, open **Advanced…** and set two stops: black `#000000` on the left and white `#FFFFFF` on the right. Drag from just above the top edge down to about two thirds of the way down (y `650`).
2. Choose **Filter → Halftone…**. Set **Dot Size** `6`, **Angle** `45`, **Density** `1` and **Softness** `0.5`, then click **Apply**. The grey ramp turns into dots that are big at the top and disappear lower down.
3. Open the layer's effects drawer (the sparkle button on its row). Tick **Color Overlay**, set the colour to `#0C4A5C`, and close the drawer.
4. Click the `100%` on the row and drag the opacity down to `30%`.

The sky now has that cheap-newsprint texture without the dots shouting.

## Draw the sun

![An elliptical marquee drawn as a circle around the upper left of the canvas, centred on the point the rays come from](05-sun-marquee.webp)

Click **Add Layer** and rename it `Sun`. With the **Elliptical Marquee**, draw a circle about 380 px across, centred on the point where the rays meet (about `330, 260`). Hold [[Cmd]] while you drag to keep it perfectly round.

Set the foreground to `#FFD447` and choose **Edit → Fill**, then press [[Cmd+D]] to deselect. In the effects drawer, tick **Stroke**, set **Width** to `4` and the colour to `#17161E`.

## Fill the bottom of the sun with magenta dots

![The lemon sun with a black outline and its lower half filled with magenta dots that grow towards the bottom edge](06-sun-halftone.webp)

Click **Add Layer** and rename it `Sun Dots`. [[Cmd]]-click the `Sun` layer's thumbnail to select the circle. With the same black → white gradient, drag from the bottom of the sun up to a little below its top.

Press [[Cmd+D]], then choose **Filter → Halftone…** with **Dot Size** `10`, **Angle** `45` and **Softness** `0.5`. Recolour the dots with a **Color Overlay** of `#E2407C`.

Magenta dots on lemon yellow is the classic pop-art sun. You've used the recipe twice now, so the later steps just give the selection, the gradient direction, the dot size and the colour. Remember to set **Softness** to `0.5` each time.

## Rough out the clouds with marquees

![Marching ants around three clouds made of overlapping ellipses: a small cloud at the top right and two long cloud banks low on the left and right](07-cloud-marquees.webp)

Comic clouds are just overlapping ellipses with a black outline. Click **Add Layer** and rename it `Clouds`. With the **Elliptical Marquee**, drag one ellipse, then hold [[Shift]] and drag more to add to the selection:

- a small cloud at the top right, between about x `1180` and `1460`, from four ellipses
- a long bank low on the left, from the left edge to about x `590` at y `600`, from four ellipses with one big hump in the middle
- a matching bank low on the right, from about x `870` to the right edge

Build each cloud from a wide, shallow ellipse for the flat bottom, then two or three taller, rounder ones along its top, overlapping each other by about a third. The banks will mostly sit behind the skyline, so only their tops need to look good. Fill with `#FBF6EA`, deselect, and give the layer a `4` px `#17161E` **Stroke**.

## Shade the clouds

![The clouds selected, with the two low banks filled by a dark-to-white gradient and a rectangular marquee being intersected around the small top cloud](08-cloud-shading.webp)

Click **Add Layer** and rename it `Cloud Shade`. [[Cmd]]-click the `Clouds` thumbnail. Drag the black → white gradient from y `660` up to y `520`, so the bottoms of the two banks go dark.

The top cloud sits much higher, so it needs its own gradient. Pick the **Rectangular Marquee** and hold [[Shift]]+[[Alt]] while you drag a box around the top cloud. This **intersects** the box with the current selection, leaving only that cloud selected. Drag the gradient from the bottom of the cloud to its top.

Deselect, run **Halftone** with **Dot Size** `6`, and add a **Color Overlay** of `#2C8FB0`.

## Build the far skyline on the grid

![The grid turned on and a marquee outlining a row of stepped art deco buildings with three pointed spires across the lower half of the canvas](09-far-skyline-marquee.webp)

Art deco buildings are stacks of boxes that step in as they rise, often with a spire on top. The grid makes them easy to line up. Choose **View → Show Grid** (Snap turns on with it).

Click **Add Layer** and rename it `Far City`. With the **Rectangular Marquee**, drag each building from the bottom edge of the canvas up to its roof. Hold [[Shift]] from the second one on so each new box adds to the selection. Make the roofs vary between about y `560` and `700`. On some buildings, add a narrower box on top, and a narrower one again, for the setbacks.

For the spires, switch to the **Lasso**, hold [[Shift]], and click out a thin triangle on top of three of the tallest towers.

## Dot the far skyline

![The far skyline filled mauve with plum dots that get denser towards the bottom of the canvas](10-far-skyline-dots.webp)

Fill the selection with `#B56FA8` and deselect. Click **Add Layer**, rename it `Far City Dots`, and [[Cmd]]-click the `Far City` thumbnail.

This time the gradient runs the other way. Drag **white at the top to black at the bottom**, from the highest spire (y `540`) down to near the bottom edge (y `860`). Then run **Halftone** with **Dot Size** `6`, and add a **Color Overlay** of `#6E3172`. Turn the grid off again with **View → Show Grid**.

## Cut the tail fins

![Lasso marching ants around the airship's tail: a swept upper fin, a matching lower fin and a thin horizontal blade sticking out behind the tail point](11-tail-fins.webp)

The airship is built from the back forwards. The fins, gondola and engines go **below** the hull, so the hull covers the places where they join it.

Click **Add Layer** and rename it `Fins`. The hull will run from about x `290` to x `1250`, centred at y `338`, and the fins hang off its last third. With the **Lasso**:

- draw the **upper fin**: start where the hull's top edge will be at about x `1040`, lean up and back to a flat top edge about 80 px above the hull, drop straight down to the centre line at the tail point (x `1260`), then run forward along the centre line to about x `1150` and close the shape. The hull will cover that last edge.
- hold [[Shift]] and draw the **lower fin** as its mirror image below the centre line
- hold [[Shift]] again and draw the **stabiliser**: a thin blade about 15 px deep along the centre line, from about x `1070` to 40 px past the tail point

Fill with `#E2407C`, deselect, and add the `4` px `#17161E` **Stroke**. Then shade the fins the usual way on a `Fin Dots` layer: gradient white → black from x `1060` to the tail, **Dot Size** `10`, **Color Overlay** `#9C2457`.

## Hang the gondola and engines

![A cream rounded-rectangle gondola with a row of dark windows below where the hull will be, and two magenta teardrop engine pods on short black struts](12-gondola-and-engines.webp)

Click **Add Layer** and rename it `Gondola`. Pick the **Shape** tool. Set **Shape** to **Rectangle**, **Fill** to `#F6EEDD`, add a **Stroke** of `#17161E` with **Width** `4`, and set **Corner Radius** to `14`. Shapes grow from the centre, so press at about `590, 457`, under the front half of where the hull will be, and drag out until the box is about 175 × 52 px.

For the windows, draw seven small square marquees in a row across the gondola and fill each one with `#0C4A5C`.

Click **Add Layer** and rename it `Engines`. With the **Pencil** at **Size** `4` in `#17161E`, draw two short struts at about x `850` and `980`, from about y `440` (the hull's belly will cover the tops) down to y `485`: click the top, then [[Shift]]-click the bottom. With the **Lasso**, draw a teardrop pod about 75 × 26 px at the bottom of each strut, round end forward and pointed end towards the tail. Hold [[Shift]] for the second one. Fill the dark magenta pods with `#9C2457` and give them the `4` px ink **Stroke**.

## Draw the hull

![A long lasso selection in the shape of an airship hull, with a blunt rounded nose at the left and a long taper to a point at the right, drawn over the fins, gondola and engines](13-hull-lasso.webp)

Click **Add Layer** and rename it `Hull`. With the **Lasso**, draw the hull in one stroke. Start at the nose (about `290, 338`) and go along the top to the tail point (about `1250, 338`), then back along the bottom. The nose should be blunt and round. The widest point, about 236 px deep, is a little in front of the middle, and from there it tapers in a long, gentle curve to the tail. Make sure the outline covers the tops of the fins, the gondola and the struts.

Fill with `#F6EEDD` and deselect. In the effects drawer, add the `4` px `#17161E` **Stroke** and a **Drop Shadow** with **Offset X** `14`, **Offset Y** `22`, **Blur** `0`, **Opacity** `30` and the colour `#0C3A4A`. A shadow with no blur is a flat offset shape, the way a comic artist would draw it.

## Shade the belly with dots

![The cream hull with its lower half covered in teal dots that are large along the bottom edge and shrink to nothing at the centre line](14-hull-halftone-shading.webp)

Click **Add Layer** and rename it `Hull Shade`. [[Cmd]]-click the `Hull` thumbnail. In the Gradient Editor, use three stops: black, a mid grey `#9A9A9A` at 50%, and white. Drag from the bottom of the hull up to just below the centre line. Keep the top half clean, because the lettering goes there.

Deselect, run **Halftone** with **Dot Size** `10` and **Angle** `45`, and add a **Color Overlay** of `#0C4A5C`.

## Add girders and a hard highlight

![The hull with thin grey vertical girder lines bowing slightly with its curve, two long seams running nose to tail, and a crisp white highlight band along the top](15-girders-and-highlight.webp)

Airships were fabric stretched over a metal frame, and the frame shows through as faint lines. Click **Add Layer** and rename it `Girders`. [[Cmd]]-click the `Hull` thumbnail so the lines stay on the hull.

With the **Pencil** at **Size** `2` in `#8E8A80`, draw a girder every 55–60 px along the hull. For each one, click at the top edge, [[Shift]]-click on the centre line a few pixels towards the nearer end, then [[Shift]]-click at the bottom edge. The slight bend makes the hull look round. Add two long seams from nose to tail, one in the top half and one just below the centre, by [[Shift]]-clicking along the curve. Deselect and set the layer to `60%`.

Click **Add Layer** and rename it `Hull Highlight`. With the **Lasso**, draw a thin crescent along the top of the hull, a little inside the outline, and fill it with pure white at full opacity. Pop art uses hard-edged highlights, not soft airbrush glows.

## Letter the hull

![ZEPHYR IMPERIAL in large magenta Limelight capitals across the upper half of the hull, with a thin cream outline separating the letters from the girder lines](16-hull-lettering.webp)

Click the `Hull Highlight` row. Pick the **Text** tool, choose **Limelight**, set the size to `66` and the colour to `#9C2457`. Click on the hull and type `ZEPHYR  IMPERIAL` with **two** spaces between the words, because Limelight's word space is narrow. Click the ✓ to commit. (**Escape** cancels the text, it doesn't commit it.)

Rename the layer `Hull Lettering`. With the **Move** tool, centre it on the hull just above the centre line (about `750, 296`), using the arrow keys for the last few pixels. The letters should sit entirely in the clean upper half, clear of the dots.

Add a **Stroke** of `3` px in the hull colour, `#F6EEDD`. It cuts a thin gap wherever a girder line crosses a letter, so the lettering stays crisp.

## Group the airship and tilt it

![The Zeppelin group selected with the Move tool, its transform box rotated a few degrees counter-clockwise by the corner rotation handle so the nose dips towards the left](17-rotate-airship-group.webp)

Click the `Fins` row, then [[Shift]]-click `Hull Lettering` to select everything from the fins to the lettering. Choose **Layer → Group Layers** and name the group `Zeppelin`.

Press [[V]] for the **Move** tool. Grab one of the round rotate handles just outside a corner of the transform box and drag it a little counter-clockwise, turning the airship about **4°**. The nose dips towards the left as it comes in. Press [[Enter]].

Because the lettering is inside the group, it turns with the hull and stays lined up with it. Press [[Cmd+Z]] and [[Cmd+Shift+Z]] to compare the two versions. Leave it tilted.

## Raise the near skyline

![The grid back on and a marquee outlining the near skyline: stepped deco blocks with three thin spires, lower than the mauve skyline behind](18-near-skyline-marquee.webp)

Click the arrow on the `Zeppelin` row to collapse the group, then click the row. New layers now go above the group instead of inside it. Turn the grid back on.

Click **Add Layer** and rename it `Near City`. Build it the same way as the far skyline, but **lower**, with roofs between about y `670` and `790`, so the mauve city still shows above it. Keep the stepped setbacks, and add three thin spires with the **Lasso** that don't line up with the far ones. Leave the left end, around x `150`–`330`, low: the mooring tower goes there.

Fill with `#0C4A5C`, deselect, and add the `4` px ink **Stroke**.

## Build the mooring tower

![Marching ants around a stepped tower at the left with a tall thin mast rising from its crown into the lower edge of the sun, and two small angled buttresses at the mast's base](19-mooring-tower.webp)

The mast is where the picture points, so it gets the tallest, most deco tower. Click **Add Layer** and rename it `Mooring Tower`. With **Shift**-dragged rectangles:

- the base, from the bottom edge up to y `640`, about 180 px wide around x `240`
- three setbacks above it, each 20 px narrower on both sides and about 45 px tall (roofs at y `590` and `545`, and a small crown at `505`)

Turn the grid off. Add the **mast**, a box about 24 px wide that rises from the crown to y `398`, just below the nose. With the **Lasso** and [[Shift]], add two small angled buttresses either side of the mast's base.

Fill with `#0A3F4F`, deselect, and add the `4` px ink **Stroke**. The mast now stands dark against the bottom of the sun.

## Make a window pattern

![A tiny marquee around a single pale cyan window on a transparent layer at the top right of the canvas, ready for Define Pattern](20-window-tile.webp)

Drawing hundreds of windows one by one would take all day, so make a pattern. Click **Add Layer** and rename it `Window Tile`. Zoom in on an empty corner of the canvas so you can see single pixels. (You can also click once with the **Rectangular Marquee**, without dragging, to type exact corners into the **Rectangular Selection** dialog.) Draw a small marquee 6 × 12 px and fill it with `#8FD6E0`. Then draw a marquee 16 × 26 px around it, with the window near the top-left corner. That's one window plus the wall around it.

Choose **Edit → Define Pattern**, deselect, and delete the `Window Tile` layer with **Delete Layer**. The pattern is saved even though the layer is gone.

## Fill the buildings with windows

![The Pattern Fill dialog showing the new window tile, with Preview on and pale cyan windows filling the dark teal buildings and tower](21-fill-with-pattern.webp)

Click the `Mooring Tower` row, click **Add Layer**, and rename it `Windows`. [[Cmd]]-click the `Near City` thumbnail, then [[Cmd]]+[[Shift]]-click the `Mooring Tower` thumbnail to add the tower to the selection. Choose **Select → Shrink…** and shrink by `10` px so the windows stop short of each building's edge.

Choose **Edit → Fill with Pattern…**, click the window tile you just made, tick **Preview**, and click **Apply**. Deselect.

## Clear the windows from the street

![A rectangular marquee across the bottom 150 px of the canvas over the window grid, about to be cleared](22-clear-street-band.webp)

Windows that run all the way down the frame look unfinished. Leave the lowest storeys dark. With `Windows` still active, use the **Rectangular Marquee** to select the strip across the whole width from y `850` to the bottom edge, press [[Delete]], and deselect.

## Add street dots, the beacon and the mooring line

![The dark street band now has fine dots, a magenta beacon with a black outline sits on top of the mast, and a short black line runs from the airship's nose to the beacon](23-beacon-and-mooring-line.webp)

Click the `Mooring Tower` row, click **Add Layer**, and rename it `City Dots`. Select the near city and tower together again (thumbnail [[Cmd]]-click, then [[Cmd]]+[[Shift]]-click). Drag the gradient **white at y 760 to black near the bottom**, run **Halftone** at **Dot Size** `6`, and add a **Color Overlay** of `#03222B`. The street band turns into a dark, dotted base.

Click the `Windows` row and add a layer named `Beacon`. Draw a circle about 26 px across on top of the mast, fill it with `#E2407C`, and give it the `4` px ink **Stroke**.

Add a layer named `Mooring Line`. With the **Pencil** at **Size** `4` in `#17161E`, click at the tip of the airship's nose and [[Shift]]-click on the beacon. Keep the line short and straight: a taut line says the ship is being pulled in.

## Send a second airship away

![A merged copy of the airship selected, recoloured into a flat teal silhouette by a Color Overlay, lying over the original](24-departing-silhouette.webp)

A second, smaller ship heading away gives the sky some depth. Click the `Zeppelin` row and click **Duplicate Layer**. Expand the copy, click its top layer (the lettering), and choose **Layer → Merge Down** eight times, until the group holds a single layer. Rename it `Far Airship`.

Give it a **Color Overlay** of `#2A7F9A` so it becomes a flat silhouette. The hull's drop shadow was merged in too, so it becomes part of the silhouette. The merged layer keeps the fins' black **Stroke** effect, which gives the small silhouette a thin ink outline. Finally, [[Cmd]]-click the `Far Airship` thumbnail to select it, ready to shrink.

## Scale and flip it

![The silhouette selection being scaled down from its bottom-right corner to a small airship about 135 px long near the sun](25-scale-and-flip.webp)

With the **Move** tool, hold [[Cmd]] and drag the bottom-right handle towards the top-left until the ship is about 135 px long, and press [[Enter]]. With the selection still active, click **Flip Horizontal** in the options bar so the little ship faces away, and press [[Enter]] again.

Deselect and drag it into the open sky above the hull, at about `790, 105`. Collapse the copy group and rename it `Departing`.

## Add a print grain

![The finished painting under a faint speckled grain, with the Print Grain layer at 55% in the Layers panel](26-print-grain.webp)

Click the `Mooring Line` row and add a layer named `Print Grain`. Set the foreground to `#808080`, choose **Select → All**, then **Edit → Fill**, and deselect. Choose **Filter → Add Noise…** with **Amount** `30` and click **Apply**.

In the effects drawer, set **Blend** to **Overlay**, which makes 50% grey invisible and leaves only the speckle. Set the layer to `55%`. The flat colours now look as if they were printed on paper.

## Frame it as a comic panel

![The whole canvas outside a rectangle 24 px in from the edges selected with marching ants, ready to fill with cream for the panel border](27-comic-panel-frame.webp)

Add a layer named `Panel Frame`. Choose **Select → All**, then **Select → Shrink…** by `24`, then **Select → Inverse**. Now only a 24 px border is selected. Fill it with `#FBF3E2` and deselect.

Add a layer named `Panel Keyline`. Choose **Select → All**, shrink by `24` again, and fill with `#17161E`. The picture disappears under black, but that only lasts a moment. Shrink the selection by another `6` and press [[Delete]]. That leaves a 6 px black keyline just inside the cream border. Deselect.

Choose **File → Quick Export PNG** to export the painting, and **File → Save Project** to keep a `.lopsy` with every layer still editable.
