---
title: Paint Noir Movie Concept Art of a Rainy Harbor at Night
description: Paint a widescreen film noir key frame in Lopsy: a rain-soaked pier, a neon HOTEL sign with one dead tube, a lamp-lit figure in a trench coat, fog and wet reflections.
published: 2026-12-06 16:30
updated: 2026-12-06
level: Advanced
duration: 150
tags: movie concept art, film noir, digital painting, perspective, transforms, distort, reference photo, silhouettes, layer masks, vertical text, rain, fog, layer effects, blend modes, groups
related: film-noir-harbor-movie-poster, constructivist-wolf-movie-concept-art, photomontage-polar-jungle-movie-concept-art
cover: cover.jpg
coverAlt: Lopsy with the finished Indigo Docks key frame on the canvas. A neon HOTEL sign on a dark warehouse, a lamppost with a cone of amber light, a man in a fedora on a wet pier and a freighter in the rain, with the thirds guides showing and the Layers panel open on the right
finished: finished-indigo-docks.webp
finishedAlt: The finished Indigo Docks key frame, a wide 2.4 to 1 night scene. On the left a corrugated warehouse wall recedes toward the horizon, with a glowing amber window behind venetian blinds and a vertical red neon HOTEL sign whose T is a dead, unlit tube. Light from the blinds falls in stripes on the plank deck. In the middle a lamppost throws a cone of warm light and a soft pool onto the wet boards, with an amber reflection running down from its base and a red streak under the sign. On the right third a man in a trench coat and fedora stands at the edge of the light, rim-lit in amber on the lamp side, his shadow stretching away across the deck past three mooring bollards. Beyond him a freighter with lit portholes sits on the dark harbor, its lights reflected in the water. A misty indigo skyline lines the far shore under a pale moon crossed by cloud. Rain streaks the whole frame, and a small slate in the bottom-left reads INDIGO DOCKS, SC. 41 / EXT. PIER 9 / NIGHT / KEY FRAME 03
project: tutorials/noir-rainy-docks-movie-concept-art/51b63a53d8e6/noir-rainy-docks-movie-concept-art.lopsy
---

A key frame is the one painting a production designer makes to sell the mood of a scene before anything is built or shot. For film noir that mood comes from a short list of things: night, rain, hard pools of light with black around them, a lone figure, and one hot accent colour. In this tutorial you'll paint **Indigo Docks**, a key frame for an imaginary noir film: a detective waiting at the end of a pier, under a streetlamp, beside a waterfront hotel with a half-dead neon sign.

The frame is 2400 × 1000 px. That's the 2.4 : 1 widescreen ratio, so it reads like a still from the film. Everything is built in one-point perspective from a single vanishing point on the horizon. You'll paint it back to front: sky and far shore first, then the freighter, the pier and warehouse, the lamp and the figure. Rain, fog and grain go on last.

Along the way you'll use:

- **guides** placed with [[Cmd]]-click on the rulers so they land on exact thirds
- **Linear** and **Radial** gradients, including stops with transparency, and **layer masks** painted with gradients
- **Filter → Clouds**, **Smoke**, **Texture**, **Add Noise**, **Motion Blur**, **Threshold** and **Gaussian Blur**
- the **Rectangular Marquee** with [[Shift]] to add, the **Lasso** for perspective shapes, and **Edit → Fill**
- the **Move** tool's **Distort** mode to put flat artwork into perspective, plus **Flip Vertical** and [[Cmd]]-drag scaling
- the **Pencil** and **Brush** with [[Shift]]-click straight lines, and the **Eraser**
- the **Shape** tool, **Outer Glow**, **Inner Glow** and **Stroke** effects, and the **Screen**, **Multiply** and **Overlay** blend modes
- a **reference photo** dropped onto the canvas and traced into a silhouette
- **vertical text** in **Bebas Neue**, a slate in **Courier Prime**, arrow-key nudges and **group moves**
- a **Vignette** node on the root group

The palette:

