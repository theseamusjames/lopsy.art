---
title: Design an Art Nouveau Moonflower Party Invitation
description: Make a Mucha-style invitation in Lopsy with a luna moth on a haloed moon, whiplash vines, a stained-glass mosaic and text set along a curved path.
published: 2026-12-03 23:30
updated: 2026-12-03
level: Intermediate
duration: 120
tags: art nouveau, mucha, invitation, stationery, botanical, moth, photo cutout, stained glass, text on path, pen tool, radial symmetry, gradients, transforms, groups, layer effects, layer masks, guides, copy and paste
related: art-nouveau-insect-tattoo-flash-sheet, art-nouveau-lemon-billboard, blueprint-waterwheel-invitation
cover: cover.jpg
coverAlt: Lopsy with the finished Moonflower Nocturne invitation on the canvas. A pale green luna moth spreads its wings over a cream moon inside a gold-ringed arch, framed by green vines and white moonflowers, with MOONFLOWER Nocturne set in gold and cream below. The Luna Moth layer is selected in the Layers panel
finished: finished-moonflower-nocturne-invitation.webp
finishedAlt: The finished Moonflower Nocturne invitation. A deep teal card with a gold border and rounded inner corners. A round-topped arch outlined in a gold rule and a thin pale gold hairline holds a night sky of indigo fading to teal, with mist, tiny stars and soft gold rays. In the centre a cream moon glows inside a gold ring circled by gold beads. A pale green luna moth with long curving tails spreads across the moon, outlined in dark teal. BENEATH THE SOLSTICE MOON curves along the top of the arch in small cream capitals. Teal stained-glass mosaic fills the corners above the arch. Dark green vines with heart-shaped leaves climb both sides of the arch and curl inward at the top, with small white five-pointed moonflowers on the sides and larger ones at the base. Below the arch, MOONFLOWER is set in gold capitals over Nocturne in a cream script, then a gold diamond divider and three lines of invitation details
project: tutorials/art-nouveau-moonflower-nocturne-invitation/ce9adb81499e/art-nouveau-moonflower-nocturne-invitation.lopsy
---

Alphonse Mucha's posters for Sarah Bernhardt and JOB cigarette papers set the look of Art Nouveau print: a figure framed by a round-topped window, a big circular halo behind it, plant stems that curve in long "whiplash" lines, mosaic panels in the corners, and lettering stacked in a calm block underneath. It works because it's symmetric and decorative without being stiff.

In this tutorial you'll use those ideas for an invitation to a made-up summer party, **Moonflower Nocturne**. Moonflowers (*Ipomoea alba*) are white morning-glory cousins that open after dark, so the night garden, the full moon and a luna moth, which flies at the same hour, all belong together. You'll build:

- a gold-framed card with an arched window, a starry night sky and soft sunburst rays
- a glowing moon with a gold ring and a ring of beads painted with radial symmetry
- teal stained-glass corners, made with the **Voronoi** filter and mirrored so both sides match
- a luna moth cut out of a photo and given a dark outline like Mucha's line work
- climbing vines drawn with the **Pen** tool, heart-shaped leaves and moonflowers
- text set along a curved path, a two-font title and a small block of party details

The canvas is **1200 × 1680** px (5 × 7 in proportion). You'll need one photo: a luna moth with its wings spread flat, shot from above. Any background will do, because you'll trace around the moth with the Lasso. This tutorial uses a CC0 photo by kent from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Actias_luna_120422754.jpg). Crop it so the moth fills most of the frame before you start.

The tools you'll use:

- **Image → Border**, ruler **Guides**, the **Rectangular** and **Elliptical Marquee** with [[Shift]] to add and [[Alt]] to subtract
- **Select → Grow**, **Shrink** and **Inverse**, and [[Cmd]]-click on layer thumbnails to load a layer's shape as a selection
- the **Gradient** tool in linear and radial modes, the **Spray**, the **Brush** with **Radial Symmetry**, and the **Pencil**
- filters: **Smoke**, **Sunburst**, **Clouds**, **Voronoi**, **Surface Blur**, **Hue/Saturation** and **Texture**
- the **Lasso**, **Copy**, **Paste**, **Merge Down**, **Flip Horizontal** and the **Move** tool's scale, rotate and **Skew** handles
- the **Pen** tool, the **Shape** tool's polygon and a **Layer Mask**
- layer effects (**Stroke**, **Drop Shadow**, **Outer Glow**), **Group Layers** and a **Vignette** adjustment
- the **Text** tool with the Google fonts **Della Respira**, **Parisienne**, **Aboreto** and **Bellefair**, including text on a path

The palette is midnight teal and indigo with gold, cream and soft greens:

- Card `#0E2326`, gold `#C9A04E`, pale gold `#E8CB82`
- Night sky `#141D3A` → `#1E3654` → `#2B5857`
- Moon `#FFFCEE` → `#F8EFD3` → `#E8D8AA`, cream `#F3EAD0`
- Mosaic `#286560` → `#1C4A50` → `#304C73`
- Vine `#5D7F59`, leaves `#2E4F3A` → `#6F9468`, leaf veins `#9DB98A`
- Moonflower throat `#D5E39A`, ribs `#BFD283`
- Outline ink `#10282B`

A few habits that will save you trouble:

- To set a colour, type its hex code into the **Hex** field of the Color panel. Colour pickers in dialogs and popovers have a **Hex color** field too.
- Positions are canvas pixels. Watch the **X** and **Y** readout in the status bar while you work.
- New layers appear directly above the active layer, so click the right row before you click **Add Layer**. Double-click a layer's name to rename it.
- To start a *new* marquee while one is active, press [[Cmd+D]] first. Dragging inside an active marquee moves it instead.
- Layer effects live behind the effects button on each layer row. The same panel has a **Blend** menu at the top, which is where you set a layer's blend mode. Every outline in this design is a **Stroke** effect in `#10282B`, set to **Outside** (the default), so the line weight stays the same everywhere.

> **Note:** Shortcuts are written for a Mac. On Windows or Linux use [[Ctrl]] wherever it says [[Cmd]].

## Start the card and its gold border

![The Border dialog over a dark teal canvas, with the colour set to C9A04E, Overlay placement, a 22 px width and a 40 px inner radius](01-new-document-border.webp)

Choose **File → New**, set **1200 × 1680** px with a **White** background and click **Create**. Lopsy adds an empty *Layer 1* above the *Background*, and both sit inside a group called *Project* that holds the whole document. You'll use *Layer 1* for the sky and put an adjustment on *Project* at the very end.

Click the *Background* layer, set the foreground to `#0E2326` and choose **Edit → Fill**.

Click *Layer 1*, then choose **Image → Border**. Type `C9A04E` into the hex field, leave **Symmetric** on, set **Border width** to **22**, choose **Overlay** (so the border is painted inside the canvas instead of growing it) and set **Inner radius** to **40**. Click **Apply**. Lopsy paints the border on a new layer above *Layer 1*. Rename it *Gold Border*.

## Draw the arched window

![A round-topped arch of marching ants: a circle joined to a rectangle, snapped to blue guides](02-arch-marquee.webp)

Click the top ruler at **110**, **600** and **1090** to drop three vertical guides, then click the left ruler at **130**, **620** and **1130** for three horizontal ones. The outer guides are the arch's sides, top and bottom. The guide at 620 is the *spring line* where the curve meets the straight sides, and 600 is the centre.

Pick the **Elliptical Marquee** and drag from where the guides cross at (110, 130) down to (1090, 1110). That's a 980 px circle centred on the spring line. Now pick the **Rectangular Marquee**, hold [[Shift]] and drag from (110, 620) to (1090, 1130). [[Shift]] adds the rectangle to the circle, and the marquee becomes an arch. Both drags snap to the guides.

> **Tip:** Building the arch out of marquees gives you perfectly straight sides. You'll use this same selection three more times.

## Fill the night sky

![The arch filled with a gradient from deep indigo at the top to teal at the bottom, with the marquee still active](03-sky-gradient.webp)

