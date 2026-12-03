---
title: Design a Retro-Futurist Snail Mail Iron-On Patch
description: Make a perforated postage-stamp patch in Lopsy with a chrome rocket snail, a ringed planet, Atomic Age motifs, live rotated type and stitched textures.
published: 2026-12-03 16:30
updated: 2026-12-03
level: Intermediate
duration: 120
tags: retro-futurism, iron-on patch, embroidery, postage stamp, atomic age, space, character illustration, gradients, texture, transforms, groups, text, paths, layer effects, guides, copy and paste
related: retro-futurist-jupiter-space-resort-painting, blueprint-clockwork-kiwi-iron-on-patch
cover: cover.jpg
coverAlt: Lopsy with the finished Interplanetary Snail Mail patch on the canvas. A cream postage stamp with perforated edges sits on denim. Inside its navy window a green snail with a chrome rocket shell and a glass bubble helmet flies past a ringed orange planet and an atom symbol, and the Snail Rocket group is selected in the Layers panel
finished: finished-interplanetary-snail-mail-patch.webp
finishedAlt: The finished Interplanetary Snail Mail iron-on patch on blue denim. The patch is a cream postage stamp with scalloped perforations, a tan stitched edge and a soft drop shadow. INTERPLANETARY runs across the top border in navy capitals. In the navy-to-teal sky window, a cream atom symbol with a red nucleus floats top left, gold four-point sparkles and small stars are scattered around, and an orange banded planet with a cream ring sits top right. A mint green snail in a glass bubble helmet rides a chrome spiral shell with red rocket fins and a red, orange and yellow flame, carrying an airmail envelope. A dotted trail drops from the flame to a gold launch flash on the dark teal hills, and 12¢ sits in the bottom right corner. Below the window, Snail Mail is written in red script on a slight upward slant over ROCKET POST · EST. 2061
project: tutorials/retro-futurist-snail-mail-iron-on-patch/e061b003d92c/retro-futurist-snail-mail-iron-on-patch.lopsy
---

The 1950s were sure the future would arrive by rocket. Atomic Age and Googie design filled diners, motels and magazines with atom symbols, boomerangs, sparkling four-point stars, ringed planets and tail-finned rockets, all in flat, confident colour. Postage stamps from the era were the same: a small window of optimism framed by a perforated border, a country name across the top and a price in the corner.

In this tutorial you'll combine the two into an iron-on patch for a made-up service, **Interplanetary Snail Mail**. The patch is a postage stamp with real perforations, stitched onto denim. Inside it:

- a navy-to-teal sky with an atom symbol, sparkles and stars
- a banded planet with a ring that passes behind it
- a snail with a chrome rocket shell, flame, fins, a glass bubble helmet and an airmail envelope, built as a group and tilted as one piece
- teal hills with a dotted launch trail
- **INTERPLANETARY** across the top, a **12¢** price, and **Snail Mail** in a slanted script

The canvas is **1200 × 1500** px. You don't need any photos: the snail is a cartoon built from simple shapes.

The tools you'll use:

- **Rectangular** and **Elliptical Marquee**, **Lasso**, [[Shift]] to add and [[Alt]] to subtract, [[Shift+Alt]] to intersect
- [[Cmd]]-click on layer thumbnails to load shapes as selections, and **Select → Inverse**
- the **Brush** with a widely spaced tip (for perforations and dotted lines), the **Pencil** and the **Spray**
- the **Gradient** tool and its gradient editor, in linear and radial modes
- **Texture** (Canvas and Streaks) to fake satin stitches that change direction from shape to shape
- **Copy**, **Paste**, **Merge Down** and the **Move** tool's scale and rotate handles, on pixels, on a group and on live text
- **Select → Selection → Path** and the Paths panel's **Stroke Path**
- **Group Layers**, layer effects (**Stroke**, **Inner Glow**, **Drop Shadow**) and a **Photo Filter** adjustment
- the **Text** tool with the Google fonts **Righteous**, **Bungee**, **Yellowtail** and **Orbitron**
- ruler **Guides**

The palette is warm space-age colour on cream, with navy outlines:

