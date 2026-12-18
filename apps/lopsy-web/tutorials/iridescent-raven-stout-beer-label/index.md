---
title: Design an Iridescent Foil Beer Label
description: Design an imperial stout label in Lopsy with an oil-slick foil raven over a pearl moon, sunburst rays, an embossed foil frame and a cut-corner title plate.
published: 2026-12-18 15:00
updated: 2026-12-18
level: Advanced
duration: 120
tags: product label, beer label, packaging, iridescent, holographic, foil, gradient, sunburst, magic wand, photo cut-out, blend modes, layer effects, layer mask, pen tool, paths, emboss, text, transforms, groups
related: holographic-foil-restaurant-menu, art-deco-sardine-tin-label, iridescent-rainbow-trout-digital-painting
cover: cover.jpg
coverAlt: Lopsy with the finished Raven imperial stout label open. A dark raven with oil-slick blue, magenta and gold feathers flies across a pale pearl moon in front of fading foil rays. Below it the word RAVEN sits in a cut-corner plate with a double foil rule. The Layers panel shows Grain, Type, Seal Badge, Frame, Emblem and Background.
finished: finished-raven-imperial-stout-label.webp
finishedAlt: The finished label on near-black canvas-textured stock. A thin double frame in shifting foil colours runs around the edge, with pearl diamonds at the middle of each side. Inside, a raven flies up and to the right across a pale lavender moon. Its plumage is near-black with oil-slick blue on the upper wing, magenta on the body and gold on the lower wing. Rays in teal, violet and rose fan out behind the moon and fade toward the edges, and three white four-point glints sparkle around it. A round pink, white and gold foil seal at the top right reads BATCH Nº 13, tilted. Below, RAVEN is set in swashed capitals filled with the foil gradient, inside a dark cut-corner plate with a double foil rule. Under the plate are IMPERIAL STOUT in spaced capitals, the italic line Aged on oak & black cherry, and 11.2% ALC/VOL • ROOKERY HILL BREWING CO. • 12 FL OZ.
project: tutorials/iridescent-raven-stout-beer-label/c0e2a3c6bb43/iridescent-raven-stout-beer-label.lopsy
---

Holographic and prismatic foils are a favourite on craft-beer labels, especially on the darkest beers. A black label with a foil stamp that shifts from teal to violet to gold makes an imperial stout look as rich as it tastes. This tutorial fakes that foil in Lopsy and builds a front label for **Raven**, an invented imperial stout from an invented brewery.

The trick that makes flat colour read as foil is in the gradient. Real foil doesn't fade gently from one hue to the next. It flashes: bright specular streaks sit right next to dark bands where the foil reflects nothing. You'll build one ten-stop gradient with two near-white highlights and two dark dips, then reuse it everywhere: on the rays, the frame, the title, the plate rules and the seal. Using the same gradient on every element ties the label together.

The raven is a real photo, cut out of its sky and tinted with the same foil in **Overlay** mode. Overlay keeps the shadows near-black and puts the colour only in the lit feathers, the way a raven's plumage really shimmers. The label is 1800 × 2400 px, a 3:4 front label.

Along the way you'll use:

- **Filter → Texture...** (Canvas and Grain), **Filter → Sunburst...**, **Filter → Clouds...** and **Filter → Emboss...** (Pillow Emboss)
- the **Gradient** tool in linear and radial modes, the **Gradient Editor** with ten stops, and a gradient on a **layer mask**
- the **Rectangular** and **Elliptical Marquee** exact-corners dialogs, **Select → Inverse**, **Select → Shrink...** and [[Cmd]]-click on a layer thumbnail to select a layer's pixels
- dropping a photo onto the canvas, the **Magic Wand** with **Graduated** edges, and the **Move** tool's **Flip Horizontal**, scale and rotate handles
- **Overlay**, **Soft Light** and **Multiply** blend modes, and the **Drop Shadow**, **Outer Glow** and **Inner Glow** effects
- the **Shape** tool for rectangles, squares and circles, **Copy** and **Paste**, **Duplicate Layer** and **Merge Down**
- the **Pen** tool, the **Paths** panel's **Path to Selection** and **Stroke Path**
- text with **Letter spacing** and **Line height** from the Text panel, live text rotation with a 15° snap, and arrow-key nudges
- guides placed by clicking the rulers, and layer groups

