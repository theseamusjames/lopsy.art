---
title: Design an Outsider Art Lighthouse Book Cover
description: Paint a folk-art book cover in Lopsy. Build a striped lighthouse under a jittered sunburst, tile a wave pattern, and letter scripture around the frame.
published: 2026-12-05 15:55
updated: 2026-12-05
level: Advanced
duration: 150
tags: book cover, outsider art, folk art, lighthouse, sunburst, pattern fill, define pattern, mesh warp, lasso, shape tool, layer effects, stroke, outer glow, drop shadow, texture, blend modes, groups, rotate, text
related: outsider-art-pufferfish-monster-movie-poster, outsider-art-thanksgiving-card, noir-rooftop-tango-book-cover
cover: cover.jpg
coverAlt: Lopsy at fit-to-screen zoom showing the finished Lighthouse Gospel book cover. A red and white striped lighthouse stands on a brown rock in a teal sea of cream scallop waves, with mustard rays bursting from its lamp across a cobalt sky. A tilted cream signboard at the top reads LIGHTHOUSE GOSPEL, and a red ribbon at the bottom reads MAREN GALLOWAY. The Layers panel on the right lists the Scripture, Corner Stars, Sky, Beams, Moon, Stars and Sea layers.
finished: finished-lighthouse-gospel.webp
finishedAlt: A portrait book cover painted in a naive outsider-art style on wood-grained board. A cream signboard with a heavy black outline, tilted slightly, carries the title LIGHTHOUSE in red brush lettering over GOSPEL in cobalt blue. Under it a small black pill reads "~ a novel ~". Mustard rays burst out from a glowing lighthouse lamp across a streaky cobalt sky scattered with yellow stars, a few black gulls and a cream moon with a single wide-open blue eye above the words HE WATCHETH. The red and white striped tower has the words KEEP, THE, LAMP and LIT written in its white bands and stands on a dotted brown rock. Below, a teal sea is covered in rows of cream scallop waves, with two small sailboats. A red ribbon banner near the bottom reads MAREN GALLOWAY. A black border frames everything, lettered all the way round with hand-written lines of scripture in cream, with a yellow star in each corner.
project: tutorials/outsider-art-lighthouse-gospel-book-cover/9c0c30da07bf/outsider-art-lighthouse-gospel-book-cover.lopsy
---

Outsider artists such as Howard Finster painted on whatever they had to hand, often plywood and tractor enamel. Their pictures are flat, bright and outlined in black, and every spare inch is filled with hand-written words: scripture, warnings and captions crowding the borders and even the objects themselves. This tutorial borrows that look for the front cover of an imaginary novel called **Lighthouse Gospel**.

The picture is built in plain layers. There's a cobalt sky with a jittered sunburst coming from the lamp, a sea tiled with a scallop pattern you make yourself, and a lighthouse drawn with the Lasso and given a black outline with the Stroke effect. Then come a tilted signboard for the title, a ribbon for the author's name, and a black border lettered with lines from the Psalms and the Gospel of John. A grey texture layer on Overlay makes the whole thing look painted on wood.

You'll make a 1600 × 2400 px cover and use:

- ruler **guides**, the **Rectangular** and **Elliptical Marquee**, the **Lasso** and **Edit → Fill**
- **Filter → Sunburst**, **Filter → Texture…**, **Edit → Define Pattern** and **Edit → Fill with Pattern…**
- [[Cmd]]-click a layer thumbnail, **Select → Inverse** and [[Delete]] to trim one layer to another's shape
- the **Stroke**, **Outer Glow** and **Drop Shadow** effects, with **Copy effects** and **Paste effects**
- the **Shape** tool for rounded rectangles and the **Brush** with [[Shift]]-click straight lines
- copy and paste, **Merge Down**, **Duplicate Layer**, **Flip Horizontal**, and scaling and rotating with the transform handles
- **Group Layers**, rotating a whole group, and **Mesh Warp**
- text in **Permanent Marker** and **Gloria Hallelujah**, the align buttons, and **Rotate 90°** for vertical lines of text
- the **Overlay** blend mode and layer opacity

The palette:

- Board black `#16120E`
- Sky `#1F3F9E`, rays `#F2C230`
- Sea `#13706A`, waves `#EFE6CF`, waterlines `#0B4F4A`
- Tower white `#F4EDD8`, tower red `#CC2F2A`
- Lamp `#FFE27A`, glow `#FFE680`
- Rock `#4A3426`, cream `#F3E7C1`
- Stars `#F6D55C`, eye blue `#2A52B4`
- Ribbon `#CC2F2A` / `#9E2220` / `#5E1210`
- Grain grey `#808080` (Overlay, 35%)

