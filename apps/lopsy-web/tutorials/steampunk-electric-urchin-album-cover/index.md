---
title: Design a Steampunk Electric Urchin Album Cover
description: Make a steampunk album cover in Lopsy: a clockwork sea urchin painted with radial symmetry in a riveted brass porthole, with lightning, gears and arched type.
published: 2026-12-15 12:00
updated: 2026-12-15
level: Advanced
duration: 120
tags: album cover, steampunk, radial symmetry, brush, gradients, layer effects, layer masks, text on a path, typography, filters, groups, transforms, shapes
related: steampunk-orrery-movie-poster, steampunk-tattoo-flash-sheet, haeckel-radiolarian-scientific-illustration-album-cover
cover: cover.jpg
coverAlt: Lopsy with the finished Electric Urchin album cover open. A brass clockwork sea urchin sits inside a riveted brass porthole under the arched title ELECTRIC URCHIN, with lightning, verdigris gears, a brass name plaque and a red STEREO stamp. The Layers panel lists Ring Shade, Grain, Title, Subtitle and Catalogue Line.
finished: finished-electric-urchin-album-cover.webp
finishedAlt: The finished Electric Urchin album cover. On a dark brown sunburst background, a riveted brass porthole frames a teal glass window. Inside it, a copper sea urchin with five darker plate bands and a small brass gear at its mouth radiates dozens of tapered brass spines, each tipped with a glowing blue spark. Three lightning bolts leap from the spine tips out through the ring. The words ELECTRIC, in pale blue, and URCHIN, in brass, arc over the porthole under the band name The Cog & Kelp Orchestra. A red STEREO stamp sits in the top right corner. Two teal gears turn in the lower corners, and a brass plaque at the bottom reads Nine Voltaic Ballads from the Brass Deep, Side A, 33⅓ RPM, Cat. No. EU-1887.
project: tutorials/steampunk-electric-urchin-album-cover/58ca9e27ec83/steampunk-electric-urchin-album-cover.lopsy
---

Steampunk takes Victorian engineering and turns it into fantasy: brass and copper, rivets and portholes, clockwork that has no business being alive. This tutorial builds an album cover for **Electric Urchin** by *The Cog & Kelp Orchestra*, an invented band. It shows a mechanical sea urchin seen through a ship's porthole, crackling with stray voltage.

The urchin is a long-spined *Diadema setosum*. Download Diego Delso's photograph [Erizo diadema (Diadema setosum), Ras Muhammad, DD 149](https://commons.wikimedia.org/wiki/File:Erizo_diadema_(Diadema_setosum),_parque_nacional_Ras_Muhammad,_Egipto,_2022-03-27,_DD_149.jpg) from Wikimedia Commons (CC BY-SA 4.0). The 1280 px version is plenty. You'll use it as a tracing guide for the spines, and it stays in the finished piece as a faint texture behind the glass.

Sea urchins are radially symmetric, so the Brush's **Radial Symmetry** does most of the drawing: one stroke paints 32 spines.

Along the way you'll use:

- the Brush's **Radial Symmetry** and mirror symmetry for spines, rivets, gear teeth and screws, with a [[Cmd]]-click to move the centre
- the Brush's **Taper** for spines that thin to a point, and [[Shift]]-click straight lines for lightning
- radial and linear **Gradients**, including ones with transparent stops, drawn inside selections
- the **Elliptical Marquee** with [[Alt]] to subtract, the **Lasso**, and selections from a layer's transparency ([[Cmd]]-click a thumbnail)
- the **Sunburst**, **Smoke**, **Gaussian Blur**, **Bloom** and **Add Noise** filters, including Add Noise run on a layer mask
- layer masks, the **Screen**, **Multiply**, **Overlay** and **Luminosity** blend modes, and layer opacity
- **Drop Shadow**, **Stroke**, **Inner Glow** and **Outer Glow**, with **Copy effects** and **Paste effects**
- the **Shape** tool's rounded rectangles, the **Pen** tool, and type on a path
- **Duplicate**, a [[Cmd]]-corner scale, the rotation handle, groups and arrow-key nudges
- a **Vignette** adjustment on the root group