- Night sky `#04060E` → `#111A3D` → `#3B4C8C`
- Harbor water `#1C2858` → `#05070F`
- Far shore `#18214A`, warehouse `#141827`, deck `#0D1020`, silhouettes `#050609`
- Lamp amber `#FFE7B0` → `#FFC870` → `#FFB65A`
- Window `#E39C45`
- Neon red `#FF2E4C` / `#FF2440`, dead tube `#5E2631`
- Moonlight `#A9B2CC`, glitter `#C2CCE8`, slate text `#C9D3EE`

> **Tip:** Positions are written as `x, y` in document pixels. Hover the canvas and the status bar shows where the cursor is. Key names are Mac keys; on Windows and Linux use Ctrl for Cmd. The vanishing point for the whole picture is **1420, 640**, just below the horizon. Whenever a line runs "into the distance", aim it there.

## Set up the frame and the sky

![A wide 2400 by 1000 document filled with a deep indigo gradient, with two vertical guides on the thirds and a horizontal guide at the horizon](01-frame-sky-guides.webp)

Choose **File → New**, set **2400** × **1000** px and click **Create**. Turn on **View → Show Rulers** if they're hidden. Hold [[Cmd]] and click the top ruler near 800 and again near 1600. [[Cmd]] snaps each new guide to the nearest fraction, so they land exactly on the thirds. Then [[Cmd]]-click the left ruler near 600 for a horizon guide at three-fifths of the height.

Rename `Layer 1` to `Sky` (double-click its name). Pick the **Gradient** tool, set **Type** to **Linear**, click **Advanced…** and make three stops: `#04060E`, `#111A3D` at the middle and `#3B4C8C`. Hold [[Shift]] and drag from the top edge straight down to the horizon guide. The sky glows faintly where the city will be.

## Add clouds and fade them out with a mask

![The Clouds layer in mask edit mode, with the blue mask overlay covering the lower half where the mask is black](02-clouds-mask.webp)

Click **Add Layer** twice. Name the first `Moon` and leave it empty for now. Name the second `Clouds`. With `Clouds` active, choose **Filter → Clouds…**, set **Scale** to `3` and click **Apply**. Open the layer's effects (the sparkle button on the row), set **Blend** to **Screen**, and drop the layer's opacity to **22**%.

Clouds near the horizon would wash out the skyline, so click **Add Mask** at the bottom of the Layers panel. Open the Gradient tool's **Advanced…** editor again, delete the middle stop and set the two ends to white and black. With [[Shift]] held, drag from about a sixth of the way down to just past the horizon. While the mask is being edited, the blue overlay shows the parts the mask hides. Click the layer's name to leave mask editing.

## Hang a dim moon behind cloud wisps

![A small pale moon in the upper right with soft dark cloud wisps drawn across it](03-moon-cloud-wisps.webp)

Select `Moon`. With the **Elliptical Marquee**, drag a circle about **92** px across, centred at **1960, 190**. Fill it with `#A9B2CC` (**Edit → Fill**) and deselect ([[Cmd+D]]). Give the layer an **Outer Glow** in `#8FA4D8` with **Size** `63`, **Spread** `30` and **Opacity** `50`.