The fonts are **Cinzel Decorative**, **Josefin Sans** and **Cormorant Garamond**.

The raven is a public domain photo by the US Fish and Wildlife Service, [Common Raven on Seedskadee National Wildlife Refuge](https://commons.wikimedia.org/wiki/File:Common_Raven_on_Seedskadee_National_Wildlife_Refuge_(16741673188).jpg), on Wikimedia Commons. Download the 1920 px version. Its plain blue sky makes the cut-out easy.

The palette:

- Label stock `#120F1A`, plate `#0D0A15`, seal ink `#120F1A`
- Foil `#1FB9AE` → `#E8FFFB` → `#3F7CFF` → `#24164F` → `#A65CFF` → `#FF5CB0` → `#FFF1F7` → `#FFB45E` → `#5A2450` → `#2FE0C8`
- Moon `#FFFFFF` → `#E9E2F6` → `#8F86BE`, moon glow `#C8A6FF`
- Raven rim light `#8FF3E6`, raven shadow `#07040C`, glint glow `#E6D6FF`
- Plate glow `#7B4DDB`, title glow `#B98CFF`, pearl diamonds `#F4ECFF`
- Title type `#F4ECFF`, style line `#EDE3FF`, small type `#D8CCF5`

> **Tip:** Positions are given in canvas pixels, with 0, 0 at the top left. The **Info** panel shows where the pointer is. To fill a selection with a flat colour, set the foreground colour and choose **Edit → Fill**.

> **Tip:** To select a layer's pixels, hold [[Cmd]] ([[Ctrl]] on Windows and Linux) and click the layer's thumbnail in the Layers panel. You'll do this a lot: it is how every element gets its foil.

> **Tip:** With either marquee tool, a single click on the canvas without dragging opens a dialog where you can type the selection's exact corners. It is the easiest way to get a perfect circle or rectangle at an exact position.

## Start the label stock

![The Texture dialog with Canvas selected, Amount 22, Size 3 and Detail 60, over a near-black canvas with a fine woven texture](01-label-stock-canvas-texture.webp)

Open [Lopsy](/). In the **New Document** dialog, set **Width** to `1800` and **Height** to `2400` and click **Create**.

Select **Background**, set the foreground to `#120F1A` and choose **Edit → Fill**.

Then choose **Filter → Texture...**. Pick **Canvas**, set **Amount** to `22`, **Size** to `3` and **Detail** to `60`, tick **Preview** and click **Apply**. The fine weave makes the black look like printed label stock rather than a flat screen colour.

## Place guides from the rulers

![The empty dark canvas with a vertical guide down the middle, a horizontal guide a third of the way down, and two vertical margin guides near the left and right edges](02-guides-from-rulers.webp)

Guides are placed by **clicking** a ruler, not by dragging from it. A click on the top ruler adds a vertical guide, and a click on the left ruler adds a horizontal one. Hold [[Cmd]] while you click and the guide snaps to the nearest neat fraction of the page.

- [[Cmd]]-click the top ruler near the middle. The guide snaps to **1/2** (x 900).
- [[Cmd]]-click the left ruler about a third of the way down. It snaps to **1/3** (y 800). The moon will be centred where the two cross.
- Click the top ruler at `200` and at `1600` without [[Cmd]]. These are the margins for the small type.

## Paint a sunburst

![The Sunburst dialog with Rays 48, Length 62, Width 40, Taper 85, Fade 70 and Center Y 33.3, previewing white spiky rays radiating from the upper middle of the canvas](03-sunburst-rays.webp)

Select **Layer 1** and double-click its name to rename it `Rays`. Set the foreground to white.

Choose **Filter → Sunburst...** and set **Rays** to `48`, **Length** to `62`, **Width** to `40`, **Taper** to `85` and **Fade** to `70`. **Center X** and **Center Y** are percentages of the page: leave **Center X** at `50` and set **Center Y** to `33.3` so the burst comes from where the guides cross. Taper at 85 makes each ray a spike that is widest at the centre, a classic art-deco fan. Fade lets the tips dissolve. Click **Apply**.

## Build the foil gradient

![The Gradient Editor with ten stops: teal, near-white, blue, deep indigo, violet, pink, near-white, apricot, plum and mint](04-foil-gradient-editor.webp)

Pick the **Gradient** tool and leave **Type** on **Linear**. Click **Advanced…** to open the **Gradient Editor**. Click the bar to add stops, and click a stop's handle to select it and type its colour in the hex field. Set ten stops:

1. 0% `#1FB9AE` (teal)
2. 13% `#E8FFFB` (a near-white highlight)
3. 22% `#3F7CFF` (blue)
4. 36% `#24164F` (a deep indigo dip)
5. 48% `#A65CFF` (violet)
6. 60% `#FF5CB0` (pink)
7. 68% `#FFF1F7` (the second highlight)
8. 78% `#FFB45E` (apricot gold)
9. 90% `#5A2450` (a dark plum dip)
10. 100% `#2FE0C8` (mint)

Click **Done**. The gradient tool keeps these stops until you change them, and you'll reuse them on most of the label.

> **Tip:** The two near-white stops and the two dark stops are what sell the effect. Without them the gradient reads as a rainbow. With them it reads as light catching foil.

## Foil the rays

![The rays recoloured with the foil gradient, teal and blue at the top left through violet and pink to gold at the bottom right, with marching ants around each ray](05-rays-foil-gradient.webp)

[[Cmd]]-click the **Rays** thumbnail to select the rays. Drag the gradient from the top-left corner of the canvas to the bottom-right corner. The selection keeps the colour inside the rays, so only they change.

## Mark the area the rays may fill

![The Rectangular Selection dialog with From 180, 180 and To 1620, 1560](06-exact-corners-marquee.webp)

The rays reach the edges of the page, and they need to stop well inside the frame you'll add later. Pick the **Rectangular Marquee** and click once anywhere on the canvas. In the **Rectangular Selection** dialog, set **From X** `180`, **From Y** `180`, **To X** `1620` and **To Y** `1560`, then click **Select**.

## Trim the rays

![The inverse selection around the edges of the canvas with the rays inside it, before deleting](07-inverse-selection-trim.webp)

Choose **Select → Inverse** ([[Shift+Cmd+I]]) so everything outside that box is selected. Make sure **Rays** is still the active layer and press [[Delete]]. Deselect with [[Cmd+D]].

Then click the **100%** opacity readout on the **Rays** row and drag the slider to `65`. The rays drop back behind what comes next. You'll soften their square ends with a mask at the very end.

## Draw the moon

![The Elliptical Selection dialog with From 440, 340 and To 1360, 1260 over the rays](08-moon-ellipse-dialog.webp)

Click **Add Layer** and rename the new layer `Moon`. The moon is a 920 px circle centred where the guides cross. Pick the **Elliptical Marquee**, click once on the canvas, and in the dialog enter **From** `440`, `340` and **To** `1360`, `1260`. Click **Select**.

## Give the moon a pearl gradient

![A pale pearl circle with a bright spot up and to the left of centre, fading to lavender at the rim, over the foil rays](09-moon-radial-gradient.webp)

Pick the **Gradient** tool and set **Type** to **Radial**. Open the **Gradient Editor**, select a middle stop and click **Delete** until only two are left. Set them to `#FFFFFF` and `#8F86BE`, and click the middle of the bar to add `#E9E2F6`. Click **Done**.

Keep the circle selected. Drag from a point a little up and to the left of the moon's centre out to just past its lower-right rim. The off-centre highlight makes the moon look lit from the top left.

## Add craters with Clouds

![The moon with soft grey cloud mottling on a Multiply layer at 18% opacity](10-moon-craters-clouds.webp)

Keep the selection. Click **Add Layer**, rename it `Moon Craters` and choose **Filter → Clouds...**. Set **Scale** to `9` and click **Apply**. The clouds stay inside the circle.

Click the **Layer effects** button on the row (the sparkle icon). The **Blend** menu at the top of that drawer sets the layer's blend mode; whenever this tutorial says "set the Blend", it means this menu. Set it to **Multiply** and close the drawer. Then set the layer's opacity to `18`. The clouds now read as faint maria on the moon's face.

## Give the moon a pearly sheen

![The moon with a faint teal, violet and pink sheen across its face](11-moon-sheen-soft-light.webp)

Still with the circle selected, add a layer named `Moon Sheen`. Set the gradient back to **Linear**, open the **Gradient Editor** and enter the ten foil stops again, from the list in "Build the foil gradient". This is the last time you need to type them: the remaining foil steps all use them as they are. Drag the gradient from the moon's top-left edge to its bottom-right edge.

Deselect, set this layer's **Blend** to **Soft Light** and its opacity to `45`. The moon keeps its pearl highlight but picks up a hint of the foil colours, like mother-of-pearl.

## Make the moon glow

![The Layer Effects drawer for Moon with Outer Glow ticked, colour C8A6FF, Size 90, Spread 10 and Opacity 70; a soft violet halo surrounds the moon](12-moon-outer-glow.webp)

Select **Moon** and open its **Layer effects**. Tick **Outer Glow** and set the colour to `#C8A6FF`, **Size** to `90`, **Spread** to `10` and **Opacity** to `70`. Close the drawer.

## Bring in the raven photo

![The raven photo on its blue sky, fitted to the canvas width with Move tool handles around it](13-raven-photo-dropped.webp)

Select **Moon Sheen** so the photo lands above it. Drag the downloaded raven photo from your desktop onto the canvas. Lopsy puts it on a new layer called **Pasted Layer**, scales it to fit the page, and switches to the **Move** tool with the photo selected and handles around it. Press [[Cmd+D]]: that commits the placement and drops the selection. Then rename the layer `Raven`.

## Select the sky with the Magic Wand

![The Magic Wand options bar with Tolerance 70, Contiguous and Graduated ticked; marching ants trace the raven's silhouette against the selected blue sky](14-magic-wand-sky.webp)

Pick the **Magic Wand** (**W**). Set **Tolerance** to `70` and tick both **Contiguous** and **Graduated**. Graduated gives the selection soft, partly selected edges instead of a hard staircase, which matters here because you'll enlarge the bird later.

Make sure **Raven** is the active layer: the wand only looks at the active layer. Click the blue sky well away from the bird. The whole sky is selected in one go. Press [[Delete]] and then [[Cmd+D]].

## Remove the blue fringe

![The Shrink Selection dialog with Amount 2 px over the cut-out raven](15-shrink-defringe.webp)

A thin blue line of sky still clings to the feathers. [[Cmd]]-click the **Raven** thumbnail to select the bird, choose **Select → Shrink...**, set **Amount (px)** to `2` and click **Apply**.

Now choose **Select → Inverse**, press [[Delete]] to shave off that 2 px rim, and deselect.

## Flip the raven

![The cut-out raven, still facing left before the flip, selected with Move tool transform handles and the Flip Horizontal and Flip Vertical buttons in the options bar](16-raven-transform-handles.webp)

Pick the **Move** tool (**V**) and [[Cmd]]-click the **Raven** thumbnail again. Transform handles appear around the bird. Click **Flip Horizontal** in the options bar so the raven faces right, into the label.

## Scale the raven up

![The flipped raven scaled up from its top-left corner, with the transform box now reaching past the bottom of the moon](17-raven-flip-scale.webp)

Hold [[Cmd]] and drag the bottom-right corner handle down and to the right until the box is about a quarter bigger. [[Cmd]] keeps the proportions, and the top-left corner stays pinned.

## Rotate the raven

![The transform box tilted counter-clockwise as the rotate handle is dragged, the raven now climbing steeply to the right](18-raven-rotating.webp)

Move the pointer just outside the top-right corner until you're on the round rotate handle. Drag it up and to the left to turn the bird about 18° counter-clockwise. The raven now climbs toward the top right instead of gliding level.

## Place the raven across the moon

![The raven placed with its upper wing over the moon's left half, its head just right of centre and its lower wing reaching down past the moon on the right](19-raven-placed.webp)

Drag inside the box to move the raven so its body crosses the moon: the upper wing over the moon's left half, the head just right of the centre guide and the lower wing sweeping out past the moon's lower right. Press [[Enter]] to apply the transform and [[Cmd+D]] to deselect.

## Lay foil over the raven

![The raven covered by the flat foil gradient, before changing the blend mode](20-raven-sheen-gradient.webp)

Add a layer above **Raven** named `Raven Sheen`. [[Cmd]]-click the **Raven** thumbnail, pick the **Gradient** tool (still on the foil stops, **Linear**) and drag from just above the raven's upper wingtip to just below its lower wingtip. For now the bird is just a flat gradient.

## Blend the foil with Overlay

![The raven with near-black shadows and oil-slick colour in the lit feathers: blue on the upper wing, magenta on the body and gold on the lower wing](21-raven-sheen-overlay.webp)

Deselect, set **Raven Sheen**'s **Blend** to **Overlay** and its opacity to `90`. Overlay darkens the dark parts and colours the light parts. The black feathers stay black and every lit feather edge picks up the foil colour beneath it, so the bird reads as an oil-slick raven, not a painted one.

## Add a shadow and a rim light

![The Layer Effects drawer for Raven with Drop Shadow and Outer Glow ticked; the raven casts a soft shadow onto the moon and has a thin teal rim](22-raven-shadow-rim-glow.webp)

Select **Raven** and open its **Layer effects**.

- Tick **Drop Shadow**: colour `#07040C`, **Offset X** `22`, **Offset Y** `34`, **Blur** `30`, **Spread** `0`, **Opacity** `55`. The shadow falls on the moon and lifts the bird off it.
- Tick **Outer Glow**: colour `#8FF3E6`, **Size** `12`, **Spread** `0`, **Opacity** `65`. This thin teal rim light separates the dark feathers from the dark rays.

## Make a glint with Sunburst

![The Sunburst dialog set to 4 rays with full taper, previewing a white four-point star at the moon's upper-left rim](23-glint-sunburst.webp)

Add a layer above **Raven Sheen** named `Glints` and set the foreground to white. The first glint goes on the moon's upper-left rim, where it meets the raven's wing. Confine it with a small circle: with the **Elliptical Marquee**, click once and enter **From** `470`, `380` and **To** `650`, `560`.

Choose **Filter → Sunburst...** again. This time set **Rays** to `4`, **Length** to `5` (its lowest setting), **Width** to `14`, **Taper** to `100`, **Fade** to `20` and **Softness** to `10`. Four tapered rays make a four-point star. The burst's centre is given as a percentage of the page, so to put it in the middle of the little circle, set **Center X** to `31.1` (560 ÷ 1800) and **Center Y** to `19.6` (470 ÷ 2400). Click **Apply** and deselect.

Open **Glints**' **Layer effects** and give it an **Outer Glow**: colour `#E6D6FF`, **Size** `24`, **Spread** `0`, **Opacity** `80`.

## Duplicate the glint

![A second, smaller glint being dragged to the moon's lower-right rim with the Move tool](24-glint-duplicate-scale.webp)

With **Glints** selected, choose **Layer → Duplicate Layer** ([[Cmd+J]]). The copy keeps the glow. Pick the **Move** tool and [[Cmd]]-click the copy's thumbnail. [[Cmd]]-drag a corner handle inward to shrink it to about half size, then drag it to the moon's lower-right rim. Press [[Enter]] and deselect.

Make one more, smaller still (about 40%), and put it in the open sky to the upper right of the moon.

Then select the top copy and choose **Layer → Merge Down** twice, so all three glints end up on the **Glints** layer.

## Group the emblem

![The Layers panel with a collapsed Emblem group above Background](25-emblem-group.webp)

Click **Glints** in the Layers panel, then [[Cmd]]-click **Raven Sheen**, **Raven**, **Moon Sheen**, **Moon Craters**, **Moon** and **Rays** to select all seven. Choose **Layer → Group Layers** ([[Cmd+G]]), rename the group `Emblem` and collapse it with its arrow. From now on you can move or hide the whole picture as one.

## Draw the frame

![Two thin white rectangles framing the page, a thick outer one and a thin inner one](26-frame-rectangles.webp)

Add a layer named `Frame` above the group. Pick the **Shape** tool, set **Shape** to **Rectangle**, and set **Corner Radius** to `0`. Click the **Fill** swatch and choose **Remove fill**. Click **Stroke**, set it to white, and set **Width** to `12`.

Shapes grow from their centre. Drag from the middle of the page (900, 1200) to (1740, 2340). That gives a rectangle 60 px in from every edge.

Set **Width** to `4` and drag again from the middle, this time to (1710, 2310). Now there is a thinner inner line 30 px inside the first.

## Foil the frame

![The double frame recoloured with the foil gradient, shifting from teal at the top left through blue, violet, pink and gold to mint at the bottom right](27-frame-foil.webp)

[[Cmd]]-click the **Frame** thumbnail and drag the foil gradient from the top-left corner of the page to the bottom-right corner. Deselect.

## Make a diamond

![A zoomed-in view of a pearl square at the top edge of the frame, rotated exactly 45° into a diamond](28-diamond-rotate-45.webp)

Add a layer named `Diamond`. With the **Shape** tool, remove the stroke and set the fill to `#F4ECFF`. Hold [[Cmd]] and drag from the point where the centre guide crosses the frame's top edge, outward about 38 px. That draws a 76 px square centred on the frame line.

Zoom in on it ([[Cmd]] and scroll). Pick the **Move** tool, [[Cmd]]-click the **Diamond** thumbnail, then hold [[Cmd]] and drag a rotate handle. With [[Cmd]] held, rotation snaps in 15° steps, so stop at 45°. Press [[Enter]], deselect and press [[Cmd+0]] to fit the page again.

## Paste three more diamonds

![A pasted diamond being dragged from the top of the frame down to the middle of the bottom edge](29-diamond-paste-drag.webp)

[[Cmd]]-click the **Diamond** thumbnail and press [[Cmd+C]]. Press [[Cmd+V]]: the copy pastes in place on its own layer, selected, with the **Move** tool active. Drag it straight down until it sits on the middle of the frame's bottom edge, matching the top one. Press [[Enter]] and deselect.

Paste twice more and drag the copies to the middle of the frame's left and right edges.

Select the top diamond layer and choose **Layer → Merge Down** four times. All four diamonds merge into **Frame**.

## Emboss the frame

![The Emboss dialog set to Pillow Emboss, Angle 135 and Strength 35; the frame lines and diamonds now have a bright bevelled edge](30-frame-pillow-emboss.webp)

With **Frame** selected, choose **Filter → Emboss...**. Click **Pillow Emboss**, set **Strength** to `35`, leave **Angle** at `135` and click **Apply**. The lines and diamonds get a lit edge, like stamped foil pressed into the paper.

## Draw a cut-corner plate with the Pen

![Eight pen anchors placed around a wide rectangle below the raven, with each corner clipped off diagonally](31-pen-cartouche.webp)

The title needs a plate. Instead of a rounded rectangle, which looks like a button, draw a cartouche with clipped corners. Add a layer named `Nameplate` and pick the **Pen** tool.

Click these eight points in order, going clockwise from the top left: (264, 1630), (1536, 1630), (1580, 1674), (1580, 1946), (1536, 1990), (264, 1990), (220, 1946), (220, 1674). Then click the first point again to close the path. The diagonal steps between the corner points are the clipped corners.

## Turn the path into a selection

![The Paths panel listing Path 1, with the closed eight-sided path drawn in blue on the canvas](32-path-to-selection.webp)

Open the **Paths** panel from the panel toolbar on the right. Select **Path 1** and click **Path to Selection** (the dashed-square button).

> **Tip:** While the path is selected in the Paths panel, its blue outline sits right on top of the marching ants and hides them. The selection is there; click the path's row again to deselect the path and you'll see the ants.

## Fill the plate

![The eight-sided plate filled with near-black, with a faint violet inner glow along its edges](33-plate-filled.webp)

Set the foreground to `#0D0A15` and choose **Edit → Fill**. Keep the selection.

Open **Nameplate**'s **Layer effects** and tick **Inner Glow**: colour `#7B4DDB`, **Size** `40`, **Opacity** `45`. The plate now has a faint violet edge.

## Stroke the outer rule

![The Stroke Path dialog with Width 6 over the plate](34-stroke-path-dialog.webp)

Add a layer named `Plate Rule` and set the foreground to white. In the **Paths** panel, click **Stroke Path** (the pen button), set **Width** to `6` and click **Stroke**. A white line traces the path.

## Make the inner rule

![The plate's inner area selected and filled white, inset 16 px from the outer rule, just before the centre is deleted](35-inner-rule.webp)

The plate selection is still active. Choose **Select → Shrink...**, set **Amount** to `16` and apply, then choose **Edit → Fill**. That fills the plate's inside white, 16 px in from the outer rule.

Now **Select → Shrink...** again by `3` and press [[Delete]]. Only a 3 px white ring is left: the inner rule. Deselect.

## Foil the rules

![The double rule around the plate recoloured with the foil gradient, teal on the left through blue, violet and pink to gold on the right](36-plate-rules-foil.webp)

[[Cmd]]-click the **Plate Rule** thumbnail and drag the foil gradient from the plate's top-left corner to its bottom-right corner. Deselect.

## Type the title

![The word RAVEN being typed in Cinzel Decorative Bold, 215 px, inside the plate, with the commit and cancel buttons beside it](37-typing-raven.webp)

Pick the **Text** tool (**T**). In the options bar set the font to **Cinzel Decorative**, the weight to **Bold**, **Size** to `215`, **Align** to **Center** and the colour to `#F4ECFF`.

Click on the centre guide inside the plate, a little above its middle, and type `RAVEN`. Press [[Shift+Enter]] to commit.

## Centre the title in the plate

![RAVEN centred inside the plate, with Move tool handles around the text](38-title-centred.webp)

Cinzel Decorative's swashes (the tail of the R and the sweep under the N) hang below the baseline, so line the word up by eye rather than by its baseline. Pick the **Move** tool and drag RAVEN until the gap from the top of the letters to the plate matches the gap from the bottom of the swashes to the plate. Both should be about 55 px. Keep it centred left to right on the guide.

## Foil the title

![RAVEN filled with the foil gradient and a soft violet outer glow](39-title-foil.webp)

Add a layer above **RAVEN** named `Title Foil`. [[Cmd]]-click the **RAVEN** thumbnail and drag the foil gradient from the title's top-left corner to its bottom-right corner. Deselect.

Give **Title Foil** an **Outer Glow**: colour `#B98CFF`, **Size** `30`, **Spread** `0`, **Opacity** `55`.

> **Tip:** The foil sits on its own layer over the live text, so if you edit the word later, redo this step.

## Set the style line

![IMPERIAL STOUT being typed under the plate in Josefin Sans SemiBold with the Text panel open and Letter spacing at 22 px](40-letter-spacing.webp)

Click **Title Foil** in the Layers panel first. With RAVEN still selected, the Text tool's options bar would restyle RAVEN instead of setting up new text. Pick the **Text** tool and set **Josefin Sans**, **SemiBold**, **Size** `70`, **Center** and colour `#EDE3FF`.

Click on the centre guide about 40 px below the plate and type `IMPERIAL STOUT`. Open the **Text** panel from the panel toolbar and set **Letter spacing** to `22`. Wide tracking makes the small capitals feel engraved. Press [[Shift+Enter]].

## Add the tagline and the small print

![The full type stack under the plate: IMPERIAL STOUT, the italic tagline Aged on oak & black cherry, and the line 11.2% ALC/VOL • ROOKERY HILL BREWING CO. • 12 FL OZ](41-secondary-type.webp)

Click **Title Foil** again, then:

- With **Cormorant Garamond**, **Medium**, **Italic**, **Size** `64`, colour `#D8CCF5`, click under IMPERIAL STOUT and type `Aged on oak & black cherry`. While the text is still being edited, set **Letter spacing** in the Text panel to `1`, then commit.
- Click **Title Foil** again. With **Josefin Sans**, **SemiBold**, **Normal**, **Size** `35`, the same colour, click a little lower and type `11.2% ALC/VOL  •  ROOKERY HILL BREWING CO.  •  12 FL OZ` with two spaces either side of each bullet. Set **Letter spacing** to `5` while still editing, then commit.

Keep the gaps between the plate, IMPERIAL STOUT, the tagline and the small print about equal, roughly 35 to 40 px. Setting the small print as one centred line keeps the spacing even. It should sit between the two margin guides.

## Make the batch seal

![A zoomed view of the round seal at the top right: a pink, white and gold foil disc with a bevelled edge, a thin dark ring, and BATCH Nº 13 in bold dark capitals with text handles around it](42-seal-and-text.webp)

Click the small-print layer (**11.2% ALC/VOL •**) and add a layer named `Seal`. With the **Shape** tool, set **Shape** to **Ellipse**, fill white, no stroke. Hold [[Cmd]] and drag from (1440, 340) out to (1560, 460) for a 240 px circle in the top-right corner.

[[Cmd]]-click the **Seal** thumbnail and drag the foil gradient **horizontally** from (880, 340) to (1680, 340). The gradient is much wider than the seal, so only its light pink, white and gold section lands on it, and the dark text will be easy to read. Deselect and apply **Filter → Emboss...**, **Pillow Emboss**, **Strength** `45`.

Switch the shape to no fill with a `#120F1A` stroke at **Width** `4`, and [[Cmd]]-drag from the seal's centre to (1538, 438) for a thin inner ring.

Then, with the **Text** tool: **Josefin Sans**, **Bold**, **Size** `40`, **Center**, colour `#120F1A`. Click just above the seal's centre and type `BATCH`, press [[Enter]], and type `Nº 13`. In the Text panel set **Line height** to `1.1` and **Letter spacing** to `4`, then commit.

## Rotate the seal text

![The seal text's handles turning clockwise as the rotate handle is dragged with Cmd held](43-seal-text-rotating.webp)

Pick the **Move** tool. A text layer gets its own handles without a selection. Hold [[Cmd]] and drag the top-right rotate handle clockwise until the text snaps to **15°**. The text stays live: you can still edit the words later.

## Re-centre the seal text

![BATCH Nº 13 rotated 15° and centred inside the seal's ring](44-seal-text-rotated.webp)

A text layer rotates about the centre of its layout box, which isn't quite the centre of the letters, so the words drift a few pixels. With the **Move** tool still active, nudge the text with the arrow keys (1 px per press) until the gap between the letters and the ring looks even all the way round. Judge it at 100% zoom; in this build it took about 7 presses left and 4 down.

## Add grain

![The label with a Grain layer at the top of the Layers panel at 20% opacity, set to Overlay](45-grain-and-groups.webp)

Select the top layer (**IMPERIAL STOUT**) and add a layer named `Grain`. Fill it with `#808080`, then choose **Filter → Texture...**, pick **Grain**, and set **Amount** `45`, **Size** `1.5`, **Detail** `40`. Set the layer's **Blend** to **Overlay**. Mid-grey disappears in Overlay, so only the grain shows. Set its opacity to `20` for now; you'll lower it at the end.

Then tidy the Layers panel. Click **IMPERIAL STOUT** and [[Cmd]]-click **Aged on oak & bl**, **11.2% ALC/VOL •**, **Title Foil**, **RAVEN**, **Plate Rule** and **Nameplate**, then press [[Cmd+G]] and name the group `Type`. Select **BATCH Nº 13** and **Seal** the same way and group them as `Seal Badge`. Collapse both groups. The finished panel is in the last screenshot.

## Fade the rays with a mask

![The Rays layer in mask edit mode with a blue overlay, after a radial gradient from the moon's centre; the rays now fade out toward the edges](46-rays-mask-gradient.webp)

The rays still end in a hard rectangle. Expand the **Emblem** group, select **Rays** and click **Add Mask** at the bottom of the Layers panel. The new mask is the edit target, shown with a blue overlay.

Pick the **Gradient** tool, set **Type** to **Radial**, and set the stops to white at 0%, white at 55% and black at 100%. Drag from the moon's centre (900, 800) straight down to (900, 1620). The rays stay solid near the moon and fade to nothing before the edges of the box, so they glow out from the moon instead of being cropped.

## Finish

![The finished Raven label in Lopsy, with the Layers panel collapsed to Grain, Type, Seal Badge, Frame, Emblem and Background](47-final-editor.webp)

Collapse **Emblem** again and lower **Grain** to `10`. At 20% the grain flattens the foil; at 10% it just takes the digital edge off.

Press [[Cmd+;]] to hide the guides and check the label. Then choose **File → Save Project** to keep the layers, and **File → Quick Export PNG** for the finished label.
