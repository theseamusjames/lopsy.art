---
title: Design a Skate-Style Moray Eel Skateboard Logo
description: Draw a sticker-style skate shop badge in Lopsy, with a snapping moray eel coiled round a deck, halftone shading, and lettering set on curved paths.
published: 2026-12-03 16:30
updated: 2026-12-03
level: Intermediate
duration: 120
tags: skate, logo, badge, sticker, halftone, text on path, pen tool, layer effects, groups, lasso, shape tool, transforms
related: skate-brand-website-landing-page, skate-shark-stencil-kit-contact-sheet, cyberpunk-neon-dragon-logo
cover: cover.jpg
coverAlt: Lopsy at fit-to-screen zoom showing the finished Moray Eel Skateboards badge on a dotted plum background, with the reference photo of a green moray in the Reference drawer and the Layers panel listing the Grain layer and the Lettering, Moray, Skateboard and Badge groups.
finished: finished-moray-eel-skateboards.webp
finishedAlt: The finished Moray Eel Skateboards logo. A round die-cut sticker with a cream edge and a hard dark shadow sits on deep plum covered in halftone dots. Inside a hot pink ring that reads MORAY EEL across the top and SKATEBOARDS round the bottom, with EST. 2026 running down the right, a lime green moray eel lunges out to the left with its mouth wide open, showing a dark red mouth and raked white fangs. Its spotted, halftone-shaded body loops round a yellow skateboard turned on the diagonal, passing behind the bottom truck, with a sunburst of teal rays behind it.
project: tutorials/skate-moray-eel-skateboard-logo/b812c3e4ec11/skate-moray-eel-skateboard-logo.lopsy
---

Skate graphics are loud on purpose. They're built from thick black outlines, flat colours that don't quite belong together, a mascot breaking out of its frame, and type bent round a circle so it reads like a sticker on a griptape-scuffed deck. This tutorial builds one from scratch: a badge for a made-up skate shop called **Moray Eel Skateboards**. A green moray lunges out of the ring with its jaws open, and its body coils round a skateboard set on the diagonal.

Everything is drawn in Lopsy on a 1600 × 1600 px canvas, square like a sticker or a profile picture. Nothing is pasted in from outside. A photo of a real green moray stays open in the Reference drawer for the head shape.

Along the way you'll use:

- **View → Show Grid** with snapping, and ruler **guides**
- the **Gradient** tool and the **Gradient Editor**, then **Halftone**, **Invert** and **Add Noise**
- the **Elliptical** and **Rectangular Marquee** and the **Lasso**, adding to a selection with [[Shift]], and **Select → Inverse**
- [[Cmd]]-clicking layer thumbnails to load (and combine) layer shapes as selections
- the **Shape** tool for a rounded-rectangle deck, and **copy and paste** for the wheels
- **Group Layers**, rotating a whole group with its handles, and dragging rows in the Layers panel
- a **layer mask** made from a selection
- **Stroke**, **Inner Glow**, **Color Overlay** and **Drop Shadow**, plus **Copy effects / Paste effects**
- the **Brush** with Scatter and Size Jitter, and the **Pen** tool, both stroked and as paths for text
- **text on a path**, the **Paths** panel and the **Text** panel's letter spacing

The palette:

- Backdrop `#2A1845`, dots `#5B2C86`
- Sticker cream `#FFF6E5`, ink `#141018`
- Ring pink `#FF2E88`
- Water `#13A595`, rays `#35CDB8`
- Deck yellow `#FFD23F`, trucks `#9AA3B5`
- Eel `#B6EE4A` → `#6CC23A` → `#2F6B2A`
- Belly `#E4F79A`, mouth `#5A0F2A`

> **Tip:** Positions are given as `x, y` in document pixels. The status bar at the bottom left shows where your cursor is. Mac key names are used; on Windows and Linux use Ctrl for Cmd.

> **Tip:** "Fill" means set the foreground colour in the Color panel's hex field, then choose **Edit → Fill**. Press [[Cmd+D]] to drop a selection before drawing the next one, so the new drag doesn't move the old outline.