A small, dim moon keeps it from fighting the lamp, which is the real light source in this scene. Select `Clouds` and click **Add Layer**. Name it `Cloud Band`. Use the **Brush** at **Size** `70`, **Hardness** `0` and **Opacity** `80` in `#0B1029`, and drag a wavy stroke from left of the moon to the right edge, across its lower half. Add a shorter stroke at **Size** `40` across its top. Run **Filter → Gaussian Blur…** at `8` to soften the wisps (you'll soften them a little more at the end).

## Lay down the harbor water

![The harbor below the horizon filled with a blue-to-black gradient and streaked with fine horizontal ripples](04-harbor-water.webp)

Click `Cloud Band`, then **Add Layer**, and name it `Harbor Water`. Drag a **Rectangular Marquee** over everything below the horizon guide. Set the gradient's two stops to `#1C2858` and `#05070F`, then drag inside the selection from the horizon to about three-quarters of the way down.

Keep the selection and choose **Filter → Texture…**. Click **Streaks**, then set **Amount** `35`, **Size** `4`, **Detail** `50`, **Stretch** `6`, **Angle** `0` and **Contrast** `20`. The result is long horizontal ripples, darker toward the viewer. Deselect.

## Build the far skyline in one selection

![Marching ants around a row of building silhouettes of different heights along the horizon, all part of one rectangular selection](05-skyline-marquee.webp)

With `Harbor Water` active, click **New Group** and name it `Far Shore`. Add a layer inside it called `Skyline`. Set the foreground to `#18214A`, a blue just a little lighter than the night, so the city sits back in the haze.

With the **Rectangular Marquee**, drag one building, from its roof down to the horizon line. Then hold [[Shift]] and drag the next one, and the next, all the way from about **x 260** to **x 2050**. Vary the widths (40–120 px) and heights (40–170 px), and make a few towers roughly **230** px tall between **x 900** and **x 1200**. [[Shift]] adds each rectangle to the selection, so the whole skyline is one selection. Fill it once and deselect.

## Light the windows and top a tower with a beacon

![The far skyline in soft focus with scattered amber and pale blue window lights and a red beacon on top of a radio mast](06-city-lights-beacon.webp)

On `Skyline`, use the **Pencil** at **Size** `5` and [[Shift]]-click from **1020, 330** down to the top of the tallest tower to draw a radio mast. Add a layer called `City Lights` and click single pencil dots on the buildings: mostly amber `#E9B35C`, with about one in four in pale blue `#9DB6E0`. Keep them sparse and uneven, since most offices are dark at night.

Add a layer called `Beacon` and click one red `#FF3B30` dot at **Size** `8` on the tip of the mast. Give it an **Outer Glow** in the same red with **Size** `40`, **Spread** `60` and **Opacity** `80`. Finally, select `Skyline` and apply **Gaussian Blur…** at `2`. The slightly soft edges push the city back into the distance.

## Block in the freighter

![A freighter hull and stacked cargo containers on the right, with marching ants around the three blocks of its superstructure](07-freighter-marquee.webp)

Collapse `Far Shore` (click its arrow) and keep it selected. Then click **New Group**. A group made while a collapsed group is selected lands above it, so name it `Freighter` and it will sit in front of the city.

Add a layer called `Hull`. With the **Lasso**, click the outline of a long low hull, with a raised bow at about **1630, 548**, a flat deck line at **y 568** and a waterline at **y 668**, running off the right edge. Fill it with `#070A14`. Add a layer called `Cargo` and fill rows of small rectangles (about 49 × 24 px) stacked one to three high on the deck. Use muted container colours: `#1B2133`, `#2B1D22`, `#18262B` and `#22202E`.

Add a layer called `Superstructure`, then drag the stern block with the **Rectangular Marquee**, then [[Shift]]-drag a narrower bridge on top and a funnel on top of that. Fill all three with `#0C1122` at once.

## Rig the freighter and switch on its lights

![The freighter with a diagonal cargo crane, masts, a row of lit amber portholes, white mast lights and red and green running lights](08-freighter-lights.webp)

Still on `Superstructure`, use the **Pencil** with [[Shift]]-click lines. At **Size** `7`, draw a crane boom angling up from the deck to about **1990, 330**. At **Size** `4`, draw a cable from its tip back down to the deck and two thin masts. Add an **Inner Glow** in `#7F96D6` with **Size** `6` and **Opacity** `45`. That gives the dark blocks a faint moonlit edge.

On a new `Ship Lights` layer, click two rows of amber `#F0B85A` pencil dots for portholes. Add white dots on the mast tops, a green one at the stern and a red one on the bow. An **Outer Glow** in `#FFD18A` (**Size** `30`, **Spread** `50`, **Opacity** `75`) makes them shine through the rain.

## Lay the pier deck in perspective

![The pier deck in the foreground, filled dark navy, with plank lines fanning out from the vanishing point and the deck selection still showing](09-deck-planks.webp)

Collapse `Freighter`, keep it selected, and click **New Group**. Name the new group `Pier`; it will hold everything in the foreground. Add a layer called `Deck`.

The pier's right edge runs from the bottom of the frame at **x 2050** up to **1525, 700**, on its way to the vanishing point. With the **Lasso**, click the bottom-left corner, **2050, 998**, **1525, 700** and the left edge at **y 700**, and fill the shape with `#0D1020`.

Keep the selection: it stops the planks from spilling onto the water. With the **Pencil** at **Size** `3` in `#04050A`, click a point on the bottom edge (or the left edge), then [[Shift]]-click where a line from there to the vanishing point crosses **y 700**. Repeat about every 110 px along the bottom. The lines fan out toward you, and that fan is what makes the deck read as boards stretching away.

## Raise the warehouse wall

![A tall dark warehouse wall on the left, its roofline sloping toward the vanishing point, textured with fine vertical corrugation](10-warehouse-wall.webp)

Add a layer called `Warehouse`. The wall's top edge runs from the top-left corner down to **720, 345**. Its foot runs from **2, 905** to **720, 765**. Both lines aim at the vanishing point. Lasso those four corners and fill with `#141827`.

Keep the selection and apply **Filter → Texture…** with **Streaks**, **Amount** `14`, **Size** `3`, **Detail** `30`, **Stretch** `5` and **Angle** `90`. At **90°** the streaks turn vertical and read as corrugated sheet metal. Deselect. Then use the **Pencil** at **Size** `8` in `#06070D` and [[Shift]]-click a dark roof edge and a dark corner post down the wall's right end.

## Add mooring bollards to the pier edge

![Three small dark mooring bollards standing along the right edge of the pier, getting bigger as they come toward the viewer](11-bollards.webp)

From this viewpoint the pier's right side faces away from the camera, so you can't see its side or its pilings. What you can see are the bollards standing on top. Select `Deck` and add a layer called `Bollards`.

Place three small posts just inside the deck edge: one about a third of the way along it, one past halfway, and one near the bottom of the frame. Make each one bigger than the last (from about 17 × 26 px up to 26 × 41 px), because the nearer ones are closer to you. For each post, fill a small rectangle in `#05060C`, then fill a slightly wider flat ellipse on top as its cap. Add an **Inner Glow** in `#6074AE` (**Size** `3`, **Spread** `30`, **Opacity** `60`) so their edges catch the moonlight.

## Paint a window with venetian blinds

![A flat amber rectangle on the warehouse wall striped with dark horizontal slats](12-window-blinds.webp)

Select `Warehouse` and add a layer called `Window`. Fill a **190** × **147** rectangle in `#E39C45` with its top-left corner at **330, 441**. Keep the marquee active, then use the **Pencil** at **Size** `6` in `#2A1A10` and [[Shift]]-click a line across it every 13 px for the slats.

It looks flat because it is. The wall it sits on is in perspective, and you'll fix that next.

## Distort the window onto the wall

![The striped window inside transform handles in Distort mode, its right side pulled down so it matches the slope of the wall](13-window-distort.webp)

Drag a marquee exactly around the window, then switch to the **Move** tool. In the options bar, choose **Distort**. In this mode each corner handle moves on its own.

The wall's top and bottom edges slope down toward the vanishing point, so the window's far (right) side has to drop and get shorter. Drag the top-right handle down **35** px and the bottom-right handle down **9** px, then press [[Enter]]. The slats follow the distortion, so they converge with the wall too.

Deselect and give the window an **Outer Glow** in `#F2A541` (**Size** `50`, **Spread** `10`, **Opacity** `45`). The blinds now glow like a lit room behind them.

## Throw the blinds' light onto the deck

![A copy of the window distorted into a thin band lying on the deck at the foot of the wall, with the Distort handles showing](14-blind-light-distort.webp)

Click **Duplicate Layer**, name the copy `Blind Light`, and switch off its Outer Glow. Light coming out of the window falls on the boards in front of the wall, so drag a marquee around the copy and use **Distort** again to lay it on the floor. You're folding the window down onto the boards, so its top edge swings out toward you and its bottom edge stays at the foot of the wall. The band can reach past the end of the wall; it's light on the open deck:

- Drag the top-left handle out to about **800, 850**
- Drag the top-right handle to about **924, 808**, so the band's far edge aims at the vanishing point
- Drag the bottom-right handle down to the foot of the wall at **524, 808**
- Drag the bottom-left handle to **334, 850**

Move the handles that end up farthest away first, so you don't grab one handle when you meant another. Press [[Enter]], deselect, then blur it with **Gaussian Blur…** at `3`. Set the layer to **Screen** at **55**%. The deck now carries a band of stripes from the blinds.

## Set the HOTEL sign in vertical type

![A narrow dark sign box hanging from a bracket on the warehouse, with HOTEL being typed down it in vertical text](15-hotel-vertical-text.webp)

Select `Window` and add a layer called `Sign Box`. Fill an **84** × **330** rectangle in `#0A0B12` with its top-left corner at **588, 356**, and give it a thin **Stroke** of `3` in `#2A2E44`. Use the **Pencil** at **Size** `5` with [[Shift]]-clicks to draw two short chains up from the box and a bracket out from the wall above them.

Set the foreground to `#FFE3E6`, take the **Text** tool and click inside the box near the top. Set **Size** to `56`, pick **Bebas Neue** in the font menu and press **Toggle vertical text**. Then type `HOTEL` and press [[Tab]] to commit.

## Centre the letters and make them neon

![The HOTEL letters centred in the sign box and glowing hot red, with a pink-white core and a red outline](16-hotel-neon.webp)

A new text layer starts where you click, so the letters probably won't be centred yet. Switch to the **Move** tool and nudge them with the arrow keys: [[Shift]] + an arrow moves 10 px, a plain arrow moves 1 px. Get the column centred left to right in the box with about 34 px of dark box above the H and below the L.

Now the tube look: a **Stroke** of `3` in `#FF2E4C` and an **Outer Glow** in `#FF2440` with **Size** `30`, **Spread** `35` and **Opacity** `90`. The pale core with a red rim reads as glowing glass.

## Kill the T with two masks

![The Dead Tube layer's mask being edited, with the mask overlay showing and the white rectangle around the T](17-dead-tube-mask.webp)

One dead letter is pure noir. A dead tube doesn't glow, though, and a glow effect belongs to the whole text layer, so this takes two layers:

1. Click **Duplicate Layer**, name the copy `Dead Tube`, and switch off its Stroke and Outer Glow. With the **Text** tool selected and the layer still active, set the **Text color** to a dark maroon. A dull `#5E2631` reads as glass that's switched off.
2. Click **Add Mask** on `Dead Tube`. With black as the foreground, **Select All** and **Fill**, so the whole mask is black. Then fill a white rectangle just around the T, about 68 × 56 px. Only the dark T shows.
3. Select `HOTEL`, click **Add Mask**, and fill the same rectangle with black. Now the lit layer has a gap where the T was, and the dead T shows through it.

The sign reads HO·EL from across the harbor, which is exactly what you want.

## Build the streetlamp

![A thin black lamppost on a small base, with a flared hood and a short finial, standing on the deck in the middle of the frame](18-lamppost.webp)

Select `Dead Tube` and add a layer called `Lamppost`. Take the **Shape** tool, set **Shape** to **Rectangle**, and click the **Fill** swatch to set it to `#07080F`. Shapes grow out from their centre, so press at the pole's midpoint, **1060, 622**, and drag to **1069, 905**. That makes an 18 px pole from inside the hood down to the deck. Add a wider base at the bottom and a small collar near the top the same way.

For the hood, lasso a trapezoid that's wide at the bottom (**1020–1100** at **y 350**) and narrow at the top (**1040–1080** at **y 322**), and fill it. Then [[Shift]]-click a short finial on top with the **Pencil**.

## Pour a cone of light from the lamp

![A tapered marquee from the lamp hood to the deck filled with a gradient that fades from warm amber to almost nothing](19-light-cone-marquee.webp)

Add a layer called `Bulb` and fill a small ellipse (**28** × **20** px) at **1060, 356** with `#FFE7B0`. Give it an **Outer Glow** in `#FFB347` with **Size** `40`, **Spread** `40` and **Opacity** `80`. On small shapes, Spread is what makes the glow visible.

Add a layer called `Lamp Halo`. Make a **Radial** gradient with stops at `#FFC870` (90% opacity), `#FF9F40` (25% at the middle) and `#FF9F40` (0%), and drag from the bulb out about 340 px. Set the layer to **Screen**.

Add a layer called `Light Cone`, and lasso a tall narrow wedge from just either side of the bulb down to **x 895–1225** on the deck. Fill it with a **Linear** gradient from `#FFD08A` at 85% opacity at the top to `#FFB04A` at 5% at the bottom.

## Soften the cone and add a pool of light

![The lamp now casting a soft blurred cone of warm light and a wide glowing pool on the deck around its base](20-lamp-lighting.webp)

Deselect, blur `Light Cone` with **Gaussian Blur…** at `14`, and set it to **Screen** at **40**%. The hard edges melt into the rain and haze.

Add a layer called `Light Pool`. Fill a wide flat ellipse (about **540** × **104** px) centred on the base of the lamp at **1060, 905** with `#FFB65A`. Blur it hard (**Gaussian Blur…** `45`) and set it to **Screen** at **42**%. The pool is where light lands, and the darkness beyond its edge is where the figure will stand.

## Bring in a reference photo for the figure

![A public-domain photo of a man in a belted trench coat and fedora, scaled down and moved onto the right third of the pier inside transform handles](21-reference-scaled.webp)

A real person's proportions and posture are hard to invent, so trace one. This one is a 1920s portrait of a man in a belted leather trench coat and fedora with his hands in his pockets. It's from the State Library of Queensland and is in the public domain. Drag the image file from your desktop onto the canvas. Lopsy puts it on a new layer at the top-left with transform handles around it. Name the layer `Figure Reference`.

Hold [[Cmd]] and drag the bottom-right handle in until the whole photo is about **400** px tall. [[Cmd]] keeps the proportions. Then drag from inside the photo to move it so the man's feet stand on the deck at about **1620, 875**, on the right third and just outside the lamp's pool. Press [[Enter]], deselect, and lower the layer to **55**% so you can see the deck through it.

## Trace the silhouette

![A lasso outline around the man in the reference photo, with a bigger hat brim, broader shoulders and a flared coat hem](22-figure-lasso.webp)

Add a layer called `Detective`. With the **Lasso**, click around the man's outline: crown and brim of the hat, the collar, the shoulders, both sides of the coat, the hem, and down and around each leg and shoe.

Don't copy the photo exactly. Push it toward the archetype: make the hat brim a little wider and the head a little bigger, square the shoulders past the photo's, and flare the coat hem out over the legs. A silhouette has to tell you who he is with no detail at all.

Fill the selection with `#050609`.

## Rim-light his lamp side

![The black silhouette with a thin amber rim of light along its left edges, and the reference photo hidden](23-rim-light.webp)

Keep the selection, click **Add Layer**, name the new layer `Rim Light` and fill the same selection with `#E0954A`. Deselect. With the **Move** tool, nudge it **4** px left and **1** px up with the arrow keys. Then drag its row just below `Detective` in the Layers panel. Now a sliver of amber shows on the edges that face the lamp. It's too strong for now; you'll trim it at the end.

Hide `Figure Reference` with its eye button. It stays in the file, in case you want to retrace.

## Cast his shadow across the boards

![A flipped copy of the silhouette being distorted into a long shadow on the deck, stretching from his feet away from the lamp](24-shadow-distort.webp)

Select `Detective`, click **Duplicate Layer**, and name the copy `Cast Shadow`. Drag a marquee around the figure. Then, with the **Move** tool, click **Flip Vertical**. The copy turns upside down in place, with the hat at the bottom.

Switch to **Distort**. The lamp is to his left, so the shadow falls to the right and toward us. Drag the two bottom corners (his upside-down hat) far out across the deck to about **1800, 990** and **1935, 970**. Then drag the two top corners down to his feet, at **1568, 872** and **1664, 878**. Press [[Enter]] and deselect.

Blur it with **Gaussian Blur…** `5`, set it to **Multiply** at **70**%, and drag its row below `Rim Light`.

## Make the deck wet

![Soft vertical reflections on the deck: an amber streak under the lamp, a red streak under the neon sign and faint amber streaks under the window](25-wet-reflections.webp)

A noir street is always wet, and wet means reflections. Select `Bollards`, then add a layer called `Wet Reflections`. Use the **Brush** with **Hardness** `0` and [[Shift]]-click straight strokes down to the bottom edge:

- amber `#FFB45A` at **Size** `34`, **60**% opacity, from the base of the lamp
- neon red `#FF2E4C` at **Size** `30`, **55**%, from the foot of the wall under the sign
- window amber `#E39C45` at **Size** `40`, **25**%, two faint strokes under the window

Apply **Motion Blur…** with **Angle** `90` and **Distance** `40` to stretch them vertically, then set the layer to **Screen** at **65**%.

## Roll in a fog bank

![The Harbor Fog layer's mask being edited: a band of white along the horizon fading to black above and below](26-fog-mask.webp)

Add a layer called `Harbor Fog` (above `Wet Reflections`) and choose **Filter → Smoke…** with **Scale** `3` and **Turbulence** `35`. Set it to **Screen** at **70**%.

Fog should hang low on the water, not cover everything. Add a mask. Make a three-stop **Linear** gradient (black, white at the middle, black) and [[Shift]]-drag it from about **y 500** to **y 720**. That leaves a soft band of mist where the city meets the water, which also helps separate the planes.

## Scatter moonlight on the water

![A column of short horizontal glints on the dark water below the moon](27-moon-glitter.webp)

Select `Harbor Water` (it's outside the groups) and add a layer called `Moon Glitter`. Use the **Pencil** at **Size** `3` in `#C2CCE8` and [[Shift]]-click short horizontal dashes in a column under the moon. Start narrow just below the freighter and widen as you come forward, with the dashes getting a little longer too.

Apply **Motion Blur…** at **Angle** `0`, **Distance** `14`, then set the layer to **Screen** at **85**%.

## Make rain from noise

![A full-frame layer of thin white diagonal streaks on black, made from noise, motion blur and a threshold](28-rain-threshold.webp)

Open the `Pier` group, select `Blind Light` (the top layer in it) and add a layer called `Rain`. Fill it with mid-grey `#808080`. Then apply, in order:

1. **Add Noise…** with **Mono**, **Gaussian** and **Amount** `100`
2. **Motion Blur…** with **Angle** `75` and **Distance** `70`, which turns the speckle into slanted streaks
3. **Threshold…** at `131`, which keeps only the brightest streaks as white and makes everything else black
4. **Gaussian Blur…** at `1`, to take the stair-steps off

## Trim the rain's edges

![Two marquees across the very top and bottom of the rain layer, where the streaks clump together](29-rain-edges.webp)

Look along the top and bottom edges: motion blur runs out of pixels there, so the streaks clump into blobs. Drag a marquee over the top 60 px, [[Shift]]-drag another over the bottom 60 px, and press [[Delete]]. Deselect, then set the layer to **Screen** at **20**%. The rain sits over everything without hiding it.

## Add grain and a slate

![Film grain over the frame, and a small slate in the bottom-left reading INDIGO DOCKS above a line of typewriter text](30-slate.webp)

Add a layer called `Film Grain`, fill it with `#808080`, and apply **Add Noise…** with **Mono**, **Gaussian** and **Amount** `14`. Set it to **Overlay** at **45**%. Mid-grey disappears in Overlay, so only the grain shows.

Concept frames carry a slate. Grain, rain and the slate all sit at the top of the `Pier` group, above everything else. With `Film Grain` selected, click **New Group** and name it `Slate`. Add a layer called `Slate Plate` and brush one wide, soft stroke of `#020309` (**Size** `220`, **70**%) across the bottom-left corner, so the text has something dark to sit on.

Take the **Text** tool and check that **Toggle vertical text** is off, since it remembers the setting from the sign. Then type `INDIGO DOCKS` in **Bebas Neue** at `46` in `#C9D3EE`, starting **52** px from the left edge. Below it, type `SC. 41 / EXT. PIER 9 / NIGHT / KEY FRAME 03` in **Courier Prime** at `24` in `#B5C0E0`, lined up on the same left edge.

## Darken the corners with a vignette

![The Project group's adjustment stack open, with a Vignette node set to 45 and the frame's corners darkened](31-vignette.webp)

Select the root `Project` group and open its effects. A group's drawer shows its adjustment stack instead of layer effects. New documents already have Levels, Curves, Exposure, Hue / Saturation and Color Grading nodes, all left neutral. Click **Add Adjustment → Vignette** and set it to `45`. The corners darken, and the eye is held in the middle of the frame.

## Nudge the far shore off the lamp

![The Far Shore group selected and dragged left with the Move tool, its radio mast and beacon now clear of the lamp hood](32-move-far-shore.webp)

Look for tangents, where two shapes just touch. The positions in this tutorial deliberately leave two of them, so you can practise moving whole groups. The red beacon sits right beside the lamp hood. Select the `Far Shore` group and, with the **Move** tool, drag anywhere on the canvas to move the whole skyline about **120** px left. The beacon moves clear of the lamp, and every building moves with it.

## Slide the freighter clear of his hat

![The Freighter group dragged right with the Move tool so its bow no longer touches the man's hat](33-move-freighter.webp)

The freighter's bow also touched the top of the man's hat, so the two shapes merged. Select the `Freighter` group and drag it about **90** px right. Now his head sits against open sky and water, and the most important silhouette in the frame is clean.

Press [[Cmd+Z]] twice and [[Cmd+Shift+Z]] twice to compare. Both group moves undo and redo as single steps.

## Reflect the ship's lights

![Soft vertical amber streaks under the freighter's portholes and a short red streak under its bow light, rippling on the water](34-ship-reflections.webp)

Select `Moon Glitter` and add a layer called `Ship Reflections`. Use the **Brush** at **Size** `7`, **Hardness** `0` and **70**% opacity, and [[Shift]]-click short vertical amber `#F0B85A` strokes on the water under the portholes. Make them uneven, between 30 and 65 px long. Add one red `#FF3B30` stroke under the bow light.

Apply **Motion Blur…** at **Angle** `90`, **Distance** `25` so they read as light on moving water, then set the layer to **Screen** at **55**%.

## Final polish: trim the rim and soften the moon

![The detective's amber rim now only on his lamp-facing left side, tapering out toward his legs, with a darker shadow behind him](35-rim-trim.webp)

The lamp is a long way to his left, so a rim of the same strength all the way around looks like a sticker. Select `Rim Light`, take the **Eraser** at **Size** `70`, and drag down the right side of the figure to remove the rim there. Then, at lower **Opacity** (`50`–`60`), brush over the legs so the rim fades out toward the ground. Set `Rim Light` to **55**% and raise `Cast Shadow` to **95**% so he's anchored to the deck.

Two last touches:

- Blur `Cloud Band` with **Gaussian Blur…** `7` and set it to **50**%, so the moon reads as hazy instead of striped.
- If the dead T vanishes at full view, check that `Dead Tube` is `#5E2631`. Anything darker disappears in the rain.

Save with **File → Save Project** and export with **File → Quick Export PNG**.

> **Tip:** Try the same set at dawn. Hide `Rain`, `Bulb`, `Lamp Halo`, `Light Cone` and `Light Pool`, then swap the sky gradient for grey-pink. Change the Vignette to `20`. The neon and the lit window still carry the story.