- Denim `#2F4A6E`
- Stamp cream `#F3E6C8`, thread cream `#FFF4D6`, stitched edge `#BFA97A`
- Sky `#0F1B3A` → `#1D3F63` → `#2E8C86`
- Hills `#245B63`, moon `#12343A`
- Planet `#FFE08A` → `#F2A93B` → `#C8432B`, bands `#D4552A` / `#A8321F`
- Rocket red `#E4572E`, flame `#F28A1E` / `#FFD866`, gold `#F6C453`
- Snail mint `#A9DBB8`, chrome `#F4F7FA` → `#44526E` → `#7D8EA6`
- Script red `#D9452B`, airmail red `#D7263D`, airmail blue `#1F4E9E`
- Navy ink `#14213D`

Some habits that will save you trouble:

- To set a colour, type its hex code into the **Hex** field of the Color panel.
- Positions are given in canvas pixels. Watch the **X** and **Y** readout in the status bar while you work.
- New layers appear directly above the active layer, so click the right row before you click **Add Layer**. Rename a layer by double-clicking its name.
- To start a *new* marquee while one is active, press [[Cmd+D]] first. Dragging inside an active marquee moves the marquee instead of drawing a new one.
- Layer effects live behind the effects button (✦) on each layer's row. Every outline in this design is a **Stroke** effect set to **Outside**, which is the default.

> **Note:** Shortcuts are written for a Mac. On Windows use [[Ctrl]] wherever it says [[Cmd]].

## Make the denim

![A 1200 by 1500 canvas filled with blue denim that has a diagonal weave and vertical slubs](01-denim.webp)

Choose **File → New**, set **1200 × 1500** px with a **White** background and click **Create**. Lopsy adds an empty *Layer 1* above the *Background*; you'll use it for the stamp shortly. Both sit inside a group called *Project* at the top of the Layers panel. That group holds the whole document, and you'll put an adjustment on it at the end.

Click the *Background* layer, set the foreground to `#2F4A6E` and choose **Edit → Fill**. This is the denim jacket the patch will be ironed onto.

Now give it a weave. Choose **Filter → Texture…**, pick **Canvas**, and set **Amount 45**, **Size 3**, **Detail 60** and **Angle 45**. Click **Apply**. Then open **Filter → Texture…** again, pick **Streaks**, and set **Amount 18**, **Size 8**, **Detail 30**, **Stretch 14** and **Angle 90**. The diagonal canvas is the twill, and the vertical streaks are the uneven threads that make denim look like denim.

## Lay out the stamp with guides

![Blue guides cross the denim: five vertical lines and four horizontal lines](02-guides.webp)

Click the top ruler at **150**, **230**, **600**, **970** and **1050** to drop five vertical guides. Then click the left ruler at **150**, **250**, **1100** and **1350** for four horizontal ones.

The outer guides (150 and 1050, 150 and 1350) are the stamp's edge. The inner ones (230 and 970, 250 and 1100) frame the picture window. The guide at 600 marks the centre, which you'll use to line up text.

## Paint a row of perforation dots

![A cream rectangle fills the outer guides, and a ring of evenly spaced black dots sits right on its edge](03-perforation-dots.webp)

Double-click *Layer 1* and rename it *Stamp*. Press [[M]] for the **Rectangular Marquee** and drag from where the outer guides cross at the top left to where they cross at the bottom right. The marquee snaps to the guides. Set the foreground to `#F3E6C8`, choose **Edit → Fill** and press [[Cmd+D]].

Click **Add Layer** and name the new layer *Perforations*. Press [[B]] for the **Brush**, click the brush preview at the left of the options bar, and on the **Shape** tab set **Size 40**, **Hardness 100** and **Spacing 150**. A spacing of 150% leaves a gap of half a dot between dots, which is exactly what stamp perforations look like.

Set the foreground to black. Starting on a corner, drag along the top edge of the stamp to the next corner. Do the same down the right edge, back along the bottom and up the left side, always starting and ending on a corner so the dots line up.

## Punch the holes

![Marching ants trace every perforation dot around the stamp](04-perforation-selection.webp)

[[Cmd]]-click the *Perforations* thumbnail in the Layers panel. That loads the dots as a selection.

Click the *Stamp* layer and press [[Delete]], then [[Cmd+D]]. The dots are cut out of the cream, so the stamp now has a scalloped edge with the denim showing through. Click the *Perforations* layer and delete it with the trash button; you don't need it anymore.

## Stitch the border

![The perforated cream stamp now has fine vertical thread lines across it](05-perforated-stamp.webp)