> **Tip:** A new layer appears just above the active one. Each step says which row to click first.

## Set up the canvas, grid and guides

![A 1600 by 1600 canvas filled with deep plum, with the grid showing and two blue guides crossing in the middle](01-canvas-grid-guides.webp)

Create a new document `1600` × `1600` px. It opens with a `Background` layer and an empty `Layer 1` above it. Click the `Background` row and fill it with `#2A1845`.

Turn on **View → Show Grid**, then drag the **Grid** slider in the options bar until it reads `16px`. The **Snap** box next to it is ticked when the grid comes on, so leave it that way. Every circle in the badge is a multiple of 16 px from the centre, so the marquees will click into place.

Click the top ruler at x `800` and the left ruler at y `800` to drop two guides through the middle.

## Lay down a radial gradient for the dots

![A radial gradient on its own layer, pure white in the middle and darkening to black in the corners](02-dots-radial-gradient.webp)

The backdrop gets halftone dots that grow towards the corners. The Halftone filter turns *dark* into big dots and *white* into nothing, so start with a gradient that's white in the middle.

1. Double-click `Layer 1` and rename it `Dots`.
2. Pick the **Gradient** tool and set **Type** to **Radial**. Click **Advanced…** and make three stops: white `#FFFFFF` at the left end, white again at 50%, and black `#000000` at the right end.
3. Drag from the centre of the canvas to the bottom right corner.

## Turn it into halftone dots

![The backdrop covered in a diagonal grid of soft plum dots, tiny near the middle and larger towards the corners](03-halftone-dots.webp)

1. Choose **Filter → Halftone…** and set **Dot Size** `28`, **Angle** `45` and **Softness** `0.5`. Click **Apply**. You get black dots on a transparent layer.
2. Choose **Filter → Invert**. The dots turn white and the gaps stay transparent.
3. Click the effects button on the `Dots` row, tick **Color Overlay**, and set its colour to `#5B2C86`. Close the drawer.
4. Click the opacity on the `Dots` row and set it to `70%`.

Keep the dots quiet. They're texture, and the badge has to be the loudest thing on the page.

## Cut the sticker and the water disc

![A circular marquee snapped to the grid around the middle of the canvas, with marching ants on the plum dots](04-sticker-circle-marquee.webp)

1. With `Dots` active, click **Add Layer** and rename it `Sticker`. Pick the **Elliptical Marquee**, hold [[Cmd]] to keep it a circle, and drag from `192, 192` to `1408, 1408`. The grid snap pulls both corners onto the lattice. Fill with cream `#FFF6E5` and press [[Cmd+D]].
2. **Add Layer**, rename it `Water`, drag a circle from `400, 400` to `1200, 1200`, and fill it with `#13A595`.

## Build the pink ring

![The pink ring with black edges on the cream sticker, and a circular marquee over its dark centre, about to be deleted](05-ring-hole-marquee.webp)

**Add Layer** again and rename it `Ring`. Draw circles on it, from big to small, filling each one before you draw the next:

1. `240, 240` to `1360, 1360`, fill ink `#141018`.
2. `256, 256` to `1344, 1344`, fill pink `#FF2E88`.
3. `400, 400` to `1200, 1200`, fill ink `#141018`.

That leaves a 16 px black edge outside and inside the pink band. Now draw one more circle from `416, 416` to `1184, 1184` and press [[Delete]]. The hole lets the teal `Water` layer show through, inside a black rim.

## Draw the sunburst rays

![Sixteen thin wedge selections fanning out from the centre of the water like a sunburst](06-ray-wedge-selection.webp)

Click `Water` and **Add Layer**. Name it `Rays`.

Pick the **Lasso** (**L**). The Lasso is freehand, so draw each wedge as three quick, straight strokes without letting go: from the centre at `800, 800` out past the edge of the water (about 460 px), a short step sideways (about 80 px, roughly a 10° slice), and back to the centre. Small wobbles won't show once the wedges are filled and trimmed.

