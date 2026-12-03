---
title: Design a Futurist Jetfoil Ferry Iron-On Patch
description: Make an arrow-shaped embroidered patch in the Italian Futurist style in Lopsy, with lines of force, after-images, split-fill type and satin stitching.
published: 2026-12-03 09:30
updated: 2026-12-03
level: Intermediate
duration: 120
tags: futurism, iron-on patch, embroidery, badge, lines of force, sunburst, texture, lasso, transforms, groups, text, layer effects, blend modes, guides, copy and paste
related: futurist-wind-machine-flier, glitch-pirate-radio-iron-on-patch
cover: cover.jpg
coverAlt: Lopsy with the finished Jetfoil patch on the canvas. An arrow-shaped patch with a black merrowed border sits on khaki canvas. A cream and black hydrofoil ferry flies right over a sawtooth sea, with red and orange lines of force and orange sun rays behind it. JETFOIL is set in big cream and orange letters at the top, and the Patch Art group is selected in the Layers panel
finished: finished-jetfoil-ferry-patch.webp
finishedAlt: The finished Jetfoil iron-on patch on khaki canvas fabric. The patch is an arrowhead pointing right, edged with a raised black merrowed border and casting a soft shadow. Inside, red and orange lines of force fan out from the arrow's point behind a cream hydrofoil ferry with a black hull, a red stripe and a row of navy windows. The boat rides nose-up on two struts whose foils dip into three bands of teal and blue sawtooth waves, with white wake slivers behind each strut and faint orange after-images of the boat trailing to the left. ALISCAFO NAPOLI — CAPRI runs across the top over JETFOIL in heavy letters, cream on top and orange below with a hard black shadow. A 38 NODI speed badge sits in the arrow's point, and VRRR is tilted across the waves. Fine satin stitches change direction from region to region
project: tutorials/futurist-jetfoil-ferry-iron-on-patch/a643c0ef0808/futurist-jetfoil-ferry-iron-on-patch.lopsy
---

Italian Futurism was obsessed with speed. Painters like Giacomo Balla and Umberto Boccioni drew *lines of force* trailing behind anything that moved, and repeated a moving object several times so you could see where it had just been. Fortunato Depero carried the same energy into posters and lettering, with flat bold colour and chunky type. A hydrofoil ferry, a boat that lifts its hull clear of the water and flies on underwater wings, is just the kind of machine the Futurists loved.

In this tutorial you'll design an iron-on patch for the **Jetfoil** hydrofoil ferry that runs from Naples to Capri. The patch itself is shaped like an arrow pointing the way the boat travels. Inside it:

- red and orange lines of force and orange sun rays fan out from the arrow's point
- a sawtooth sea in three blues
- a cream and black jetfoil, drawn from simple lasso shapes, tilted nose-up on its foils
- three fading after-images of the boat, Balla-style
- **JETFOIL** with a two-tone split fill, a route line, a speed badge and a tilted sound word
- a raised merrowed border and satin stitching that changes direction from region to region

The canvas is **1600 × 1100** px. You don't need any photos.

The tools you'll use:

- the **Lasso** and **Rectangular Marquee**, with [[Alt]] to subtract
- [[Cmd]]-click and [[Shift+Cmd]]-click on layer thumbnails to load shapes as selections, plus **Select → Grow**, **Shrink** and **Inverse**
- **Sunburst**, **Texture** (Canvas and Streaks) and **Add Noise**
- the **Pencil** with [[Shift]]-click straight lines
- **Copy**, **Paste**, arrow-key nudges and **Merge Down**
- **Group Layers**, the **Move** tool's rotate handle on a whole group and on live text, and **Duplicate Layer**
- the **Text** tool with the Google fonts **Rubik Mono One** and **Syncopate**, and the Text panel's letter spacing
- layer effects (**Stroke**, **Color Overlay**, **Drop Shadow** and **Inner Glow**) and the **Overlay** blend mode
- ruler **Guides**

