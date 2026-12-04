---
title: Make a Pulp Monster Movie Poster in Lopsy
description: Build a 1950s pulp B-movie poster in Lopsy, with a sunburst sky, a lava-lit volcano, a painted vulture cut from a photo, searchlights and extruded title type.
published: 2026-12-04 01:15
updated: 2026-12-04
level: Advanced
duration: 180
tags: pulp, movie poster, monster movie, b-movie, vintage poster, magic wand, photo cut-out, liquify, sunburst, halftone, layer effects, layer groups, transform, typography, guides
related: halftone-tunguska-sci-fi-movie-poster, outsider-art-pufferfish-monster-movie-poster, americana-wright-flyer-movie-poster
cover: cover.jpg
coverAlt: Lopsy with the finished Crater Vultures poster open. A giant vulture with glowing eyes hangs over a smoking volcano in a banded sunset sky, two searchlights reach up at it, and the title CRATER VULTURES sits over the volcano in tilted yellow-to-orange letters. The Layers panel shows Paper Grain and Title at the top
finished: finished-crater-vultures-pulp-movie-poster.webp
finishedAlt: The finished Crater Vultures movie poster. A sky of flat bands runs from deep plum at the top through crimson and blood orange to pale sulphur, with pale sunburst rays fanning out from behind a giant turkey vulture. The vulture is painted in dark, posterized tones with a bald red head, an ivory beak, angry brows and glowing yellow eyes, and its wingtips break out over the cream border on both sides. Three smaller vultures circle in the haze above it. A glowing steam plume rises from a lava-filled crater on a dark plum volcano, with tapering lava rivers on its slopes, and two searchlight beams climb from a tiny jeep on the crater lip. A red starburst badge on the right reads IN VOLCANO-RAMA!. The title CRATER VULTURES is set in heavy rounded capitals with a yellow-to-orange gradient, an ink outline and a hard dark red extruded shadow, tilted slightly upward. The top reads RIMROCK PICTURES PRESENTS and the script tagline THEY CIRCLE... THEY WAIT... THEY FEED!, and a two-line billing block runs along the bottom
project: tutorials/pulp-crater-vultures-monster-movie-poster/6dbe427d6dd8/pulp-crater-vultures-monster-movie-poster.lopsy
---

Fifties monster-movie posters were loud. Lurid painted skies, a creature far
too big for the landscape, a few tiny humans for scale, and a title that
looks carved out of something hot. This tutorial builds one for a made-up
B-movie, **Crater Vultures**: a giant vulture rising out of the steam of a
volcano while a jeep on the crater rim tries to hold it in its searchlights.

The poster is 1200 × 1800 px, the 2:3 one-sheet shape. Everything except the
vulture is drawn in Lopsy. The vulture starts as a photo that you cut out
with the **Magic Wand** and then paint over until it looks like pulp
illustration.