Click *Layer 1* and rename it *Night Sky*. Pick the **Gradient** tool, set it to **Linear** and click **Advanced…** to open the gradient editor. Make three stops: `#141D3A` at the left, `#1E3654` in the middle and `#2B5857` at the right. To add the middle stop, click the bar halfway along, then type the hex code.

Drag from the top of the arch straight down to its bottom guide. The gradient only fills the selection, so the sky stops neatly at the arch.

## Make the gold rule

![The arch filled solid gold on a new layer, with the marquee shrunk 10 px inside its edge](04-gold-rule-shrink.webp)

Keep the selection. Click **Add Layer** and name the layer *Arch Rules*.

Choose **Select → Grow…** and grow the selection by **5** px. Set the foreground to `#C9A04E` and choose **Edit → Fill**. Then choose **Select → Shrink…** and shrink it by **10**, then press [[Delete]]. What's left is a 10 px gold band centred on the arch's edge.

## Add the inner hairline

![The arch outlined by a 10 px gold rule with a thin pale gold hairline just inside it](05-arch-rules.webp)

The selection is still the shrunken arch. Shrink it **12** px more, set the foreground to `#E8CB82` and **Fill**. Shrink **3** px more and press [[Delete]]. You now have a 3 px pale gold hairline running parallel to the rule. Press [[Cmd+D]] to deselect.

Double rules like this are all over Art Nouveau frames. Making them from the selection keeps them perfectly even all the way around.

## Add mist and stars

![The sky now has soft drifting mist and small cream stars scattered around the inside of the arch](06-stars.webp)

[[Cmd]]-click the *Night Sky* thumbnail to select the arch again, then click the *Night Sky* row. Add a layer called *Mist* and choose **Filter → Smoke…** with **Scale 3** and **Turbulence 65**. Open the layer's effects, set **Blend** to **Screen** and close the panel. Then click the opacity readout on the row and drag it down to **22%**. The smoke becomes a faint haze.

Add a layer called *Stars*. Pick the **Spray** tool and set **Size 70**, **Density 1**, **Softness 0** and **Opacity 100**. With `#F3EAD0` as the foreground, drag slow sweeps just inside the arch: one around the curved top and one down each side, plus a short pass across the upper middle. **Size** sets both the width of the spray and the size of its dots; at 70 the dots stay a few pixels across, like pin-prick stars. Leave the middle mostly empty, because the moon goes there.

## Add sunburst rays

![Pale gold rays fan out from the spring line across the whole arch](07-sunburst-rays.webp)

The arch is still selected. Add a layer called *Moon Rays*, set the foreground to `#E8CB82` and choose **Filter → Sunburst…**. Set:

- **Rays 64**, **Length 150**, **Width 30**
- **Taper 70**, **Fade 75**, **Softness 35**
- **Center Y 36.9**, so the rays start on the spring line

Click **Apply**, set the layer's **Blend** to **Screen** and its opacity to **28%**, then deselect. The rays are a Mucha signature: they push light outward from whatever sits in the halo.

## Paint the moon

![A cream disc with a radial gradient sits in the middle of the arch, its elliptical marquee still active](08-moon-gradient.webp)

Add a layer called *Moon*. With the **Elliptical Marquee**, drag from (300, 320) to (900, 920): a 600 px circle centred on the guides. Pick the **Gradient** tool, switch it to **Radial**, open **Advanced…** and set three stops: `#FFFCEE`, `#F8EFD3` at about 60%, and `#E8D8AA`. Drag from just above the centre of the moon out to its right edge.

Keep the selection and add a layer called *Moon Texture*. Choose **Filter → Clouds…** with **Scale 7**, set its **Blend** to **Multiply** and its opacity to **10%**, and deselect. The clouds give the moon a faint mottled surface.

Open the effects for *Moon* and turn on **Outer Glow** in `#FBEFC4` with **Size 90**, **Spread 15** and **Opacity 60**.

## Ring the moon in gold

![A gold ring marquee around the moon: an outer circle with a smaller circle subtracted from it](09-halo-ring-marquee.webp)