The palette:

- Backdrop `#4A3322` → `#1E150F` → `#0B0806`, sunburst `#C8963E`, halo `#F0B45A`
- Glass `#2E6B62` → `#163B38` → `#0A1A19`
- Spines `#D9A84E` / `#9E6E2C` / `#C46A35`, back spines `#6B4519`
- Body `#F6D08A` → `#C27B3A` → `#4E2410`, plates `#6A2E12` / `#3E1C0C` / `#FBE2A6`
- Ring brass `#F7DE9C` → `#B9822F` → `#5E3A12` → `#D9A84E` → `#8A5A22` → `#F2D08A`, rivets `#EBC77A`
- Sparks `#C8F8FF` / `#EFFDFF`, spark glow `#3FD4FF`, lightning glow `#36C8FF`
- Verdigris `#2F5D52`, worn edge `#A8803C`
- Title brass `#F2C46A`, title blue `#9FF1FF`, cream `#EADBB4`
- Plaque `#21150C`, stamp red `#D23B2A`

Those are the main colours. The shadow, glow and outline colours for each layer effect are given in the steps.

> **Tip:** The porthole is centred at **750, 740**, slightly above the middle of the canvas. Most shapes here are circles around a known centre. To draw a circle of a given radius with the **Elliptical Marquee**, start the drag that many pixels up and left of the centre and stop the same distance down and right. The **Info** panel shows the pointer position and the selection's size (twice the radius) while you drag. Or open the project with the **Follow along** button and trace over it.

> **Tip:** Whenever a step says to *fill* a selection with a colour, set the foreground to that colour and choose **Edit → Fill**.

## Create the canvas and backdrop

![A 1500 by 1500 canvas filled with a dark brown radial gradient that is slightly lighter in the middle](01-radial-gradient-backdrop.webp)

Open [Lopsy](/). In the **New Document** dialog, set **Width** and **Height** to `1500` and click **Create**.

Select **Background** and pick the **Gradient** tool. Set **Type** to **Radial**, click **Advanced…** and give it three stops: `#4A3322` at the left, `#1E150F` just past the middle and `#0B0806` at the right. Drag from the porthole centre (750, 740) out past the right edge of the canvas. Most of this will be covered later, but the warm centre still shows round the edges of the cover.

## Paint sunburst rays

![The Sunburst dialog with 36 rays previewing in brass over the dark backdrop](02-sunburst-rays.webp)

Select **Layer 1** and rename it `Sunburst` (double-click its name). Set the foreground to `#C8963E` and choose **Filter → Sunburst…**. Set **Rays** to `36`, **Length** to `95`, **Width** to `38`, **Fade** to `75`, **Softness** to `35` and **Center Y** to `48`. That's 48% of the way down the canvas, close to the porthole centre, so the rays fan out from behind the porthole rather than the middle of the canvas. Turn on **Preview** to check, then click **Apply**.

Open the layer's effects drawer (the sparkle button on its row), set the blend mode to **Screen** and set the layer opacity to `22%`. You'll lower it to 14% at the end.

## Add a warm halo

![A soft warm glow brightening the centre of the sunburst, on a Halo layer set to Screen at 40%](02b-warm-halo.webp)

Add a layer named `Halo`. Pick the **Gradient** tool, set **Type** to **Radial** and open **Advanced…**. Give it three stops: `#F0B45A` at the left, `#B06A24` in the middle and the same brown at the right. Then make two of them see-through. Click the middle stop and drag the opacity strip under the colour picker to about 35%. Click the right stop and drag its opacity all the way to 0. You'll set stop opacity the same way for several more gradients.

Drag from the porthole centre out about 700 px. Set the layer to **Screen** at `40%`. It's a soft warm glow behind where the porthole will go.

## Raise some steam

![The Smoke dialog previewing wisps of pale smoke across the whole canvas](03-smoke-filter.webp)

Add a layer named `Steam` and choose **Filter → Smoke…**. Set **Scale** to `5` and **Turbulence** to `70`. Smoke picks a new random pattern every time it previews, so click the **Regenerate** button until you like the wisps, then **Apply**. Set the layer to **Screen** at `45%`.