The photo is [Turkey Vulture in the Lower Geyser Basin](https://commons.wikimedia.org/wiki/File:Turkey_Vulture_in_the_Lower_Geyser_Basin_(985a35d2-c872-4a3c-ad32-6b09fb76ba47).jpg)
by Jim Peaco for the US National Park Service, on Wikimedia Commons. It is in
the public domain. The bird is small in the frame, so crop the full-size
photo to a wide strip around it first, about 1630 × 740 px, with a little
sky around each wingtip. Keep the uncropped photo as well, for the reference
drawer.

The studio, cast and crew on the poster are invented.

Along the way you'll use:

- ruler **guides**, the **Gradient** tool with several stops, **Posterize** and a gradient **layer mask**
- the **Reference** drawer for the source photo
- render filters (**Clouds** and **Sunburst**), **Halftone**, **Texture**, **Liquify**, **Gaussian Blur** and **Motion Blur**
- the **Lasso** (adding shapes with Shift), the **Elliptical Marquee**, **Select → Feather / Grow / Shrink / Inverse** and **Edit → Fill**
- the **Magic Wand**, **Oil Paint**, **Cel Shading** and **Hue/Saturation** on a photo, plus the **Dodge** tool, the **Brush** with **Taper** and the **Shape** tool
- **Copy** and **Paste**, and flipping, scaling and rotating with the **Move** tool
- layer effects (**Inner Glow**, **Outer Glow**, **Stroke**, **Drop Shadow**), **Copy effects** / **Paste effects**, **Group Layers** and a group **Hue / Saturation** adjustment
- live **Text** in Bowlby One SC, Leckerli One, Fjalla One, Bangers and Pathway Gothic One, grouped and rotated without rasterizing, and a **locked** layer

The palette:

- Sky `#1C0A26` → `#7C1D3F` → `#D9442B` → `#F6B73C` → `#FFE7A3`
- Ridges `#C0504F` → `#4A1636`, volcano `#6A2342` → `#2C0F2C` → `#12051A`
- Lava `#FFF4B0`, `#FFE066`, `#FF7A1A`, `#C2261C`, river glow `#FF5A1A`
- Halftone ramp `#FFFFFF` → `#3A3A3A`
- Vulture head `#9A2430`, beak `#CDB98E`, brows `#3A0810`, eye glow `#FF3B1A`
- Title type `#FFE066`, face `#FFF1A6` → `#FFC23A` → `#F0602A`, extrusion `#5A0F1E`
- Ink `#16081C`, cream `#F4E6C4`, badge red `#C8202F`, billing tan `#EFDDB5`

Positions are in document pixels. The **X** and **Y** readout in the status
bar at the bottom of the window shows where the pointer is. Hand-drawn shapes
like the ridges and the plume only need to be close.

To change a layer's blend mode, click the sparkle (**effects**) button on its
row in the Layers panel and pick from the **Blend** list at the top of the
drawer that opens. To change its opacity, click the percentage on the row.
**Edit → Fill** fills the selection with the foreground colour, so set the
colour first. Shortcuts are written with [[Ctrl]]; use [[Cmd]] on a Mac.

The **Gradient** tool remembers its last type and stops. Each time a step
gives a new gradient, check **Type** in the options bar and open
**Advanced…** to set the stops. Drag a stop down off the bar to delete it,
and click the bar to add one.

## Set up the poster and its guides

![A blank 1200 by 1800 document with blue guides near each edge, down the middle and across the lower third](01-new-poster-guides.webp)

1. Choose **File → New**, set **Width** to `1200` and **Height** to `1800`, and click **Create**.
2. Click the top ruler at `x 60`, `600` and `1140` to drop three vertical guides: two margins and a centre line.
3. Click the left ruler at `y 60`, `1240` and `1740` for the top margin, the horizon and the bottom margin.

The centre guide is what you'll line the volcano, the plume and the title up on.

## Paint a banded sunset sky

![The canvas filled with flat horizontal bands of plum, crimson, blood orange, sulphur and pale yellow](02-posterized-sky.webp)

1. Select the **Background** layer and pick the **Gradient** tool. Set **Type** to **Linear** and click **Advanced…**.
2. Set the left stop to `#1C0A26` and the right stop to `#FFE7A3` with the **Hex color** field. Click the bar about a third of the way along to add `#7C1D3F`, at about 60% to add `#D9442B`, and at about three-quarters to add `#F6B73C`. Click **Done**.
3. Drag from the top edge of the canvas straight down to just below the horizon guide.
4. Choose **Filter → Posterize…**, set **Levels** to `7` and click **Apply**.

The smooth ramp breaks into flat bands, the way a poster printed in a few
spot inks would show it.

## Add storm clouds that fade towards the horizon

![Soft pinkish clouds over the upper sky, with the layer mask shown as a blue overlay over the lower half](03-cloud-mask.webp)

1. Double-click **Layer 1** and rename it `Storm Clouds`.
2. Choose **Filter → Clouds…**, set **Scale** to `4` and click **Apply**.
3. Set the layer's blend mode to **Screen** and its opacity to `45%`.
4. Click **Add Mask** at the bottom of the Layers panel. Pick the **Gradient** tool and set its stops to white on the left and black on the right.
5. With the mask still selected, drag from about a third of the way down the canvas to just above the horizon guide.

The clouds stay in the dark upper sky and melt away before they reach the
bright horizon.

## Fan out sunburst rays

![Pale rays radiating from a point behind where the vulture will hang, softly blended into the sky](04-sunburst-rays.webp)

1. Click **Add Layer** and name it `Rays`. Set the foreground colour to `#FFE7A3`.
2. Choose **Filter → Sunburst…** and set **Rays** `28`, **Length** `120`, **Width** `42`, **Fade** `65`, **Jitter** `35` and **Center Y** `36`. Click **Apply**.
3. Set the blend mode to **Soft Light** and the opacity to `45%`.

Center Y at 36% puts the burst right behind the vulture's body, so every ray
points at the monster.

## Lasso the far ridges

![A jagged lasso selection running across the canvas just above the horizon guide and closing below the bottom edge](05-ridge-lasso.webp)

1. Add a layer called `Far Ridges`.
2. With the **Lasso**, draw a jagged line of low peaks across the canvas a little above the horizon guide, starting and ending just outside the canvas, then go down and around below the bottom edge to close it.
3. Set the **Gradient** tool to `#C0504F` → `#4A1636` and drag inside the selection from the peaks down about 200 px.
4. Press [[Ctrl+D]] to deselect.

The lighter tops make the peaks look as if they're dissolving into the
glowing haze.

## Shape the volcano cone

![A dark plum volcano selected with marching ants, its flat crater lip sitting just above the horizon guide in the middle of the canvas](06-volcano-cone.webp)

1. Add a layer called `Volcano`.
2. With the **Lasso**, draw the cone. Start off the left edge low down, sweep up a slightly concave slope to a flat crater lip about 350 px wide, centred on the middle guide and sitting just above the horizon guide, then come down the other side and close the shape below the canvas.
3. Set the gradient to three stops, `#6A2342`, `#2C0F2C` at about 45%, and `#12051A`, and drag from the crater lip to the bottom of the canvas.
4. Deselect.

## Shade the rock with halftone dots and a hot rim

![The volcano with faint diagonal halftone dots and an orange glow along its edges, with the Layer Effects drawer open on Inner Glow](07-halftone-rim-glow.webp)

1. [[Ctrl]]-click the **Volcano** thumbnail in the Layers panel to select its shape, then add a layer called `Volcano Dots`.
2. Set the **Gradient** tool's stops to white and `#3A3A3A` only, removing the middle stop, then drag from the crater lip to the bottom of the canvas. Deselect.
3. Choose **Filter → Halftone…**, set **Dot Size** `10`, **Angle** `45` and **Softness** `0.6`, and click **Apply**.
4. Set the layer to **Multiply** at `45%`.
5. Select **Volcano**, open its effects and tick **Inner Glow**. Set the colour to `#FF7A1A`, **Size** `44`, **Spread** `8` and **Opacity** `85`.

The dots give the rock a printed texture instead of digital noise, and the
glow makes it look lit from the lava and the burning sky.

## Fill the crater with lava and tuck it behind the rim

![An elliptical selection of hot yellow lava in the crater mouth, with its layer dragged below the Volcano layer](08-lava-pool-behind-rim.webp)

1. Add a layer called `Crater Lava`.
2. With the **Elliptical Marquee**, drag a flat oval across the crater mouth, a little wider than the lip and about 60 px tall.
3. Set the **Gradient** tool to **Radial** with stops `#FFF4B0`, `#FFE066` at about 45%, `#FF7A1A` at about 80% and `#C2261C`. Drag from the middle of the oval to its right end.
4. In the Layers panel, drag the **Crater Lava** row by its grip down below **Volcano**. The front lip of the cone now hides the bottom half of the pool.
5. Deselect, then give the layer an **Outer Glow** in `#FF7A1A` with **Size** `70`, **Spread** `10` and **Opacity** `90`.

## Paint tapering lava rivers

![Glowing yellow lava rivers running from the crater lip down both slopes, thinning to points](09-lava-rivers.webp)

1. Select **Volcano Dots** and add a layer called `Lava Rivers` above it.
2. Pick the **Brush**, set the colour to `#FFE066`, **Hardness** `85` and **Opacity** `100`.
3. Click **Open brush presets** and set **Taper** to `380` on the **Shape** tab. Taper is a distance in pixels, so each stroke thins to nothing over about 380 px.
4. Paint four wavering rivers from the crater lip down the slopes: a main one on each side at **Size** `16` and `12`, and a thinner branch off each at `7` and `5`.
5. Add an **Outer Glow** in `#FF5A1A`, **Size** `22`, **Opacity** `85`.

## Raise a steam plume and curl it with Liquify

![A soft white plume rising from the crater into a mushroom-shaped head, with the Liquify panel open on Twirl CCW](10-liquify-plume.webp)

1. Select **Rays** and add a layer called `Steam Plume`, so it sits behind the ridges and the volcano.
2. With the **Lasso**, draw a column that rises narrow from the crater and swells into a wide, rounded head about a third of the way down the poster.
3. Choose **Select → Feather…**, set it to `60` and apply.
4. Choose **Filter → Clouds…** with **Scale** `3`. Deselect and set the layer to **Screen**.
5. Choose **Filter → Liquify…**. Set **Mode** to **Bloat**, **Brush Size** `320` and **Pressure** `50`, and click once in the middle of the plume's head to puff it out.
6. Switch **Mode** to **Twirl CCW** and make a small circular drag on the left side of the head, then switch to **Twirl CW** and do the same on the right. Click **Apply**.

The head of the plume will glow behind the vulture's body like a backlight.

## Open the reference photo in the drawer

![The Reference drawer floating beside the canvas with the full turkey vulture photo loaded](11-reference-drawer.webp)

Click **Reference** in the panel toolbar on the far right, click the drop
zone, and pick the uncropped vulture photo. The drawer floats beside the
canvas while you work. You'll keep coming back to it to check what the head
and wings really look like when you paint over the cut-out.

## Drop in the photo and knock out the sky

![The cropped vulture photo on the canvas with the white sky around the bird selected by the Magic Wand](12-magic-wand-sky.webp)

1. Select **Lava Rivers**, then drag your cropped vulture photo onto the canvas. Lopsy fits it to the canvas width on a new layer. Rename the layer `Vulture`.
2. Press [[Ctrl+D]] to drop the automatic selection.
3. Pick the **Magic Wand**, set **Tolerance** to `40`, keep **Contiguous** on, and click the white sky.
4. Choose **Select → Grow…** and grow it by `2`. That eats the thin dark fringe a cut-out photo leaves around its edges.
5. Press [[Delete]], then deselect.

## Scale, tilt and lift the vulture into the sky

![The vulture selected with transform handles, enlarged and rotated so its right wing climbs, its wingtips running past both edges of the canvas](13-rotate-vulture.webp)

1. [[Ctrl]]-click the **Vulture** thumbnail to select the bird and switch to the **Move** tool ([[V]]).
2. Hold [[Ctrl]] and drag the bottom-right corner handle outward to make the bird about a quarter bigger.
3. Drag the round rotation handle off the top-right corner to turn the bird about 10° anticlockwise, so its right wing climbs.
4. Drag from the body to move the bird up until it is centred on the middle guide, roughly a third of the way down. The wingtips should run off both edges. That's on purpose.
5. Press [[Ctrl+D]] to commit.

If the placement doesn't feel right, [[Ctrl+Z]] steps back through the move,
the rotation and the scale one at a time.

## Turn the photo into a painting

![The vulture with flattened, painterly feather colours and a thin orange rim light, with the Layer Effects drawer open on Inner Glow](14-painted-vulture.webp)

1. With **Vulture** selected, choose **Filter → Oil Paint…** with **Radius** `3` and **Sharpness** `1.5`.
2. Choose **Filter → Cel Shading…** with **Color Levels** `6` and **Edge Strength** `20`. Keep the edge strength low or the feathers turn to noise.
3. Choose **Filter → Hue/Saturation…** with **Hue** `-8` and **Saturation** `25` to warm it up.
4. Add an **Inner Glow** in `#FF7A1A`, **Size** `8`, **Opacity** `55`, so the edges pick up light from below.

## Paint a head you can read

![The poster with a small painted red head and pale beak now sitting between the vulture's shoulders, the Head Paint layer selected](15-painted-head.webp)

At poster size the photo's head is a blur of a few pixels. Paint a simple one
over it. Zoom in on the head ([[Ctrl+=]]) while you work.

1. Add a layer called `Head Paint`.
2. With the **Elliptical Marquee**, drag a small oval just covering the head. Set the foreground colour to `#9A2430` and choose **Edit → Fill**.
3. With the **Lasso**, draw a short, hooked beak hanging from the lower middle of the head. Set the colour to `#CDB98E` and fill it.
4. Pick the **Dodge** tool, set **Exposure** `20` and **Size** `10`, and brush once across the crown to give it a highlight.
5. With the **Brush** at **Size** `4` in `#3A0810`, draw two short brows slanting down towards the middle, so they make an angry V over where the eyes go.
6. Give the layer a `2` px **Stroke** in `#16081C`.

## Add glowing eyes and a motion trail

![The vulture with two yellow eyes glowing red, and a faint vertically blurred copy of the bird behind it](16-eyes-swoop-trail.webp)

1. Add a layer called `Eye Glow`. With the **Brush** at **Size** `6`, **Hardness** `100` and `#FFE066`, click once for each eye just under the brows.
2. Give it an **Outer Glow** in `#FF3B1A`, **Size** `24`, **Spread** `25`, **Opacity** `100`.
3. Select **Vulture** and choose **Layer → Duplicate Layer**. Rename the copy `Swoop Trail` and drag its row below **Vulture**.
4. Choose **Filter → Motion Blur…** with **Angle** `90` and **Distance** `90`, and set the layer to `55%`.

## Paste a circling flock

![A small flipped copy of the vulture selected with transform handles in the upper left of the sky](17-paste-flock.webp)

1. [[Ctrl]]-click the **Vulture** thumbnail and press [[Ctrl+C]].
2. Select **Lava Rivers** and press [[Ctrl+V]]. The copy lands in place above **Lava Rivers**, so it sits behind the big bird, and Lopsy switches to the **Move** tool with it selected. Rename it `Flock Left`.
3. Click **Flip Horizontal** in the options bar. Then hold [[Ctrl]] and drag the bottom-right corner inward until the bird is about a sixth of its size.
4. Drag it up into the sky on the left, and deselect.
5. Repeat steps 1 to 4 for a second bird: copy **Vulture** again, select **Lava Rivers** again before pasting, name it `Flock Right`, skip the flip, shrink it to about an eighth of its size and put it on the upper right.
6. Repeat once more for `Flock Far`: flipped, about a tenth of the size, high in the middle.

## Group the flock and push it into the haze

![The three small vultures framed by one set of transform handles as a group, darker and slightly transparent](18-flock-group.webp)

1. Click **Flock Left**, [[Shift]]-click **Flock Far**, and choose **Layer → Group Layers**. Rename the group `Flock`.
2. Click the group's sparkle (effects) button to open its drawer, click **Add Adjustment**, choose **Hue / Saturation**, and set **Saturation** `-40` and **Lightness** `-30`.
3. Set the group's opacity to `70%`.
4. With the **Move** tool, drag the group a little down and to the right. All three birds move together.
5. One last touch on the big bird: select **Swoop Trail** and, still on the **Move** tool, press [[Shift+Up]] four times to lift it 40 px, so the blur streaks out above the wings.

The darker, smaller, see-through birds read as far away, which makes the big
one feel even closer.

## Lasso two searchlight beams

![Two long, thin wedge-shaped lasso selections rising from the left side of the crater lip, one up to the top left and one up to the top right](19-searchlight-lasso.webp)

1. Select **Steam Plume** and add a layer called `Searchlights`.
2. With the **Lasso**, draw a long, thin wedge from a point on the left of the crater lip up past the left side of the bird's body.
3. Hold [[Shift]] and draw a second wedge from the same point, leaning right past the bird. Shift adds it to the selection.
4. Set the colour to `#FFE7A3`, choose **Edit → Fill**, deselect, and choose **Filter → Gaussian Blur…** with **Radius** `5`.
5. Click **Add Mask**. Set the **Gradient** tool back to **Linear** with just a white and a black stop, and drag on the mask from just under the bird up to near the top of the beams, so they fade before their tips.
6. Set the layer to **Screen** at `75%`.

## Park a jeep on the crater lip

![A tiny ink jeep silhouette on the left of the crater rim with a glowing headlight where the searchlight beams start](20-jeep-headlights.webp)

1. Select **Volcano Dots** and add a layer called `Jeep`.
2. With the **Lasso**, draw a small boxy jeep side-on, about 55 px long, where the beams start: flat bed, a raised cab, and a short bonnet. Set the colour to `#16081C` and fill it.
3. Pick the **Shape** tool, set its mode to **Ellipse** with an ink fill, and drag two small wheels under it.
4. Add a layer called `Headlights`. With the **Brush** at **Size** `5` in `#FFE066`, click once on the front of the jeep, and give it an **Outer Glow** in `#FFE7A3`, **Size** `14`, **Spread** `20`.

The jeep is tiny next to the bird. That's the point: it gives the monster
its size.

## Set the title

![The words CRATER and VULTURES in heavy rounded yellow capitals stacked over the volcano](21-title-type.webp)

1. Select **Eye Glow** so the new text lands above the artwork. Pick the **Text** tool, set the font to **Bowlby One SC**, **Size** `150`, **Align** **Center**, and the colour `#FFE066`.
2. Click on the centre guide a little below the horizon guide, type `VULTURES` and press [[Tab]] to commit.
3. Select **Eye Glow** again before changing any settings. With a committed text layer selected, the options bar restyles that layer instead of setting up the next one. You'll do this before every new piece of text.
4. Set **Size** to `190`, click on the centre guide just above the horizon guide, type `CRATER` and press [[Tab]].

Set the lower line first. Clicking inside an existing text box edits that
text, and VULTURES' box reaches up into the space above it.

## Give the title an outline, an extrusion and a hot face

![CRATER VULTURES with an ink outline, a hard dark red offset shadow and a gradient from pale yellow at the top of each word to orange at the bottom](22-title-face.webp)

1. Select **CRATER** and add a **Stroke** of `7` px in `#16081C`.
2. Add a **Drop Shadow** in `#5A0F1E` with **Offset X** `9`, **Offset Y** `13`, **Blur** `0`, **Spread** `4` and **Opacity** `100`. With no blur it reads as a solid extruded side.
3. Click **Copy effects** at the top of the drawer, select **VULTURES**, open its effects and click **Paste effects**.
4. Add a layer called `Title Face`. [[Ctrl]]-click the **CRATER** thumbnail, select **Title Face**, and drag a linear gradient of `#FFF1A6`, `#FFC23A` and `#F0602A` from the top of the letters to the bottom.
5. [[Ctrl]]-click the **VULTURES** thumbnail, select **Title Face** again and drag the same gradient down that word. Deselect.

The text layers underneath keep the outline and the shadow. The face layer
paints the gradient exactly inside each word.

## Group the title and tilt it upward

![The title group framed by transform handles and rotated a few degrees so it rises to the right](23-tilt-title.webp)

1. Click **CRATER**, [[Shift]]-click **Title Face**, and choose **Layer → Group Layers**. Rename it `Title`.
2. With the **Move** tool, drag the rotation handle off the top-right corner to turn the whole group about 4° anticlockwise.

The words stay live text, so you can still fix a typo later.

## Add the studio credit and tagline

![RIMROCK PICTURES PRESENTS in small spaced capitals at the top, and below it the script tagline THEY CIRCLE... THEY WAIT... THEY FEED! in cream with a dark shadow](24-tagline.webp)

1. Select **Eye Glow**. With the **Text** tool set to **Leckerli One**, **Size** `50`, centred, in `#F4E6C4`, click on the centre guide just below the top margin and type `THEY CIRCLE... THEY WAIT... THEY FEED!`. Press [[Tab]] and rename the layer `Tagline`.
2. Give it a **Drop Shadow** in `#16081C`, offset `4` and `5`, **Blur** `0`.
3. Select **Eye Glow** again. Set **Fjalla One**, **Size** `24`, colour `#FFE7A3`, click just above the tagline and type `RIMROCK PICTURES PRESENTS`. Press [[Tab]] and rename the layer `Presents`.
4. In the **Text** panel (the **T** button in the panel toolbar on the far right), set **Letter spacing** to `9`.

## Stamp on a Volcano-Rama badge

![A red starburst with a cream outline on the right of the sky, its text IN VOLCANO- RAMA! in three lines, being rotated with the Move tool's handle](25-volcanorama-badge.webp)

1. Select **Eye Glow** and add a layer called `Badge`.
2. With the **Lasso**, draw a starburst about 240 px across on the right of the sky, above the ridges: go round in a circle, zig-zagging out to a point and back in twenty times. Set the colour to `#C8202F`, fill it and deselect.
3. Add a **Stroke** of `5` px in `#F4E6C4` and a **Drop Shadow** in `#5A0F1E`, offset `6` and `8`, **Blur** `0`, to match the title's extrusion.
4. Select **Eye Glow**, pick the **Text** tool with **Bangers**, **Size** `38`, centred, cream, and click in the upper part of the badge. Type `IN`, press [[Enter]], type `VOLCANO-`, press [[Enter]], type `RAMA!`, then press [[Tab]]. Rename the layer `Badge Text`.
5. In the **Text** panel set **Line height** to `0.95`. The text landed below the star, so drag the **Badge Text** row above **Badge**, then nudge it with the arrow keys until it sits in the middle of the star.
6. Select both, choose **Layer → Group Layers**, name it `Volcanorama Badge`, and turn the group about 12° clockwise with the **Move** tool's rotation handle.

## Run the billing block along the bottom

![Two centred lines of tall condensed capitals at the foot of the poster: STARRING DIRK MASON, LANA VOSS, OTTO KREBS, and a smaller credits line](26-billing-block.webp)

1. Click the lock icon on the **Title** group's row. A locked layer can't be clicked into with the Text tool, so your clicks under the title start new text instead of editing it.
2. Select **Eye Glow**. Set **Pathway Gothic One**, **Size** `40`, centred, in `#F4E6C4`, click on the centre guide a little below the title and type `STARRING DIRK MASON  •  LANA VOSS  •  OTTO KREBS`, press [[Tab]] and rename the layer `Starring`. Set **Letter spacing** to `3`.
3. Select **Eye Glow** again. At **Size** `24` in `#EFDDB5`, click just above the bottom margin and type `DIRECTED BY HAL BRENNAN  •  SCREENPLAY BY JUNE OKAFOR  •  FILMED IN SCORCHING LAVACOLOR`, press [[Tab]] and rename it `Credits`. Set **Letter spacing** to `2`.

## Gather the monster into one group

![The Layers panel with a new Monster group holding Swoop Trail, Vulture, Head Paint and Eye Glow](27-monster-group.webp)

Click **Swoop Trail**, [[Shift]]-click **Eye Glow**, and choose **Layer →
Group Layers**. Name the group `Monster`. Now the bird, its painted head,
its eyes and its trail move as one if you want to reposition it, and the
next step can put the border underneath it in one go.

## Frame it, age it and add a vignette

![The finished poster on the canvas with a cream border, the vulture's wingtips breaking over the border on both sides, a fine paper texture over everything and darkened corners](28-border-grain-vignette.webp)

1. Select **Lava Rivers** and add a layer called `Border`.
2. Press [[Ctrl+A]] to select everything, choose **Select → Shrink…** and shrink by `18`.
3. Choose **Select → Inverse** ([[Ctrl+Shift+I]]) so only an 18 px frame is selected.
4. Set the colour to `#F4E6C4`, choose **Edit → Fill** and deselect. Because **Border** sits below the **Monster** group, the wingtips break out over the frame.
5. Select **Tagline** and add a layer called `Paper Grain`. Press [[Ctrl+A]], set the colour to `#808080`, fill, and deselect.
6. Choose **Filter → Texture…**, pick **Rough**, and set **Amount** `45`, **Size** `3` and **Detail** `75`. Set the layer to **Overlay** at `45%`, and drag its row to the very top, above **Title**.
7. Select the **Project** group at the top of the Layers panel, click **Add Adjustment**, choose **Vignette** and set its **Vignette** slider to `-35`.

## Export and save the project

![The reopened project in Lopsy, identical to the finished poster, with Paper Grain and the Title group at the top of the Layers panel](29-save-and-reopen.webp)

Choose **File → Quick Export PNG** to save the poster, and **File → Save
Project** to keep a `.lopsy` with every live layer, effect and text box.
Reopening it with **File → Open Project…** brings everything back exactly as
it was, so you can still change the cast or the tagline later.