Embroidered patches are filled with satin stitches: long parallel threads whose direction changes from shape to shape. You'll fake them with the **Streaks** texture, using a different angle for each part of the design.

With *Stamp* selected, choose **Filter → Texture…**, pick **Streaks**, and set **Amount 14**, **Size 1.5**, **Detail 40**, **Stretch 12** and **Angle 90**. The border now has vertical threads.

## Fill the sky window

![The inner window is filled with a gradient from deep navy at the top to teal at the bottom](06-sky-gradient.webp)

Click **Add Layer** above *Stamp* and name it *Sky*. Press [[M]] and drag a marquee between the inner guides, from (230, 250) to (970, 1100).

Pick the **Gradient** tool, leave the type on **Linear**, and click the gradient swatch in the options bar to open the gradient editor. Set the first stop to `#0F1B3A` and the last to `#2E8C86`. Click the middle of the bar to add a stop, set it to `#1D3F63`, and drag it to about 55%. Click **Done**.

Drag straight down from the top of the window to the bottom. The sky gets darker toward the top, like the edge of space.

## Add stitches, a keyline and stars

![The sky has horizontal thread lines, a navy keyline around the window, and a scatter of small cream stars](07-stars.webp)

With the marquee still active, run **Filter → Texture…** with **Streaks**, **Amount 12**, **Size 1.5**, **Detail 40**, **Stretch 14** and **Angle 0**. The sky's stitches run sideways, crossing the border's vertical ones. Press [[Cmd+D]].

Open the effects for *Sky*, tick **Stroke**, set its colour to `#14213D` and its **Width** to **6**. Stamps print a thin frame line around the picture, and this is it.

Add a layer named *Stars*. [[Cmd]]-click the *Sky* thumbnail so the stars stay in the window. Press [[J]] for the **Spray** and set **Size 90**, **Density 1**, **Opacity 100** and **Softness 0**. With the foreground at `#FFF4D6`, make one quick zigzag drag across the top two thirds of the sky. Keep it quick: the slower you go, the more dots you get, and a few crisp stars look more deliberate than a dusting. Press [[Cmd+D]].

## Draw one orbit

![A thin cream ellipse with marching ants around it sits in the top left of the sky](08-orbit-ring.webp)

The atom is three identical orbits at different angles, so you'll draw one and copy it.

Add a layer named *Atom*. Pick the **Elliptical Marquee** and drag a wide, flat ellipse in the top left of the sky, about 170 px wide and 50 px tall, starting near (255, 360). Hold [[Alt]] and drag a second ellipse about 10 px inside the first to subtract the middle. Set the foreground to `#FFF4D6` and choose **Edit → Fill**. You now have a thin ring, still selected.

## Copy and rotate the orbit

![A pasted copy of the orbit is tilted 60 degrees, with rotation handles around it](09-orbit-rotate.webp)

Press [[Cmd+C]] then [[Cmd+V]]. The copy lands on a new layer exactly on top of the original, still selected.

Press [[V]] for the **Move** tool. Grab the round rotate handle just outside the top-right corner and drag clockwise until the copy is turned **60°**. Press [[Enter]] to apply it, then [[Cmd+D]].

Press [[Cmd+V]] again for a third copy and rotate it **60° the other way**. Press [[Enter]] and [[Cmd+D]].

## Finish the atom

![A cream atom symbol with three crossing orbits and a red nucleus](10-atom.webp)

Choose **Layer → Merge Down** twice to fold both copies back into *Atom*.

For the nucleus, pick the **Elliptical Marquee** and drag a small circle about 24 px across right where the orbits cross. Fill it with `#E4572E` and press [[Cmd+D]].

Give *Atom* a **Stroke** of `#14213D` at **Width 3**. It's dark on dark here, but it keeps the orbits crisp where they cross each other.

## Paint the planet

![An orange sphere in the top right of the sky with four wavy bands painted across it and marching ants around it](11-planet-bands.webp)

Add a layer named *Planet*. With the **Elliptical Marquee**, drag a circle from (670, 285) to (900, 515).

Pick the **Gradient** tool and switch its type to **Radial**. In the gradient editor, set the stops to `#FFE08A`, `#F2A93B` at about 45%, and `#C8432B`. Drag from a point up and left of the centre (about 740, 345) to just past the lower-right edge. The light spot makes the planet look round.