## Fade the steam out towards the top

![The Steam layer's mask is being edited: the canvas shows the blue mask overlay and the Layers panel shows a black-to-white mask thumbnail](04-steam-layer-mask.webp)

Steam should gather at the bottom of the cover, not cloud the title. Click **Add Mask** at the bottom of the Layers panel. The new mask is the one you're painting on now.

Pick the Gradient tool, set **Type** to **Linear** and make the stops black and white. Drag from about a third of the way down the canvas (y 450) to near the bottom (y 1450). Black hides, so the steam is gone at the top and fully there at the bottom.

## Draw the porthole glass

![A circular marquee filled with a teal radial gradient in the middle of the canvas](05-porthole-glass.webp)

Add a layer named `Glass`. Pick the **Elliptical Marquee** and draw a circle of radius 405 around the porthole centre: from (345, 335) to (1155, 1145), an 810 px selection. Draw a radial gradient inside it from `#2E6B62` through `#163B38` to `#0A1A19`. Start it a little above and left of centre and drag down to the lower right, so the glass looks lit from the top left. Deselect with [[Cmd+D]].

## Drop in the reference photo

![The urchin photo, shrunk to three quarters of its size with a Cmd-corner drag, still at the top-left of the canvas with its transform handles showing](07-scale-reference-photo.webp)

Drag the downloaded urchin photo from your file browser onto the canvas. It arrives as a new layer at the top left, with its pixels selected and the **Move** tool active. Rename it `Urchin Photo`.

The spines in the photo are too long for the porthole. Hold [[Cmd]] and drag the bottom-right handle up and to the left until the photo is about 950 px square. [[Cmd]] keeps it in proportion, and the top-left corner stays put.

## Centre the urchin in the glass

![The scaled photo at 55% opacity with the urchin's mouth over the centre of the teal glass](08-reference-in-place.webp)

Drag inside the selection to move the photo until the urchin's mouth (the little ball in the middle) sits at the porthole centre. Press [[Enter]] to commit and [[Cmd+D]] to deselect. Lower the layer to `55%` opacity so you can see the glass through it. The photo is only a guide for spine angles and lengths for now.

## Paint the back spines

![Thin dark bronze spines radiating from the centre of the glass in two lengths, painted with 32-segment radial symmetry](09-back-spines-radial-symmetry.webp)

Real urchin spines overlap in layers, so start with a dark row behind everything. Add a layer named `Spines Back` and pick the **Brush**.

1. Click the **Radial Symmetry** button (the snowflake) on the options bar and set **Segments** to `32`.
2. [[Cmd]]-click the centre of the glass to move the symmetry centre there. A [[Cmd]]-click only moves the centre; it doesn't paint.
3. Set **Size** to `7` and **Hardness** to `80`. Click the brush thumbnail to open the **Brushes** window and, on the **Shape** tab, set **Taper** to `270`. That shrinks each spine to nothing over the length of the stroke.
4. Set the foreground to `#6B4519`. Start about 100 px above the centre and drag straight out about 260 px, angled slightly right of vertical. You get 32 spines at once.
5. Lower **Taper** to `190` and paint a shorter stroke a few degrees further round.

## Paint the front spines in three lengths

![Brass spines in three lengths, long brass, medium darker brass and short copper, interleaved in a dense starburst over the photo](10-front-spines-three-lengths.webp)

Add a layer named `Spines`. Keep Radial Symmetry on.

- **Long:** Size `14`, Hardness `90`, Taper `300`, colour `#D9A84E`. Drag from 100 px above the centre straight up to 385 px above it. Each tip lands just inside the glass.
- **Medium:** Size `11`, Taper `235`, colour `#9E6E2C`; Hardness stays at 90. Start 100 px from the centre, halfway between two long spines, and stop about 60 px short of the long tips.
- **Short:** Size `8`, Taper `150`, colour `#C46A35`. Paint two strokes, a quarter and three quarters of the way between neighbouring long spines, each from 100 px out to about 240 px from the centre.

> **Tip:** Press [[Cmd+Z]] three times to step back to the long spines alone and compare, then [[Cmd+Shift+Z]] three times to bring them back. Undo and redo restore the strokes exactly.

## Give the urchin a five-fold body

![A copper dome over the centre of the spines with five dark radial bands and rows of dark and light dots](11-urchin-body-plates.webp)

Real urchins have five-fold symmetry under the spines. Add a layer named `Urchin Body` and draw an elliptical marquee of radius 118 around the centre. Fill it with a radial gradient from `#F6D08A` through `#C27B3A` to `#4E2410`, starting up and left of the centre so the dome catches the light. Deselect.

With the Brush still active:

1. Set **Segments** to `5`, Taper back to `0`, Size `22` and the options-bar **Opacity** to `55%`. In `#6A2E12`, drag from near the centre straight up to the edge of the dome. That paints five darker bands.
2. Set **Segments** to `10`, Opacity `100%`, Size `11`, colour `#3E1C0C`. Click three times up one band (48, 70 and 92 px from the centre) for rows of pores.
3. Size `7`, colour `#FBE2A6`. Click three times up the line halfway between two bands, slightly further out, for the lighter studs.

## Add a gear at the mouth

![A small brass ten-tooth gear with a hole in the middle at the centre of the urchin](12-mouth-gear.webp)

An urchin's mouth is called *Aristotle's lantern*, so here it's clockwork. Add a layer named `Lantern Gear`. Fill a circle of radius 32 with `#C99442`. Deselect. With the Brush at Size `13`, still on 10 segments, drag a short stroke outward from the rim to make ten teeth. Select a circle of radius 10 in the middle and press [[Delete]] to cut the axle hole.

Open the effects drawer and add **Drop Shadow** (Offset 3, 5, Blur 6, Opacity 70), **Stroke** (Width 2, `#3A2410`) and **Inner Glow** (Size 8, Opacity 80, `#FFE7A8`) for a polished bevel.

## Spark the spine tips

![Every long and medium spine tipped with a glowing pale blue dot, the spines now shadowed and outlined](13-spark-tips-and-effects.webp)

Add a layer named `Spark Tips`. Set **Segments** to `32`, Size `10`, Hardness `70` and colour `#C8F8FF`. Click once on the tip of a long spine and once on the tip of a medium spine: 64 sparks. Give the layer an **Outer Glow** of Size 18, Opacity 90 in `#3FD4FF`.

**Give the spines depth.** Select **Spines** and add **Drop Shadow** (Offset 5, 8, Blur 8, Opacity 75) and a 1 px **Stroke** in `#3A2410`. Click **Copy effects** at the top of the drawer, select **Spines Back** and click **Paste effects**.

**Electrify the body.** Finally select **Urchin Body** and add an **Outer Glow** (Size 30, Opacity 55, `#3FD4FF`) so the dome crackles, and an **Inner Glow** (Size 16, Opacity 70, `#2A1206`) to darken its edge.

## Seat the photo behind the glass

![The photo is masked to the circle of glass and set to Luminosity, so the sand and coral show only as faint teal texture behind the spines](15-photo-luminosity.webp)

The reference photo has done its job as a guide, but its sandy texture makes nice murky water. [[Cmd]]-click the **Glass** layer's thumbnail to select its circle, then select **Urchin Photo** and click **Add Mask**. The mask copies the selection, so the photo now stops at the edge of the glass. Deselect, set the blend mode to **Luminosity** and the opacity to `35%`. The photo keeps its light and dark detail but takes the teal of the glass.

## Select the porthole ring

![A ring-shaped selection: a large circle with a smaller circle subtracted from it](16-ring-selection.webp)

Select **Spark Tips** and add a layer named `Porthole Ring` above it. Draw an elliptical marquee of radius 470 (from 280, 270 to 1220, 1210). Then hold [[Alt]] and drag a second circle of radius 402 (from 348, 338 to 1152, 1142). [[Alt]] subtracts it, leaving a ring.

## Fill the ring with brass

![The ring filled with a banded brass gradient running from the top-left to the bottom-right](17-brass-gradient.webp)

Polished metal reads as metal because of its sharp bands of light and dark. Set the Gradient to **Linear** with six stops: `#F7DE9C`, `#B9822F` at 22%, `#5E3A12` at 48%, `#D9A84E` at 70%, `#8A5A22` at 86% and `#F2D08A`. Drag from the ring's top-left to its bottom-right. Deselect.

In the effects drawer, add **Drop Shadow** (Offset 0, 16, Blur 34, Opacity 80), **Inner Glow** (Size 10, Opacity 80, `#3A2006`) and **Stroke** (Width 2, `#1E1206`).

**The inner lip.** Add a layer named `Bezel` (it's a thin ring just inside the brass, visible in the next screenshots). Select a circle of radius 404, [[Alt]]-drag one of radius 386, and fill it with a linear gradient from `#3E2508` through `#C99A4A` to `#2E1A06`, dragged from top right to bottom left. That's the opposite direction to the ring, so the lip looks recessed. Give it an Inner Glow of Size 6, Opacity 70, `#120A02`.

## Shade the ring

![The ring's own shape is selected and a dark radial gradient has been drawn over its lower-right part](18-ring-shade-selection.webp)

Add a layer named `Ring Shade`, then [[Cmd]]-click the **Porthole Ring** thumbnail to select the ring's pixels. Click **Ring Shade** again in the Layers panel so you paint on it. Draw a radial gradient from `#2A1404`, through the same colour at 50% opacity, to fully transparent, starting on the lower-right part of the ring and dragging out about 380 px. Set the layer to **Multiply** at `70%`.

## Add a specular highlight

![The porthole ring with a bright cream highlight across its upper-left quarter and a darker lower-right](19-ring-shine.webp)

Keep the selection. Add a layer named `Ring Shine` and draw a radial gradient from `#FFF6D8` through `#FFE9A8` at 45% opacity to transparent. Centre it on the upper-left of the ring and drag out about 330 px. Deselect and set the layer to **Screen** at `85%`. The highlight and shadow sit on opposite sides, which gives the ring its curve.

## Rivet the ring

![Twenty-four domed brass rivets evenly spaced around the porthole ring](20-rivets.webp)

Add a layer named `Rivets`. On the Brush, set **Segments** to `24`, Size `20`, Hardness `95` and colour `#EBC77A`. Click once at the top of the ring, halfway between its inner and outer edges. You get 24 evenly spaced rivets. Add **Drop Shadow** (Offset 2, 4, Blur 4, Opacity 85) and **Inner Glow** (Size 6, Opacity 75, `#5A3408`) to dome them. Then click the Radial Symmetry button again to turn it off.

## Put a reflection on the glass

![A white crescent drawn with the Lasso along the upper-left inside edge of the glass](21-glass-glare-lasso.webp)

Add a layer named `Glass Glare`. With the **Lasso**, draw a thin crescent following the upper-left inside edge of the glass, then fill it with white. Deselect and run **Filter → Gaussian Blur…** with a **Radius** of `14`. Set the layer to **Screen** at `30%` (you'll raise it to 45% later). It's a subtle curved reflection that makes the glass look domed.

## Draw the lightning

![Three white zigzag lightning bolts with forks, leaping from spine tips out through the ring to the edges of the canvas](22-lightning-bolts.webp)

Add a layer named `Arcs`. On the Brush, check that symmetry is off, set **Taper** to `0`, **Hardness** to `100` and the colour to `#EFFDFF`.

Lightning is a chain of short straight segments that change direction sharply. Set **Size** to `7`. Click on a spark tip, then [[Shift]]-click a run of points that zigzag out through the ring towards the edge of the canvas. Each [[Shift]]-click draws a straight line from the last point. Draw three bolts:

- from the spine tip at 9 o'clock out to the left edge, a little below the middle
- from the tip at 3 o'clock up and out to the right edge
- from the tip at half past four out to the right edge, above the small gear you'll add later

Drop the **Size** to `3` and add two short forks off each bolt, starting partway along it. Keep the bolts clear of the area where the plaque will go at the bottom.

## Make the lightning glow

![The lightning bolts now glow cyan with a soft bloom around them](23-lightning-glow.webp)

Choose **Filter → Bloom…** and set **Threshold** to `10`, **Radius** to `24` and **Intensity** to `200`. On a transparent layer like this, Bloom spreads a soft halo of light around the bright lines. Then add an **Outer Glow** with Size 30, Spread 12, Opacity 100 in `#36C8FF`.

## Cut out a verdigris gear

![A teal disc with a ring-shaped marquee inside it, ready to cut the windows between the hub and the rim](24-gear-window-marquee.webp)

The gears sit behind the porthole, so select **Steam** first. Then add a layer named `Gear Large`.

1. Fill a circle of radius 200 centred on (330, 1150) with `#2F5D52`.
2. Select a circle of radius 144 on the same centre, then [[Alt]]-drag one of radius 60 to subtract the hub. Press [[Delete]] to cut the window ring.
3. Deselect. Pick the Brush, turn on Radial Symmetry with `18` segments and [[Cmd]]-click the gear's centre to move the symmetry centre there. At Size `26`, Hardness `100`, drag a short stroke from just inside the rim outward for 18 teeth.
4. Set **Segments** to `5` and **Size** to `24`, then drag from the hub to the rim for five spokes.
5. Select a circle of radius 18 in the middle and press [[Delete]] for the axle hole. Turn Radial Symmetry off.

## Age the gear

![The finished teal gear with a pale inner bevel, a worn brass edge and a drop shadow, in front of the steam](25-verdigris-gear.webp)

Verdigris is the green crust on old brass. To show bare brass worn through at the edges, add **Inner Glow** (Size 7, Opacity 85, `#8FC9B6`), **Stroke** (Width 3, `#A8803C`) and **Drop Shadow** (Offset 6, 10, Blur 18, Opacity 70). Then run **Filter → Add Noise…** with **Amount** `8` and **Mono** for a cast-metal grain.

## Duplicate it as a smaller gear

![A copy of the gear scaled to just over half size and turned by its rotation handle, with the transform box tilted](26-rotate-small-gear.webp)

Press [[Cmd+J]] to duplicate the layer and rename the copy `Gear Small`. Pick the **Move** tool, then [[Cmd]]-click the copy's thumbnail to select its pixels. The transform handles appear around it.

1. Hold [[Cmd]] and drag the bottom-right handle in until the gear is about 55% of its size.
2. Drag the round rotation handle just outside a corner to turn it by about 10°, so its teeth don't line up with the big gear's.
3. Drag the gear down to the bottom-right corner of the canvas, centred around (1290, 1300). Press [[Enter]] and deselect.

Select **Gear Large** and, with the Move tool, drag it down and left by about 80 and 120 px. It's easier to draw a gear whole and then slide it into the corner than to draw it half off the canvas.

## Group the gears

![Both gears grouped as Gearwork at 75% opacity, with the group's transform box spanning the bottom of the canvas](27-gearwork-group.webp)

[[Cmd]]-click **Gear Small** in the Layers panel so both gears are selected, then press [[Cmd+G]] and rename the group `Gearwork`. With the group selected and the Move tool active, press [[Shift+Left]] twice. Both gears move 20 px left together, which gives the big gear a slightly bolder crop. Set the group's opacity to `75%` to push the gears back behind the porthole.

## Draw an arc for the title

![A blue Pen path arcing over the top of the porthole, with handles pulled out of its three anchors](28-title-arc-path.webp)

The title will follow the curve of the porthole. Select **Arcs**, so the next layers land above it, and pick the **Pen** tool. You'll draw an arc of about 150°, from 10 o'clock to 2 o'clock, on a circle of radius 528 around the porthole centre:

1. Press on the left end, at about (240, 603), and drag up and to the right along the curve to pull out a handle about 240 px long.
2. Press at the top, at (750, 212), and drag straight right by the same amount.
3. Press on the right end, at about (1260, 603), and drag down and to the right along the curve.

Click the ✓ **Commit path** button on the options bar. The path is added to the **Paths** panel as **Path 1** without being stroked.

## Set the title on the path

![ELECTRIC URCHIN in Rye, brass coloured, following the arc over the porthole](29-title-on-path.webp)

Pick the **Text** tool. Choose the font **Rye**, set **Size** to `82` and the colour to `#F2C46A`. Click in an empty spot above the porthole, type `ELECTRIC URCHIN` and press [[Tab]] to commit. Rename the layer `Title`.

With the title layer selected, set the options bar's **Path** to **Path 1** and **Align** to **Center**. The letters wrap round the arc, centred with equal space at each end. In the **Text** panel set **Letter spacing** to `2`.

## Colour the first word

![The title in editing mode with the commit and cancel buttons showing, ready to recolour the first word](30-select-electric.webp)

Click inside the title to edit it. Press [[Home]], then [[Shift+Right]] eight times to select `ELECTRIC`. Click the **Text color** swatch on the options bar and enter `#9FF1FF`. Press [[Esc]] to close the picker and [[Tab]] to commit. The first word turns spark blue and `URCHIN` stays brass.

> **Tip:** Use the **Text color** swatch, not the Color panel. Changing the foreground in the Color panel while editing recolours the whole text, even with a word selected.

## Give the title some weight

![The arched title with a dark outline, a drop shadow and a faint blue glow](31-title-effects.webp)

Add a **Stroke** (Width 4, `#24140A`), a **Drop Shadow** (Offset 0, 8, Blur 12, Opacity 80) and a faint **Outer Glow** (Size 18, Opacity 22, `#36C8FF`). Keep the glow low so the title doesn't compete with the urchin.

## Add the band name

![The band name in cream small caps centred across the top of the cover on a vertical guide](32-band-name.webp)

Click the top ruler at `750` to drop a vertical guide down the centre.

Select a non-text layer such as **Arcs** first. With a text layer selected, changing the Text tool's settings would restyle that layer.

Set the font to **IM Fell English SC**, **Size** `42`, **Align** **Center** and the colour to `#EADBB4`. Click on the guide at y 70 and type `The Cog & Kelp Orchestra`. The font sets the lower-case letters as small capitals. Press [[Tab]], rename the layer `Band Name` and set **Letter spacing** to `8` in the Text panel. The tops of the capitals land about 80 px from the top edge.

## Draw the name plaque

![A dark rounded rectangle with a brass outline at the bottom of the cover, centred on the guides](33-plaque-shape.webp)

Give the cover equal margins at the top and bottom. The band name's capitals start 80 px from the top, so the plaque should end 80 px from the bottom. A 144 px tall plaque is then centred on y 1348. Click the left ruler at `1348` for a horizontal guide.

Add a layer named `Plaque` and pick the **Shape** tool. Set **Shape** to **Rectangle** and **Corner Radius** to `22`. Click the **Fill** swatch and enter `#21150C`. Click the **Stroke** swatch's dash to add a stroke, enter `#D9A84E`, and set **Width** to `5`. Shapes grow from where you press, so press where the guides cross (750, 1348). Drag out to (1120, 1420), which gives a 740 by 144 px plaque.

Add **Drop Shadow** (Offset 0, 10, Blur 20, Opacity 75) and **Inner Glow** (Size 14, Opacity 60, `#7A4E1C`). **A sheen on the plaque.** Add a layer named `Plaque Sheen`, [[Cmd]]-click the **Plaque** thumbnail and select **Plaque Sheen** again. Draw a linear gradient from `#FFE7B0` at 50% opacity to transparent, from the top edge of the plaque to just below its middle. Deselect and set it to **Screen** at `40%`.

## Screw it on

![Four brass screw heads in the corners of the plaque, painted with one click using horizontal and vertical symmetry](34-plaque-screws.webp)

Add a layer named `Plaque Screws` and pick the Brush. Turn on both **Symmetry Vertical** and **Symmetry Horizontal** on the options bar, then [[Cmd]]-click the centre of the plaque (750, 1348) to move the mirror axes there. With Size `13`, Hardness `95` and colour `#EBC77A`, click once near the plaque's top-left corner. The mirrors put a screw in all four corners. Turn both mirrors off again and give the screws a smaller version of the rivets' effects: **Drop Shadow** (Offset 1, 2, Blur 2, Opacity 85) and **Inner Glow** (Size 4, Opacity 75, `#5A3408`).

## Set the plaque copy

![The plaque reading Nine Voltaic Ballads from the Brass Deep in cream italic, with SIDE A, 33⅓ RPM and CAT. No. EU-1887 in brass typewriter type below](35-plaque-copy.webp)

Pick the Text tool, choose **IM Fell English** in **Italic** at Size `36`, colour `#EADBB4`, Align **Center**, and set **Letter spacing** to `1`. Click on the guide inside the upper half of the plaque and type `Nine Voltaic Ballads from the Brass Deep`. Press [[Tab]] and rename the layer `Subtitle`.

Select **Plaque Screws** again so you don't restyle the subtitle. Switch to **Special Elite**, Style **Normal**, Size `20`, colour `#D9A84E`. Click below the subtitle and type `SIDE A  ·  33⅓ RPM  ·  CAT. No. EU-1887`, with two spaces around each dot. Commit, rename it `Catalogue Line` and set its Letter spacing to `3`.

To seat both lines, select each layer, switch to the Move tool and use the arrow keys to nudge it. Centre the subtitle a little above the plaque's middle (y 1328) and the catalogue line in its lower third (y 1380). That leaves even margins above and below the pair, and the italic descenders stay well inside the plaque.

## Stamp it STEREO

![A red double-bordered STEREO stamp grouped and being rotated a few degrees anticlockwise in the top-right corner](36-rotate-stereo-badge.webp)

Old records carried a STEREO stamp in the corner. Select **Plaque** and add a layer named `Badge Frame`. With the Shape tool still on Rectangle, set **Corner Radius** to `10`, click the Fill swatch and **Remove fill**, then set the stroke to `#D23B2A` at Width `5`. The frame is a 250 × 84 px box centred in the top-right corner, about 85 px in from the right edge. Shapes grow from the press point, so press at its centre (1290, 125) and drag out to (1415, 167). For a thinner inner rule on the same layer, set Corner Radius `6` and Width `2`, then drag from the same centre to (1404, 156).

Pick the Text tool and set **Special Elite**, Size `34`, Letter spacing `8`, colour `#D23B2A`, Align Center. Click inside the frame, type `STEREO`, press [[Tab]] and rename the layer `Badge Text`. With the Move tool, nudge it with the arrow keys until it's centred in the frame.

[[Cmd]]-click **Badge Frame** so both layers are selected, press [[Cmd+G]] and name the group `Stereo Badge`. With the Move tool, drag the group's rotation handle to turn it about 8° anticlockwise, then press [[Enter]].

## Wear the ink

![The STEREO stamp after its group mask has been speckled with noise, so the red ink looks slightly worn](37-worn-ink-mask.webp)

Rubber stamps never print perfectly. With the **Stereo Badge** group selected, click **Add Mask**. Run **Filter → Add Noise…** with **Amount** `45` and **Mono**. While a mask is being edited, filters write to the mask, so the noise knocks tiny speckles out of the ink rather than adding grey dots to it. Set the group to `90%` opacity.

## Finish with grain and a vignette

![The root Project group's adjustments drawer with a Vignette set to 45, darkening the corners of the cover](38-grain-and-vignette.webp)

A few final touches:

1. Lower **Sunburst** to `14%` so the rays don't fight the porthole, and raise **Glass Glare** to `45%`.
2. Select **Title**, the top layer, add a layer named `Grain` above it and fill it with `#808080`. Run **Add Noise** at `14`, **Mono**, then set it to **Overlay** at `35%`. Mid grey disappears in Overlay mode, leaving just a fine print grain over everything.
3. Select the **Project** group at the top of the Layers panel and click its effects button. The drawer shows the group's adjustments. Click **Add Adjustment → Vignette** and set it to `45` to darken the corners and pull the eye to the porthole.

To hide the title path's outline, pick the Pen tool and click an empty spot of the canvas. That deselects the path and starts a new one; press [[Esc]] to discard the new one. Then choose **File → Quick Export PNG** for the cover, and **File → Save Project** to keep the layers.
