---
title: Design a Woodblock Print Billboard for a Hot-Spring Resort
description: Make a ukiyo-e style roadside billboard in Lopsy, with a bokashi sky, a snow-capped peak, kasumi mist, a steaming onsen, wood grain and a hanko seal.
published: 2026-12-03 23:00
updated: 2026-12-03
level: Advanced
duration: 150
tags: billboard, woodblock, ukiyo-e, japanese print, gradients, bokashi, lasso, layer masks, layer effects, groups, transforms, vertical text, texture filter, typography
related: ukiyo-e-great-wave-album-cover, woodblock-koi-zine-cover, vaporwave-sunset-billboard
cover: cover.jpg
coverAlt: Lopsy at fit-to-screen zoom showing the finished Xanadu Springs billboard. On the left is a framed woodblock-style landscape with a snow-capped mountain, a red sun, cream mist bands, a pine tree, a steaming pool and a small bathhouse. On the right, on cream paper, are the words XANADU SPRINGS, a tagline, a black NEXT EXIT pill and a red square seal. The Layers panel on the right lists the collapsed Scene group and the text layers.
finished: finished-xanadu-springs.webp
finishedAlt: The finished 3:1 billboard on warm cream paper. The left two thirds is a woodblock-style print inside a thin black frame. A Prussian-blue sky fades through peach to apricot. A twin-topped mountain with a jagged snowcap and carved blue gullies rises behind a flat vermilion sun with a dark rim. Two cream mist bands with stepped ends and a pink underside cross the mountain's base and the bottom of the sun. Below them are dark green foothills with a row of triangular pines, a turquoise pool ringed by three rounded rocks, three soft wisps of steam, and a small wooden bathhouse with glowing paper windows and two red lanterns. A tall pine with flat, tiered needle pads leans in from the left edge. A red-bordered cartouche in the top right of the print reads 温泉郷 vertically. Faint horizontal wood grain runs over the whole print. On the right, centred on the paper, the panel reads MOUNTAIN ONSEN · EST. 1892, then XANADU in large black capitals over SPRINGS in vermilion, a rule with a small red diamond, Soak above the clouds. in a serif, and Open-air baths · Mineral springs · Mountain inn in small grey-blue type. At the bottom are a black pill reading NEXT EXIT → 14 KM with a red underline shadow and a tilted red hanko seal reading 温泉.
project: tutorials/woodblock-hot-spring-resort-billboard/e0f38bf5f97e/woodblock-hot-spring-resort-billboard.lopsy
---

This tutorial builds a roadside billboard for an imaginary mountain resort, **Xanadu Springs**, in the style of a Japanese woodblock print (*ukiyo-e*). The left of the board is a framed print of the resort: a snow peak, a setting sun, bands of mist, a steaming *onsen* (hot-spring pool) and a little bathhouse. The right is a plain paper panel with the type. The canvas is 2400 × 800 px, a 3:1 billboard shape.

Woodblock landscapes by Hiroshige and Hokusai share a short list of devices, and the piece only works if you use them deliberately:

- **flat areas of colour**, each from its own carved block, with a dark **key line** around the shapes
- **bokashi**: a colour fading across a block, most famously the band of Prussian blue across the top of the sky (*ichimonji bokashi*)
- **kasumi**: horizontal bands of mist with stepped, squared-off ends that cut across the scene and hide what isn't important
- a big object in the **foreground**, here a pine, that frames the view and pushes the mountain back
- a title **cartouche**, a small upright label in a corner of the print
- the **wood grain** of the block showing faintly through the ink

Everything is drawn in Lopsy with selections, gradients, shapes, brushes and type. No photos are needed.

Along the way you'll use:

- ruler **guides**, the **Gradient Editor** and the **Gradient** tool inside selections
- the **Lasso**, **Rectangular** and **Elliptical Marquee**, adding to and intersecting selections, and [[Cmd]]-clicking a layer thumbnail to load its pixels as a selection
- the **Shape** tool for triangles, ellipses and a rounded pill
- **Copy**, **Paste**, **Flip Horizontal** and the Move tool's scale and rotate handles
- **Filter → Texture** (Rough, Streaks and Grain), **Gaussian Blur**, **Select → Inverse** and **Select → Shrink**
- **Stroke**, **Inner Glow**, **Outer Glow** and **Drop Shadow** effects, a **blend mode** and layer **opacity**
- **layer masks** on a layer and on a group, **groups**, moving a whole group, and dragging a group to a new place in the stack
- **Text** in Dela Gothic One, Kaisei Decol, Zen Kaku Gothic New, Shippori Mincho B1 and Yuji Boku, including **vertical text** and **letter spacing**

