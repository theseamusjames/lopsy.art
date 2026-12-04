---
title: Make a Retro-Futurist Exoplanet Data Visualization Poster
description: Chart Kepler's 2,787 exoplanets as a space-age poster in Lopsy, with Googie pylon bars, gradient planets, a ringed giant, a rocket and a tidy year chart.
published: 2026-12-03 23:50
updated: 2026-12-03
level: Advanced
duration: 150
tags: data visualization, retro futurism, space age, googie, poster, bar chart, astronomy, exoplanets, gradients, shape tool, typography, layer masks, transforms, groups, layer effects
related: steampunk-gauge-data-visualization-poster, retro-futurist-jupiter-space-resort-painting, technical-illustration-hurricane-data-visualization-poster
cover: cover.jpg
coverAlt: Lopsy with the finished Kepler Exoplanets poster on the canvas. A gold script Kepler title and EXOPLANETS in wide capitals sit over a starry navy sky with a glowing orange star, thin orbit rings, a cream rocket and five cream pylons topped with planets, above a brick-red ground and a cream card with a small bar chart. The Grain layer and the Planets group are visible in the Layers panel
finished: finished-kepler-exoplanets-poster.webp
finishedAlt: The finished Kepler Exoplanets poster. Kepler is set in a slanted gold script with a coral offset shadow, above EXOPLANETS in wide cream capitals and the subtitle 2,787 planets confirmed by NASA's Kepler space telescope, sorted by size. A large orange star with gold rays and three thin aqua orbit rings fills the top right. Five cream pylons of different heights stand on a brick-red horizon, each with a gold plate on top holding a planet: a tiny blue Earth-size planet (413), a green Super-Earth (838), a blue Neptune-like planet on the tallest pylon (1,357), a banded orange Jupiter-size planet (161) and a ringed pink Super-Jupiter (14). A cream rocket with red fins flies up from the left trailing gold dots. Size class labels sit on the ground under each pylon. At the bottom a cream card titled DISCOVERIES PER YEAR shows a bar for each year from 2009 to 2026, with red bars for 2014 and 2016, a dotted red line at 2018 marking the end of the mission, and a source line from the NASA Exoplanet Archive
project: tutorials/retro-futurist-kepler-exoplanets-data-visualization-poster/fc0cb52a2cb3/retro-futurist-kepler-exoplanets-data-visualization-poster.lopsy
---

Mid-century space-age design looked at the future with great confidence. Think of 1950s magazine illustrations, Googie diner signs, and the travel posters that sold rockets as family transport. The look is easy to spot: script logos set at a slant, wide geometric capitals, sunbursts, orbit rings, cream and coral on a deep navy sky, and everything just a little shiny.

In this tutorial you'll use that style for a real chart. NASA's Kepler space telescope stared at one patch of sky from 2009 to 2018 and found more planets around other stars than every other mission before it. As of December 2026 the [NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu/) lists **2,787 confirmed planets** discovered by Kepler. Sorted by size (radius compared with Earth), they look like this:

- **Earth-size**, under 1.25× Earth's radius: 413 planets
- **Super-Earth**, 1.25–2× Earth: 838 planets
- **Neptune-like**, 2–6× Earth: 1,357 planets
- **Jupiter-size**, 6–15× Earth: 161 planets
- **Super-Jupiter**, over 15× Earth: 14 planets

That adds up to 2,783. The other 4 planets have no measured radius, so they can't be placed in a size class.

Each class becomes a cream "Googie" pylon whose height is the planet count. A planet sized for its class sits on top. Underneath, a small card charts how many planets were confirmed each year, including the two big batch releases in 2014 and 2016.

The canvas is **1200 × 1600** px. Everything is drawn in Lopsy, so you don't need any photos. You'll use:

- ruler **Guides**, the **Grid** and the **Status bar** readout to place things exactly
- the **Gradient** tool (linear and radial), **Spray**, **Brush** with a wide spacing for dotted lines, and the **Shape** tool's ellipse and rounded rectangle
- marquees with [[Shift]] to add and [[Shift]]+[[Alt]] to intersect, [[Cmd]]-clicking a layer thumbnail to load its shape, and the **Lasso**
- filters: **Sunburst**, **Add Noise**, **Hue/Saturation**, **Clouds** and **Gaussian Blur**
- the **Move** tool's rotate handles on a selection, a text layer and a whole group
- layer effects (**Outer Glow**, **Drop Shadow**), blend modes, a **group mask** and a **Vignette** adjustment
- the **Text** tool with the Google fonts **Yellowtail**, **Michroma** and **Josefin Sans**, including colouring part of a line