Click *Moon Texture* and add a layer called *Halo Rings*.

With the **Elliptical Marquee**, drag from (282, 302) to (918, 938). Then hold [[Alt]] and drag from (294, 314) to (906, 926). [[Alt]] subtracts the smaller circle, which leaves a 12 px ring. Set the foreground to `#C9A04E` and choose **Edit → Fill**.

Make a second, thinner ring the same way: drag from (262, 282) to (938, 958), [[Alt]]-drag from (266, 286) to (934, 954), set the foreground to `#E8CB82` and **Edit → Fill** again. Deselect. A small gap of dark sky shows between the moon and the first ring, which keeps them reading as separate pieces.

## Bead the halo with radial symmetry

![Thirty-two gold beads evenly spaced between the two rings, with the symmetry centre marked on the moon](10-radial-beads.webp)

Add a layer called *Halo Beads*. Pick the **Brush** and click **Radial Symmetry** in the options bar. In the **Segments** box that appears, type **32**. The symmetry centre starts in the middle of the canvas, so [[Cmd]]-click the centre of the moon (600, 620) to move it there.

Set the brush to **Size 16**, **Hardness 95**, **Opacity 100** and the colour to `#E8CB82`. Click once at (600, 294), between the two rings. One click gives you 32 beads.

Now set **Size 8** and click once at (632, 296), halfway between the first bead and its neighbour. That adds 32 small beads in the gaps. Click **Radial Symmetry** again to turn it off. Leaving it on would also catch every [[Cmd]]-click on the canvas.

## Select the corners for stained glass

![Marching ants around the top-left corner: the left half of the card above the spring line, minus the arch](11-spandrel-selection.webp)

The corners above the arch are called spandrels. Mucha usually filled them with mosaic. You'll build the left one, then mirror it.

Click the *Background* layer and add a layer called *Spandrel Mosaic*. With the **Rectangular Marquee**, drag from (22, 22) to the centre guide at (600, 620). Then pick the **Elliptical Marquee**, hold [[Alt]] and drag from (104, 124) to (1096, 1116). That's 6 px bigger than the arch on every side, so the mosaic stops just outside the gold rule.

## Make the left mosaic

![The upper-left corner filled with small teal and blue stained-glass cells with dark leading](12-left-mosaic.webp)

Set the Gradient tool back to **Linear** with three stops: `#286560`, `#1C4A50` and `#304C73`. Drag from the top-left corner down to the centre of the card.

Choose **Filter → Voronoi…** and set **Cells 40**, **Edge Width 3** and **Seed 7**. Each cell takes a single colour from the gradient underneath, and the edges become the dark lead lines between the glass. Deselect.

## Mirror it to the right

![The mosaic copied to the right side as a mirror image, with transform handles around it](13-mirrored-mosaic.webp)

[[Cmd]]-click the *Spandrel Mosaic* thumbnail, press [[Cmd+C]] and then [[Cmd+V]]. The copy is pasted in place on a new layer. Name it *Spandrel Right*.

With the **Move** tool, click **Flip Horizontal** in the options bar. Then drag the copy to the right until its left edge meets the centre guide, and use the arrow keys for the last few pixels. Press [[Escape]] to commit. Finally, press [[Cmd+E]] to **Merge Down** the copy into *Spandrel Mosaic*.

Mirroring makes the lead lines symmetric, which a random filter can't do on its own.

## Fade the mosaic out with a mask

![Mask editing mode: the mosaic layer shows a blue overlay where it is hidden, fading out towards the spring line](14-mosaic-mask.webp)

Click **Add Mask** at the bottom of the Layers panel. The mask starts all white and is selected for painting. Pick the Gradient tool, set the stops to `#FFFFFF` and `#000000`, and drag from y **380** straight down to y **640**. The mosaic now fades out just above the spring line instead of stopping in a hard edge. Click the layer's name to leave mask editing.

## Bring in the moth photo

![The luna moth photo dropped onto the canvas at the top-left corner, selected, with the Move tool active](15-moth-dropped.webp)