The palette:

- Sky `#1D3557` → `#4F7CA3` → `#F3DEBB` → `#F2B48A`
- Vermilion `#D8432C`, sun rim `#9E2A1C`
- Peak `#2B4568` → `#5A7894` → `#8FA3AE`, snow `#F4EEE2`
- Far range `#6F8AA3` → `#C9D2D2`
- Mist `#F7EEDC` → `#F4C3AE`, mist edge `#C9A98F`
- Foothills `#3F5F47` → `#22382E`, treeline `#1F3329`
- Pine `#2E4A3C`, needle tops `#5E8160`, bark `#7A5236` → `#3E271B`
- Bathhouse wood `#7A4E34`, paper windows `#F6E2B3`, lantern glow `#FFB347`
- Onsen `#9CD0C6` → `#3F8F95`, rock `#B3A491` → `#5E4E42`
- Paper `#F1E4C8`, ink `#1F1A17`, subline grey-blue `#4A5A6A`

> **Tip:** Positions are given as `x, y` in document pixels, and the status bar at the bottom left shows where your cursor is. Mac key names are used; on Windows and Linux use Ctrl for Cmd.

> **Tip:** A new layer appears just above the active one. Before you click **Add Layer**, click the row you want it to sit above. Most steps say which one. A new document puts its layers inside a top-level `Project` group, which is the document itself. Leave it where it is.

## Set up the canvas, guides and paper

![A blank 2400 by 800 canvas filled with cream paper, with blue guides near both ends and two close together a little right of centre](01-canvas-guides-paper.webp)

Create a new document `2400` × `800` px. If the rulers aren't showing, turn on **View → Show Rulers**. Click the top ruler at x `40`, `1560`, `1620` and `2360`, and the left ruler at y `40` and `760`.

The first two vertical guides are the left and right edges of the print. The second pair are the margins of the type panel. The 60 px between `1560` and `1620` is the gutter between the two.

Double-click `Background` and rename it `Paper`. Set the foreground to `#F1E4C8` in the **Color** panel's hex field and choose **Edit → Fill**. Then choose **Filter → Texture…**, click **Rough**, set **Amount** `14`, **Size** `2` and **Detail** `60`, and click **Apply**. This gives the paper a faint washi tooth, which you'll notice most behind the type.

## Paint the bokashi sky

![The Gradient Editor open over a rectangular selection, with four stops running from Prussian blue through steel blue and pale sand to apricot](02-sky-gradient-editor.webp)

Rename `Layer 1` to `Sky`. With the **Rectangular Marquee**, drag from the top-left guide crossing (`40, 40`) to the bottom-right one at `1560, 760`.

Pick the **Gradient** tool, leave **Type** on **Linear**, and click **Advanced…**. Click the bar to add stops until there are four, and set them to `#1D3557` at the left end, `#4F7CA3` at about 20%, `#F3DEBB` at about 50% and `#F2B48A` at the right end. Click **Done**.

Drag straight down from the top of the selection to about y `700`. The deep blue sits in a band along the top and melts into a warm dusk. That band is the *ichimonji bokashi*. Press [[Cmd+D]] to deselect.

## Add the sun

![The vermilion sun with a thin dark outline and a darker rim, and the Layer Effects drawer open on Inner Glow](03-sun-stroke-inner-glow.webp)

Click **Add Layer** and name it `Sun`. With the **Elliptical Marquee**, drag a circle 240 px across, centred at about `1230, 290`, in the upper right of the print. Fill it with `#D8432C`, then deselect.

Open the layer's effects drawer (the sparkle button on its row):

- **Stroke**: **Width** `3`, colour `#1F1A17`. This is the key line, and every shape in the print gets the same one.
- **Inner Glow**: **Size** `40`, **Opacity** `70`, colour `#9E2A1C`. It darkens the rim, like a bokashi wiped around the edge of the block.