The core palette is navy and teal with cream, mustard and coral. Each step gives any extra shades (planet ramps, pylon chrome, card inks) where they're used.

- Night sky `#0B1433` → `#18375A` → `#2B6B78` → `#5FA89E`
- Cream `#F4E8CC`, subtitle cream `#EFE3C8`
- Star `#FFF6DC` → `#F8C75A` → `#F08A3C` → `#E2583E`
- Mustard `#F6C35A`, ray gold `#F2B13B`
- Orbit aqua `#8ED3C7`
- Coral `#D9543E`, deep coral `#C2452F`
- Desert `#F07A52` → `#D9573F` → `#8E2F3A`
- Navy ink `#13203F`

A few habits that will save you trouble:

- Set a colour by typing its hex code into the **Hex** field of the Color panel. Dialogs, popovers and the gradient editor have a **Hex color** field too.
- Positions are canvas pixels. Keep an eye on the **X** and **Y** readout in the status bar.
- New layers appear directly above the active layer, so click the right row before you click **Add Layer**. Double-click a layer's name to rename it.
- In filter dialogs, press [[Tab]] after typing a value, not [[Enter]]. **Enter applies the filter** straight away.
- Layer effects and the **Blend** menu live behind the effects button on each layer row.

> **Note:** Shortcuts are written for a Mac. On Windows or Linux use [[Ctrl]] wherever it says [[Cmd]].

## Start the document, guides and night sky

![A 1200 by 1600 canvas filled with a gradient from deep navy at the top to teal at the horizon guide, with blue guides at 100, 600 and 1100 across and 100 and 1180 down](01-sky-gradient-guides.webp)

Choose **File → New**, type **1200 × 1600** px and click **Create**. Lopsy gives you a *Background* and an empty *Layer 1* inside a group called *Project*. Rename *Layer 1* to *Sky*.

Drop the layout guides. Click the top ruler at **100**, **600** and **1100** for the side margins and the centre line. Then click the left ruler at **100** for the top margin and at **1180** for the horizon, where every bar of the chart will stand.

Pick the **Gradient** tool (it has no shortcut, so click it in the toolbox) and make sure **Type** is **Linear**. Click **Advanced…** to open the gradient editor. Set the first stop to `#0B1433` and the last to `#5FA89E`. Click the bar at about 45% and set that stop to `#18375A`, then at about 75% and set it to `#2B6B78`. Click **Done**, then drag from the top edge of the canvas straight down to the horizon guide.

## Spray a starfield

![The navy sky now dotted with small cream stars in loose rows, with a few larger and brighter ones scattered between them](02-starfield.webp)

Add a layer called *Stars* and set the foreground to `#F4E8CC`. Choose the **Spray** tool (**J**) and set **Size 45**, **Density 1**, **Opacity 70** and **Softness 10**.

Sweep back and forth across the sky in long, slightly wavy passes, about 70 px apart, from the top down to about y = 1000. Stop before the horizon, because the lower sky will fade out later anyway. Then raise **Size** to **120** and **Opacity** to **95** and make three more passes. The bigger size throws fewer, larger dots, which gives the sky some depth.

Finally pick the **Brush** (**B**) at **Size 7** and **Hardness 60** and click a handful of single bright stars into the gaps.

> **Tip:** Keep the passes loose. Perfectly straight rows look like a pattern instead of a sky.

## Add sunburst rays

![The Sunburst dialog with 40 rays, Length 42, Width 14, Taper 100, Fade 100, Softness 50, Center X 77.5, Center Y 18.75 and Opacity 45](03-sunburst-rays.webp)

Add a layer called *Sun Rays* and set the foreground to `#F2B13B`. Choose **Filter → Sunburst** and set:

- **Rays 40**, **Length 42**, **Width 14**
- **Taper 100**, **Fade 100**, **Softness 50**
- **Center X 77.5** and **Center Y 18.75**, which puts the centre at (930, 300) where the star will go
- **Opacity 45**

Click **Apply**. Open the layer's effects and set **Blend** to **Screen**, so the rays brighten the sky instead of muddying it.