For the next wedge, hold [[Shift]] as you start the drag so it's *added* to the selection. Move round the circle by a sixteenth of a turn each time (22.5°, a little under one wedge-and-a-gap), until there are 16 evenly spaced wedges. The guides through the centre help you keep them even: four wedges sit between each pair of guide arms.

Let the wedges run past the edge of the water into the ring. You'll trim them in the next step. Fill the selection with `#35CDB8` and press [[Cmd+D]].

> **Tip:** Try [[Cmd+Z]] and then [[Cmd+Shift+Z]] after the fill. The rays vanish and come back exactly as they were.

## Mask the rays to the water

![The rays trimmed to the teal disc, with marching ants around the water circle](07-rays-mask-selection.webp)

[[Cmd]]-click the thumbnail of the `Water` row. Its circle becomes the selection. Now click the `Rays` row and click **Add Mask** at the bottom of the Layers panel.

The mask is built from the selection, so the rays only show inside the water. Press [[Cmd+D]]. The rays are still whole underneath the mask, so you can move or redraw them later without losing the clean edge.

## Draw the deck with the Shape tool

![A tall yellow rounded rectangle standing upright in the middle of the badge](08-deck-rounded-rectangle.webp)

Click `Ring` and **Add Layer**, named `Deck`.

Pick the **Shape** tool (**U**). Set **Shape** to **Rectangle**, **Output** to **Pixels** and **Corner Radius** to `96`. Click the **Fill** swatch, type `FFD23F` in its hex field, and make sure there's no stroke.

The Shape tool draws from the centre out. Press on the middle of the canvas at `800, 800` and drag to `896, 1184`. That gives a 192 × 768 px deck with fully rounded ends. It's drawn upright for now; you'll tilt it once the trucks and wheels are on.

## Add stripes and trim them to the deck

![Two plum bands and two thin pink lines across the deck, trimmed to its rounded outline, with an inverted selection around everything else](09-stripes-trimmed.webp)

1. **Add Layer**, named `Stripes`. Fill two wide bands with `#2A1845` using the **Rectangular Marquee**: drag the first from `672, 544` to `928, 608`, then hold [[Shift]] and drag the second from `672, 992` to `928, 1056`. They overhang the deck on purpose.
2. Press [[Cmd+D]], then draw two thin lines the same way, `672, 624` to `928, 640` and `672, 960` to `928, 976`. Fill them with pink `#FF2E88`.
3. [[Cmd]]-click the `Deck` thumbnail, click the `Stripes` row, choose **Select → Inverse**, and press [[Delete]]. Everything outside the deck goes, so the stripes follow the rounded edge.

## Bolt on the trucks

![Grey trucks across both ends of the deck, each an axle with a smaller baseplate on top](10-trucks.webp)

**Add Layer**, named `Trucks`. Each truck is a long axle with a small baseplate on top, centred on the vertical guide about 112 px in from each end of the deck. With the **Shape** tool still on **Rectangle**, set the fill to `#9AA3B5` and **Corner Radius** to `16`. Remember that each drag starts from the centre:

1. Axles, 256 × 32 px, a little wider than the deck so the wheels can hang off the ends: press on the guide at `800, 528` and drag to `928, 544`, then press at `800, 1072` and drag to `928, 1088`.
2. Set **Corner Radius** to `12`. Baseplates, 64 × 48 px, on the same centres: from `800, 528` drag to `832, 552`, and from `800, 1072` drag to `832, 1096`.

## Copy and paste a wheel

![A cream wheel at each end of the top axle, the pasted one selected with marching ants](11-wheel-paste.webp)

**Add Layer**, named `Wheels`. Set the Shape fill to cream `#FFF6E5` and **Corner Radius** `16`, and drag a wheel from `664, 528` out to `688, 576`.

Draw a **Rectangular Marquee** round it with a little room to spare, press [[Cmd+C]], then [[Cmd+V]]. The paste lands exactly on top of the original, on a new layer, and Lopsy switches to the **Move** tool. Drag the copy to the right-hand end of the axle (272 px). Press [[Cmd+D]], then **Layer → Merge Down** to fold it back into `Wheels`.