Click *Halo Beads*, then drag your cropped moth photo from your desktop onto the canvas. Lopsy places it on a new layer at the top-left corner and selects it. Rename the layer *Luna Moth*.

## Cut out the moth

![A lasso selection tracing the edge of the moth's wings and tails over the photo's grey background](16-moth-lasso.webp)

Zoom in and use the **Lasso** to trace around the moth, just inside its pink wing edge. Go slowly around the narrow parts of the tails. If you need a break, finish the shape and [[Shift]]-drag more lasso shapes to add to it.

The photo's background is busy carpet, which is why the Magic Wand doesn't work well here. A careful lasso is quicker in the end.

Choose **Select → Inverse** ([[Shift+Cmd+I]]), press [[Delete]], then [[Cmd+D]]. Only the moth is left.

## Scale it up and centre it

![The moth scaled up with transform handles around it, its body moving towards the centre of the moon](17-moth-scaled.webp)

[[Cmd]]-click the *Luna Moth* thumbnail and press [[V]]. Hold [[Cmd]] and drag the bottom-right handle down and to the right until the moth is about **740** px wide. [[Cmd]] keeps the proportions.

Drag from the moth's body to put it on the centre guide, with the body at about y **575**. The wingtips should reach past the gold rings on both sides, and the tails should hang below the moon. That small overlap is what makes the moth feel like it's in front of the halo, not trapped inside it. Press [[Escape]] to commit.

## Give the moth an illustrated look

![The moth with a dark teal outline and a soft shadow, with the Drop Shadow settings open in the effects panel](18-moth-effects.webp)

Choose **Filter → Surface Blur…** with **Radius 7** and **Threshold 38**. This smooths out the photo grain but keeps the wing veins, so it looks more painted than photographed. Then choose **Filter → Hue/Saturation…** and set **Hue 10**, **Saturation 12** and **Lightness 6** to push the green toward a fresh celadon.

Open the moth's effects:

- **Stroke** in `#10282B`, **Width 3**. This is the dark contour line Mucha drew around his figures.
- **Drop Shadow** in `#06120F`, **Offset X 0**, **Offset Y 14**, **Blur 26**, **Opacity 55**, so the moth lifts off the moon.

## Draw a whiplash vine with the Pen

![A pen path climbing the left side of the arch in a long S-curve and ending in a curl, its anchors and handles visible](19-pen-vine.webp)

Click *Arch Rules* and add a layer called *Vine Left*. Set the foreground to `#5D7F59`, pick the **Pen** tool and set **Stroke** to **14**.

The route: start at the foot of the arch's left side, swing out over the gold frame, come back in along the curve of the arch, and finish with a small curl above the moon. The points below match the screenshot, but you don't need to hit them exactly. A whiplash line only has to feel like one smooth, accelerating stroke.

Press and drag at each point below. Pressing places an anchor, and dragging pulls out a handle that bends the curve. Release, then move on to the next point:

1. Press at (210, 1150) and drag up-left to (150, 1070).
2. Press at (96, 850) and drag up to (70, 730).
3. Press at (140, 535) and drag up-right to (180, 430).
4. Press at (268, 318) and drag up-right to (345, 250).
5. Press at (420, 272) and drag down to (448, 330).
6. Press at (370, 362) and drag left to (332, 360).
7. Click once at (345, 318) to end the curl.

The stem swells out over the gold frame, sweeps back in along the arch and curls inward above the moon. Press [[Enter]] to stroke the path with the foreground colour. Open the layer's effects and add a **Stroke** of `#10282B`, **Width 3**. In the Paths panel, click *Path 1* to deselect it so the path outline is hidden.

## Mirror the vine

![Two matching vines climbing both sides of the arch and curling in toward the moth](20-mirrored-vines.webp)

Click **Duplicate Layer** and rename the copy *Vine Right*. Choose **Image → Flip Horizontal**. This flips the layer within its own bounds, so the copy is mirrored but still sits on the left, on top of the original. Drag it across with the **Move** tool until the bottom of its stem is at X **990**, mirroring the left stem's 210, and its curl lines up with the left one. Arrow keys help with the last few pixels.

