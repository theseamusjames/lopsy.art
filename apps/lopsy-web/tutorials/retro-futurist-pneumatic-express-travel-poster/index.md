---
title: Design a Retro-Futurist World's Fair Travel Poster
description: Make a 1950s vacuum-tube train poster in Lopsy, with a sunburst sky, glass tubes, a chrome capsule, perspective, path text and a League Gothic title.
published: 2026-12-29 18:00
updated: 2026-12-29
level: Advanced
duration: 120
tags: retro-futurism, poster, travel poster, mid-century, world's fair, sunburst, gradient, perspective, pattern fill, layer mask, group transform, text on path, pen tool, layer effects, groups, guides, grid
related: retro-futurist-mercury-zenith-movie-poster, retro-futurist-jupiter-space-resort-painting, retro-futurist-book-cover
cover: cover.jpg
coverAlt: Lopsy with the finished Pneumatic Express poster open. A chrome capsule speeds down a glass tube toward a ringed peach dome under a sunburst sky, with the PNEUMATIC title in a navy band at the bottom and the Layers panel on the right
finished: finished-pneumatic-express-poster.webp
finishedAlt: The finished Pneumatic Express travel poster. Under a midnight-teal sky with soft sunburst rays and four-pointed stars, the small line VISIT THE WORLD OF TOMORROW · 1962 runs across the top, and a mustard roundel at the upper right reads COAST TO COAST around the top edge, a big 90 in the middle and MINUTES around the bottom. Two glass tubes sweep down from the upper corners on cream pylons and disappear into a peach dome circled by a mint ring, each through a mint collar. A chrome capsule with a coral stripe, portholes and a red fin races down the left tube trailing air streaks, and a smaller one arrives down the right tube. A cream spire rises beside the dome, a teal and navy skyline with lit windows and a saucer-topped tower stands along the horizon, and striped promenade lines converge toward the dome across a dark plaza. A navy band at the bottom, edged with a coral and a mint rule, holds THE TRANS-CONTINENTAL VACUUM TUBE LINE in small mint capitals, PNEUMATIC in tall cream letters with a red block shadow, and EXPRESS in wide coral capitals between speed lines
project: tutorials/retro-futurist-pneumatic-express-travel-poster/e2fa493bd15c/retro-futurist-pneumatic-express-travel-poster.lopsy
---

In the 1930s and '50s, railways and World's Fairs sold the future with
posters. A. M. Cassandre drew locomotives from track level, all speed and
simple shapes. John Binder's 1939 World's Fair poster used airbrushed
spheres and spires and tall, narrow lettering. In this tutorial you'll make
a poster in that spirit for a made-up vacuum-tube railway, the *Pneumatic
Express*, at 1200 × 1800 px (a 2:3 poster):

- an airbrushed sunburst sky with a ringed dome and a spire
- a skyline made of marquees, with windows filled from a pattern
- a striped promenade put into perspective
- glass tubes on pylons, and a chrome capsule drawn level, then grouped, scaled, rotated and slid into its tube
- a group mask that makes the tubes disappear into the dome
- a navy title band with a block-shadowed headline and a badge whose text follows curved paths

Everything is drawn in Lopsy. No photos are needed.

Along the way you'll use:

- the **Rectangular** and **Elliptical Marquee** and the **Lasso**, adding with [[Shift]], subtracting with [[Alt]] and intersecting with [[Shift+Alt]]
- the **Gradient** tool (linear and radial), **Edit → Fill**, **Define Pattern** and **Fill with Pattern…**
- the Move tool's **Perspective** mode, and scaling, rotating and flipping a whole group
- **Sunburst**, **Bloom**, **Motion Blur**, **Smoke**, **Gaussian Blur** and **Add Noise**
- **Inner Glow**, **Outer Glow**, **Stroke** and **Drop Shadow**, plus **Screen**, **Multiply** and **Overlay** blends
- layer masks on a layer and on a group, **Copy**, **Paste** and **Merge Down**
- the **Brush** with Shift-click lines and **Taper**, and the **Eraser** at low opacity
- guides, the grid with snapping, live text in **League Gothic** and **Michroma**, and text bound to a path drawn with the **Pen**

The palette:

- Sky `#0B2440` → `#1F5C73` → `#F08A5D` → `#FBD38D`
- Dome `#FFF4DE` → `#F6B27E` → `#D2605E`, rim `#7A2E4A`
- Cream `#F6E7C8`, spire shadow `#C99A86`, mint `#9CE6CF`
- Far skyline `#2E6B7A`, near skyline `#12304A`, window light `#FFD58A`
- Plaza `#2A6170` → `#0F2E3E`
- Chrome `#FFFFFF` / `#C3D0D6` / `#7E95A1` / `#34505F`, coral red `#E0533D`
- Title cream `#FFFDF6` → `#F7B98A`, coral `#F08A5D`, mustard `#F2B544`