The palette is two hot colours and three sea blues on cream, with near-black for outlines:

- Khaki duffel `#6E6A4F` (the fabric behind the patch)
- Twill `#F1E6CF`, cabin cream `#FBF5E6`
- Vermilion `#E03A1E`, orange `#F28A1E`, sun-ray orange `#ECA85B`
- Sea `#7CC8C0` → `#1F6F9A` → `#14305A`
- Ink `#16141B`, merrow lip `#3A3640`, shadow brown `#1A160C`
- Thread grey `#808080` (the sheen layer, in Overlay mode)

Some habits that will save you trouble:

- To set a colour, type its hex code into the **Hex** field of the Color panel.
- Positions are given in canvas pixels. Watch the **X** and **Y** readout in the status bar while you work, and zoom in for small pieces.
- New layers appear directly above the active layer. Click the right row before you click **Add Layer**.
- To *trim a layer to the patch*: [[Cmd]]-click the *Patch* layer's thumbnail, choose **Select → Inverse**, click the layer you want to trim, press [[Delete]] and then [[Cmd+D]]. You'll do this a lot, because several shapes are drawn past the patch's edges on purpose.
- Layer effects and the blend mode live behind the effects button (✦) on each layer's row.

> **Note:** Shortcuts are written for a Mac. On Windows use [[Ctrl]] wherever it says [[Cmd]].

## Make the khaki canvas

![A 1600 by 1100 canvas filled with olive khaki, with a fine woven texture](01-khaki-canvas.webp)

Choose **File → New**, set **1600 × 1100** px with a **White** background, and click **Create**. Lopsy adds an empty *Layer 1* above the *Background*; you'll use it for the patch in a moment.

Click the *Background* layer, set the foreground to `#6E6A4F` and choose **Edit → Fill**. This is the canvas of a duffel bag that the patch will be ironed onto.

Give it a weave with **Filter → Texture…**: pick the **Canvas** type and set **Amount 40**, **Size 4**, **Detail 55** and **Angle 0**. Click **Apply**, then add a touch of fuzz with **Filter → Add Noise…** at **Amount 6**, **Mono**.

## Lay out the arrow with guides

![Blue guides cross the canvas: three horizontal lines and three vertical lines](02-guides.webp)

The patch is an arrowhead, and guides make its corners easy to hit. Click the left ruler at **290**, **550** and **810** to drop three horizontal guides: the patch's top edge, centre line and bottom edge. Then click the top ruler at **190**, **1150** and **1420** for its left edge, the start of the point, and the tip.

## Select the arrow shape

![Marching ants trace an arrow shape with a notch cut into its left side and a point on its right](03-arrow-selection.webp)

Rename *Layer 1* to *Patch* (double-click its name) and pick the **Lasso**. You'll trace six straight runs, so drag slowly from point to point and let the guides keep you straight:

1. Start where the top and left guides cross (190, 290).
2. Go right along the top guide to the 1150 guide.
3. Go diagonally down to the tip, where the centre guide meets the 1420 guide.
4. Go diagonally down and back to (1150, 810) on the bottom guide.
5. Go left along the bottom guide to (190, 810).
6. Go up and in to the notch on the centre guide, about 140 px in from the left guide (X 330), then back up to where you started, and release.

The notch makes the left end look like the fletching of an arrow, so the whole patch reads as pointing right.

## Fill it with twill

![The arrow is filled with pale cream and has a fine diagonal weave](04-twill-patch.webp)

Set the foreground to twill `#F1E6CF` and choose **Edit → Fill**. While the selection is still active, run **Filter → Texture…** with the **Canvas** type, **Amount 22**, **Size 2**, **Detail 40** and **Angle 45**. A finer, diagonal weave than the khaki reads as the stiff twill that patches are stitched on. Deselect with [[Cmd+D]].

## Add sun rays from the point

![Orange rays fan out across the patch from just inside its point](05-sunburst-rays.webp)