## Add heart-shaped leaves

![A heart-shaped lasso selection beside the lower left vine, on a new Leaves Left layer](21-leaf-lasso.webp)

Click *Vine Right* and add a layer called *Leaves Left*. Moonflower leaves are heart-shaped with a pointed tip. Each leaf is about 90 px long. Draw each one with the **Lasso**, then fill it with a linear gradient from `#2E4F3A` to `#6F9468`, dragged across the leaf:

- one on the outside of the stem near (92, 985), tip pointing down and out
- one inside the arch near (205, 455), tip pointing up toward the moon
- one on the outside near (82, 600), tip pointing out and down

Deselect, pick the **Pencil** at **Size 3** in `#9DB98A`, and draw each midrib. Click at the notch of a leaf, then [[Shift]]-click at its tip for a straight line. Give the layer the same `#10282B` **Stroke** effect at **Width 3**.

## Mirror the leaves

![Leaves on both vines, mirrored left and right](22-leaves.webp)

Do what you did with the vine: **Duplicate Layer**, rename it *Leaves Right*, **Image → Flip Horizontal**, and move it into the mirrored position.

## Draw a moonflower

![The Shape tool set to Polygon with 5 sides and a 42 px corner radius, and a rounded cream pentagon at the bottom of the left vine](23-bloom-polygon.webp)

Click *Leaves Right* and add a layer called *Bloom Left*. Pick the **Shape** tool and set **Shape** to **Polygon**, **Output** to **Pixels**, **Sides** to **5** and **Corner Radius** to **42**. Click the **Fill** swatch and type `F3EAD0`.

Shapes grow from where you press, so press at the end of the vine, (205, 1118), and drag out about 100 px down and to the right. An open moonflower is a soft five-sided trumpet, and the rounded corners give it that shape.

## Shade the flower's throat

![The moonflower filled with a radial gradient, pale green at the centre fading to cream](24-bloom-gradient.webp)

[[Cmd]]-click the *Bloom Left* thumbnail. Set the Gradient tool to **Radial** with four stops: `#D5E39A`, `#F2F1D8` at about 30%, `#F6EFD9` at about 80%, and `#E3D7B4`. Drag from the centre of the flower to its top corner. The green throat at the centre is what makes it read as a moonflower rather than a star.

## Paint the ribs and pleats

![The flower with five pale green ribs running from the centre to its corners and soft white pleats between them](25-ribs-pleats.webp)

Keep the selection, so the paint stays inside the flower. Pick the **Brush**, turn on **Radial Symmetry**, set **Segments** to **5**, and [[Cmd]]-click the centre of the flower to move the symmetry centre there.

- For the ribs, set **Size 7**, **Hardness 50**, **Opacity 85**, **Fade 60** and `#BFD283`. Drag from just above the centre straight up toward the top corner, stopping a little short. **Fade** makes each stroke thin out toward its end.
- For the pleats, set **Size 5**, **Opacity 60**, **Fade 45** and white. Drag outward from near the centre, halfway between the top rib and the next rib to the right.

Turn **Radial Symmetry** off, set **Fade** back to **0** and deselect. Then give the flower a **Stroke** of `#10282B` at **Width 3** and an **Outer Glow** of `#F6EBC4` with **Size 28** and **Opacity 45**. Moonflowers almost glow in the dark.

## Copy the flower to the right

![A second moonflower at the bottom of the right vine, rotated slightly, with rotated transform handles around it](26-bloom-right.webp)

Open the effects for *Bloom Left* and click **Rasterize Layer Style**. This bakes the outline and glow into the pixels, so copies keep them.

[[Cmd]]-click its thumbnail, press [[Cmd+C]] and [[Cmd+V]], and name the new layer *Bloom Right*. With the **Move** tool, drag it across to the end of the right vine at (995, 1118) and click **Flip Horizontal**. Press [[Escape]], [[Cmd]]-click its thumbnail again, and drag the rotate handle just outside the top-right corner about **18°** clockwise, a quarter of the way from one corner of the flower to the next. Mirrored, then turned, it no longer looks like a copy.