Now paint bands with the **Brush**. Open the brush settings again and set **Spacing** back to **8**, then set **Hardness 70** and **Opacity 90** in the options bar. The marquee keeps the paint inside the planet, so you can drag right across it with gentle waves:

1. `#D4552A`, **Size 26**, across the upper third (Y about 345).
2. `#FFE9B0`, **Size 8**, a thin highlight just above the middle (Y about 393).
3. `#D4552A`, **Size 18**, just below the middle (Y about 430).
4. `#A8321F`, **Size 22**, near the bottom (Y about 475).

When the bands are done, set the brush **Opacity** back to **100**.

## Shade the planet and add a ring

![A cream ring crosses the outlined planet and is being turned with the Move tool's rotate handle, marching ants around it](12-ring-rotate.webp)

While the circle is still selected, run **Streaks** again with **Amount 12**, **Size 1.5**, **Detail 40**, **Stretch 12** and **Angle 160**, then press [[Cmd+D]].

Open the effects for *Planet*. Tick **Inner Glow**, set its colour to `#6E1A12`, **Size 40** and **Opacity 60**. That darkens the rim so the sphere turns away from you. Then add a **Stroke** of `#14213D` at **Width 4**.

Add a layer named *Ring*. With the **Elliptical Marquee**, drag a long flat ellipse through the middle of the planet, about 330 px wide and 44 px tall, sticking out roughly 50 px on each side. Then [[Alt]]-drag a slimmer one inside it, leaving a band about 10 px thick. Fill with `#FFF0CC` and press [[Cmd+D]].

To tilt it, [[Cmd]]-click the *Ring* thumbnail, press [[V]], and drag the top-right rotate handle **18° counter-clockwise**, as in the screenshot. Press [[Enter]], then [[Cmd+D]].

## Select the back of the ring

![Marching ants outline the top half of the planet, above the ring](13-behind-selection.webp)

The ring should pass *behind* the planet at the top and in front of it at the bottom. You'll erase the part of the ring that crosses the top half of the planet.

[[Cmd]]-click the *Planet* thumbnail. Pick the **Lasso** and hold [[Shift+Alt]] as you start. Drag a rough four-sided shape: start at the left, just under where the ring enters the planet, drag up along the ring's slope to the right past the planet, then straight up above the planet, across to the left and back down to where you started. It doesn't need to be neat above the planet, only along the ring. Holding [[Shift+Alt]] *intersects* with the planet, so you're left with only the top half of the planet.

## Tuck the ring behind the planet

![The ring now disappears behind the planet at the top and crosses in front of it at the bottom](14-ringed-planet.webp)

Click the *Ring* layer, press [[Delete]], then [[Cmd+D]]. Give *Ring* a **Stroke** of `#14213D` at **Width 3**.

The tip of the ring stops about 30 px short of the window's right edge. Leave a gap like that wherever an element gets close to the frame. If shapes nearly touch, it looks like a mistake.

## Draw the hills

![Two teal ridges of hills cross the bottom of the sky, overhanging the window on both sides](15-hills-overhang.webp)

Click the *Atom* layer and add a layer named *Far Hills*. With the **Lasso**, draw a gently rolling ridge whose peaks sit between Y 890 and Y 950, starting off the window's left edge and ending off its right edge, then come down and close the shape below the window. Fill it with `#245B63` and press [[Cmd+D]].

Add a layer named *Moon* and do the same with a lower ridge, mostly between Y 1000 and Y 1060, filled with `#12343A`. Drawing past the edges is deliberate: it's easier to trim later than to hit the frame exactly.

## Trim the hills to the window

![Marching ants outline everything outside the sky window](16-inverse-selection.webp)

[[Cmd]]-click the *Sky* thumbnail, then choose **Select → Inverse**. Now everything *outside* the window is selected.

Click *Moon* and press [[Delete]], click *Far Hills* and press [[Delete]], then [[Cmd+D]]. Both ridges now end cleanly at the window.

## Add a launch trail

![The hills have their own thread angles and navy outlines, and a dotted cream trail drops from mid-air to a gold starburst on the front ridge](17-ground-and-trajectory.webp)

Give the ground its own stitch directions. Run **Streaks** (**Amount 12**, **Size 1.5**, **Detail 40**, **Stretch 12**) on *Moon* at **Angle 20** and on *Far Hills* at **Angle 160**. Then add a **Stroke** at **Width 4** to each: `#0E2A30` for *Far Hills* and `#0B1A2E` for *Moon*.

Click *Moon* and add a layer named *Trajectory*. In the brush settings set **Size 8**, **Hardness 100** and **Spacing 260**, and use `#FFF4D6`. Drag a gentle curve from the front ridge near (335, 1030) up and slightly left to about (266, 812). The wide spacing turns the stroke into a dotted line. Set **Spacing** back to **8** when you're done.

For the launch flash, use the **Lasso** to click out an eight-point star about 60 px across centred on (338, 1036), alternating long points and short notches. Fill it with `#F6C453`, press [[Cmd+D]], and give *Trajectory* a **Stroke** of `#14213D` at **Width 3**.

## Build the flame, body and fins

![A red, orange and yellow flame, a mint green snail body and two red rocket fins with a grey nozzle, all with navy outlines](18-flame-body-fins.webp)

Now the snail. Click the *Ring* layer so these layers sit on top. Each part gets its own layer, and every part gets a navy **Stroke** (`#14213D`), so they read as one illustration.

**Flame** (Stroke width 4). Add a layer named *Flame* and draw three nested tongues with the **Lasso**, each one shorter than the last, all starting at a nozzle around X 408 and pointing left:

1. `#E4572E`: from Y 708 to Y 776 at the nozzle, tapering to a point at (190, 742).
2. `#F28A1E`: a little thinner, ending at (232, 742).
3. `#FFD866`: thinner again, ending at (298, 742).

Fill each one and press [[Cmd+D]] before you draw the next. Hard edges like these can be stitched, but a soft gradient can't.

**Body** (Stroke width 5). Add a layer named *Body*. Lasso a slug about 390 px long lying flat in the middle of the sky: a pointed tail on the left at about (352, 846), a flat belly, and a neck that rises at the right into a rounded head about 65 px wide, its top roughly 140 px above the belly. Fill it with `#A9DBB8` and press [[Cmd+D]].

**Fins** (Stroke width 5). Add a layer named *Fins*, then lasso a swept-back fin above the body, pointing up and left to about (380, 620), then hold [[Shift]] and lasso a matching fin below, pointing down and left to about (385, 846). Fill both with `#E4572E` and press [[Cmd+D]]. Then draw a small rectangle about 40 × 67 px with the **Rectangular Marquee** where the flame meets the fins, fill it with `#44526E` for the nozzle, and press [[Cmd+D]].

## Make the chrome shell

![A round chrome shell with a dark spiral and a navy outline sits over the fins](19-chrome-shell.webp)

Add a layer named *Shell*. With the **Elliptical Marquee**, drag a circle from (430, 640) to (620, 830).

Pick the **Gradient** tool and set it back to **Linear**. Chrome is just sharp bands of light and dark, so use five stops: `#F4F7FA`, `#B7C4D2` at 35%, `#44526E` at 55%, `#DCE5EE` at 75% and `#7D8EA6`. Drag diagonally from near the top left of the circle (470, 650) to the bottom (590, 830), then press [[Cmd+D]].

Switch to the **Brush** at **Size 7**, **Hardness 90**, colour `#2A3552`, and paint a spiral: start at the shell's left edge and wind inward about two and a half turns, ending near the centre. Add a navy `#14213D` **Stroke** of **Width 5**.

## Give the snail a face and an envelope

![The snail has eye stalks with big white eyes, a smile and an airmail envelope tilted on its shell, shown with rotate handles](20-envelope-rotate.webp)

Add a layer named *Face*. With the **Brush** still at **Size 7**, use `#14213D` to draw two eye stalks up from the top of the head, splaying slightly apart, and a small smile on the front of the head.

For the eyes, use the **Elliptical Marquee** to draw a 28 px circle at the top of each stalk (hold [[Shift]] for the second), fill with white and press [[Cmd+D]]. Draw two 13 px circles inside them, toward the upper right so the snail looks ahead, and fill with `#14213D`. For a cheek, set the brush to **Size 14**, **Hardness 30**, **Opacity 60** and click once with `#F28A8A`. Set **Opacity** back to **100**.

Add a layer named *Envelope*. Press [[M]] for the **Rectangular Marquee** and drag a rectangle about 104 × 68 px over the lower right of the shell and fill it with airmail red `#D7263D`. Press [[Cmd+D]], drag a rectangle 8 px inside it, and fill that with `#FFF4D6`. Set the brush to **Size 6** and **Spacing 300**, choose `#1F4E9E`, and drag along the red border on all four sides to add the blue airmail dashes. Set **Spacing** back to **8**. With the **Pencil** at **Size 3** in `#14213D`, draw the flap as a V from the top corners to the middle. Add a navy **Stroke** of **Width 4**.

Finally, [[Cmd]]-click the *Envelope* thumbnail, press [[V]], and rotate it **14° counter-clockwise** so it looks tucked into a strap. Press [[Enter]] and [[Cmd+D]].

## Turn a selection into a path

![The Stroke Path dialog is open with a width of 5](21-stroke-path.webp)

Click *Face* and add a layer named *Helmet*. With the **Elliptical Marquee**, drag a circle around the head and eyes, from (636, 630) to (790, 784).

Set the foreground to `#CFF3FF`, then lower **A** in the Color panel to **28**. Choose **Edit → Fill** for faint, see-through glass, and set **A** back to **100**.

Before you deselect, choose **Select → Selection → Path**. Lopsy turns the circle into a vector path in the Paths panel. Press [[Cmd+D]]. With the **Lasso**, draw a thin curved crescent inside the upper left of the helmet, fill it with white for a glint, and press [[Cmd+D]].

Add a layer named *Helmet Rim*. Open the **Paths** panel and click *Path 1* to select it. Set the foreground to `#E8F7FF`, click **Stroke Path**, enter **5** for the width and click **Stroke**. Then click *Path 1* again to deselect it, so its outline stops showing on the canvas. The snail is now wearing a glass bubble you can see the stars through.

> **Tip:** Why not use a Stroke effect on the glass? Effects follow the layer's opacity, so a rim on a 28% layer would be faint too. A path stroke on its own layer stays crisp.

## Group the snail

![Eight snail layers are highlighted together in the Layers panel](23-select-snail-layers.webp)

Click *Envelope* in the Layers panel, then [[Cmd]]-click the *names* (not the thumbnails) of *Flame*, *Body*, *Fins*, *Shell*, *Face*, *Helmet* and *Helmet Rim* to add them to the selection. The selected rows turn a slightly lighter blue. Choose **Layer → Group Layers** and rename the group *Snail Rocket*.

## Rotate the group

![The whole snail rotated nose-up, with the rotated frame around it](25-group-rotate.webp)

With the group selected, press [[V]]. The **Move** tool frames everything in the group with one set of handles. Drag the top-right rotate handle **12° counter-clockwise**, so the snail flies nose-up toward the planet, and press [[Enter]]. Every layer in the group turns together around the same centre.

## Nudge it into place

![The tilted snail moved right, its flame meeting the dotted launch trail](26-snail-placed.webp)

Tilting pushed the flame's tip toward the window's left edge. With the **Move** tool still active, move the group about 55 px to the right with the arrow keys ([[Shift+Right]] moves 10 px at a time, [[Right]] 1 px). The flame now stops well inside the frame, its tip meets the top of the dotted trail, and the helmet clears the bottom of the planet by more than 60 px.

## Make the sparkles

![A gold four-point star has been pasted and moved to the right side of the sky, with scale handles on it](27-sparkle-scale.webp)

Click *Atom* and add a layer named *Sparkles*. With the **Lasso**, click out a four-point star centred on (545, 330): its points 36 px from the centre, and its waist only 7 px, so the arms are long and thin. Fill it with `#F6C453`.

Press [[Cmd+C]] then [[Cmd+V]], press [[V]], and drag the copy down to the right side of the sky near (925, 575). Hold [[Shift]] and drag its bottom-right corner handle inward to shrink it to about three quarters of the size. Press [[Enter]] and [[Cmd+D]].

## Scatter the sparkles

![Three gold sparkles: one at the top, one on the right and a smaller one tilted 45 degrees near the snail's nose](28-sparkles.webp)

Paste once more, drag the copy to about (895, 815), shrink it the same way, and rotate it **45°** so it reads as an X. Press [[Enter]] and [[Cmd+D]]. Choose **Layer → Merge Down** twice, then give *Sparkles* a **Stroke** of `#14213D` at **Width 3**.

Three bold sparkles and a sparse field of small stars feel planned. Dozens of similar dots look like noise.

## Set the country name

![INTERPLANETARY is set in navy capitals centred in the top border](29-title.webp)

Click *Stamp* first. If a text layer is active when you change the font or size, those changes apply to that layer instead of the next one you type.

Press [[T]], pick **Righteous** in the font menu, and set **Size** to **46**. Open the **Text** panel and set **Letter spacing** to **6**. Set the foreground to `#14213D`, click in the top border and type *INTERPLANETARY*.

Press [[V]] and use the arrow keys to centre it. Centre it on the centre guide, and centre it vertically in the strip between the bottom of the perforation scallops and the top of the window. If you want to check, the letters run from about Y 194 to Y 226. Righteous is a rounded geometric face from the right era, and every letter is easy to read.

## Price the stamp

![12¢ sits in the bottom right corner of the window with a gold-to-orange gradient inside the selected numerals](30-denomination-gradient.webp)

Click *Trajectory* so the price sits above the hills. Press [[T]], choose **Bungee**, set **Size** to **64** and **Letter spacing** to **0**, and type *12¢* in `#FFF4D6`. Nudge it with the arrow keys until its right edge is about 27 px inside the window's right edge and its bottom is about 27 px above the window's bottom.

[[Cmd]]-click the *12¢* thumbnail to select the numerals. Add a layer named *Denomination Fill*, pick the **Gradient** tool (**Linear**) with stops `#FFE08A` and `#F2701E`, and drag from the top of the numerals to the bottom. Press [[Cmd+D]].

Give *Denomination Fill* a **Drop Shadow** of `#0B1A2E` with **Offset X 4**, **Offset Y 4**, **Blur 0** and **Opacity 100** for a hard printed shadow, and a **Stroke** of `#FFF4D6` at **Width 3**.

## Write the script

![Snail Mail in red script is tilted slightly upward, with rotate handles around it, above a line of small navy capitals](31-script-rotate.webp)

Click *Stamp* again. Press [[T]], choose **Yellowtail**, set **Size** to **122** and **Letter spacing** to **0**, and type *Snail Mail* in `#D9452B` in the bottom border.

Click *Stamp* once more, press [[T]], choose **Orbitron**, set the weight to **Bold**, **Size** to **20** and **Letter spacing** to **6**, and type *ROCKET POST · EST. 2061* in `#14213D` below the script. Bold matters here: hairline letters this small can't be stitched.

Click the *Snail Mail* layer and press [[V]]. Drag its top-right rotate handle **6° counter-clockwise**. Don't worry that it now overlaps the small capitals; you'll position both lines next. The script now rises to the right like a 1950s sign, and it's still live text you can edit.

## Seat the bottom type

![The script and the small capitals are centred in the bottom border with even space above and below](32-bottom-type.webp)

Use the arrow keys to centre each line on the centre guide. Then move the two lines together until the space above the script (to the window's keyline) matches the space below the small capitals (to the tops of the perforation scallops), with about 16 px between the script and the capitals. In this design that's roughly 30 px above and below. Check that the lowest stroke of the script doesn't touch the small capitals.

## Stitch the edge and warm it up

![The Photo Filter adjustment is open on the Project group, and the patch has a tan stitched edge and a shadow on the denim](34-photo-filter.webp)

Open the effects for *Stamp*. Add a **Drop Shadow** of `#07101F` with **Offset X 6**, **Offset Y 10**, **Blur 16** and **Opacity 65**, so the patch sits on top of the denim. Then add a **Stroke** of `#BFA97A` at **Width 6**. The tan stroke follows every scallop like the satin edge of a real patch.

Finally, open the effects for the *Project* group at the top of the Layers panel, click **Add Adjustment** and choose **Photo Filter**. Leave the orange filter colour and set **Density** to **15**. A light warm tint pulls the colours together and makes the cream look a little aged, like an old stamp.

## Export the patch

![Lopsy with the finished Interplanetary Snail Mail patch, the Snail Rocket group selected](35-final.webp)

Choose **File → Save Project** to keep the layers, then **File → Quick Export PNG** for a flat image.

Ideas to take it further:

- Change the price and the planet's colours to make a set of stamps, one for each planet.
- Duplicate the *Snail Rocket* group, scale it down and send a second snail off in the distance.
- Try a different stitch angle on each part of the snail, the same way you did for the sky and the hills.