Click **Add Layer** and name it *Rays*. Set the foreground to `#ECA85B` and choose **Filter → Sunburst…**. Set **Rays 28**, **Length 100**, **Width 45**, **Taper 0** and **Rotation 0**. Move the centre to just inside the arrow's point with **Center X 83** and **Center Y 51** (that's about X 1330, Y 560 on the canvas), and click **Apply**.

The rays cover the whole canvas, so trim the layer to the patch (see the habits list above). Then click the opacity on the *Rays* row and drop it to **55%** so the orange glows instead of shouting.

## Draw the lines of force

![Red, orange, black and cream wedges stream left from the arrow's point](06-lines-of-force.webp)

Add a layer named *Force Lines*. Every line of force is a long thin wedge: a sharp tip near the arrow's point and a wide end off the left side of the patch. Draw each one with the **Lasso** as a triangle and fill it with **Edit → Fill**, then deselect. Start the wide ends out at about X 120, past the patch's left edge, so they're cut off cleanly when you trim.

1. Vermilion `#E03A1E`: tip at (1330, 560), wide end from Y 250 to Y 420.
2. Orange `#F28A1E`: same tip, wide end from Y 455 to Y 520.
3. Vermilion again: tip at (1250, 575), wide end from Y 600 to Y 640.
4. Ink `#16141B`: tip at (1330, 560), a thin wedge from Y 528 to Y 546.
5. Cream `#FBF5E6`: same tip, from Y 552 to Y 562.

The last two run from the notch almost to the point, just above the centre line, through where the boat will be. They show between the boat and the notch, and again past its bow. Trim *Force Lines* to the patch.

## Select the first band of sea

![Marching ants outline a band with a sawtooth top edge across the lower part of the patch](07-sea-selection.webp)

Add a layer named *Sea*. The waves are sawtooth bands. Each tooth rises steeply on its left side and slopes gently down to the right, so the steep faces all point the way the water is rushing past the boat.

With the **Lasso**, start below the patch at the bottom left and go up to the first trough at about Y 706. Zigzag right across the patch: jump steeply up about 32 px to a point (Y 674), slope gently back down to the next trough about 70 px further on, and repeat every 84 px or so. Run past the right edge, down below the patch, and back to the start.

## Fill three bands of sea

![Three sawtooth bands in teal, blue and navy fill the bottom of the arrow](08-sawtooth-sea.webp)

Fill the first band with `#7CC8C0` and deselect. Draw two more bands the same way, each lower and with slightly wider teeth, and fill them:

- mid blue `#1F6F9A`, with troughs at about Y 746 and points 28 px higher, every 96 px
- navy `#14305A`, with troughs at about Y 786 and points 24 px higher, every 110 px

Start each band's teeth at a different point along the row so the three don't line up. Trim *Sea* to the patch.

## Build the hull and cabin

![A cream cabin with a black outline sits on a black hull with a red stripe, in the middle of the patch](09-hull-and-cabin.webp)

The boat is three lasso shapes on three layers. Draw it level for now; you'll tilt it later.

1. **Cabin**: add a layer named *Cabin*. Lasso a long, low wedge: start at the back of its base (560, 604), go up a short slanted back to the roof (600, 520), along a roof that rises slightly towards the front (990, 505), then down a long sloping windscreen to the front of the base (1180, 595), and back to the start. Fill with cream `#FBF5E6`. Open the effects drawer and turn on **Stroke** with **Width 5** in ink `#16141B`.
2. **Hull**: add a layer named *Hull*. Lasso a long slab under the cabin: from the stern at (500, 600) along the deck to about X 1150, then up to a sharp, raised bow at (1260, 570). Come back under the bow in a curve, run the keel back level about 55 px below the deck, and finish with a short sloping stern. Fill with ink.
3. **Stripe**: add a layer named *Stripe*. Lasso a thin band along the top of the hull, from the stern to just behind the bow tip, about 14 px tall, and fill it with vermilion. On the same layer, lasso a slanted windscreen inside the cabin's nose, a narrow four-sided shape about 100 px long that follows the slope of the windscreen, and fill it with navy `#14305A`.

## Copy the first window

![A rectangular marquee surrounds one slanted navy window at the back of the cabin](10-window-marquee.webp)

Add a layer named *Windows*. Lasso one slanted window at the back of the cabin, just in front of its sloping back wall: a parallelogram about 34 px wide and 30 px tall that leans forward. Fill it with navy and deselect.

Now draw a **Rectangular Marquee** just around the window and press [[Cmd+C]], then [[Cmd+V]]. The copy lands on a new layer in exactly the same place. Pick the **Move** tool and press [[Cmd+D]] to deselect, so the arrow keys move the whole pasted layer rather than the marquee. Nudge the copy 48 px right: [[Shift+Right]] four times and [[Right]] eight times. Then press [[Cmd+E]] to merge it down into *Windows*.

## Double the windows

![Eight evenly spaced slanted windows now run along the cabin](11-windows.webp)

You have two windows. Draw a marquee around both, copy, paste, nudge the copy **96 px** right and merge down. That's four. Do it once more with all four, nudging **192 px**, and you have eight evenly spaced windows. Doubling each time is much quicker than placing eight windows one by one.

## Add struts and foils

![Two black struts hang from the hull, each ending in a horizontal foil](12-struts-and-foils.webp)

Add a layer named *Foils*. Pick the **Pencil**, set **Size 10** and the colour to ink. Click once to start a line, then [[Shift]]-click to finish it straight:

- the rear strut from (620, 650) straight down to (620, 739)
- the front strut from (1100, 645) straight down to (1100, 781)

Set the size to **12** and draw the foils the same way: from (556, 739) to (690, 739), and from (1036, 781) to (1164, 781). The front strut is longer on purpose. In the next step the boat tilts nose-up, which lifts the front foil and drops the rear one, so they end up at about the same depth in the water.

## Group the boat and tilt it nose-up

![The whole boat is framed by blue transform handles and is turned so its bow points up](13-rotate-group.webp)

In the Layers panel, click *Foils* and [[Shift]]-click *Cabin* to select all five boat layers. Choose **Layer → Group Layers** and name the group *Jetfoil*.

Pick the **Move** tool. With the group selected and nothing marqueed, the handles frame the whole boat. Drag the round rotate handle off the top-right corner upward, turning the boat about **5°** anticlockwise so the bow lifts. A hydrofoil at speed rides nose-up. Press [[Escape]] to apply the rotation (in Lopsy, Escape keeps the transform and drops the handles).

Now lift the whole boat a little clear of the water: press [[Shift+Up]] once and [[Up]] six times, 16 px in all.

## Select the boat's silhouette

![Marching ants trace the outline of the hull and cabin together](14-silhouette-selection.webp)

Now for the Futurist part. Balla painted a moving object several times over, each copy a little further back. You'll do the same with the boat's outline.

[[Cmd]]-click the *Hull* thumbnail to select its shape, then [[Shift+Cmd]]-click the *Cabin* thumbnail to add the cabin. Leave the foils out, since thin struts make messy after-images.

## Add three after-images

![Three pale orange copies of the boat's outline trail to the left behind it, each fainter than the last](15-after-images.webp)

Click the *Sea* layer so the next layer goes under the boat, add a layer named *Echo 1*, fill the selection with ink and deselect. Open its effects and turn on **Color Overlay** in `#ECA85B`. Using an overlay instead of filling orange directly means that, after you duplicate it, you can recolour every echo from its effects drawer.

With the **Move** tool, nudge it **90 px** left ([[Shift+Left]] nine times) and set its opacity to **45%**.

Choose **Layer → Duplicate Layer**, name the copy *Echo 2*, nudge it another 90 px left and set **25%**. Duplicate once more for *Echo 3*: another 90 px left, at **12%**. The duplicates keep the Color Overlay, so they stay orange. Trim *Echo 2* and *Echo 3* to the patch, since they now hang past the notch.

## Throw up a wake

![Thin white slivers trail left from each strut where it meets the waves](16-wake.webp)

Add a layer named *Wake* above *Echo 3*. Where each strut cuts the water, draw a few thin white slivers trailing left: long narrow triangles, each with a sharp point at the strut and a 6 or 7 px wide end, 90 to 160 px long. Fan them slightly, one rising and one falling. Fill them with white `#FFFFFF` using the **Lasso** and **Edit → Fill**, and trim *Wake* to the patch.

Crisp slivers look like stitched spray. A soft airbrush would look like dirt once it's turned into thread.

## Set the title

![JETFOIL in heavy cream capitals with a hard black shadow sits across the red lines of force](17-title.webp)

Click the arrow on the *Jetfoil* group to fold it away, and keep the group selected. New layers now go above it rather than inside it.

Pick the **Text** tool, choose **Rubik Mono One**, set the size to **110** and the colour to cream `#FBF5E6`. Click near the top-left of the patch, type `JETFOIL` and press [[Tab]] to commit. Rename the layer *Title*. In the **Text** panel, set **Letter spacing** to **4**.

With the **Move** tool, place it so the left edge of the J sits at X **370** and the letters run from about Y 375 to Y 453. Then add a **Drop Shadow** with **Offset X 7**, **Offset Y 7**, **Blur 0**, **Opacity 100** in ink. A shadow with no blur is a solid offset, which is the chunky, printed look Depero liked.

## Select the bottom half of the letters

![Marching ants outline only the bottom half of each JETFOIL letter](18-split-selection.webp)

[[Cmd]]-click the *Title* thumbnail to select the letter shapes. Pick the **Rectangular Marquee**, hold [[Alt]] and drag a box from above and left of the J to just below the middle of the letters, past the L on the right. [[Alt]] subtracts the box, so only the bottom half of each letter stays selected.

## Fill the bottom half orange

![JETFOIL is now cream on top and orange on the bottom half of every letter](19-split-fill.webp)

Add a layer named *Title Lower* and fill the selection with orange `#F28A1E`. Deselect. The split fill makes the word look like it's moving through the colours behind it.

## Add the route line and speed badge

![ALISCAFO NAPOLI — CAPRI runs above the title, and a 38 over NODI badge sits in the arrow's point](20-route-and-badge.webp)

Click *Title Lower* first. If a text layer is active when you change the font or size, you restyle that layer instead of starting a new one.

Pick the **Text** tool, choose **Syncopate** at **Bold**, size **24**, colour ink, click above the title and type `ALISCAFO  NAPOLI — CAPRI` (*aliscafo* is Italian for hydrofoil). Press [[Tab]] and rename the layer *Route*. Set **Letter spacing** to **6** and move it so it starts at X **370**, flush with the J, about 20 px above the title.

Click *Title Lower* again. Set **Rubik Mono One** at **48**, ink, and type `38`, then press [[Tab]] and rename the layer *Knots*. Place it in the arrow's point, centred on about (1250, 609). Click *Title Lower* once more, set **Syncopate** **Bold** at **16**, type `NODI` (knots), press [[Tab]], rename it *Knots Label*, give it **Letter spacing 4**, and centre it under the 38 with a gap of about 13 px. Keep both clear of the border, which will come in about 8 px from the patch edge.

## Tilt a sound word across the waves

![VRRR in cream letters is being rotated on the canvas, framed by transform handles over the waves at bottom left](21-vrrr.webp)

Futurist typography loved sound words set at an angle. Click *Title Lower*, then set **Syncopate** **Bold** at **48** in cream and type `VRRR` in the empty water at the lower left. Press [[Tab]] and rename the layer *Vrrr*. Centre it on about (372, 736), clear of the rear wake, and give it a hard **Drop Shadow**: **Offset X 4**, **Offset Y 4**, **Blur 0**, **Opacity 100**, ink.

With the **Move** tool, drag its top-right rotate handle upward to turn it about **18°** anticlockwise, then press [[Escape]] to apply it. The text stays live, so you can still click in and change the word later.

## Select the border ring

![The whole arrow is filled black, with marching ants tracing an outline a little inside its edge](22-merrow-selection.webp)

The border of a real patch is a *merrowed* edge: thread wrapped tightly over and over the cut edge. Click the topmost layer and add a layer named *Merrow*.

[[Cmd]]-click the *Patch* thumbnail, choose **Select → Grow…** and grow it by **14** px. Set the foreground back to ink `#16141B` and choose **Edit → Fill**. For a moment the whole patch is black. Then [[Cmd]]-click the *Patch* thumbnail again and choose **Select → Shrink…** by **8** px. That's what the screenshot shows.

## Finish the merrowed border

![A thick black border now frames the patch, with fine thread lines, a raised lip and a shadow on the khaki](23-merrow.webp)

Press [[Delete]] and deselect. You're left with a 22 px ring that straddles the patch edge: 14 px outside it and 8 px inside.

Stitch it with **Filter → Texture…** using the **Streaks** type at **Amount 30**, **Size 1.5**, **Detail 20**, **Stretch 4**, **Angle 90**. Then add two effects to *Merrow*: an **Inner Glow** in `#3A3640` at **Size 4**, **Opacity 90**, which gives the cord a raised lip, and a **Drop Shadow** in shadow brown `#1A160C` with **Offset X 5**, **Offset Y 8**, **Blur 10**, **Opacity 55**, which lifts the whole patch off the canvas.

## Stitch each region in its own direction

![A grey layer covers the whole patch, filled with diagonal thread streaks at 60 degrees](24-stitch-direction.webp)

Real satin stitching changes direction in each colour area, and that's what makes it look embroidered rather than printed. You'll build this on one grey layer.

Add a layer named *Thread Sheen* at the top and set the foreground to grey `#808080`. For each region below, [[Cmd]]-click the thumbnail(s), click *Thread Sheen*, choose **Edit → Fill** (this replaces any streaks already there), run **Filter → Texture…** with **Streaks**, **Amount 70**, **Size 3**, **Detail 50**, **Stretch 4**, **Contrast 20** and the angle given, then deselect. The screenshot shows the first pass, before the other regions get their own angles:

1. *Patch*: **Angle 60**, the base direction for the twill and rays
2. *Force Lines*: **Angle 30**
3. *Sea*: **Angle 90**, stitches across the waves
4. *Hull*, then [[Shift+Cmd]]-click *Cabin*: **Angle 175**, along the boat. Unfold the *Jetfoil* group first so you can reach their thumbnails, and fold it again afterwards.

## Blend the stitching in

![The patch is back to full colour, with fine satin streaks running in different directions in each area](25-thread-sheen.webp)

Set *Thread Sheen*'s blend mode to **Overlay** and its opacity to **22%**. In Overlay mode mid-grey has no effect, so only the light and dark streaks show: a satin shimmer that changes direction with every colour area, like thread catching the light.

## Group the patch and export

![The finished patch in the Lopsy window, framed by transform handles, with the Patch Art group in the Layers panel](26-final-editor.webp)

Click *Thread Sheen*, [[Shift]]-click *Patch*, and choose **Layer → Group Layers**. Name the group *Patch Art*. From now on you can drag the whole patch as one piece with the **Move** tool if you want it somewhere else on the bag.

Press [[Cmd+0]] to fit the canvas and check the whole patch: the type margins, the badge in the point and anything poking through the border. Choose **File → Quick Export PNG** to save the image, and **File → Save Project** to keep the layers.

To make a variation, change the route and colours for a different line, or swap the sound word for another one, like `ZANG` or `TUMB`.