## Add smaller blooms and tilt them

![A small moonflower on the left vine in Skew mode, its transform box sheared so the flower tilts toward the stem](27-small-bloom-skew.webp)

Click *Bloom Left* and press [[Cmd+V]] again; the clipboard still holds the flower. Name the new layer *Bloom Small L*:

1. [[Cmd]]-drag its bottom-right handle in until the flower is about **120** px across, roughly two-thirds of its size.
2. Drag it onto the left vine at about (112, 735) and press [[Escape]].
3. [[Cmd]]-click its thumbnail and rotate it about **28°** counter-clockwise. The corners of a five-sided flower are 72° apart, so that's a bit more than a third of the way to the next corner.
4. [[Cmd]]-click the thumbnail again, click **Skew** in the Move options bar, and drag the top-middle handle about **14** px to the right. Skew shears the box, which tilts the flower as if it's turning on its stem.
5. Click **Free** and press [[Escape]].

Do the same for *Bloom Small R* on the right vine at (1088, 735). This time rotate it **28°** clockwise and skew the top edge **14** px to the left.

## Group the vines

![The vine, leaf and flower layers grouped as Moonflower Vines, with one transform box around the whole group](28-group-move.webp)

Click *Vine Left*, then [[Cmd]]-click *Vine Right*, both *Leaves* layers and all four *Bloom* layers. Click **Group Layers** and name the group *Moonflower Vines*.

With the group selected and the **Move** tool active, one box surrounds everything. Drag it up about **10** px to leave room for the title you'll add below the arch. Groups let you move a whole decoration at once without missing a layer.

## Draw a curved path for the inscription

![A pen path drawn as a shallow arc just inside the top of the arch, with three anchors and their handles](29-arc-path.webp)

Click *Gold Border*. With the **Pen**, draw an arc just inside the hairline, centred on the moon:

1. Press at (316, 281) and drag up-right to (396, 214).
2. Press at the top, (600, 178), and drag right to (704, 178).
3. Press at (884, 281) and drag down-right to (964, 348).

Click the ✓ **Commit path** button in the options bar. Don't press [[Enter]] this time: [[Enter]] would stroke the path, and you only want it as a guide for text.

## Set the text along the arc

![BENEATH THE SOLSTICE MOON in small cream capitals following the curve of the arch, with the Text options bar showing Aboreto and Path 2](30-text-on-path.webp)

Set the foreground to `#F3EAD0`. Pick the **Text** tool, choose **Aboreto** in the font browser, set **Size** to **21** and **Align** to **Center**. Click an empty spot near the bottom of the card, type *BENEATH THE SOLSTICE MOON*, and press [[Shift+Enter]] to commit.

In the options bar, set **Path** to **Path 2**. The text jumps onto the arc, centred at the top. Open the **Text** panel and set **Letter spacing** to **2**.

Check the ends. The first and last letters should clear the vine curls, and the tops of the capitals should sit well inside the pale gold hairline (about 13 px here). If they touch, lower the letter spacing rather than shrinking the text. Click *Path 2* in the Paths panel to hide its outline.

## Set the title

![MOONFLOWER in gold capitals with Nocturne in cream script below it, centred under the arch](31-title.webp)

Click *Gold Border* so no text layer is selected. Otherwise the options you change next restyle that layer. Set the foreground to `#C9A04E`. Pick the **Text** tool, choose **Della Respira** at **Size 84** with **Center** alignment, click an empty spot and type *MOONFLOWER*. Commit, then set **Letter spacing** to **4** in the Text panel. With the **Move** tool, centre it on the centre guide with the tops of the capitals at y **1250**.

Click *Gold Border* again, set the foreground to `#F3EAD0`, and make a second text layer in **Parisienne** at **Size 104** that says *Nocturne*. Move it onto the centre guide with its top at y **1336**. Its tall capital N should come close to the gold letters without touching them.