Avoid an Outer Glow here. A soft halo looks airbrushed, and woodblock suns are flat discs.

## Lay in the far range

![A pale blue-grey range of low peaks across the print, still selected with marching ants, with its lower half fading lighter](04-far-range.webp)

Add a layer named `Far Range`. With the **Lasso**, draw a ragged line of low peaks across the whole print, about a third of the way up from the bottom. Rise to a high point just under the sun so it peeks out below the disc. Run the selection a little past the left and right edges and close it below the bottom edge. The scene will be masked to the frame later, so overshooting is fine.

With the **Gradient** tool, set two stops, `#6F8AA3` and `#C9D2D2`, and drag from the peak tops down to about y `620`. The range gets paler towards its foot, as if standing in haze. Deselect.

## Draw the main peak

![A tall mountain with a twin summit filling the left half of the print, shaded from dark indigo at the top to grey-blue at the foot](05-peak-gradient.webp)

Add a layer named `Peak`. Lasso a broad mountain:

- Start below the bottom-left corner and climb in a few steps to a summit at about `600, 150`, a little left of centre.
- Dip into a small notch, rise to a second, slightly lower top at about `680, 165`, then run a long, gentle slope down to the right edge at about y `630`.
- Close the shape below the frame.

The twin top keeps it from reading as a copy of a famous mountain.

Fill it with a three-stop linear gradient, `#2B4568` → `#5A7894` (about 55%) → `#8FA3AE`, dragged from the summit straight down to about y `700`. Deselect.

## Cut the snowcap