Keep the **Info** panel open: it shows the pointer's position in document
pixels, which is how positions are given below. Name each layer as you go,
as in the screenshots. Later steps refer to layers by name.

> **Tip:** Shortcuts are written for a Mac. On Windows or Linux use [[Ctrl]] wherever it says [[Cmd]].

> **Tip:** New layers are added just above the layer you have selected. When a step says "click **X**, then add a layer", that's how the new layer lands in the right place in the stack.

## Paint the sky

![A tall document filled with a smooth vertical gradient from midnight navy at the top through teal to coral and a pale apricot band across the lower third](01-sky-gradient.webp)

1. Choose **File → New**, set **Width** `1200` and **Height** `1800`, and click **Create**.
2. Rename **Layer 1** to `Sky` (double-click its name).
3. Pick the **Gradient** tool, set **Type** to **Linear** and click **Advanced…**. Make four stops: `#0B2440` at the left end, `#1F5C73` at 40 %, `#F08A5D` at 78 % and `#FBD38D` at the right end. Click **Done**.
4. Drag straight down from the top edge to y `1240`. That's the horizon. Everything below it stays apricot for now and gets covered by the plaza later.

## Set up the sunburst

![The Sunburst dialog over the canvas with Rays 40, Length 90, Width 45, Fade 80, Softness 20 and the centre set to 65.8 and 61.7 percent](02-sunburst-dialog.webp)

A sunburst behind the main building is the classic World's Fair move. Make
it on its own layer so you can tone it down afterwards.

1. Add a layer called `Rays`.
2. With the **Rectangular Marquee**, select the sky from the top left corner down to the horizon at y `1240`, across the full width. The rays will stop at the horizon.
3. Set the foreground colour to `#FBD38D`.
4. Choose **Filter → Sunburst…** and set **Rays** `40`, **Length** `90`, **Width** `45`, **Fade** `80` and **Softness** `20`. Set **Center X** `65.8` and **Center Y** `61.7`: that puts the burst at (790, 1110), where the dome's centre will be.

## Soften the rays

![The sky now carrying pale rays fanning out from a point low on the right, faint at the top and stronger near the horizon](03-sunburst-rays.webp)

1. Click **Apply**, then press [[Cmd+D]].
2. Open the layer's effects drawer (the sparkle icon on its row) and set the blend mode to **Screen**. Set the layer's opacity to `30 %`.

At full strength the rays fight everything you'll put on top of them. At
30 % they read as light rather than stripes.

## Add the dome

![A round peach dome on the horizon, lit from the upper left, with a darker rose rim separating it from the rays](04-dome.webp)

1. Add a layer called `Dome`. With the **Elliptical Marquee**, drag a circle from (600, 920) to (980, 1300), 380 px across and centred on (790, 1110).
2. In the Gradient tool, switch **Type** to **Radial** and set three stops in **Advanced…**: `#FFF4DE`, `#F6B27E` at 45 % and `#D2605E`.
3. Drag from a little up and left of the centre (about 710, 1020) out to the circle's lower right edge. The off-centre start makes the dome look lit from above.
4. Press [[Cmd+D]]. In the effects drawer, turn on **Inner Glow** with colour `#7A2E4A`, **Size** `28` and **Opacity** `70`. The darker rim stops the peach dome from melting into the peach rays.

## Lasso the spire

![A tall thin cream spire to the left of the dome, its right half in a darker rose, with the lasso outline of the right half still showing](05-spire-lasso.webp)

1. Add a layer called `Spire` and set the colour to cream `#F6E7C8`.
2. Draw the left half with the **Lasso**: from the tip at (520, 470) straight down to (520, 1260), across to (474, 1260) and back up to the tip. Choose **Edit → Fill**.
3. Set the colour to `#C99A86` and lasso the right half: from the tip down to (566, 1260) and back along the centre line. Fill it and deselect.

Two flat tones for the lit and shaded sides are all a spire needs in this style.

## Make a ring marquee

![A thin elliptical ring marquee filled with mint, lying flat across the middle of the dome and sticking out well past both sides](06-ring-marquee.webp)

1. Add a layer called `Ring`.
2. With the **Elliptical Marquee**, drag an ellipse centred on the dome, 640 px wide and 128 px tall (from (470, 1046) to (1110, 1174)).
3. Hold [[Alt]] and drag a second ellipse from the same centre, 584 × 92 px. Alt subtracts it, leaving a ring.
4. Set the colour to mint `#9CE6CF` and choose **Edit → Fill**. Keep the selection.