Give *MOONFLOWER* a **Drop Shadow** in `#04100F` (**Offset X 3**, **Offset Y 4**, **Blur 3**, **Opacity 85**) so it looks pressed into the card. Give *Nocturne* an **Outer Glow** in `#F3EAD0` (**Size 18**, **Opacity 35**) so it looks moonlit.

## Add a divider

![A gold divider below Nocturne: two thin lines with a small square in the middle, being turned 45 degrees with the Move tool's rotate handle](32-divider.webp)

Click *Gold Border* and add a layer called *Divider*. The divider sits **24** px under the bottom of *Nocturne*, at y **1450** here.

1. Pick the **Pencil** at **Size 2** in `#C9A04E`. Click at (430, 1450) and [[Shift]]-click at (572, 1450), then click at (628, 1450) and [[Shift]]-click at (770, 1450).
2. Pick the **Shape** tool, set **Polygon** with **4** sides and **Corner Radius 0**, set the fill to `#E8CB82`, and drag from (600, 1450) out about 11 px. A four-sided polygon is a square with a flat top.
3. Marquee around the square, press [[V]], hold [[Cmd]] and drag the rotate handle round by about **45°**. On a corner handle [[Cmd]] keeps proportions when you scale; on a rotate handle it snaps to 15° steps, so the square settles on exactly 45° and becomes a diamond.
4. Deselect, pick the **Brush** at **Size 8** with `#C9A04E` as the foreground, and click once at each inner end of the lines.

## Add the party details

![Three centred lines under the divider: the invitation sentence, the date in small capitals, and the place with RSVP details](33-details.webp)

Add three more centred text layers. Before each one, click *Gold Border* and set the foreground colour. Then type the line, commit it and move it into place on the centre guide:

1. **Bellefair**, **Size 30**, `#F3EAD0`, **Letter spacing 1**: *Join us in the glasshouse to watch the moonflowers open*, with its top at y **1478** (28 px below the divider).
2. **Aboreto**, **Size 19**, `#F3EAD0`, **Letter spacing 3**: *SATURDAY, THE NINETEENTH OF JUNE · NINE O'CLOCK*, with its top at y **1520**.
3. **Bellefair**, **Size 24**, `#CFC6AA`, **Letter spacing 1**: *The Glasshouse at Wren Hollow · R.S.V.P. by the seventh of June*, with its top at y **1558**.

Keep the gaps between the lines equal and leave about **75** px below the last line before the gold border. The date line is the most important information, so it stays in full-strength cream even though it's the smallest.

## Add paper grain and a vignette

![The Group Adjustments panel open on the Project group with a Vignette set to -35, and a fine canvas texture over the whole invitation](34-vignette.webp)

Click the top layer in the Layers panel (*BENEATH THE SOLS…*, the curved text) and add a layer called *Paper Grain*. Fill it with `#808080` and choose **Filter → Texture…** with **Canvas**, **Amount 45**, **Size 3**, **Detail 55** and **Contrast 30**. Set the layer to **Overlay** at **30%**. Mid-grey disappears in Overlay, so only the weave shows, as if the card were printed on textured stock.

Choose **Layer → Adjustment Layer…**. Lopsy doesn't have separate adjustment layers: adjustments live on groups, and this menu item opens them for the *Project* group that holds the whole document. A note explains this the first time; click **Got it**. In the panel that opens for the *Project* group, click **Add Adjustment → Vignette** and set it to **-35**. That darkens the corners slightly and pulls the eye toward the moon.

## Save and export

![Lopsy with the finished Moonflower Nocturne invitation and the Luna Moth layer selected](35-final.webp)

Choose **File → Save Project** to keep every layer, then **File → Quick Export PNG** for a flat image you can print or send.

Ideas to take it further:

- Change the title and details for a different night flower, such as evening primrose or night-blooming jasmine, and swap the moth's hue with **Hue/Saturation**.
- Duplicate the *Spandrel Mosaic* layer below the title and mask it into a band, for a stained-glass footer.
- Make a matching RSVP card: reuse the arch selection at a smaller size and drop in a single moonflower.