## Copy the pair to the bottom truck

![All four wheels in place on the two axles](12-four-wheels.webp)

Draw a marquee round both top wheels, then copy, paste and drag the pair straight down to the bottom axle, about 550 px. Grab the copy by the middle of the right-hand wheel. If you press too close to the edge of the selection, you'll catch a scale handle instead of moving it.

Press [[Cmd+D]] and **Merge Down** again.

## Outline the board once, then share the style

![The deck, trucks and wheels all outlined in thick black](13-copy-paste-stroke.webp)

Click the `Deck` row, open its effects, tick **Stroke** and set **Width** `8` and the colour to ink `#141018`.

You don't need to set this up three times. Click the **Copy effects** icon in the drawer's header. Click the `Trucks` row and click **Paste effects**, then do the same on `Wheels`. Every part of the board now has the same black outline.

## Group the board and tilt it

![The four board layers in a Skateboard group, with transform handles round the whole board and the board rotated thirty degrees](14-rotate-board-group.webp)

Click `Deck`, [[Shift]]-click `Wheels`, and choose **Layer → Group Layers**. Rename the group `Skateboard`.

Press [[Cmd+D]] so nothing is selected, then click the `Skateboard` group row and pick the **Move** tool. Handles appear round the whole board. Drag one of the corner **rotation** handles (the dots just outside each corner) clockwise. With the grid's snap on, rotation clicks in 15° steps. Stop at **30°** and press [[Enter]].

All four layers turn together about the board's centre, so the trucks stay bolted on.

## Open a reference photo

![The Reference drawer open beside the canvas, showing a photo of a green moray eel with its mouth open among coral](15-reference-drawer.webp)

Click **Reference** on the panel toolbar at the far right and drop in a photo of a green moray. This one is public domain, from NOAA's Florida Keys National Marine Sanctuary. You can zoom and pan it in the drawer without it ever touching your document.

Look at the head. It's long and heavy, with a domed forehead behind the eye. The jaws are long, with backward-raked teeth, and there's a ridge of fin running down the back. Those are the shapes to exaggerate.

## Draw the dorsal fin