## Tilt the ring

![The mint ring tilted so its right end is higher, with the rotated transform box and handles around it](07-rotate-ring.webp)

1. Switch to the **Move** tool. Handles appear around the selection.
2. Grab the round rotation handle just outside the top right corner and drag it up and to the left until the ring has turned about 10° counter-clockwise, rising to the right.
3. Press [[Enter]] to commit, then [[Cmd+D]].

## Hide the back of the ring

![The upper half of the dome selected and tinted blue in mask edit mode, with the ring's back half hidden behind the dome](08-ring-mask.webp)

A ring around a planet passes in front of it at the bottom and behind it at
the top. A layer mask hides the part that should be behind.

1. With **Ring** selected, click **Add Mask** at the bottom of the Layers panel.
2. [[Cmd]]-click the **Dome** thumbnail. That loads the dome's shape as a selection.
3. Pick the **Lasso**, hold [[Alt]], and draw a shape that covers everything *below* the ring's tilted centre line. Run it along the line, from the dome's left edge to its right edge, then round underneath the dome. What's left selected is the top half of the dome.
4. Click the ring's mask thumbnail to edit the mask, set the colour to black and choose **Edit → Fill**. The mask edit view tints the hidden area blue.
5. Press [[Cmd+D]] and click the **Ring** row's name to leave mask edit mode.

## Build the far skyline

![A row of rounded-top towers selected as one marquee along the horizon, filled in muted teal behind the dome and spire](09-far-skyline-marquee.webp)

1. Click **Rays**, then add a layer called `Far City`. It sits behind the dome and spire.
2. With the **Rectangular Marquee**, drag a tall rectangle for the first tower, from its top down to just below the horizon (y `1260`). Then hold [[Shift]] and drag the next tower, and the next. Shift adds each one.
3. For each tower's round top, switch to the **Elliptical Marquee**, hold [[Shift]] and drag a flat ellipse as wide as the tower, centred on its top edge.
4. Make nine towers. The exact spacing isn't important, but these give the look in the screenshot (left edge, width, top):
   - near the left edge: x `20` (64 wide, top `1010`), x `100` (46, `1070`), x `160` (84, `950`), x `268` (56, `1090`)
   - behind the dome: x `610` (44, `1030`), x `664` (36, `1100`)
   - on the right: x `930` (66, `990`), x `1010` (46, `1060`), x `1076` (96, `940`)
5. Fill with `#2E6B7A`, deselect, and set the layer's opacity to `75 %` so the skyline recedes.

## Add the near skyline and a saucer tower

![Dark navy blocks at both sides of the horizon and a thin tower topped with a flying-saucer disc and a small dome, all selected as one marquee](10-near-skyline-saucer.webp)

1. Click **Spire**, then add a layer called `Near City`.
2. Using the same Shift-add method, drag three blocks down to y `1270`:
   - one at the far left, 136 px wide with its top at y `1110`
   - a short one next to it, 70 px wide with its top at y `1170`
   - a wide one at the right edge, 206 px wide with its top at y `1080`
3. Add the saucer tower at x `300`:
   - a 28 px wide shaft from y `1085` down to the ground
   - a Shift-added flat ellipse 192 × 36 px centred on the top of the shaft
   - a smaller 80 × 52 px ellipse sitting on top of that
4. Fill with `#12304A` and deselect.

Leave the area just in front of the dome empty. A building overlapping it
would muddle which is nearer.

## Define a window pattern

![The Pattern Fill dialog showing a single pale window tile, 28 by 34 pixels, with Scale 100 and the stagger and offset sliders at 0](11-window-pattern.webp)

Hundreds of windows are a job for a pattern, not a brush.

1. Add a layer called `Window Tile`. Zoom right into the top left corner.
2. Select a small rectangle from (9, 9) to (19, 23) and fill it with `#FFD58A`.
3. Select from (0, 0) to (28, 34) and choose **Edit → Define Pattern**. The transparent margin around the window becomes the gap between windows.
4. Deselect and delete the **Window Tile** layer with the trash button.
5. Add a layer called `Windows`. [[Cmd]]-click the **Near City** thumbnail, then choose **Select → Shrink…** and enter `10`, which keeps the windows off the building edges.
6. Choose **Edit → Fill with Pattern…** and click the window tile.

## Light the windows

![Neat rows of glowing cream windows in the dark navy blocks and down the saucer tower's shaft, a few of them dimmed](12-lit-windows.webp)

1. Click **Apply** in the Pattern Fill dialog, then deselect.
2. Choose **Filter → Bloom…** with **Threshold** `40`, **Radius** `10` and **Intensity** `120`, and click **Apply**. The lights get a soft glow.
3. A perfect grid of lit windows looks mechanical. Pick the **Eraser** at **Size** `26` and **Opacity** `65`, and click once on seven or eight windows scattered across the blocks to dim them.

## Stripe the promenade

![A wide rectangle of thin vertical mint stripes on a dark teal plaza below the horizon, still selected](13-promenade-stripes.webp)

1. Click **Sky**, then add a layer called `Plaza`. Select everything below the horizon (y `1240` to the bottom edge).
2. Make a linear gradient from `#2A6170` to `#0F2E3E` and drag it from the horizon down to y `1440`. Deselect.
3. Add a layer called `Promenade`. In the top left corner, fill a rectangle from (16, 0) to (24, 40) with mint. Select from (0, 0) to (40, 40), choose **Edit → Define Pattern**, then press [[Delete]] to clear the tile.
4. Select from (200, 1262) to (1000, 1444), choose **Edit → Fill with Pattern…**, pick the stripe tile (the newest one) and click **Apply**. Keep the selection.

## Put the promenade in perspective

![The striped rectangle pulled into a trapezoid whose top edge is much narrower, the stripes converging toward the dome, with the Perspective transform handles showing](14-perspective-promenade.webp)

1. Switch to the **Move** tool and click **Perspective** in the options bar.
2. Drag the top left corner handle about 330 px to the right. Perspective moves the top right corner inward by the same amount, so the stripes converge toward the dome as if they run off into the distance.
3. Press [[Enter]] and [[Cmd+D]].

## Fade the promenade

![The promenade at lower opacity, its near end softly fading into the dark plaza](15-faded-promenade.webp)

1. Set the **Promenade** layer's opacity to `45 %`.
2. Pick the **Eraser** at **Size** `140` and **Opacity** `45`. Drag one slow stroke along the bottom edge of the stripes, then another about 25 px higher. The near end fades out instead of stopping at a hard edge.
3. Put the Eraser's opacity back to `100`.

## Raise the pylons

![Three slim cream pylons with Y-shaped forks and round feet, two on the left and one on the right, selected as one marquee and filled with a cream-to-coral gradient](16-pylons.webp)

The glass tubes will rest on slim mid-century pylons. Draw them first so
they sit behind the glass.

1. Click **Windows**, then add a layer called `Pylons`.
2. With the **Lasso**, draw a tapered column, 14 px wide at the top and 26 px at the bottom, standing on the plaza at y `1310`. Make three, each with its top at a different height:
   - x `70`, top at y `940`
   - x `225`, top at y `980`
   - x `1110`, top at y `1045`
3. At the top of each column, Shift-lasso two thin arms that spread up and out into a Y, about 40 px to each side and about 45 px up. The tips are where the tubes' lower edges will rest. Shift-add a flat 60 × 16 px ellipse under each foot.
4. Fill the whole selection with a linear gradient from cream `#F6E7C8` at the top (about y `860`) to `#D9876A` at the ground.

## Lasso the tubes

![Two broad curved bands selected and filled with pale mint: one sweeping in from the upper left and narrowing down to the dome, the other coming in from the right](17-tube-lasso.webp)

1. Add a layer called `Tube Glass`.
2. With the **Lasso**, draw the left tube as one long curved band:
   - Start off the canvas at the left. Where the band crosses the left edge it runs from about y `540` to `885`.
   - Sweep it right and down in a smooth curve, narrowing as it goes.
   - End about 60 px wide at the middle of the dome, around (720, 1120), so it runs into the dome.
3. Hold [[Shift]] and lasso the right tube the same way. Where it crosses the right edge it runs from about y `755` to `960`. Curve it down to about (880, 1112).
4. Fill with `#D8FFF6` and deselect.

Don't worry about the tube ends showing on top of the dome. A mask will
hide them later.

## Turn the bands into glass

![The two tube bands now translucent, with bright edges and soft inner glows, the pylons and skyline visible through them](18-tube-glass.webp)

1. Set **Tube Glass** to **Screen**.
2. Turn on **Inner Glow** in white with **Size** `26` and **Opacity** `85`, and **Stroke** with **Width** `3` in `#F3FFFC`.
3. Set the layer's opacity to `32 %`.

The inner glow makes the band brighter at its edges than in its middle,
which is what reads as a curved glass wall.

## Draw the walls and the shine

![The tubes now with a bright white highlight along their upper walls, a crisp pale rim on top and a teal line along each bottom edge](19-tube-walls.webp)

1. Add a layer called `Tube Shine`. Pick the **Brush** with **Size** `16`, **Hardness** `30`, **Opacity** `80` and white.
2. Drag one long stroke inside each tube, following the curve about a fifth of the way in from the top wall. Then drag a thinner (`6` px) one along the lower part of the left tube.
3. Set **Size** `5`, **Hardness** `90`, **Opacity** `100`. Trace each tube's top edge in `#F3FFFC` and its bottom edge in teal `#5FB7B5`. Now each tube has two walls, so it reads as a tube rather than a ribbon.

## Shape the capsule hull

![A long bullet shape in the empty sky selected as a marquee: a rectangle with a long elliptical nose on the right and a rounded tail, with a red fin above the tail](20-hull-marquee.webp)

Draw the capsule level, in open sky where nothing gets in the way, and only
then move it into the tube.

1. Click **Pylons**, then add a layer called `Fin`. Lasso a swept-back fin over the tail: from (330, 344) along to (430, 344), up and back to (332, 300) and (304, 302). Fill it with `#E0533D` and deselect.
2. Add a layer called `Hull`. Select a rectangle from (320, 330) to (760, 450).
3. With the **Elliptical Marquee** and [[Shift]], add a 380 × 120 px ellipse centred on the rectangle's right end (760, 390) for the nose, and an 88 × 120 px ellipse centred on the left end for a rounded tail.

## Polish the chrome

![The hull filled with horizontal bands of white, pale grey and slate, like polished chrome, with a soft dark inner edge](21-chrome-hull.webp)

Chrome is just hard bands of light and dark reflecting the sky and the
ground.

1. Make a linear gradient with six stops: `#FFFFFF`, `#C3D0D6` at 22 %, `#F4F7F8` at 42 %, `#7E95A1` at 64 %, `#34505F` at 86 % and `#6E8794` at the right end. The last stop is light bouncing back up from below.
2. Drag it straight down from the top of the hull (y `330`) to the bottom (y `450`), then deselect.
3. Add an **Inner Glow** in `#0B2440` with **Size** `14` and **Opacity** `55` to round off the edges.

## Add the stripe by intersecting

![The hull's outline selected, cut down to a thin horizontal band below its middle by an intersecting marquee](22-stripe-intersect.webp)

1. Add a layer called `Stripe` and [[Cmd]]-click the **Hull** thumbnail.
2. With the **Rectangular Marquee**, hold [[Shift+Alt]] and drag a thin band right across the capsule from y `404` to `420`. Shift+Alt keeps only the overlap, so the band follows the hull's curved ends exactly.
3. Fill it with `#E0533D` and deselect.

## Cut the portholes and canopy

![The finished level capsule: chrome hull, red stripe and fin, six navy portholes with pale rims and a navy canopy window near the nose](23-portholes.webp)

1. Add a layer called `Portholes`. With the **Elliptical Marquee**, drag a 30 px circle centred on (404, 370), then Shift-add five more every 58 px to the right.
2. Shift-lasso a long windscreen on the upper part of the nose, about 130 px long, coming to a point toward the tip.
3. Fill with navy `#0B2440` and deselect.
4. Add a **Stroke** with **Width** `4` in `#E9F0F2` for chrome rims, and an **Inner Glow** in mint, **Size** `9` and **Opacity** `80`, so the windows look lit from inside.

## Group and scale the capsule

![The capsule's four layers grouped as Capsule, with the transform box around the whole capsule being dragged smaller from its bottom right corner](24-scale-capsule-group.webp)

1. Click **Fin**, [[Shift]]-click **Portholes**, and press [[Cmd+G]]. Rename the group `Capsule`.
2. Press [[Cmd+D]] so nothing is selected, and switch to the **Move** tool. With a group selected and no marquee, the handles frame the whole group.
3. Hold [[Cmd]] and drag the bottom right corner handle inward until the capsule is about 72 % of its size, about 485 px long. Cmd keeps the proportions. Press [[Enter]].

## Rotate the capsule to the tube

![The capsule group rotated about 29 degrees clockwise so its nose points down and to the right, with the rotated transform box](25-rotate-capsule-group.webp)

1. Drag the rotation handle outside the top right corner downward, turning the capsule about 29° clockwise. That's roughly the slope of the left tube where it crosses the city.
2. Press [[Enter]].

## Slide the capsule into the tube

![The capsule now inside the left glass tube, its tail running off the left edge and its nose stopping short of the spire](26-capsule-in-tube.webp)

1. With **Capsule** still selected, drag it down into the left tube with the Move tool. Settle it so the hull is centred between the walls, the tail sits just inside the left edge and the nose stops short of the spire.

> **Tip:** Not sure about the angle? Press [[Cmd+Z]] twice to step back through the move and the rotation, and [[Cmd+Shift+Z]] twice to redo them. The capsule lands exactly where it was.

## Duplicate and flip a second capsule

![A second copy of the capsule, mirrored left to right, sitting on top of the first one](27-duplicate-flip.webp)

1. With **Capsule** selected, choose **Layer → Duplicate Layer** and rename the copy `Capsule East`.
2. Choose **Image → Flip Horizontal**. The copy now faces left, with its fin still on top.
3. Collapse the group in the Layers panel to keep things tidy.

## Send the second capsule down the right tube

![The smaller flipped capsule inside the right-hand tube, nose pointing down and left toward the dome](28-second-capsule.webp)

1. With the Move tool, hold [[Cmd]] and drag the copy's top left corner inward until it's a little over half its size, so it looks farther away. Press [[Enter]].
2. Rotate it about 11° counter-clockwise, so its nose points down the right tube toward the dome, and press [[Enter]].
3. Drag it into the right tube, a little over halfway along.

## Group the tube line

![The dome's outline selected and inverted, so everything except the dome is selected, with the new Tube Line group active](29-inverse-dome-selection.webp)

1. Click **Pylons** and [[Shift]]-click **Tube Shine**. That takes in both capsule groups and the glass. Press [[Cmd+G]] and rename the group `Tube Line`.
2. [[Cmd]]-click the **Dome** thumbnail, then choose **Select → Inverse** ([[Cmd+Shift+I]]). Now everything *except* the dome is selected.
3. Click the **Tube Line** group's row.

## Sink the tubes into the dome

![The tube ends now cut off cleanly at the dome's edge, as if both tubes run into the dome](30-tube-line-mask.webp)

1. Click **Add Mask**. The group's mask is the inverted selection, so every tube end, pylon or capsule tip that overlaps the dome is hidden.
2. Press [[Cmd+D]].

A mask on the group does the job once for all its layers. Painting the tube
ends away on each layer separately would take several masks.

## Fit a collar where the tube enters

![A tall thin mint ring at the left tube's entry point on the dome, rotated to match the tube's angle, with transform handles](31-portal-collar.webp)

1. Click **Ring** and add a layer called `Portals`.
2. At the point where the left tube meets the dome (about 612, 1058), drag a 38 × 126 px ellipse. Hold [[Alt]] and drag a 16 × 104 px ellipse from the same centre to make a ring.
3. Fill it with mint. Switch to the Move tool and rotate it about 33° clockwise so it sits square across the tube. Press [[Enter]] and [[Cmd+D]].
4. Add a **Stroke** with **Width** `2` in navy.

## Paste a second collar

![A pasted copy of the collar moved to the right tube's entry and being rotated to match that tube](32-paste-collar.webp)

1. Select a rectangle around the collar and press [[Cmd+C]], then [[Cmd+V]]. The copy pastes in place on a new layer, already selected, with the Move tool active.
2. Drag the copy to where the right tube meets the dome (about 962, 1040).
3. Rotate it about 76° counter-clockwise so it sits across the right tube, and press [[Enter]] and [[Cmd+D]].
4. Choose **Layer → Merge Down** to merge it into **Portals**. The merged layer keeps the navy stroke, so both collars get the outline.

## Paint air streaks

![Five white tapered strokes trailing behind the left capsule inside the tube](33-air-streaks.webp)

1. Click **Pylons** (inside **Tube Line**) and add a layer called `Air Streaks`.
2. Pick the **Brush** and set **Taper** to `60`, **Size** `7`, **Hardness** `80`, **Opacity** `90`, in white.
3. Drag five strokes behind the capsule, each following the tube's curve from the left edge toward the tail, at different heights inside the tube. Taper makes each one thin out at both ends.
4. Set **Taper** back to `0`.

## Blur them along the tube

![The Motion Blur dialog with Angle 14 and Distance 60 over the canvas, the streaks smeared along the tube](34-motion-blur.webp)

1. Choose **Filter → Motion Blur…** with **Angle** `14` and **Distance** `60`. That roughly follows the tube at the left edge, so the streaks smear along it rather than across it.
2. Click **Apply** and set the layer to `70 %`.

## Add haze and a shadow

![A soft, smoky band of warm light along the horizon, still selected, and a dark contact shadow under the dome](35-haze-and-shadow.webp)

1. Click **Far City** and add a layer called `Haze`. Drag a wide, flat ellipse along the horizon, about 1520 × 220 px, centred on (600, 1210). Choose **Select → Feather…** and enter `50`.
2. Set the colour to `#FFE9C8` and run **Filter → Smoke…** with **Scale** `6` and **Turbulence** `60`. Deselect, set the layer to **Screen** and `45 %`.
3. Add a layer called `Dome Shadow`. Fill a flat 430 × 48 px ellipse at the dome's base, centred on (790, 1292), with `#06142A`.
4. Deselect and run **Filter → Gaussian Blur…** with **Radius** `14`. Set the layer to **Multiply** at `75 %`. The dome now sits on the plaza instead of floating.

## Scatter the stars

![Four-pointed sparkle stars and tiny dots across the upper sky, each with a faint mint glow](36-stars.webp)

1. Click **Rays** and add a layer called `Stars`.
2. With the **Lasso**, draw five four-pointed sparkles with curved, pinched sides, 20 to 44 px across. Hold [[Shift]] for each one after the first. Shift-add ten tiny 6 px circles with the **Elliptical Marquee**.
3. Keep them in the upper half, away from the top line of text and the badge.
4. Fill with `#FFF6E0`, deselect, and add an **Outer Glow** in mint with **Size** `14` and **Opacity** `70`.

## Snap the title band to the grid

![The grid shown over the canvas, cyan guides at the margins and centre, and a marquee across the bottom of the page whose top edge has snapped to the band guide](37-band-grid-snap.webp)

1. Click in the top ruler at x `60`, `600` and `1140` to drop guides for the margins and the centre line. Click in the left ruler at y `1450` for the top of the title band.
2. Choose **View → Show Grid** and **View → Snap to Grid**.
3. Click **Ring** and add a layer called `Title Band`. (It lands under **Portals**, which doesn't matter: the collars are nowhere near the band.)
4. With the **Rectangular Marquee**, drag from just off the left edge, a few pixels below the guide, to past the bottom right corner. The top edge snaps onto the grid line at y `1450`, the one the guide marks, even though you started a little below it.
5. Fill with navy `#0B2440`, deselect, and turn **Show Grid** and **Snap to Grid** off again.

## Rule the pinstripes

![A coral rule along the top of the navy band with a thin mint rule just below it](38-pinstripes.webp)

1. Add a layer called `Pinstripes`. Pick the **Brush** at **Size** `10`, **Hardness** `100` and **Opacity** `100`, in coral `#F08A5D`.
2. Click just off the left edge at y `1455`, then hold [[Shift]] and click just off the right edge. Shift-click draws a dead straight line.
3. Set **Size** `3` and mint, and do the same at y `1470`.

## Set the headline

![The kicker line in small mint capitals under the rules, PNEUMATIC in tall cream condensed capitals filling the band, and EXPRESS in wide coral capitals beneath](39-pneumatic-title.webp)

Start each piece of text on an empty part of the page, then nudge it into
place with the arrow keys. A Text click inside an existing text box edits
that box instead of starting a new one.

1. Pick the **Text** tool, choose **Michroma**, **Size** `19`, align **Center**, colour mint. Click on an empty spot and type `THE TRANS-CONTINENTAL VACUUM TUBE LINE`. Press [[Tab]] to commit. Lopsy names a text layer after its first few words, so double-click the name and rename it `Kicker`. In the **Text** panel set **Letter spacing** `4`. With the Move tool, nudge it so it's centred on the middle guide, about 15 px below the mint rule.
2. Click **Pinstripes** so the next settings don't restyle that layer. Then set **Michroma**, **Size** `50`, coral, and type `EXPRESS` near the bottom of the band. Commit it, rename the layer `Express`, set **Letter spacing** `26` and centre it about 50 px above the bottom edge.
3. Click **Pinstripes** again. Choose **League Gothic**, **Size** `236`, cream, and type `PNEUMATIC`. Commit it, rename the layer `Pneumatic`, set **Letter spacing** `10` and centre it between the kicker and EXPRESS, with roughly equal gaps above and below.
4. Give **Pneumatic** a **Drop Shadow** in coral red `#E0533D` with **Offset X** `7`, **Offset Y** `7`, **Blur** `0` and **Opacity** `100`. A hard, unblurred shadow gives the block-printed look of a vintage poster.

## Select the title's letters

![PNEUMATIC with marching ants around every letter, loaded from the text layer's shape](40-title-letters-selected.webp)

1. [[Cmd]]-click the **Pneumatic** thumbnail. The text stays live, but its letter shapes become a selection.
2. Add a layer called `Title Ramp` above it.

## Airbrush the letters

![PNEUMATIC's letters now shading smoothly from near-white at the top through cream to soft peach at the bottom, with the red block shadow behind](41-title-ramp.webp)

1. Make a linear gradient with `#FFFDF6`, cream `#F6E7C8` at 55 % and `#F7B98A` at the right end.
2. Drag it from the top of the capitals to their baseline, then deselect.

Keep it one continuous ramp. A two-tone split across the middle of the
letters looks like a printing fault, not airbrush.

## Add speed lines and the top line

![Three coral speed lines on each side of EXPRESS, and VISIT THE WORLD OF TOMORROW · 1962 in small cream capitals across the top of the sky](42-express-and-top-line.webp)

1. Click **Pinstripes** and pick the **Brush** at **Size** `3` in coral. The speed lines go on the Pinstripes layer with the rules.
2. On each side of EXPRESS, draw three short Shift-click lines about 10 px apart, stopping a little short of the word. Start the middle one at the margin guide and the outer two a bit further in, so each set tapers like a streak of speed.
3. With the Text tool, set **Michroma** `22` in cream and type `VISIT THE WORLD OF TOMORROW  ·  1962` near the top. Commit it, rename the layer `Top Line`, set **Letter spacing** `6` and centre it about 70 px from the top edge.

## Draw the badge and its arcs

![The mustard badge at the upper right of the poster, with a navy inner ring and a hard navy shadow, and the lower Pen arc drawn in blue just inside the ring](43-badge-arcs.webp)

1. Click **Pinstripes** and add a layer called `Roundel`. Fill a 224 px circle centred on (1000, 300) with mustard `#F2B544`.
2. Select a 200 px circle from the same centre, [[Alt]]-subtract a 192 px one, and fill the thin ring with navy. Deselect.
3. Add a **Drop Shadow** in navy: **Offset X** `6`, **Offset Y** `6`, **Blur** `0`, **Opacity** `100`.
4. Pick the **Pen**. Draw a half circle over the top, 74 px from the centre:
   - Press at the left end (926, 300) and drag straight up a little to pull out a handle.
   - Press at the top (1000, 226) and drag to the right.
   - Press at the right end (1074, 300) and drag downward.
   - Click the ✓ (**Commit path**) in the options bar. That stores the path without painting it.
5. Draw a second half circle under the bottom, 86 px from the centre, also running left to right: drag down at the left end, right at the bottom, and up at the right end. Commit it too. Only the selected path is drawn on the canvas, so you'll see just this one, but both are listed in the **Paths** panel.

## Run the badge text along the arcs

![The badge with COAST TO COAST curving around the top inside the ring, MINUTES curving around the bottom, and a big navy 90 in the middle](44-badge-text-on-path.webp)

1. Click **Roundel**. With the **Text** tool set to **Michroma** `15` in navy, type `COAST TO COAST` on an empty part of the sky and commit it. Rename the layer `Badge Top` and set **Letter spacing** `3`.
2. In the options bar's **Path** menu, choose **Path 1**. The text jumps onto the top arc, centred along it, with the letters standing on the outside of the curve.
3. Click **Roundel** again, type `MINUTES` the same way, rename it `Badge Minutes`, set **Letter spacing** `6`, and choose **Path 2**. On the lower arc, which runs left to right, the letters stand inside the curve and read the right way up.
4. Click **Roundel**, type `90` in **League Gothic** `104`, navy, rename the layer `Badge 90` and centre it in the badge.
5. Click **Roundel**, [[Shift]]-click **Badge Top**, and press [[Cmd+G]]. Name the group `Badge`.

> **Tip:** Text on a path can't be rotated together with other layers. Lopsy asks you to rasterize it first, so this badge stays level. A level badge also keeps the arcs looking concentric.

## Add a vignette

![The whole poster slightly darker toward the corners and edges, drawing the eye to the middle](45-vignette.webp)

1. Click the top row in the Layers panel (**Portals**) and add a layer called `Vignette`. The vignette and the grain go over everything, type included.
2. Make a radial gradient with three stops: white at 0 % opacity on the left, white at 0 % opacity at 60 %, and `#0B1A2C` at 85 % opacity on the right.
3. Drag from the middle of the picture (about 600, 860) out past the right edge, about 980 px. Set the layer to **Multiply** at `60 %`.

## Print it with grain

![The finished poster with a fine, even film grain over everything, in the editor with the Layers panel showing Grain at the top](46-grain.webp)

1. Add a layer called `Grain`, fill it with mid grey `#808080`, and choose **Filter → Add Noise…**. Set **Amount** `30`, click **Mono**, and click **Apply**.
2. Set the layer to **Overlay** at `55 %`. The grey vanishes and only the grain stays, which ties the glossy chrome and the flat shapes together like ink on paper.
3. Choose **File → Quick Export PNG** for the image, and **File → Save Project** to keep every layer.

> **Tip:** The badge, the title and the capsule are all on their own layers and groups. To make your own line, retype the title, slide the capsule along the tube or recolour the sky gradient, and the rest of the poster still holds together.