## Paint the Kepler star

![A glowing orange sphere at the top right, lit from the upper left, with a soft gold glow around it and the rays radiating behind](04-kepler-star.webp)

Add a layer called *Kepler Star*. With the **Elliptical Marquee**, drag from (815, 185) to (1045, 415). Marquees draw corner to corner, so that gives a circle 230 px across, centred on (930, 300), the centre of the rays.

Switch the **Gradient** tool to **Radial** and open **Advanced…**. Use four stops: `#FFF6DC`, `#F8C75A` at 45%, `#F08A3C` at 80% and `#E2583E`. Drag from a point slightly up and left of the circle's centre out to its right edge. The off-centre highlight makes the star look round. Press [[Cmd+D]] to deselect.

Open the layer effects, turn on **Outer Glow**, set its colour to `#F8B84A`, **Size 70** and **Opacity 60**.

## Draw the orbit rings

![Three thin aqua ellipses centred on the star, getting wider and taller outward, with the outermost running off the right edge of the canvas](05-orbit-rings.webp)

Click *Sun Rays* and add a layer called *Orbits*, so the rings pass *behind* the star.

Choose the **Shape** tool (**U**) and set **Shape** to **Ellipse** and **Output** to **Pixels**. Click the **Fill** swatch and choose **Remove fill**. Click the **Stroke** dash, type `8ED3C7` and set **Width** to **3**.

Shapes grow outward from where you press. Press on the star's centre and drag out to draw each ring:

- about 250 px right and 66 px down for the inner ring
- 400 px right and 108 px down for the middle ring
- 580 px right and 160 px down for the outer ring, which runs off the canvas

Set the layer's opacity to **55%** so the rings sit back.

## Put planets on the orbits

![Three small dots on the orbit rings: a salmon one and a cream one on the right, and a mustard one on the lower left of the outer ring](06-orbiting-planets.webp)

Add a layer called *Orbit Planets*. Still with the Shape tool, set **Fill** to `#F59E83` and remove the stroke. Hold [[Cmd]] while you drag to keep the circle round. Shapes grow from where you press, so press on the inner ring at the right, near (1165, 323), and drag 13 px out for a 26 px dot.

Change the fill to `#F4E8CC`, press on the middle ring near (1130, 394) and drag 9 px out. Then change it to `#F2B13B`, press on the bottom of the outer ring near (780, 455) and drag 18 px out for a larger planet.

## Raise the pylons

![Five cream bars with rounded corners standing on the horizon guide, each centred on its own blue guide, the middle one by far the tallest](07-pylon-bars.webp)

These are the chart's bars. The tallest, Neptune-like (1,357 planets), is **520 px** tall, so every bar uses the same scale: 1 px for about 2.6 planets.

Click the top ruler at **180**, **390**, **810** and **1020** to add a guide for each bar's centre (600 is already there). Click *Kepler Star* and add a layer called *Pylons*.

With the **Shape** tool set **Shape** to **Rectangle**, **Fill** to `#F4E8CC`, no stroke and **Corner Radius 16**. Each bar is **92 px** wide and runs from its top down to y = 1226. The bottom 46 px will hide under the ground, so the rounded bottom corners never show. Because the rectangle grows from its centre, press on the bar's guide at the centre height listed below and drag out to the bar's right edge (46 px right) at y = 1226. The press snaps onto the guide.

- **Earth-size** on the 180 guide: 158 px tall, top at y = 1022, centre y = 1124
- **Super-Earth** on the 390 guide: 321 px tall, top at y = 859, centre y = 1042
- **Neptune-like** on the 600 guide: 520 px tall, top at y = 660, centre y = 943
- **Jupiter-size** on the 810 guide: 62 px tall, top at y = 1118, centre y = 1172
- **Super-Jupiter** on the 1020 guide: 5 px tall, top at y = 1175, centre y = 1200

> **Tip:** The Super-Jupiter bar is only 5 px tall. That's the data: there are just 14 of these giants. Don't be tempted to make it bigger.

## Shade the pylons like polished columns

![Marching ants around just the Earth-size pylon, made by intersecting the Pylons layer shape with a rectangle, with the transform box shown around it](08-pylon-shading-selection.webp)