![A dark green ridge curving round the board in an open loop, the fin that will sit along the eel's back](16-dorsal-fin.webp)

Click `Ring` and **Add Layer**, named `Fin`. The board stays above it for now.

With the **Lasso**, draw a band about 20–30 px wide following the line the eel's back will take. Start behind where the head will go, at about `620, 720`. Run up and over the top of the board to about `960, 640`, then down the right side of the water to about `1130, 870`. Come back round the bottom to about `660, 1060`, and finish tapering off at the lower left. Fill it with `#2F6B2A`.

## Lasso the eel's body and head

![A marching-ants outline of the whole eel, a thick body looping round the board joined to a long open-mouthed head on the left](17-eel-lasso.webp)

**Add Layer**, named `Eel`. The body and head are one shape, so they get one outline later.

1. Lasso the body: a band about 120 px thick at the neck, tapering to a thin tail, following the fin on its inner side. The tail curls up at the lower left and finishes just over the left edge of the board.
2. Hold [[Shift]] and lasso the head on the left. Start at the back of the skull, about `750, 700`. Run forward over the forehead to the snout tip near `225, 670`, back along the underside of the upper jaw to the corner of the mouth at about `530, 750`, out along the lower jaw to its tip near `290, 880`, and back under the chin to the neck. Leave the jaws apart.

Look at the photo while you work. The forehead rises behind the eye, and the jaws are long and straight.

## Shade the eel with a gradient

![The eel shape filled with a gradient from bright lime at the top left to dark green at the bottom right](18-eel-gradient.webp)

With the selection still active, pick the **Gradient** tool and set **Type** to **Linear**. In **Advanced…** set three stops: lime `#B6EE4A`, green `#6CC23A` at about 55%, and dark green `#2F6B2A`.

Drag from the top of the head, about `640, 600`, down to the bottom of the loop at `900, 1120`. The fill stays inside the selection. Press [[Cmd+D]].

## Add the pale belly

![A pale yellow-green stripe along the inside of the eel's loop, ramping in from under the jaw](19-belly-stripe.webp)

**Add Layer**, named `Belly`. Lasso a stripe along the *inside* of the loop. Start it thin just behind the jaw, then widen it to about a third of the body's thickness, and stop it before the tail. Fill with `#E4F79A`, press [[Cmd+D]], and set the layer to `85%` opacity so a little green comes through.

## Fill the mouth and fangs

![Lasso selections of eleven triangular fangs inside a dark red mouth](20-fangs-selection.webp)

1. **Add Layer**, named `Mouth`. Lasso the gap between the jaws, all the way out to both jaw tips, so no background shows through the gape. Fill with `#5A0F2A`.
2. **Add Layer**, named `Fangs`. Lasso one triangle per tooth, holding [[Shift]] for each one after the first. Make the front two fangs long, about 50 px, and the rest shorter and uneven. Rake every tip back towards the throat, the way a moray's teeth point. Fill with cream `#FFF6E5`.

## Give it an eye

![A round yellow eye with a black pupil and a small white glint, set high on the head above the corner of the mouth](21-eye.webp)

Hide the grid for this step (**View → Show Grid**), because these circles are smaller than a grid cell and shouldn't snap.

**Add Layer**, named `Eye`. With the **Elliptical Marquee**, fill a 60 px circle in yellow `#FFD23F` above the corner of the mouth, at about `470, 668`. Add a black `#141018` pupil about 25 px across, pushed a little towards the snout so the eel looks forward. Finish with a tiny cream glint near the top. Turn the grid back on.

## Move the board under the eel

![The Layers panel with the collapsed Skateboard group dragged below the eel layers, and the eel now drawn over the board](22-reorder-board-under-eel.webp)

The eel layers were added under the `Skateboard` group, so the board covers them. Click the arrow on the `Skateboard` row to collapse it. Then drag the group by its grip (the dotted handle at the left of the row) down until the blue line sits just below `Fin`.

The whole eel now sits on top of the board. Expand the group again.

## Tuck the body behind the board

![A selection of the bottom of the deck, the lower truck and wheels, limited to the lower left, where the eel passes behind](23-tuck-behind-board.webp)

To make the eel wrap round the board, cut it away where it should pass *behind*:

1. [[Cmd]]-click the `Deck` thumbnail.
2. [[Cmd+Shift]]-click the `Trucks` and `Wheels` thumbnails to add them.
3. With the **Lasso**, hold [[Shift+Alt]] and draw a box round the bottom end of the board, from about `540, 930` to `760, 1160`. Shift+Alt *intersects*, so only the board's shape inside the box stays selected.
4. Click `Eel` and press [[Delete]], then do the same on `Fin` and `Belly`.

The body now dives behind the bottom truck and comes out the other side. The tail stays in front, so it curls over the board's edge.

## Outline the eel and round it out

![The eel with a thick black outline and a soft dark green inner glow that makes the body look round](24-eel-outline-inner-glow.webp)

On `Eel`, open the effects and add:

- **Stroke**: Width `8`, ink `#141018`.
- **Inner Glow**: Size `26`, Opacity `55`, colour `#2F6B2A`. The dark edge makes the flat shape look like a rounded body.

Give `Fin` the same 8 px black Stroke. Give `Mouth`, `Fangs` and `Eye` a thinner 4 px Stroke, so the teeth stay crisp and the mouth has a clean edge at the jaw tips.

## Halftone shading on the body

![Dark green halftone dots shading the underside of the eel's loop, fading out towards the top of the head](25-halftone-shading.webp)

This uses the same trick as the backdrop, scaled down.

1. Click `Belly` and **Add Layer**, named `Shade`.
2. [[Cmd]]-click the `Eel` thumbnail to select the eel's shape.
3. Pick the **Gradient** tool on **Linear**, open **Advanced…**, and set three stops: white at the left end, white again at 35%, and black at the right end. Drag from about `700, 600` down to `860, 1120`.
4. Press [[Cmd+D]] and run **Filter → Halftone…** with **Dot Size** `12`, **Angle** `45`, **Softness** `0.5`.
5. Open the layer's effects and add a **Color Overlay** of `#2F6B2A`. Set the **Blend** dropdown at the top of the same drawer (the layer's blend mode) to **Multiply**, close the drawer, and drop the layer to `70%`.

The dots gather on the shadow side of the coil, the way a printed comic shades a curve.

## Scatter some spots

![Dark green spots scattered along the back and over the head of the eel](26-spots-brush.webp)

**Add Layer**, named `Spots`, and [[Cmd]]-click the `Eel` thumbnail again so the spots can't land outside the body.

Pick the **Brush** and set **Size** `18` and **Hardness** `90`. Click the brush tip at the left of the options bar to open **Brushes**. On the **Shape** tab set **Spacing** to `200`, and on the **Dynamics** tab set **Scatter** to `100` and **Size Jitter** to `70`. Close it. With `#2F6B2A`, make two long strokes down the length of the body, one along the back and one along the middle, plus a short one over the top of the head. Each stroke drops a trail of uneven spots. Press [[Cmd+D]] and set the layer to `75%`.

## Add the gill and a scowl

![A short curved Pen path above the eye, about to be stroked into a scowling brow, with a small round gill opening behind the jaw](27-brow-pen-path.webp)

With `Spots` active, **Add Layer**, named `Brow`. A moray has one small round gill opening, not a row of slits like a shark. Fill a small oval about 20 × 14 px behind the corner of the jaw, at about `668, 806`, with `#2F6B2A`.

Now pick the **Pen** tool (**P**) and set **Stroke** to `10`. Click once just in front of and above the eye, then press a little behind it and drag back a short way. That pulls out a handle and bends the line into a curve. Press [[Enter]] and the path is stroked in the foreground colour. Keep the front end lower than the back so the eel scowls.

The Pen keeps every path it strokes. Click **Paths** on the panel toolbar, select the brow's path, click **Delete Path**, and click **Paths** again to close the panel. That way the lettering paths you draw next are numbered from 1.

## Draw arcs for the lettering

![A smooth half-circle Pen path over the top of the badge, with handles pulled out at its three anchors](28-arc-path.webp)

The ring text sits on three Pen paths. Click the `Background` row first: a path you're still drawing follows the active layer, and the full-canvas Background keeps every anchor exactly where you click.

1. **Top arc**, radius 440. With the **Pen**, press at `360, 800` and drag straight up to `360, 557`. Press at the top, `800, 360`, and drag right to `1043, 360`. Press at `1240, 800` and drag down to `1240, 1043`. Click **✓ Commit path** in the options bar. Don't press [[Enter]], which would stroke it onto the layer.
2. Click an empty bit of canvas to deselect the finished path, then switch to the **Move** tool and back to the Pen. That clears the stray anchor the click left behind, so the next press starts a fresh path.
3. **Bottom arc**, radius 502, drawn left to right *under* the centre so its text reads the right way up. Press at `298, 800` and drag down, press at `800, 1302` and drag right, press at `1302, 800` and drag up. Commit it.
4. **A short arc on the right**, for the date, on a circle of radius 458 that runs down the middle of the empty stretch of ring. Place three anchors on it: one a little above 3 o'clock (about `1230, 643`), one at 3 o'clock (`1258, 800`), and one the same distance below (about `1230, 957`). At each one, drag the handle downward along the circle, about 50 px. Commit it.

Dragging each handle a little over half the radius (about 0.55 × r) along the circle is what makes the curve a true circle.

## Set the name on the top arc

![MORAY EEL in chunky cream letters following the top arc of the pink ring](29-title-on-path.webp)

Click the `Eye` row so the new text doesn't land on a text layer. Pick the **Text** tool (**T**), choose **Rammetto One** in the font picker, set **Size** `92` and the colour to cream `#FFF6E5`. Click anywhere on an empty part of the canvas, type `MORAY EEL`, and press [[Tab]] to commit.

In the options bar, set **Path** to **Path 1** and **Align** to **Center**. The letters stand on the arc and centre themselves at 12 o'clock. Open the **Text** panel from the panel toolbar and set **Letter spacing** to `8`, so the word space stays readable at small sizes.

## Set SKATEBOARDS on the bottom arc

![SKATEBOARDS following the bottom arc of the pink ring, reading left to right the right way up](30-subtitle-on-path.webp)

Click `Eye` again first. If a text layer is still selected, changing **Size** resizes *that* layer.

Type `SKATEBOARDS` at **Size** `80`, commit with [[Tab]], set **Path** to **Path 2** and **Align** to **Center**, and give it **Letter spacing** `6`. Its capitals come out the same height as the top line, and both lines sit with about 35 px of pink above and below.

## Style the lettering and add EST. 2026

![Both ring lines outlined in black with a hard black drop shadow, and EST. 2026 in small cream type running down the right side of the ring](31-lettering-styled.webp)

On `MORAY EEL`, add a **Stroke** of `6` in ink and a **Drop Shadow** with **Offset X** `6`, **Offset Y** `6`, **Blur** `0` and **Opacity** `100` in ink. The hard offset shadow is the classic sticker look. Click **Copy effects**, then **Paste effects** on `SKATEBOARDS`.

For the date, click `Eye`, type `EST. 2026` at **Size** `40` in cream, commit, and bind it to **Path 3** with **Align** **Center**. It runs down the empty stretch of ring on the right, balancing the head on the left. Paste the effects onto it too, then set its Stroke **Width** to `3` and its Drop Shadow **Offset X** and **Offset Y** to `3`, so the small letters don't clog.

## Group the layers and test a move

![The Layers panel with the new Badge group open, holding Ring, Rays, Water and Sticker, and the Skateboard group's layers above it, with the badge unchanged on the canvas](32-groups.webp)

Tidy the stack into groups with **Layer → Group Layers**. Click the bottom layer of each run, [[Shift]]-click the top one, group them, and double-click the group to rename it:

- `Fin` to `Eye`, the eel's nine layers: **Moray**
- the three text layers: **Lettering**
- `Sticker` to `Ring`: **Badge**

To see that a group moves as one piece, select **Moray**, press [[Cmd+D]], and drag it with the **Move** tool. The whole eel slides off the board in one piece, fangs, spots and all. Press [[Cmd+Z]] to put it back. Undo also steps back through the grouping and renaming, and [[Cmd+Shift+Z]] brings it all back exactly as it was.

## Lift the sticker off the background

![The cream sticker casting a hard, dark offset shadow down and to the right onto the dotted background](33-sticker-shadow.webp)

Click the `Sticker` layer inside **Badge** and add a **Drop Shadow**: **Offset X** `16`, **Offset Y** `18`, **Blur** `0`, **Opacity** `85`, colour `#0B0614`. A hard shadow, with no blur, makes it look like a die-cut vinyl sticker sitting on the page.

## Finish with print grain

![The finished badge with a fine grain over everything](34-grain.webp)

Collapse **Lettering**, click it, and **Add Layer** at the very top, named `Grain`. Choose **Select → All**, fill with mid grey `#808080`, and press [[Cmd+D]].

Run **Filter → Add Noise…** with **Amount** `22` and **Mono** selected. Set the layer's blend mode to **Overlay** and its opacity to `45%`. Grey vanishes under Overlay, so only the speckle stays. It takes the digital sheen off the flat colours and makes the badge look screen-printed.

Turn off the grid, then choose **File → Quick Export PNG** for the finished logo, and **File → Save Project** to keep the layers. Because the eel, board, badge and lettering each sit in their own group, it's quick to hide one or recolour it and try a different colourway.