> **Tip:** Positions are given as `x, y` in document pixels. The status bar at the bottom of the window shows where the cursor is, so you can hover to find a spot. Key names are Mac keys. On Windows and Linux, use Ctrl for Cmd. To set a colour exactly, click the foreground swatch and type the hex code into the **#** field of the Color panel.

## Set up the board and the guides

![A tall 1600 by 2400 canvas filled with near-black, with blue guides marking an 80 pixel border all round, the vertical centre and the horizon line](01-frame-and-guides.webp)

Choose **File → New**, set the size to **1600 × 2400** px with a **White** background, and click **Create**.

Drop some guides to work to. Click the top ruler at **80**, **800** and **1520** to place three vertical guides, then click the left ruler at **80**, **1480** and **2320** for three horizontal ones. The outer guides mark an 80 px border all round the cover. The middle vertical guide is the centre line, and the guide at 1480 is the horizon.

Click the `Background` layer, set the foreground colour to `#16120E` and choose **Edit → Fill**. This near-black becomes the painted frame round the picture.

## Fill the sky

![A rectangular marquee running from guide to guide across the top of the canvas, filled with cobalt blue](02-sky-marquee.webp)

Double-click `Layer 1` and rename it `Sky`.

Pick the **Rectangular Marquee** (**M**) and drag from where the top and left guides cross down to where the right guide meets the horizon guide. The marquee snaps to guides, so it lands exactly on the border. Set the foreground colour to `#1F3F9E` and choose **Edit → Fill**.

## Brush the sky with texture

![The Texture dialog with Streaks selected over the blue sky, Amount 24, Size 10, Detail 70, Stretch 5 and Angle 4](03-sky-texture.webp)

Enamel brushed onto board leaves streaks. Press [[Cmd+D]] to deselect and choose **Filter → Texture…**. Click **Streaks** and set:

- **Amount** `24`
- **Size** `10`
- **Detail** `70`
- **Stretch** `5`
- **Angle** `4`

Leave the mode on **Light & Dark** and **Mono**, and click **Apply**. The flat blue now has fine horizontal brush streaks, tilted very slightly.

## Burst rays from the lamp

![The Sunburst dialog previewing 20 mustard rays that radiate from a point a third of the way down the sky, clipped to the sky marquee](04-sunburst-settings.webp)

Click **Add Layer** (the **+** at the bottom of the Layers panel) and name the new layer `Beams`. Drag the same marquee over the sky again, from the top-left guide crossing to the horizon on the right. Sunburst only paints inside a selection, so this keeps the rays out of the sea and the frame.

Set the foreground colour to `#F2C230` and choose **Filter → Sunburst**. The centre of the burst is where the lighthouse lamp will go, a third of the way down the canvas. Set:

- **Rays** `20`, **Length** `80`, **Width** `24`
- **Taper** `0`, **Fade** `0`, **Softness** `4`, **Rotation** `4`
- **Center X** `50`, **Center Y** `34.6` (that's 830 px down, where the lamp will sit)
- **Jitter** `45`, **Seed** `11`, **Opacity** `100`

Tick **Preview** to check it. Jitter shortens each ray by a random amount, so the burst looks hand-cut instead of drawn with a ruler. Click **Apply**.

> **Tip:** Keep the rays fully opaque. Translucent yellow over blue mixes to a muddy grey, so it's better to fade the layer afterwards.

## Soften the rays a little

![Solid mustard rays bursting out from the middle of the cobalt sky, with the Beams layer at 80% in the Layers panel](05-sunburst-beams.webp)

Press [[Cmd+D]] to deselect. In the Layers panel, click the **100%** on the `Beams` row and drag the slider to **80%**. A little of the blue streaking shows through the rays, so they look painted on top of the sky rather than stuck on.

## Make a wave tile

![The teal sea filled in below the horizon, and a small cream ring near the top left of the sky with a rectangular marquee around its top half](06-wave-tile.webp)

The sea is a pattern of scallops, and you'll make the tile yourself.

1. Add a layer called `Sea`. Drag the Rectangular Marquee from the left guide at the horizon to the right guide at the bottom guide, fill it with `#13706A` and press [[Cmd+D]].
2. Add one more layer called `Wave Tile`. Pick the **Elliptical Marquee** and click once in the sky without dragging. The **Elliptical Selection** dialog opens, where you can type the corners of the box the circle fits in. Enter **From** `206, 208` and **To** `314, 316` for a 108 px circle and click **Select**. Fill it with `#EFE6CF` and press [[Cmd+D]].
3. Click again and enter **From** `222, 224` and **To** `298, 300`. That's a 76 px circle with the same centre. Press [[Delete]] to punch it out, leaving a cream ring.
4. Press [[Cmd+D]], switch to the Rectangular Marquee and click once to get the **Rectangular Selection** dialog. Enter **From** `200, 200` and **To** `320, 260`. That box holds the top half of the ring, with its bottom edge running through the ring's middle.

Choose **Edit → Define Pattern**. The selected area is saved as `Pattern 1`. Press [[Cmd+D]], then click **Delete Layer** (the bin icon) to throw the scratch layer away. The pattern stays saved.

## Tile the sea with scallops

![The Pattern Fill dialog with the arch tile selected, Scale 150, Row Stagger 50% and Vertical Offset 30%, previewing rows of staggered cream scallops across the teal sea](07-pattern-fill.webp)

Click the `Sea` layer and drag the Rectangular Marquee over the sea again, guide to guide. Choose **Edit → Fill with Pattern…**, click `Pattern 1` (the arch) and set:

- **Scale** `150`
- **Row Stagger** `50`
- **Vertical Offset** `30`

Tick **Preview**. Row Stagger shifts every other row by half a tile, so the arches sit between the ones above them like fish scales. Click **Apply** and press [[Cmd+D]].

## Draw the rock and the tower

![A lumpy brown rock island sitting on the horizon with a tall cream tapered tower standing on it, reaching up to the centre of the sunburst](08-rock-and-tower.webp)

Add a layer called `Rock`. Pick the **Lasso** (**L**). It draws freehand: hold the mouse down, trace the outline and let go to close it. Trace a lumpy island across the centre line just below the horizon, about 680 px wide, with a bumpy top and a flatter bottom. Fill it with `#4A3426` and press [[Cmd+D]].

Add a layer called `Tower`. With the Lasso, trace a tall tapered tower standing on the rock: about **220 px** wide at the base, narrowing to about **130 px** at the top, and centred on the middle guide. Move the mouse in straight lines between the corners, and the edges come out straight. The top of the tower should sit just under the centre of the sunburst, around `y 960`. Fill it with `#F4EDD8`.

## Paint the stripe bands

![Three slanted red bands drawn across the tower and spilling out past its sides](09-stripe-bands.webp)

Add a layer called `Stripes`. Set the foreground colour to `#CC2F2A`. With the Lasso, draw a band about **90 px** tall that runs right across the tower and well past both sides. Let it rise about **20 px** from left to right, so it looks a bit hand-painted. Choose **Edit → Fill**. Draw two more bands the same way, one in the middle of the tower and one near the bottom, and fill each one.

Don't worry about the overhang. You'll trim it in the next step.

## Trim the stripes to the tower

![Marching ants around the tower and the canvas edge after Select Inverse, with the red bands now ending cleanly at the tower's sides](10-stripes-trimmed.webp)

[[Cmd]]-click the `Tower` layer's thumbnail in the Layers panel. That selects exactly the tower's shape. Choose **Select → Inverse**, so everything *except* the tower is selected. Click the `Stripes` layer and press [[Delete]]. The bands now end cleanly at the tower's edges. Press [[Cmd+D]].

## Build the lantern room

![An elliptical marquee over the top of the tower with its lower half cut away, ready to fill as a red dome above the black gallery and railing](11-dome-selection.webp)

Add a layer called `Lamp`. Drag a Rectangular Marquee from `742, 845` to `858, 937` and fill it with `#FFE27A`. This is the lit glass.

Add a layer called `Lantern` for the black ironwork. The lantern needs a gallery floor just under the glass, a railing round it, and a couple of window bars across the glass.

First, fill a slab a little wider than the top of the tower with `#16120E` for the gallery floor: drag a marquee from about `700, 935` to `900, 967`. Then pick the **Brush** (**B**), set **Size** `8` and **Hardness** `100`. To draw a straight line, click one end and [[Shift]]-click the other.

- Draw the top rail level with the bottom of the glass, about 35 px above the floor and nearly as wide.
- Draw five evenly spaced posts down from the rail to the floor: one at each end, one on the centre guide and one halfway between.
- Draw two upright bars through the glass, splitting it into three panes.

For the dome, use the Elliptical Marquee to drag an oval about **148 × 128 px**, centred on the middle guide at `y 852`. Switch to the Rectangular Marquee, hold [[Alt]] and drag a box over the bottom half of the oval to cut it away.

## Finish the dome and finial

![The finished lantern room: a red dome with a black ball finial, yellow glass behind black window bars, and a black railed gallery on top of the striped tower](12-lantern-ironwork.webp)

Fill the half-oval with `#CC2F2A` and press [[Cmd+D]]. Back on the Brush at size `8`, [[Shift]]-click a short line up from the top of the dome for the finial's pole. Then raise the size to `22` and click once at the top of the pole for the ball.

## Outline everything in black

![The Layer Effects drawer for the Tower layer with Stroke ticked, colour near-black, Width 7 and Position outside, and the tower now outlined](13-stroke-effect.webp)

A heavy black outline is what makes this look like sign paint. Click the effects icon (the sparkle) on the `Tower` row to open the **Layer Effects** drawer. Tick **Stroke**, set the colour to `#16120E`, **Width** `7` and **Position** **outside**.

Click **Copy effects** at the top of the drawer, then close it. Open the drawer for `Rock` and click **Paste effects**, then do the same for `Lantern`. For the `Lantern` layer, select **Stroke** and lower its **Width** to `3`, so the thin bars don't swallow the light behind them.

## Make the lamp glow

![A warm yellow halo glowing round the lantern at the top of the outlined lighthouse, with the History panel listing the Outer Glow edits](14-lamp-glow.webp)

Open the effects drawer for `Lamp`, tick **Outer Glow** and set:

- colour `#FFE680`
- **Size** `63`
- **Spread** `85`
- **Opacity** `100`

The glow is a blur of the layer's shape, so a small shape needs a high Spread to give a halo you can actually see.

## Group the lighthouse

![The whole lighthouse selected as one group with transform handles around it after a test drag to the right](15-lighthouse-group.webp)

Click `Rock`, then [[Shift]]-click `Lantern` to select the five lighthouse layers. Choose **Layer → Group Layers** and name the group `Lighthouse`.

To check it, press **V** for the Move tool and drag the lighthouse sideways. Everything moves together. Press [[Cmd+Z]] to put it back on the centre line, because the rays have to come out of the lamp.

## Paint a watching moon

![A cream moon in the upper right of the sky with a black outline and a single wide-open almond eye with a blue iris and black lashes](16-moon-eye.webp)

Eyes turn up everywhere in visionary folk art. Click `Beams` and add a layer called `Moon`, so the moon sits on top of the rays.

1. With the Elliptical Marquee, hold [[Cmd]] and drag a circle about **210 px** across, centred at `1265, 690`. Fill it with `#F3E7C1`.
2. With the Lasso, draw an almond-shaped eye about **125 × 65 px** in the middle of the moon and fill it with white.
3. Add a circle **44 px** across for the iris, set a little low and to the left so the eye looks down at the lighthouse, and fill it with `#2A52B4`. Add a **20 px** pupil in `#16120E`.
4. With the Brush at size `8` in `#16120E`, draw along the top of the eye for the lid, then [[Shift]]-click five short lashes fanning out above it.

Finally, open the drawer for `Moon` and click **Paste effects** to give it the same black outline.

## Copy, scale and turn a star

![A pasted star with transform handles, shrunk with the corner handle, next to the original larger star in the left of the sky](17-star-paste-scale.webp)

Add a layer called `Stars`. With the Lasso, drag a five-pointed star about **100 px** across in the left of the sky, in one stroke: go out to each point and back in towards the middle before heading to the next point. Fill it with `#F6D55C`.

Drag a Rectangular Marquee round the star and press [[Cmd+C]], then [[Cmd+V]]. The copy is pasted in place on a new layer and Lopsy switches to the Move tool, with the copy selected.

1. Drag the copy to a new spot in the sky.
2. Hold [[Cmd]] and drag a corner handle inward to shrink it without squashing it.
3. Drag the round handle just outside a corner to turn it a little.
4. Press [[Enter]] to commit, then [[Cmd+E]] to **Merge Down** into `Stars`.

## Scatter the stars

![Seven yellow stars of different sizes and angles scattered across the sky on either side of the lighthouse](18-scattered-stars.webp)

Press [[Cmd+V]] again. The clipboard still holds the first star. Move, scale and merge it the same way, until there are about seven stars of different sizes at different angles. Keep them away from the top third of the sky, because the title sign goes there.

Open the effects drawer for `Stars`, click **Paste effects** and lower the Stroke **Width** to `6`. That outline matches the rest but doesn't fill in the small points.

## Draw the title signboard

![A cream rounded rectangle with a thick black outline across the top of the cover, drawn with the Shape tool](19-signboard-shape.webp)

Click the `Lighthouse` group and add a layer called `Signboard`. If the new layer lands inside the group, drag its row by the grip on the left and drop it just above the `Lighthouse` group row.

Pick the **Shape** tool (**U**). In the options bar, set:

- **Shape** to **Rectangle** and **Output** to **Pixels**
- **Fill** to `#F3E7C1` (click the swatch and type the code)
- **Stroke** to `#16120E`, with **Width** `12` and **Corner Radius** `36`

A shape grows out from where you press, so start in the middle. Press on the centre guide about 335 px down. Drag out until the board almost reaches the side guides, leaving a strip of sky on each side, and is about **360 px** tall.

## Letter the title

![LIGHTHOUSE in red brush capitals over GOSPEL in blue, both centred on the cream signboard](20-title-text.webp)

Set the foreground colour to `#CC2F2A`. Pick the **Text** tool (**T**) and click in an empty part of the sky away from the board. Clicking on an existing text layer edits it instead. Set the font to **Permanent Marker** and **Size** to `150`, type `LIGHTHOUSE` and press [[Esc]] to commit. Make a second layer the same way with the colour `#1F3F9E`, **Size** `160` and the word `GOSPEL`.

To seat them on the board:

1. Click `LIGHTHOUSE`, press **V** and click **Align center horizontally** in the options bar.
2. Drag it straight up onto the top half of the board, so the tops of the letters sit about **40 px** below the board's top edge.
3. Do the same with `GOSPEL` on the bottom half, leaving the same gap below its letters.
4. Use the arrow keys to nudge each word 1 px at a time until the space above `LIGHTHOUSE` and below `GOSPEL` look the same.

Give both words a hard shadow. Open each one's effects drawer, tick **Drop Shadow**, and set the colour to `#16120E`, **Offset X** `5`, **Offset Y** `6`, **Blur** `0` and **Opacity** `100`.

## Tilt the whole sign

![The Title group with rotation handles, being turned a couple of degrees counter-clockwise so the board and both words tilt together](21-rotate-title.webp)

Click `Signboard` and [[Shift]]-click `GOSPEL`, choose **Layer → Group Layers** and name the group `Title`. With the group selected and the Move tool active, transform handles appear round the whole sign. Drag the round handle off the top-left corner a little way down, so the right end of the sign lifts. Stop when it has turned about **2–3°** counter-clockwise. Press [[Enter]].

The text layers turn with the board and stay editable. A hand-hung sign is never quite level.

## Add the "a novel" tag

![A small black pill with a yellow outline under the signboard, holding the words "~ a novel ~" in cream handwriting](22-novel-tag.webp)

Click the `Sea` layer and add a layer called `Novel Tag`. It just needs to be above the `Stars` layer and below the `Title` group. With the Shape tool, set **Fill** to `#16120E`, **Stroke** to `#F2C230`, **Width** `5` and **Corner Radius** `42`. Press on the centre guide just under the sign, and drag out and down until the pill is about **420 × 84 px**. The size shows as you drag.

Set the foreground to `#F3E7C1` and make a text layer in **Gloria Hallelujah** at **Size** `60` reading `~ a novel ~`. Centre it with **Align center horizontally**, then drag and nudge it until there's the same gap above and below the letters inside the pill. Give it a **Drop Shadow** in `#16120E` with **Offset** `3`, `3`, **Blur** `0`.

## Draw a sailboat

![A small sailboat on the left of the sea with two cream sails, a black mast, a yellow pennant and a red hull, all outlined in black](23-sailboat.webp)

Click `Sea` and add a layer called `Boat`. The boat goes in the left half of the sea, about 330 px in from the left edge. Trace each part with the Lasso and fill it:

- a tall triangular mainsail in `#F3E7C1`, about **110 px** wide and **170 px** tall, with its upright edge where the mast will go
- a smaller triangular jib on the other side of the mast, in the same cream
- a hull in `#CC2F2A` under the sails: a trapezoid about **250 px** wide at the deck and **175 px** at the keel
- a little triangular pennant in `#F2C230` at the top of the mast

With the Brush at size `9` in `#16120E`, [[Shift]]-click a mast from the pennant down to the deck, and a deck line across the top of the hull. Open the effects drawer and click **Paste effects** for the outline.

## Send a second boat out to sea

![A smaller copy of the boat, flipped to face the other way, being scaled down with its transform handles on the right side of the sea](24-boat-flip-scale.webp)

Press [[Cmd+J]] to **Duplicate Layer**. [[Cmd]]-click the `Boat copy` thumbnail to select its pixels. With the Move tool, click **Flip Horizontal** in the options bar, so this boat sails the other way.

Drag it to the right side of the sea, beyond the rock. Then hold [[Cmd]] and drag a corner handle inward until it's about 60% of the size. Being smaller makes it look further away. Press [[Enter]] and [[Cmd+D]]. If it now touches the rock, drag it a little further right and down, so some sea shows between them.

## Hang the ribbon

![A red ribbon banner across the bottom of the sea, with darker swallow-tailed ends tucked behind it and black outlines](25-ribbon.webp)

Click `Boat copy` and add a layer called `Ribbon`. Draw the back parts first, so the front band can cover their inner ends:

1. With the Lasso, trace a tail on the left: a box about **155 px** wide and **130 px** tall that hangs a little lower than the band will, with a V-shaped notch cut into its outer end. Fill it with `#9E2220`. Trace a mirror image on the right.
2. Trace a small triangle in `#5E1210` at the inner bottom corner of each tail. Its corners are where the band's bottom corner will be, a point about 55 px further in, and the tail's bottom inner corner. These are the folds where the ribbon turns back.
3. Drag a Rectangular Marquee for the main band, about **1100 × 140 px**, centred on the middle guide. Its ends should overlap the inner part of each tail. Fill it with `#CC2F2A`.

Press [[Cmd+D]]. Open the effects drawer for `Ribbon` and click **Paste effects** to give it the black outline.

## Set the author's name

![MAREN GALLOWAY in cream brush capitals centred on the red ribbon, with its transform handles showing](26-author-name.webp)

With `#F3E7C1` as the foreground, click an empty part of the sea and type `MAREN GALLOWAY` in **Permanent Marker** at **Size** `84`. Using the same hand as the title keeps the cover's lettering in one voice.

Centre it with **Align center horizontally**. Drag it onto the band, then nudge it until the capitals sit in the middle of the red, with an even gap above and below. Add a **Drop Shadow** in `#16120E` with **Offset** `4`, `4`, **Blur** `0`.

## Add gulls and pebbles

![The gulls layer selected and being scaled up with its corner handle, with five black M-shaped gulls on either side of the tower and cream pebble dots on the rock](27-gulls-pebbles.webp)

Add a layer called `Gulls` above `Ribbon`. With the Brush at size `10` in `#16120E`, drag five little "M" shapes in the sky around the tower, each a quick drag down-up-down-up. If they look too small at full size, [[Cmd]]-click the `Gulls` thumbnail, press **V** for the Move tool, then drag a corner handle outward with [[Cmd]] held to scale them up about 30%, and press [[Enter]].

For the pebbles, click `Rock` inside the `Lighthouse` group and add a layer called `Pebbles`, so the dots sit on top of the rock. Set the Brush to size `16` in `#F3E7C1` and click a dozen dots over the rock.

## Bend the sea with Mesh Warp

![The Sea layer in Mesh Warp mode with a 4 by 4 grid of handles over the canvas and the Warp, Reset, Preview, Cancel and Apply controls in the options bar](28-mesh-warp.webp)

A perfectly regular pattern looks too machine-made for a folk painting. Click `Sea`, press **V** and click **Mesh Warp** in the options bar. A **4 × 4** grid of handles appears over the canvas. Tick **Preview**.

In the third row from the top, just below the horizon, drag the second handle from the left up about **38 px**, and the third one up about **18 px**. The waves bow gently and the horizon swells a little on the left. Only drag *up*: pulling the sea down would open a gap onto the black board above it. Click **Apply**.

## Write on the tower

![The words KEEP, THE, LAMP and LIT in black handwriting, one in each white band of the striped tower](29-tower-words.webp)

Outsider painters write on the objects themselves. Click `Stripes`, set the foreground to `#16120E`, and make four text layers in **Gloria Hallelujah** at **Size** `44`: `KEEP`, `THE`, `LAMP` and `LIT`. Click in an empty part of the sky for each one, so you don't start editing the previous word.

Centre each word with **Align center horizontally**. Then drag it into its white band, top to bottom, and nudge it until it sits in the middle of the band with room above and below.

## Caption the moon and set the boats in the water

![HE WATCHETH lettered in cream under the moon, and short dark wavy waterlines under both boats' hulls](30-caption-waterlines.webp)

Make one more **Gloria Hallelujah** text layer at **Size** `40` in `#F3E7C1` reading `HE WATCHETH`. Drag it under the moon, centred beneath the eye, and give it a `3`, `3` hard shadow in `#16120E` so it reads over the rays.

The boats look as if they're hovering until they have a waterline. Click `Boat copy` and add a layer called `Waterlines`. With the Brush at size `12` in `#0B4F4A`, drag two short wavy strokes under each hull, the first just touching the bottom of the hull and the second a little lower and shorter.

## Letter the border with scripture

![The border lettered in cream handwriting on all four sides, with the left line running bottom to top and the right line running top to bottom, a yellow star in each corner, and the left line selected with its handles](31-border-scripture.webp)

Click `Background` and set the foreground to `#F3E7C1`. Make four **Gloria Hallelujah** text layers. Start each one by clicking somewhere with no text yet, such as the empty border or the sea:

- `Scripture Top`, size `34`: `+ KEEP YOUR LAMP TRIMMED AND BURNING + PRAISE THE KEEPER OF THE LAMP +`
- `Scripture Bottom`, size `33`: `+ THE LIGHT SHINETH IN DARKNESS + AND THE DARKNESS COMPREHENDED IT NOT +`
- `Scripture Left`, size `46`: `+ THEY THAT GO DOWN TO THE SEA IN SHIPS + THESE SEE THE WORKS OF THE LORD +`
- `Scripture Right`, size `46`: `+ HE MAKETH THE STORM A CALM + SO THE WAVES THEREOF ARE STILL + PSALM 107 +`

Text layers are named after their text, so double-click each one and rename it as shown. Then turn the side lines with the Move tool. Click `Scripture Left` and click **Rotate 90° CCW** in the options bar, so it reads from bottom to top. Click `Scripture Right` and click **Rotate 90° CW**.

Then line each one up in the border:

1. For the left line, click **Align left** and **Align center vertically**, then press [[Right]] until it sits in the middle of the 80 px border (about 14 presses).
2. Do the same for the right line with **Align right** and [[Left]].
3. For the top line, click **Align center horizontally** and **Align top**, then press [[Down]] until the letters are centred in the strip.
4. Do the same for the bottom line with **Align bottom** and [[Up]].

Each line should end just short of the corners. Add a layer called `Corner Stars`, press [[Cmd+V]] to paste the star once more, and drag it into a corner. Shrink it to about 55 px, press [[Enter]] and [[Cmd+E]]. Repeat for the other three corners, then paste the black outline onto the layer.

## Grain the board

![The Layer Effects drawer for the Board Grain layer set to the Overlay blend mode, with the Board Grain layer at 35% at the top of the Layers panel and fine horizontal wood grain across the whole cover](32-board-grain.webp)

Last, make it look painted on wood. Click the `Title` group and add a layer called `Board Grain`. If it lands inside the group, drag it above the `Title` row so it's at the very top of the stack. Fill it with `#808080`.

Run **Filter → Texture…** twice:

1. **Streaks** with **Amount** `45`, **Size** `5`, **Detail** `70`, **Stretch** `14` and **Angle** `0`, for long horizontal grain.
2. **Grain** with **Amount** `20` and **Size** `2`, for fine tooth.

Open the layer's effects drawer, set **Blend** to **Overlay**, and set the layer's opacity to **35%**. Mid-grey disappears in Overlay, so only the light and dark grain shows, in one direction across every colour.

Choose **File → Save Project** to keep the layers. To export the cover, choose **File → Quick Export PNG** or press [[Shift+Cmd+E]].

> **Tip:** Take a last look at the cover at thumbnail size. The title, the lighthouse and the author's name should still read clearly. If the scripture or the rays start to compete with them, lower the opacity of the `Beams` layer.