[[Cmd]]-click the *Pylons* thumbnail in the Layers panel to load all five bars as a selection. Pick the **Rectangular Marquee**, hold [[Shift]]+[[Alt]] and drag a box around just the first bar. That intersects the selection, so only that bar stays selected.

Pick the **Gradient** tool in **Linear** mode and set four stops: `#CDB083`, `#FFF9EA` at 32%, `#F1E1BE` at 60% and `#B8935E`. Drag straight across the bar from its left edge to its right edge. The bright stop left of centre makes it read as a cylinder.

Repeat for each bar: [[Cmd]]-click the thumbnail again, [[Shift]]+[[Alt]]-drag around the next bar and drag the gradient across it. Deselect when you're done.

## Add a gold plate on each bar

![Thin gold strips selected on top of each pylon, slightly wider than the bars, with marching ants around all five](09-value-plates.webp)

When a planet sits on a bar, people tend to read the *top of the planet* as the value. A gold plate across the top of each bar shows exactly where the bar ends.

Add a layer called *Bar Plates*. With the **Rectangular Marquee**, drag a strip **116 px** wide and **6 px** tall across the top of the first bar, centred on its guide. Hold [[Shift]] and add a matching strip to the top of each other bar. Set the foreground to `#F6C35A`, choose **Edit → Fill**, then deselect.

## Build the desert ground

![The area below the horizon filled with a mottled brick-red ground fading darker toward the bottom, with a thin cream line along the horizon](10-desert-ground.webp)

Add a layer called *Ground*. With the **Rectangular Marquee**, drag from just off the left edge on the horizon guide to past the bottom-right corner. The top edge snaps to the guide. Fill it with a **Linear** gradient from `#F07A52` through `#D9573F` (35%) to `#8E2F3A`, dragged from the horizon to the bottom. Deselect.

Give it some grit with **Filter → Add Noise**: **Amount 8**, **Mono**, **Gaussian**. Then tone it down with **Filter → Hue/Saturation**: **Saturation −28**, **Lightness −6**.

For dust, add a layer called *Dunes*, set the foreground to `#FFE2B8` and run **Filter → Clouds** with **Scale 3**. Clouds fills the whole layer, so [[Cmd]]-click the *Ground* thumbnail, choose **Select → Inverse** and press [[Delete]]. Set the layer's blend mode to **Overlay** at **45%** opacity.

Last, add a layer called *Horizon Rule*. Pick the **Brush** at **Size 6** and **Hardness 100** with `#F4E8CC`. Click just off the left edge at y = 1183, then [[Shift]]-click just off the right edge to draw a straight line.

## Paint the five planets

![The blue Neptune-like planet being shaded with a radial gradient inside a circular marquee on top of the tallest pylon](11-planet-gradients.webp)

Each planet gets its own layer, a circular marquee and a radial gradient. Click *Horizon Rule* so the planets stack above the ground. For each planet: add a layer, drag an **Elliptical Marquee** circle from the top-left corner to the bottom-right corner listed below (centred on its guide, its bottom touching the plate), then drag a **Radial** gradient from a point up and left of the centre to just past the lower-right edge.

- *Earth-size*: 34 px, from (163, 988) to (197, 1022), `#E4F7FA`, `#5AB3D6` at 40%, `#1D4F7C`
- *Super-Earth*: 50 px, from (365, 809) to (415, 859), `#E2F8EA`, `#62C3A0` at 40%, `#22675C`
- *Neptune-like*: 84 px, from (558, 576) to (642, 660), `#DCE9FF`, `#6A98E6` at 40%, `#26408C`
- *Jupiter-size*: 130 px, from (745, 988) to (875, 1118), `#FFF1D6`, `#EDB36A` at 45%, `#9E5130`
- *Super-Jupiter*: 160 px, from (940, 1015) to (1100, 1175), `#FFE4DA`, `#F2937F` at 45%, `#93384A`