![The peak's selection intersected with a zigzag lasso, leaving marching ants around just the upper part of the mountain with a toothed lower edge](06-snowcap-intersect.webp)

[[Cmd]]-click the `Peak` thumbnail to load the mountain as a selection. Pick the **Lasso**, hold [[Shift+Alt]], and draw around the top of the mountain. Go well above the summit, then come back along a zigzag snowline that dips and rises about every 40 px, around y `270`–`350`. Releasing intersects the two selections. Only the part of the mountain above your zigzag stays selected.

Fill it with `#F4EEE2` and deselect. Then open the `Peak` effects and turn on **Stroke** with **Width** `3` and `#1F1A17`.

## Carve the gullies

![Thin blue lines running down the mountain below the snow teeth, with the selection inverted so everything outside the mountain is selected](07-gullies-clipped.webp)

Add a layer named `Gullies`. Pick the **Brush** with **Size** `4`, **Hardness** `80` and colour `#34506F`. Drag eight slightly wavy lines down the slopes, each starting just under a snow tooth and fanning outwards as it goes down, about 100 px long. Use [[Cmd+Z]] to take back any that wander, and [[Cmd+Shift+Z]] to bring them back if you change your mind.

A gully near the edge will probably run off the mountain into the sky. To trim it, [[Cmd]]-click the `Peak` thumbnail, choose **Select → Inverse**, and press [[Delete]] with `Gullies` still the active layer. Everything outside the mountain is cleared. Deselect.

## Draw the kasumi bands

![Two long horizontal selections with stepped, squared-off ends, one across the mountain's base and one across the bottom of the sun](08-kasumi-selection.webp)

Add a layer named `Kasumi`. Woodblock mist isn't soft. It's drawn as long bands with stepped ends, like a strip of paper with its corners notched.

With the **Lasso**, click from point to point to draw the first band. Make it about 60 px tall, starting at the left edge just above the treeline (its top near y `450`) and running about two thirds of the way across. Square off both ends with a small step, so the top edge drops a little near the left end and the bottom corner is notched at the right. Then hold [[Shift]] and draw a second, slimmer band starting a little right of centre and running past the right edge, so it crosses the bottom of the sun.

## Shade the mist

![The two cream mist bands in place, each with a soft blush along its underside and a thin warm outline](09-kasumi-bokashi.webp)

With both bands selected, set a gradient of `#F7EEDC`, `#F7EEDC` at 55% and `#F4C3AE`, and drag from the top of the lower band to its bottom. The lower band gets a blush underneath, like evening light.

The top band needs its own drag. Load the `Kasumi` pixels with [[Cmd]]-click, then hold [[Shift+Alt]] and drag a rectangular marquee around just the upper band to intersect. Drag the same gradient from its top to its bottom. Deselect, and give the layer a **Stroke** of **Width** `2` in `#C9A98F` so the bands have a soft edge, not a black one.

> **Tip:** The Gradient tool remembers its last stops. If you've used a different gradient in between, open **Advanced…** and set the mist colours again before you drag.

## Add foothills and a treeline

![Dark green rolling foothills across the bottom of the print with a key line, topped by two clusters of small triangular pines](10-foothills-treeline.webp)

Add a layer named `Foothills`. Lasso a gently rolling ridge across the bottom of the print, peaking around y `600`–`640`, and close it below the frame. Fill it with a gradient from `#3F5F47` to `#22382E`, top to bottom, deselect, and give it the same 3 px `#1F1A17` **Stroke**.

Add a layer named `Treeline`. Pick the **Shape** tool, set **Shape** to **Polygon**, **Sides** `3`, **Corner Radius** `0`, **Fill** `#1F3329` and no **Stroke**. Each little pine is three triangles stacked one above the other, each smaller than the one below. Put a cluster of six on the left of the ridge and a longer row of twelve on the right, leaving the middle open for the pool. Vary their size a little.

> **Tip:** The Shape tool grows from where you press, so press at the centre of each triangle and drag out to its corner.

## Pour the onsen

![A wide turquoise oval pool across the bottom of the print, with a dark outline and short white ripple lines](11-onsen-pool.webp)

Click the `Treeline` row, then add a layer named `Pool`. Drag an **Elliptical Marquee** about 900 × 100 px, centred at about `730, 712`, just above the bottom of the frame. Fill it with a gradient from `#9CD0C6` at the top to `#3F8F95` at the bottom, deselect, and add the 3 px ink **Stroke**.

For ripples, use the **Brush** at **Size** `3` in `#EAF6F1`, and drag seven short, nearly flat arcs of different lengths across the water.

## Duplicate a rock

![A rounded grey-brown rock on the right of the pool with scale handles around it, being enlarged from its corner](12-rock-copy-scale.webp)

Add a layer named `Rock West`. Lasso a rounded boulder about 130 × 70 px on the left rim of the pool, with a flatter bottom than top. Fill it with a gradient from `#B3A491` at the top to `#5E4E42` at the bottom.

With the selection still active, press [[Cmd+C]] then [[Cmd+V]]. The copy pastes in place as a new layer, already selected, with the **Move** tool active. Rename it `Rock East` and drag it to the right rim of the pool. Click **Flip Horizontal** in the options bar so it isn't an obvious copy, and press [[Enter]].

Committing the flip drops its handles. To get them back, [[Cmd]]-click the `Rock East` thumbnail to reload its pixels as a selection. Then hold [[Cmd]] while you drag the bottom-right corner handle outwards, which keeps the proportions, until the rock is about a quarter bigger. Press [[Enter]].

> **Tip:** Flip first, then scale. If you click Flip while a scale is still waiting to be committed, the scale is dropped.

## Tip a third rock into the water

![A third rock on the near edge of the pool, framed by rotation handles and tilted down to the left](13-rock-rotate.webp)

Press [[Cmd+V]] again for a third copy, rename it `Rock Front`, and drag it to the front edge of the pool, a little right of `Rock West`, so it overlaps the water. Grab the round rotation handle outside a corner and turn it about 16° anticlockwise, as if it has slumped into the pool. Press [[Enter]] and deselect.

Give all three rocks the 3 px ink **Stroke**.

## Group the onsen

![The Layers panel with a new Onsen group above Treeline, and the pool and rocks visible in front of the foothills](14-onsen-group-reorder.webp)

Click `Pool`, [[Shift]]-click `Rock Front`, and choose **Layer → Group Layers**. Name the group `Onsen`.

The pool has to sit in front of the foothills. If your pool or rocks disappear behind them, the layers were added in the wrong place. Collapse the group, then drag its row by the grip on the left and drop it on the top half of the `Treeline` row.

## Build the bathhouse walls

![A small wooden building wall with vertical board texture and two rectangular selections for its paper windows](15-bathhouse-walls.webp)

Click the `Onsen` row and add a layer named `Bathhouse Walls`. Drag a rectangle 190 × 110 px on the foothills to the right of the pool, with its top-left at about `1310, 600`, and fill it with `#7A4E34`.

Turn it into planks with **Filter → Texture…**: click **Streaks**, and set **Amount** `40`, **Size** `3`, **Stretch** `20`, **Angle** `90` and **Contrast** `20`. The streaks run vertically like boards.

For the paper windows, drag a 66 × 52 px marquee on the left half of the wall, then hold [[Shift]] and drag a second one on the right half. Fill both with `#F6E2B3`, deselect, and add the ink **Stroke**.

## Roof it and hang the lanterns

![The finished bathhouse with a dark upswept roof, a thick ridge, lattice windows and two small red lanterns glowing on cords at the eave corners](16-roof-lanterns.webp)

- **Lattice:** add a layer named `Lattice`. With the **Pencil** at **Size** `2` in `#3B2618`, click and [[Shift]]-click to draw two vertical and two horizontal bars across each window.
- **Roof:** add a layer named `Roof`. Lasso a roof that is wider than the walls, with eaves that flick up at both ends, and fill it with `#2E2A2E`. On the same layer, drag a **Rectangular Marquee** about 134 × 16 px along the top of the roof and fill it with `#1F1A17` for a thick ridge cap. Deselect and add the ink **Stroke**.
- **Lanterns:** add a layer named `Lanterns`. Pencil a short cord down from each eave tip, then hang a small `#D8432C` oval, about 16 × 22 px, from each. Give the layer an **Outer Glow** with **Size** `18`, **Opacity** `70` and `#FFB347`. They should look lit without blooming.

Group the four layers as `Bathhouse`.

## Nudge the whole bathhouse

![The Bathhouse group selected with the Move tool, its transform box around the building, slid 30 px to the left](17-bathhouse-group-move.webp)

The right lantern sits too close to the frame. Click the `Bathhouse` group row, pick the **Move** tool, and drag the building about 30 px to the left. Everything in the group moves together, so the walls, lattice, roof and lanterns stay lined up.

Press [[Cmd+Z]] and [[Cmd+Shift+Z]] once each to check that the move undoes and redoes as one step. Deselect, then collapse the group.

## Raise the steam

![Three soft white wisps of steam rising from the pool and fading out higher up, with a gradient mask on the Steam layer in the Layers panel](18-steam-mask.webp)

Click `Bathhouse` and add a layer named `Steam`. Pick the **Brush** at **Size** `16`, **Hardness** `40`, colour `#FBF6EC`. Draw three wisps, each starting on the water and wavering upwards in a loose S, of different heights: a tall one left of centre, a middle one, and a short one leaning the other way. Apply **Filter → Gaussian Blur…** with **Radius** `4`.

Steam should thin out as it rises. Click **Add Mask** with nothing selected. The new mask becomes the editing target. Pick the **Gradient** tool, open **Advanced…** and set the two stops to white and black (it still holds your last colours). Then drag from the water surface up to about y `450`. Where the mask is black the wisps vanish, so they fade out towards the top. Click the layer's own thumbnail to stop editing the mask, and set the layer's opacity to `85%`.

## Plant the pine trunk

![A tall, leaning trunk selection on the left edge of the print, with three branches added, filled with a rough brown bark texture](19-pine-trunk.webp)

Add a layer named `Pine Trunk`. Lasso a trunk that rises from below the bottom-left of the print, kinks left and right a few times, and leans to the right as it climbs to about y `150`, tapering from about 60 px wide to 20 px. Hold [[Shift]] and add three branches: a long one reaching right from about a third of the way down to about x `420`, and two short stubs pointing left lower down.

Fill it with a gradient from `#7A5236` to `#3E271B`, dragged across the trunk from left to right. Then apply **Filter → Texture…** with **Rough**, **Amount** `50`, **Size** `4`, **Detail** `60`, **Stretch** `6`, **Angle** `80` and **Contrast** `20` for bark. Deselect and add the ink **Stroke**.

## Add the needle pads

![Five flat, tiered needle pads on the ends of the pine's branches, each dark green with a lighter top and a faint streaked texture](20-pine-canopy.webp)

Add a layer named `Pine Canopy`. Pick the **Shape** tool, set **Shape** to **Ellipse**, **Fill** `#2E4A3C`, **Stroke** `#1F1A17` and **Width** `3`. Draw five flat ellipses, each sitting on the end of a branch or the top of the trunk: a big one on the crown, two along the long branch, and one on each stub. Keep the lowest pad clear of the mist band.

Now switch the **Fill** to `#5E8160` and remove the stroke. Draw a smaller ellipse in the upper half of each pad, about three quarters of its width, so each pad gets a lighter top tier.

Load the canopy with a [[Cmd]]-click and apply **Texture…** with **Streaks**, **Amount** `22`, **Size** `2` and **Stretch** `8` to suggest needles. Deselect, and group the trunk and canopy as `Pine`.

## Mask the scene to the frame

![All the scene layers grouped as Scene, with a rectangular selection matching the print frame just before Add Mask is clicked](21-scene-mask.webp)

Collapse `Pine`. Click `Sky`, [[Shift]]-click `Pine`, and choose **Layer → Group Layers**. Name the group `Scene`.

Drag a rectangular marquee from `40, 40` to `1560, 760`, exactly on the four guides, and click **Add Mask**. With a selection active, the group's mask reveals only the selection. Every overshoot you left on the far range, peak, mist, foothills, pool and trunk is now trimmed cleanly to the frame. Deselect.

## Print in the wood grain

![A grey layer of long, fine horizontal streaks covering the print area, about to be set to Overlay](22-woodgrain-texture.webp)

Inside the `Scene` group, click `Pine` and add a layer named `Woodgrain`, so it sits at the top of the group. Press [[Cmd+A]], fill with `#808080`, and deselect.

Apply **Filter → Texture…** twice:

1. **Streaks**: **Amount** `60`, **Size** `6`, **Detail** `85`, **Stretch** `12`, **Angle** `2`. These are long, slightly uneven grain lines, tilted a hair so they don't look ruled.
2. **Grain**: **Amount** `25`, **Size** `1.5`. This is the tooth of the paper the print was pulled on.

Open the layer's effects drawer, set **Blend** to **Overlay**, and drop the layer's opacity to `16%`. The grain should only show when you look for it. Because the layer is inside `Scene`, the group mask keeps it off the type panel.

## Rule the frame

![The finished print area with a crisp black keyline around it and faint wood grain over the whole scene](23-frame-keyline.webp)

Collapse `Scene`, click its row, and add a layer named `Frame`. Drag a marquee from `34, 34` to `1566, 766`, 6 px outside the guides, and fill it with `#1F1A17`. Choose **Select → Shrink…**, enter `6`, and press [[Delete]]. That leaves a 6 px black frame that sits just outside the masked scene.

## Add the title cartouche

![A narrow vertical red-bordered label in the top right of the print, with 温泉郷 set vertically in black inside it](24-cartouche.webp)

Add a layer named `Cartouche`. Drag a 64 × 216 px marquee in the top-right corner of the print, at about `1462, 70`, and fill it with `#D8432C`. **Select → Shrink…** by `6` and fill with `#F7EEDC`, leaving a red border. Deselect.

With `Cartouche` still active, pick the **Text** tool. Set the font to **Shippori Mincho B1**, **ExtraBold**, size `44`, colour `#1F1A17`, and click **Toggle vertical text** in the options bar. Click inside the label, type `温泉郷` (*onsenkyō*, hot-spring village), and press [[Tab]] to commit. Rename the layer `Cartouche Title`. With the **Move** tool, nudge it with the arrow keys until the column is centred in the cream with equal space above and below.

> **Tip:** Start each new piece of text from a raster layer such as `Cartouche`. If a text layer is active, changing the font or size in the options bar restyles that layer instead.

## Set the headline

![XANADU in black over SPRINGS in vermilion, both in Dela Gothic One and both exactly the same width, centred in the right-hand panel](25-headline.webp)

Click `Cartouche` again and switch off **Toggle vertical text**, which stays on for new text until you turn it off. Set **Dela Gothic One**, size `104`, colour `#1F1A17`, click in the panel and type `XANADU`. Commit with [[Tab]] and rename the layer `Headline Xanadu`. Repeat for `SPRINGS` in `#D8432C` as `Headline Springs`.

`SPRINGS` has one more letter, so it is wider. To make the two lines the same width, select `Headline Xanadu` and open the **Text** panel. Raise **Letter spacing** until its width matches `SPRINGS`. At these sizes, about `13` does it. Centre both lines between the panel guides (`1620` and `2360`) with the arrow keys, with about 36 px between them.

## Kicker and divider

![Close-up of the type panel: MOUNTAIN ONSEN · EST. 1892 in spaced black capitals above the headline, and a black rule with a small red diamond in the middle below it](26-kicker-divider.webp)

Start from `Cartouche` again. Type `MOUNTAIN ONSEN · EST. 1892` and rename the layer `Kicker`. Set it in **Zen Kaku Gothic New**, **Black**, size `26`, colour `#1F1A17`, with **Letter spacing** `8`, and centre it about 60 px below the top of the panel.

> **Tip:** New text keeps the last colour and letter spacing you used, so check both each time. After `SPRINGS`, the colour is still vermilion.

For the divider, add a layer named `Divider`. With the **Pencil** at **Size** `3` in `#1F1A17`, click at the left edge of the headline and [[Shift]]-click just short of the centre. Draw a matching rule on the right, leaving a 48 px gap in the middle, so the rules run exactly as wide as the headline. Lasso a small diamond in the gap and fill it with vermilion. Put the divider about 60 px below `SPRINGS`.

## Tagline and subline

![The panel with the tagline Soak above the clouds. and a smaller grey-blue line of amenities centred under the divider](27-tagline-subline.webp)

From `Cartouche` again, type `Soak above the clouds.` and rename the layer `Tagline`. Set it in **Kaisei Decol**, size `56`, colour `#1F1A17`, **Letter spacing** `0`, and centre it about 60 px below the divider.

Under it, add `Open-air baths · Mineral springs · Mountain inn` as `Subline`, in **Zen Kaku Gothic New**, **Medium**, size `24`, colour `#4A5A6A`, **Letter spacing** `2`, with about 20 px of space between the two lines.

Aim for even gaps from the kicker down through the headline, divider and tagline. The panel shouldn't bunch at the top and leave a hole above the pill.

## Make the exit pill

![A black rounded pill with a vermilion shadow underneath, reading NEXT EXIT → 14 KM in cream letter-spaced capitals](28-exit-pill.webp)

Add a layer named `Exit Pill`. With the **Shape** tool, set **Shape** to **Rectangle**, **Corner Radius** `40`, **Fill** `#1F1A17` and no stroke. Press at the pill's centre, about `1880, 658`, and drag out to its bottom-right corner for a pill about 390 × 80 px. Leave the same margin below the pill as there is above the kicker. Add a **Drop Shadow** with **Offset X** `0`, **Offset Y** `6`, **Blur** `0`, **Opacity** `100` and `#D8432C`, so it reads as a deliberate red underline.

Starting from the `Exit Pill` layer, type `NEXT EXIT  →  14 KM` (two spaces either side of the arrow) and rename the layer `Exit Label`. Set it in **Zen Kaku Gothic New**, **Bold**, size `27`, colour `#F7EEDC`, with **Letter spacing** `5`. Centre it in the pill both ways. Capitals have no descenders, so centring the ink centres the line.

## Press the hanko seal

![A square red seal with a thin cream inner border and 温泉 in white brush characters, tilted a few degrees with rotation handles showing](29-hanko-rotate.webp)

Add a layer named `Seal` and drag a 110 × 110 px square to the right of the pill, centred on the same line. Fill it with vermilion. **Shrink** by `6` and fill with `#F7EEDC`, then **Shrink** by `4` and fill with vermilion again. That leaves a 4 px cream border inside the square.

Pick the **Text** tool, switch **Toggle vertical text** back on, and add `温泉` (*onsen*) in **Yuji Boku**, size `44`, colour `#F7EEDC`. Rename the layer `Seal Text` and centre it in the square, nudging it a few pixels low so it looks optically centred. Then click **Rasterize Layer**, the **T** button in the row at the bottom of the Layers panel, which turns the characters into plain pixels. Rasterizing first makes sure the characters turn with the square when you rotate the group. Then group `Seal` and the text as `Hanko`.

Select the `Hanko` group, pick the **Move** tool, and turn it about 7° anticlockwise with a rotation handle, like a stamp pressed by hand. Press [[Enter]].

Choose **File → Quick Export PNG** to export the billboard, and **File → Save Project** to keep a `.lopsy` you can reopen and edit.