The planet sizes follow the size classes (Neptune-like is roughly 2.5 times Earth's diameter) but are squeezed so all five fit. That's why the bars, not the planets, carry the numbers.

## Add cloud bands to the giants

![A horizontal strip selection clipped to the Jupiter-size planet's circle, with two darker bands already filled above it](12-cloud-band-selection.webp)

Click *Jupiter-size* and add a layer called *Jupiter-size Bands*. Set the foreground to `#B8663A`.

[[Cmd]]-click the *Jupiter-size* thumbnail to select the planet. With the **Rectangular Marquee**, [[Shift]]+[[Alt]]-drag a horizontal strip across it, wider than the planet, so the band follows the planet's round edge. Choose **Edit → Fill**. Repeat for four bands of different thicknesses, loading the planet again each time. Deselect.

Set the band layer to **Multiply** at **50%** opacity and soften it with **Filter → Gaussian Blur** at **Radius 2**. Then click *Super-Jupiter*, add a layer called *Super-Jupiter Bands* and repeat the whole process with `#A5465A`: four bands, **Multiply** at **50%** and a 2 px blur.

## Tilt a ring around the Super-Jupiter

![A thin gold ellipse around the pink planet inside a rotated selection box with its rotate handles, tilted about 16 degrees up to the right](13-ring-rotate.webp)

Click *Super-Jupiter Bands* and add a layer called *Ring*. With the **Shape** tool set to **Ellipse**, remove the fill and set the stroke to `#F6CB63` at **Width 7**. Press on the planet's centre and drag 116 px right and 26 px down for a flat ellipse.

Draw a **Rectangular Marquee** around the ring with the planet's centre in the middle. Switch to the **Move** tool (**V**) and drag the top-right rotate handle (the circle outside the corner) upward, about 15° counter-clockwise, so the ring tilts up to the right. Hold [[Cmd]] while you drag to snap the angle to 15° steps. Press [[Enter]] to commit and [[Cmd+D]] to deselect.

## Tuck the back of the ring behind the planet

![Marching ants around the top half of the planet, cut along the ring's tilted centre line, ready to delete](14-ring-behind-planet.webp)

A real ring passes in front of the planet at the bottom and behind it at the top. With *Ring* still active, [[Cmd]]-click the *Super-Jupiter* thumbnail to select the planet.

Pick the **Lasso** (**L**), hold [[Shift]]+[[Alt]] and draw a shape that covers the top half of the planet, with its lower edge following the ring's tilted centre line. The intersection leaves only the part of the planet above that line. Press [[Delete]] to erase the ring there, then deselect.

## Group the planets

![The Layers panel with a Planets group holding the five planet layers, both band layers and the Ring](15-planets-group.webp)

Click *Ring*, [[Shift]]-click *Earth-size* to select everything in between, and choose **Layer → Group Layers**. Rename the group *Planets*. Now the whole set can be hidden, moved or nudged as one.

## Set the Kepler script and tilt it

![The word Kepler in a large gold script at the top left, inside its transform box, rotated about 8 degrees so it rises to the right](16-kepler-script-rotated.webp)

Click *Horizon Rule* first. Two reasons: the new text then lands outside the *Planets* group, and the options bar applies to whatever text layer is selected, so it's safest to set up new text while a plain layer is active.

Set the foreground to `#F6C35A`. Pick the **Text** tool (**T**), choose **Yellowtail**, **Size 210** and **Align Left**. Click near the left margin around y = 300, type `Kepler` and press [[Tab]] to commit.

Switch to the **Move** tool and drag the text up so the tall K starts just below the top margin. Then drag the top-right rotate handle up and to the left, about 8° counter-clockwise. A rising baseline is the classic mid-century car-badge look. The text stays live, so you can still edit it later.

## Give the script an offset shadow

![Kepler with a hard coral shadow offset down and to the right, like a two-colour print](17-kepler-offset-shadow.webp)

Open the *Kepler* layer's effects and turn on **Drop Shadow**. Set the colour to `#D9543E`, **Offset X 7**, **Offset Y 7**, **Blur 0** and **Opacity 100**. With no blur, the shadow reads as a second ink colour printed slightly out of register, which is very 1950s.

## Add EXOPLANETS and the subtitle

![EXOPLANETS in wide, letter-spaced cream capitals under the script, and a two-line cream subtitle below it](18-exoplanets-subtitle.webp)

Set the foreground to `#F4E8CC`. With the **Text** tool, click an empty patch of sky (away from the Kepler text, or you'll start editing it) and type `EXOPLANETS`. While the cursor is still in the text, choose **Michroma** at **Size 52**, then press [[Tab]]. In the **Text** panel set **Letter spacing** to **9**. Use the **Move** tool to drag it under the script, with its left edge on the 100 margin and its top about 25 px below Kepler's lowest descender.

Set the foreground to `#EFE3C8` and click below EXOPLANETS. Type `2,787 planets confirmed by NASA's`, press [[Enter]], type `Kepler space telescope, sorted by size`, then choose **Josefin Sans**, **Regular**, **Size 27** while still editing. Press [[Tab]]. In the Text panel set **Line height 1.35** and **Letter spacing 1**.

To keep the small text readable over the stars, give it a **Drop Shadow** in `#0B1433` with **Offset X 0**, **Offset Y 2**, **Blur 10** and **Opacity 90**. That's a soft dark halo, not a visible shadow.

## Group and move the title block

![The Kepler, EXOPLANETS and subtitle layers framed together by one set of transform handles after moving the Title group up](19-title-group-move.webp)

Click *Kepler*, [[Shift]]-click the subtitle layer and choose **Layer → Group Layers**. Rename the group *Title*.

With the group selected, the **Move** tool frames all three layers. Drag the block up about 55 px, until the bottom of the subtitle sits at about y = 455. That leaves room above the tallest pylon for the number you'll add over its planet.

## Clear the sky behind the title with a group mask

![A feathered rectangular selection around the title block on the Sky Details group mask, before it's filled, with the stars, rays and orbit rings still showing behind the text](20-sky-mask-selection.webp)

The stars, rays and rings still run through the lettering. Rather than erasing three layers, mask them as one. Click *Stars*, [[Shift]]-click *Orbits*, choose **Layer → Group Layers** and name the group *Sky Details*. Click **Add Mask** at the bottom of the Layers panel.

Pick the **Rectangular Marquee**, set **Feather** to **40** and drag a box around the whole title block, a little bigger than the text. Set the foreground to `#262626` and choose **Edit → Fill**. Because the mask is being edited, this fills the mask, not the pixels: dark grey hides most of the sky detail there and leaves a faint trace. Deselect.

Set **Feather** to **120**, drag a box from about y = 950 down past the horizon and fill it with `#444444`. The stars and rays now fade out before they reach the chart. Set **Feather** back to **0**.

## Label each bar with its count

![The numbers 413, 838, 1,357, 161 and 14 in cream wide capitals, each centred over its planet with the same gap above it](21-value-labels.webp)

Click *Horizon Rule*, click the **New Group** button in the Layers panel and name the group *Data Labels*. With the group selected, set the foreground to `#F4E8CC` and pick the **Text** tool. Choose **Michroma**, **Size 28** and **Align Center**. Point text is centred on the spot you click.

Click on each bar's guide a little above its planet and type its count: `413`, `838`, `1,357`, `161` and `14`. Press [[Tab]] after each one.

Now even out the gaps. With the **Move** tool, nudge each number with the arrow keys ([[Shift]]+arrow moves 10 px) until its baseline sits **14 px** above the top of its planet. Matching gaps matter more than you'd think: one number floating higher than the rest looks like a different value.

## Name the size classes on the ground

![Size class names in small bold cream capitals on the brick-red ground under each pylon, with the radius range under each in pale gold](22-size-class-labels.webp)

Click the *Data Labels* group again. Set the foreground to `#F4E8CC` and the text options to **Josefin Sans**, **Bold**, **Size 19**, **Align Center**. Click on each guide just below the horizon and type `EARTH-SIZE`, `SUPER-EARTH`, `NEPTUNE-LIKE`, `JUPITER-SIZE` and `SUPER-JUPITER`. Give each **Letter spacing 1.5** in the Text panel.

Click the group once more, switch to `#F8D48A` and **Regular**, and add a second line about 33 px lower under each name: `under 1.25× Earth`, `1.25–2× Earth`, `2–6× Earth`, `6–15× Earth` and `over 15× Earth`. Set their **Letter spacing** to **0.5**.

## Draw the data card

![A cream card with rounded corners and a soft dark shadow sitting on the ground between the side margins, below the size labels](23-data-card.webp)

Click the left ruler at **1300** and **1565** for the card's top and bottom. Click *Horizon Rule* and add a layer called *Data Card*.

With the **Shape** tool set to **Rectangle**, **Fill** `#F4E8CC`, no stroke and **Corner Radius 22**, press on the 600 guide halfway between the two new guides and drag out to where the 1100 and 1565 guides cross. Both points snap. Add a **Drop Shadow** in `#2A0F18` with **Offset Y 8**, **Blur 18** and **Opacity 45**.

## Build the year chart on a grid

![Zoomed in on the card with an 8 px grid shown. Tiny marquee strips sit along the chart's baseline, with a taller one for 2021, ready to fill navy](24-year-bars-marquee.webp)

Zoom in on the card ([[Cmd]] + scroll) and add a layer called *Year Bars*. Press [[Cmd+']] to show the grid, set the grid size to **8 px** in the options bar and **uncheck Snap**. The grid is just a ruler for your eye here, because snapping would round the shortest bars down to nothing.

The bars are **32 px** wide and **48 px** apart, with the left edge of the 2009 bar at x = 176, on a baseline at y = 1496. The tallest, 2016 with 1,276 planets, is **120 px**, so each bar is its count × 120 ÷ 1,276, with a minimum of 2 px.

Here are the counts, with each bar's height in brackets:

- 2009: 4 (2 px), 2010: 12 (2), 2011: 54 (5), 2012: 59 (6), 2013: 73 (7), 2014: 784 (74)
- 2015: 46 (4), 2016: 1,276 (120), 2017: 9 (2), 2018: 9 (2), 2019: 3 (2), 2020: 56 (5)
- 2021: 311 (29), 2022: 7 (2), 2023: 73 (7), 2024: 5 (2), 2025: 5 (2), 2026: 1 (2)

Fill them in three passes with the **Rectangular Marquee**, holding [[Shift]] to add each bar and using **Edit → Fill**:

1. Years with fewer than 15 planets as 2 px ticks in light grey `#B9AE95`, so a tick can't be mistaken for a real bar.
2. The other ordinary years in navy `#13203F`.
3. 2014 and 2016 in coral `#D9543E`. Those are the two big batch releases, when hundreds of candidates were confirmed at once.

Press [[Cmd+']] again to hide the grid.

## Label the card and colour part of the legend

![The card's legend line being edited, with "Red: 2014 and 2016 batch releases" selected so it can be coloured red](25-legend-colour-range.webp)

With *Year Bars* active, set the foreground to `#13203F` and add these with the **Text** tool:

- `DISCOVERIES PER YEAR` in **Josefin Sans Bold 18**, **Align Left**, at the card's top-left inside corner, with **Letter spacing 3**
- the years `2009`, `2012`, `2015`, `2018`, `2021` and `2024` in **Regular 14**, **Align Center**, clicked just under their bars, with **Letter spacing 1.5**
- the counts `784`, `1,276` and `311` in **Bold 16**, **Align Center**, nudged 8 px above their bars
- `Data: NASA Exoplanet Archive, Dec 2026` in **Regular 14**, **Align Right**, at the card's bottom-right corner, after switching the foreground to a softer `#5B6175`

Choose each alignment **before** you click to place the text.

For the legend, click *Year Bars* again, keep the foreground at `#5B6175` (only the spaces will keep it) and choose **SemiBold 14**, **Align Right**. Click inside the card's top-right corner and type `Red: 2014 and 2016 batch releases`, three spaces, then `Grey: under 15 planets`. While you're still editing, drag across the first phrase to select it. Click the **Text color** swatch in the options bar and set it to `#C2452F`. Then drag across the grey phrase and colour it `#9A8D70`. Press [[Tab]].

## Mark the end of the mission

![The finished card: a dotted red line rises between 2018 and 2019, with a red italic note beside it reading Kepler retired, Oct 2018. Later finds came from its archive](26-card-notes.webp)

Add a layer called *Mission End*. Pick the **Brush** at **Size 4**, **Hardness 100**, in `#D9543E`. Open the brush presets, go to **Shape** and set **Spacing** to **200**, which turns a stroke into a row of dots. Click between the 2018 and 2019 bars at x = 648, near the top of the chart area (y = 1376), then [[Shift]]-click straight down at the baseline (y = 1494).

Set the foreground to `#C2452F`, pick the Text tool and set **Josefin Sans SemiBold 15**, **Italic**, **Align Left**. Click 16 px to the right of the dotted line and type `Kepler retired, Oct 2018.`, [[Enter]], `Later finds came from its archive.`. Set **Line height 1.3**.

Select every card layer from *Data Card* up to `DISCOVERIES PER YEAR` and group them as *Year Card*.

## Build a retro rocket

![A cream rocket with a red nose cone, swept red fins, an aqua porthole ringed in navy and a glowing flame, standing upright in the empty sky left of the chart](27-rocket-parts.webp)

Zoom in on the empty sky left of the Super-Earth bar. Click *Horizon Rule*, click **New Group** and name it *Rocket*. The rocket is built upright around x = 230 and tilted afterwards. Add each part on its own layer, bottom layer first, so the flame and fins end up behind the body:

1. Add a layer called *Flame*. Drag an **Elliptical Marquee** from (217, 772) to (243, 828), a 26 × 56 px oval, and fill it with a **Radial** gradient `#FFF6DC` → `#F6C35A` (45%) → `#E2583E` dragged from its top down. Deselect and give the layer an **Outer Glow** in `#F6C35A`, **Size 22**, **Opacity 80**.
2. Add a layer called *Fins*. With the **Lasso**, draw a swept triangle on the left: start at (208, 718), go out and down to a point at (176, 792), back in to (214, 772) and close it. Hold [[Shift]] and draw the mirror image on the right, from (252, 718) out to (284, 792) and back to (246, 772). Then switch to the **Rectangular Marquee**, hold [[Shift]] and drag a thin 8 px strip from (226, 735) down to (234, 792) for the middle fin, seen edge-on. Fill with `#D9543E` and deselect.
3. Add a layer called *Rocket Body*. Drag an **Elliptical Marquee** from (204, 628) to (256, 772), a 52 × 144 px oval that covers the top of the fins. Fill it with a **Linear** gradient dragged across it from left to right: `#C9AE84`, `#FFF9EA` (35%), `#F1E1BE` (65%), `#A8875A`. **Don't deselect.** Hold [[Shift]]+[[Alt]] and drag a rectangle from above the nose down to y = 662. The selection shrinks to just the nose cone. Drag a red gradient across it: `#B23A2E`, `#F07A52` (40%), `#9A2F2A`. Then deselect.
4. Add a layer called *Porthole*. With the **Shape** tool set **Fill** `#8ED3C7` and a 4 px `#13203F` stroke. Press at (230, 686) on the body and drag 12 px out, holding [[Cmd]], for a 24 px window.

## Rotate the whole rocket

![The Rocket group framed by one transform box, rotated about 38 degrees clockwise so the nose points up to the right](28-rocket-group-rotate.webp)

Click the *Rocket* group's row and switch to the **Move** tool. With a group selected and no marquee, it frames all four layers at once. Drag the top-right rotate handle clockwise, about 38°, so the rocket climbs toward the star. Press [[Enter]]. Every part, including the flame's glow, turns together.

## Add a dotted exhaust trail

![A curving line of gold dots running from the rocket's flame down to just beside the Earth-size pylon, staying inside the left margin](29-dotted-trail.webp)

Click *Horizon Rule* and add a layer called *Trail*. Keep the **Brush** at **Spacing 200**, set **Size 11** and colour it `#F6C35A`. Drag one smooth curve from the flame down and to the left, ending beside the Earth-size pylon. It reads as though the rocket just took off from the smallest planet. Keep the curve inside the 100 margin. Set the layer to **85%** opacity.

## Finish with grain and a vignette

![The Project group's adjustments drawer open over the finished poster, listing the default Levels, Curves, Exposure, Hue / Saturation and Color Grading entries with a new Vignette set to 25 at the bottom](30-grain-vignette.webp)

Collapse the *Planets* group, click its row and click **Add Layer**. With a collapsed group selected, the new layer lands above the group, at the top of the stack. Name it *Grain*, fill it with `#808080`, run **Filter → Add Noise** at **30**, **Mono**, **Gaussian**, and set it to **Overlay** at **30%**. Mid-grey disappears in Overlay, so only the speckle shows, like ink on uncoated paper.

Open the effects on the *Project* group. Its drawer already lists Levels, Curves, Exposure, Hue / Saturation and Color Grading. These are neutral defaults that change nothing until you edit them, so leave them alone. Click **Add Adjustment → Vignette** and set it to **25** to darken the corners a little.

Press [[Cmd+;]] to hide the guides, then use **File → Quick Export PNG** for the finished poster and **File → Save Project** to keep the layered file.

> **Tip:** The chart works because of the habits, not the effects: one scale for every bar, plates that show where each bar ends, matching gaps between labels and planets, and a legend for every colour that means something.
