---
title: Make a 16-Bit RPG Holiday Card with a Pixel Art Fox
description: Paint a snowy village loosely, snap it to an 8 px grid with one Pixelate pass, then add a pencil-drawn fox, a chunky game title and an RPG dialog box.
published: 2026-12-08 15:00
updated: 2026-12-08
level: Advanced
duration: 120
tags: pixel art, 16-bit, retro games, holiday card, christmas, pixelate, dithering, pencil, layer masks, copy merged, text, layer effects, groups, transforms
related: 16-bit-quest-log-holiday-card, 16-bit-pixel-art-volcano-zine-cover, lithograph-juggling-fox-holiday-card
cover: cover.jpg
coverAlt: Lopsy with the finished Vixen Quest holiday card on the canvas. A pixel art fox in a red scarf stands in the snow in front of a dark pine, looking toward a small village with lit windows under a big moon, with VIXEN QUEST in chunky gold letters at the top left and a blue RPG dialog box along the bottom, and the Layers panel open on the right
finished: finished-vixen-quest.webp
finishedAlt: The finished 16-bit holiday card. VIXEN QUEST is set in two rows of chunky pixel letters, pale yellow on top, gold in the middle and orange at the bottom, with a dark outline and a hard shadow, above the line THE LONGEST NIGHT. A dithered navy sky full of stars and a shooting star fades to violet behind snow-capped purple mountains, and a pale moon with two stepped halo rings sits at the top right. Snowy pine trees frame a village of three houses with glowing yellow windows, a wreath on the inn door and smoke rising from its chimney. On the right, an orange pixel fox in a red scarf stands on the snow facing the village, with pawprints behind it. Along the bottom, a blue game dialog box with a white frame has a small name tag reading VIXEN and the lines Season's greetings, traveler! The inn is warm. Rest till the new year., with traveler in gold and a small gold arrow at the end
project: tutorials/16-bit-rpg-fox-holiday-card/409334aef69b/16-bit-rpg-fox-holiday-card.lopsy
---

Console role-playing games from the early nineties had a look everyone remembers: a big blocky title, a quiet pixel landscape, and a blue dialog box at the bottom of the screen with someone's name on a little tab. This tutorial borrows that title screen for a holiday card. The game is **Vixen Quest**, the hero is a fox in a red scarf, and the dialog box carries the greeting.

The card is **1536 × 1024 px**, and the finished picture sits on an **8 px grid**: every "art pixel" is an 8 × 8 square. You won't draw the whole landscape square by square, though. You'll paint the sky, mountains, trees and village loosely with ordinary selections and gradients, then copy everything into one layer and run **Pixelate** over it, which snaps every edge onto the same grid at once. The fox, the lettering and the dialog box go on top afterwards, drawn crisp from the start.

Along the way you'll use:

- the **Gradient** tool with **Filter → Add Noise**, **Pixelate** and **Posterize** for a dithered sky
- the **Elliptical** and **Rectangular Marquee** with add and subtract, the **Lasso** and the **Magic Wand**
- [[Cmd]]-clicking a layer thumbnail to load the layer's shape as a selection
- a **layer mask** painted with a gradient, and the **Move** tool's rotate, scale and **Flip Horizontal**
- **Copy** and **Paste** to clone a tree, **groups**, and **Edit → Copy Merged** for the pixel pass
- the **grid** with **Snap**, the **Pencil** at 8 px, the **Eyedropper** and the **Eraser**
- **Press Start 2P**, the **Text panel**'s line height, and a single gold word inside a text layer
- **Stroke** and **Drop Shadow** effects, copied from one layer and pasted onto another

The palette:

- Sky `#0E0A2E` → `#24195A` → `#5B3488` → `#B8577F` → `#F09A7A`
- Moon `#FFF0C8`, craters `#E8CF98`, shade `#D2A86E`, halo `#FFE2B8`
- Stars `#FFF6D8`, twinkles `#B9D4FF`
- Mountains `#A56FB4` → `#6A4796` → `#3F3080`, peaks `#B7B2EC`, hills `#3E2E78` → `#1E1844`
- Pines `#1C3B55` / `#2C5A6E`, needles' snow `#DCE4FF`, trunks `#2B1B33`
- Walls `#5A3550` / `#6E4238` / `#4E3A5E`, roofs `#8E2F45` / `#2E4C72`
- Window light `#FFD46B` / `#B9764C`, smoke `#9C8CC6`, chimney `#4A2C2C`, roof snow `#EEF1FF`, doors `#2E1A2A`
- Snow `#D3D9F5`, snow rim `#F3F5FF`, snow shadow `#AAB3E6`, light pools `#F6E4C2`
- Fox `#E8742A` / `#B44A22` / `#FFA851`, chest `#FFF4E6`, outline `#2A1630`, scarf `#D8283C` / `#8E1630`
- Title `#FFF3B0` / `#FFD45C` / `#F0842A`, subtitle `#CFC6FF`
- Dialog blue `#3A56C4` → `#16215E`, frame `#F4F1FF` / `#8E87C2`

> **Tip:** Positions are written as `x, y` in document pixels. The status bar at the bottom of the window shows where the cursor is, so you can hover to find a spot. Key names are Mac keys: on Windows and Linux use Ctrl for Cmd. A new layer always lands just above the one you have selected, so each step says which layer to click first. Rename layers by double-clicking their names; later steps refer to them by the names given in backticks.

## Lay down the sky gradient

![A 1536 by 1024 document filled with a vertical gradient from near-black navy at the top through violet and pink to peach at the bottom](01-sky-gradient.webp)

Choose **File → New**, set the size to **1536 × 1024** px and click **Create**. Rename `Layer 1` to `Sky`.

Pick the **Gradient** tool, set **Type** to **Linear** and click **Advanced…**. Build five stops: `#0E0A2E` at the left end, `#24195A` at about 40%, `#5B3488` at about 68%, `#B8577F` at about 88% and `#F09A7A` at the right end, then click **Done**. Hold [[Shift]] and drag from the top edge straight down to about **y 760**. The peach at the bottom will end up behind the snow, so it only needs to glow along the horizon.

## Dither the sky into 16-bit bands

![The sky now broken into flat horizontal bands of navy, indigo, violet, magenta and peach, with ragged pixel edges where each band meets the next](02-dithered-sky.webp)

Old consoles couldn't show a smooth gradient, so skies were painted in bands with a speckled, *dithered* edge between them. Three filters fake that:

1. **Filter → Add Noise…**: **Amount** `14`, **Mono** and **Uniform**, then **Apply**. The grain is what turns into the ragged band edges.
2. **Filter → Pixelate…**: **Block Size** `8`. This sets the size of every art pixel in the card.
3. **Filter → Posterize…**: **Levels** `10`. The smooth ramp collapses into flat bands, and the noise makes them interlock where they meet.

## Draw the moon and its halo rings

![Two faint, stepped rings around a cream disc marquee at the top right of the sky](03-moon-halo-marquee.webp)

A soft glow would break the pixel look, so the halo is two hard rings instead.

1. Click **Add Layer** and name it `Moon Halo`. Pick the **Elliptical Marquee** and drag a circle from **1104, 32** to **1392, 320**. Set the foreground to `#FFE2B8`, choose **Edit → Fill** and press [[Cmd+D]]. Click the layer's **Opacity** and set it to **10%**.
2. Add another layer, `Moon Halo Inner`, and do the same from **1140, 68** to **1356, 284** at **14%**. Where the two rings overlap, the glow steps up.
3. Add a layer called `Moon` and drag a third circle from **1176, 104** to **1320, 248**. Fill it with `#FFF0C8`, then add three small crater ovals in `#E8CF98`.

## Shade the moon into a crescent

![The moon with a marquee that covers its left edge only, made by subtracting an offset oval from the moon's own shape](04-moon-crescent.webp)

[[Cmd]]-click the `Moon` layer's thumbnail to load the disc as a selection. With the **Elliptical Marquee**, hold [[Alt]] and drag an oval shifted up and to the right of the moon, from about **1198, 88** to **1350, 226**. Subtracting it leaves a thin crescent down the left side. Fill it with `#D2A86E` and deselect. The moon now looks lit from the upper right.

## Scatter the stars with the Pencil

![Single square stars spread over the sky, plus five plus-shaped twinkles, with the top left kept fairly empty](05-pencil-stars.webp)

Click **Add Layer** and name it `Stars`. Pick the **Pencil** (**N**) and set **Size** to `8`. One click paints one art pixel.

Click single stars in `#FFF6D8` across the upper half of the sky. Keep the top left fairly empty, because the title goes there. For the bright ones, paint a plus sign in `#B9D4FF` that runs two pixels out in each direction, then click its centre in white. Five twinkles are plenty.

> **Tip:** The Pencil paints the 8 px square centred on the pixel you click. Turn on the grid (next steps) and click in the middle of a grid cell, and each star fills that cell exactly.

## Fade a shooting star with a layer mask

![A white sliver near the top of the sky, fading from invisible on the left to solid at its right-hand tip, with the layer mask showing a black-to-white gradient in the Layers panel](06-shooting-star-mask.webp)

Click **Add Layer** and name it `Shooting Star`. Use the **Lasso** to draw a long thin sliver from **760, 80** to a pointed tip at **1012, 80**, about 12 px thick at the right end, and fill it with white.

Click **Add Mask** at the bottom of the Layers panel. With the mask selected, pick the **Gradient** tool, make a black-to-white gradient in **Advanced…**, and drag from the left end of the streak to just short of the tip. The tail fades into the sky.

## Tilt the shooting star

![The streak inside a rotated transform box, now angled down to the right](07-shooting-star-rotate.webp)

Click the layer's own thumbnail (not the mask) to stop editing the mask. Draw a **Rectangular Marquee** around the streak, switch to the **Move** tool (**V**) and drag the round rotation handle outside a corner until the streak dips gently down to the right, a little less than a quarter of the way to vertical. Hold [[Cmd]] while dragging if you'd rather snap to 15° steps. Press [[Enter]] to commit and [[Cmd+D]] to deselect.

## Lasso the far mountains

![A jagged lasso outline of a mountain range across the middle of the card, from the left edge to the right edge](08-mountain-lasso.webp)

Click **Add Layer** and name it `Far Mountains`. With the **Lasso**, click out a jagged ridge across the whole width, with peaks between about **y 380** and **y 520**, then close it well below the horizon. Fill it with `#3B2D72` and deselect.

Paint a small zig-zag cap of `#B7B2EC` on the four biggest peaks with the Lasso and **Edit → Fill**.

## Select the rock with the Magic Wand

![Marching ants around the mountain body only, with the snow caps left out of the selection](09-mountain-wand.webp)

Pick the **Magic Wand** (**W**), leave **Tolerance** at `32` with **Contiguous** on, and click the dark rock. It selects the mountains but not the snow caps, because the caps are a different colour.

## Shade both ridges with gradients

![The far mountains shaded from pink-violet at the peaks to deep indigo at the base, with a darker band of rolling hills in front](10-ridge-gradients.webp)

With the rock still selected, set a three-stop gradient of `#A56FB4`, `#6A4796` and `#3F3080` and drag it from **y 390** down to **y 660** with [[Shift]] held. The peaks catch the horizon glow and the base sinks into the night. Deselect.

Click **Add Layer** and name it `Near Hills`. Lasso a lower, rounder range of hills in front, from about **y 580** to below the horizon, and fill it with any dark colour. [[Cmd]]-click the layer's thumbnail and drag a `#3E2E78` to `#1E1844` gradient down through it, so the hills get darker towards the ground.

## Draw one snowy pine

![A single pine tree at the left: three stacked dark teal triangles with a lighter right flank, snowy tips on each tier and a short trunk](11-pine-tree.webp)

Click **Add Layer** and name it `Pine`. Build the tree around **x 200** with the **Lasso** and **Edit → Fill**:

1. A trunk rectangle `#2B1B33` from **188, 716** to **212, 752**.
2. Three stacked triangles in `#1C3B55`, each one lower and wider than the last. The top tier runs from a point at **y 520** to a base 88 px wide at **y 600**, the middle tier from **y 566** to a 132 px base at **y 660**, and the bottom tier from **y 616** to a 180 px base at **y 724**.
3. A lighter `#2C5A6E` wedge down the right side of each tier, where the moonlight hits.
4. A ragged snow cap of `#DCE4FF` on top of each tier.

## Copy and paste the pine

![A pasted copy of the pine dragged to the left edge of the card, with its transform box still showing](12-paste-pine.webp)

Draw a **Rectangular Marquee** around the whole tree and press [[Cmd+C]]. Press [[Cmd+V]]: the copy is pasted as a new layer in exactly the same spot, already selected, with the **Move** tool active. Drag it left until it stands at the edge of the card, then press [[Enter]].

## Scale the next copy down

![A second pasted pine being shrunk by its corner handle, to the right of the original](13-scale-pine.webp)

Click `Pine` again so the paste lands just above it, then press [[Cmd+V]]. Drag it to the right of the original, then hold [[Cmd]] and drag its bottom-right corner handle in toward the centre to shrink it to about 70%. [[Cmd]] keeps the proportions. Press [[Enter]].

Paste three more copies for the right-hand side: one at full size at about **x 1190**, one at about 75% at **x 1330**, and one a touch bigger than the original at the right edge. Keep every trunk's base near **y 760**, where the snow will start.

## Group the forest

![All six pine layers selected together in the Layers panel, about to be grouped](14-forest-group.webp)

Click the top `Pasted Layer` in the Layers panel and [[Shift]]-click `Pine` to select all six trees. Press [[Cmd+G]] to put them in a group, rename it `Forest`, and click its arrow to collapse it.

## Turn on an 8 px grid and block in the walls

![Three flat house walls in plum, brown and slate in the middle of the card, with a fine grid over the whole canvas](15-village-walls-grid.webp)

With `Forest` selected, click **Add Layer** and name it `Village`. Press [[Cmd+']] (**View → Show Grid**) to show the grid. Pick the **Rectangular Marquee**, make sure **Snap** is ticked in the options bar, and drag the **Grid** slider to **8px**. Every marquee now snaps to the grid, so the houses line up with the art pixels. (The screenshots were taken with the slider one stop lower, at 4px. Every position in this tutorial is a multiple of 8, so either setting gives the same result.)

Fill three walls:

- a cottage in `#5A3550` from **544, 648** to **696, 752**
- an inn in `#6E4238` from **760, 600** to **984, 752**
- a shed in `#4E3A5E` from **392, 680** to **496, 752**

## Add roofs, snow, doors and a wreath

![The houses with red and blue triangular roofs, snow caps, a chimney, dark doors and a ring-shaped marquee for a wreath on the inn door](16-roofs-wreath.webp)

Lasso a triangular roof over each house: `#8E2F45` on the cottage and the shed, `#2E4C72` on the inn. Add a `#4A2C2C` chimney from **944, 520** to **976, 584** with a white cap. Lasso a wavy `#EEF1FF` snow cap over the top of each roof, and fill two doors in `#2E1A2A`.

For the wreath, drag an **Elliptical Marquee** 32 px across in the middle of the inn's door, then hold [[Alt]] and drag a 16 px circle in its centre to cut the hole. Fill the ring with `#2F7A4E` and click a single red `#E0303A` bow under it with the Pencil.

## Light the windows in hard steps

![Seven glowing windows on the three houses, each a yellow square inside a warm orange-brown frame one art pixel wide](17-window-light.webp)

Click **Add Layer** and name it `Windows`. A blurry glow would look wrong next to the hard pixels, so light the windows in two flat steps instead. First fill a slightly bigger square of `#B9764C` for each window, 8 px larger on every side: that's the lamplight on the wall. Then fill the window itself in `#FFD46B` on top.

Put one 32 px window on the cottage, three small ones across the inn's top floor and two big ones either side of its door, and one on the shed.

## Puff some chimney smoke

![A curling column of overlapping round marquees rising from the inn's chimney](19-smoke.webp)

Click **Add Layer** and name it `Smoke`. With the **Elliptical Marquee**, drag a small circle just above the chimney, then hold [[Shift]] and add four more. Make each one a little bigger and further up and to the right, so the column curls with the wind. Fill with `#9C8CC6` and deselect.

## Spread the snow

![A pale lavender snowfield covering the bottom third of the card with a white rim along its wavy top edge and two blue drift shadows](20-snow-ground.webp)

Press [[Cmd+']] to hide the grid. Click **Add Layer** and name it `Snow Ground`. Lasso the ground with a gently wavy top edge around **y 736**, running off both sides and the bottom of the card, and fill it with `#D3D9F5`. Lasso a 14 px strip along that top edge and fill it with `#F3F5FF` so the snow catches the light. Then add two long drift shadows of `#AAB3E6`, one low on the left and one on the right.

## Add warm light pools

![Three soft cream ovals on the snow in front of the shed, the cottage and the inn door](21-light-pools-shape.webp)

Pick the **Shape** tool (**U**), set **Shape** to **Ellipse** and **Output** to **Pixels**, and set the **Fill** to `#F6E4C2`. With `Snow Ground` still selected, drag from just below each door to paint a flat oval of light on the snow. These come out a little soft after the pixel pass, so you'll sharpen them near the end.

## Pixelate the whole scene at once

![The Pixelate dialog over the dimmed canvas with Block Size 8](22-pixel-pass.webp)

This is the step that makes it 16-bit. With `Snow Ground` selected:

1. Press [[Cmd+A]], then choose **Edit → Copy Merged** ([[Shift+Cmd+C]]). This copies everything you can see as one flat image.
2. Press [[Cmd+D]], then [[Cmd+V]]. The flat copy is pasted in place as a new layer. Rename it `Pixel Pass`.
3. Choose **Filter → Pixelate…**, set **Block Size** to `8` and click **Apply**.

Every tree, roof edge, star and smoke puff now snaps to the same 8 px grid as the sky.

## Tuck the source layers away

![The pixelated scene on screen, with only Pixel Pass and a collapsed, hidden Scene Source group in the Layers panel](23-scene-source-hidden.webp)

Click `Snow Ground`, scroll down and [[Shift]]-click `Background` to select every layer under the pixel pass. Every layer sits inside the root **Project** group at the top of the panel, so click the layer rows, not the Project row. Press [[Cmd+G]], name the group `Scene Source`, collapse it and click its eye to hide it. Nothing on screen changes, but the originals stay safe if you ever want to repaint a tree and pixelate again.

## Plan the fox on a pixel chart

![A pixel chart of the fox, 38 squares wide and 28 tall: an orange body and big bushy tail with a white tip, a white chest and cheeks, a red scarf with a hanging end, four dark legs and a dark plum outline, drawn facing right](24-fox-pixel-chart.webp)

The fox is drawn square by square, so plan it first. This chart is 38 × 28 art pixels. It faces right, because that's the easier way to draw it, and you'll flip it at the end.

A few things make a small sprite read clearly. Keep the outline to one dark colour (`#2A1630`, a plum rather than black). Give the body one shade (`#B44A22`) along its underside and one highlight (`#FFA851`) along its back. The red scarf links the head to the shoulders, so the neck reads without being drawn.

## Block in the fox with the Pencil

![The fox's orange body, tail and head filled in on a new layer at the right of the scene, with the 8 px grid showing](25-fox-block-in.webp)

Click `Pixel Pass`, click **Add Layer** and name it `Fox`. Show the grid again with [[Cmd+']]. Pick the **Pencil** at **Size** `8`.

Each chart square is one 8 × 8 art pixel, and the chart's top-left square goes at **1096, 600**. Keep the chart open beside the canvas and count squares from there, row by row. Click in the middle of each 8 px square: the Pencil at size 8 fills exactly that square. Work one colour at a time, starting with the main orange `#E8742A`. Click a single square, or drag along a row to fill a run of squares. Then add the dark orange `#B44A22` along the belly and the underside of the tail, the highlight `#FFA851` along the back and forehead, and the white `#FFF4E6` for the tail tip, cheeks and chest. After that come both scarf reds, and `#3A2030` for the four legs below the body.

## Outline the fox

![The finished fox sprite with its plum outline, white chest, red scarf and dark legs, still facing right](26-fox-outline.webp)

Finish with the outline in `#2A1630`. Do it last, so it cleans up any stray edges. Two dark squares make the eye. Then press [[Cmd+']] to hide the grid.

## Flip the fox to face the village

![The fox selected inside a transform box, now facing left toward the houses, with its head in front of a dark pine](27-fox-flip.webp)

[[Cmd]]-click the `Fox` thumbnail, switch to the **Move** tool and click **Flip Horizontal** in the options bar. Press [[Enter]] and deselect. The fox now looks toward the village, which pulls the eye into the picture, and its orange head sits against the darkest tree in the scene.

## Give the fox a shadow and a trail

![A flat lavender oval under the fox's feet and a few pairs of pawprints in the snow behind it](28-shadow-pawprints.webp)

Click `Pixel Pass` and add a layer called `Fox Shadow`. With the **Shape** tool (**Ellipse**, **Pixels**, fill `#A3AADF`), drag from between the fox's front and back feet outwards to make a flat oval about 200 px wide. Run **Filter → Pixelate…** at `8` on it.

Add a layer called `Pawprints` and, with the Pencil at `8` in the same colour, click pairs of squares in a zig-zag behind the fox toward the right edge.

## Let it snow

![White snowflakes of two sizes scattered across the whole card, over the sky, village and fox](29-snowfall.webp)

Click `Fox` and add a layer called `Snowfall`. With the Pencil in white `#FFFFFF`, click about fifty big 8 px flakes all over the card, then switch to **Size** `4` and click about sixty small ones. Set the layer's opacity to **85%** so the snow sits back a little.

## Type the title in two rows

![VIXEN and QUEST in big gold pixel letters at the top left, the second word indented, with VIXEN's text box selected](30-title-type.webp)

Set the foreground to `#FFD45C`. Pick the **Text** tool (**T**), click at about **56, 40**, then choose **Press Start 2P** in the font menu and set **Size** to `128`. Type `VIXEN` and press [[Tab]] to finish. Click again at about **56, 200** and type `QUEST`. Rename the layers `Title Vixen` and `Title Quest`.

Press Start 2P is drawn on an 8 × 8 grid, so at 128 px each of its pixels is 16 px: exactly two of your art pixels. The letters land 1 px below the grid, so switch to the **Move** tool, click each title layer and press [[↑]] once. (With the grid hidden, each arrow press moves 1 px and [[Shift]]+arrow moves 10 px.) Then click `Title Quest` and press [[Shift]]+[[→]] twelve times and [[→]] eight times to move it 128 px right, so the two rows stagger like a game logo. VIXEN's letters now run from **y 64** to **176**, and QUEST's from **224** to **336**.

## Shade the letters in hard bands

![The title with a transform box around what is left of the selection: the lower bands of both words, ready to fill with orange](31-title-shade-selection.webp)

Click `Title Quest` and add a layer called `Title Shade`. [[Cmd]]-click the `Title Vixen` thumbnail, then [[Cmd+Shift]]-click `Title Quest` to add its letters to the selection.

Pick the **Rectangular Marquee**, hold [[Alt]] and drag from the top-left corner of the card to about **900, 128** to subtract the top of VIXEN. Then [[Alt]]-drag from **0, 176** to **900, 288** to subtract the top of QUEST. That leaves only the bottom 48 px (three letter-pixels) of each word selected. Fill with `#F0842A` and deselect.

Load both words again and [[Alt]]-drag away **0, 80** to **900, 224**, then **0, 240** to **900, 400**. Only the top 16 px of each row is left. Fill that thin strip with `#FFF3B0` and deselect. Each letter now has a pale top, a gold middle and an orange base, with no gradients.

## Outline the title and copy the effects

![The title with a dark plum outline and a hard dark shadow offset down and to the right on both rows](32-title-effects.webp)

Click the effects button on `Title Vixen` and turn on:

- **Stroke**: width `8`, colour `#2A1630`
- **Drop Shadow**: offset `8`, `8`, **Blur** `0`, **Spread** `0`, opacity `100`, colour `#0E0A2E`

Click **Copy effects** at the top of the drawer, open `Title Quest`'s effects and click **Paste effects**. Both rows now match.

## Add the subtitle and clear its background

![THE LONGEST NIGHT in lavender pixel letters under the title, with the twinkle star that sat behind it painted out](33-subtitle-cleanup.webp)

Set the foreground to `#CFC6FF` and type `THE LONGEST NIGHT` in **Press Start 2P** at **Size** `32`, at about **184, 368**. That's 4 px per letter-pixel. Rename it `Subtitle`, nudge it so its left edge lines up with the Q, and give it a **Drop Shadow** of `4`, `4` with no blur.

One of the twinkle stars sits right behind the T. To remove it, click `Pixel Pass`, pick the **Eyedropper** (**I**) and click plain sky a little to the right of the star. Then pencil over the star's squares at size `8`. The Eyedropper samples everything you can see, text included, so click a spot with nothing on top of it.

## Build the dialog box

![A long blue box across the bottom of the card with a dark outline, a white frame, a lilac inner line and a blue gradient inside](34-dialog-box.webp)

Click **Add Layer** above `Subtitle` and name it `Dialog Box`. Turn the grid back on. The frame is four nested rectangles, each 8 px inside the last:

1. `#2A1630` from **48, 848** to **1488, 1000**
2. `#F4F1FF` 8 px in
3. `#8E87C2` another 8 px in
4. A marquee another 8 px in. Pick the **Gradient** tool, set a `#3A56C4` to `#16215E` gradient and drag it from the top of the marquee to the bottom with [[Shift]] held

Finally, select the 8 × 8 square at each outer corner with the Rectangular Marquee, one at a time, and press [[Delete]] after each. The box gets rounded pixel corners, just like the old games.

## Add a name plate on top

![A smaller framed tab at the top left of the dialog box, sharing the box's top border](35-name-plate.webp)

On the same `Dialog Box` layer, build a second, smaller box the same way from **72, 760** to **312, 856**. Its bottom edge lands exactly on the dialog box's top border, so the two share one dark line instead of stacking two.

Deleting the plate's bottom corners also cuts two notches out of that shared line. Click them back in with the Pencil at size `8` in `#2A1630`. Then hide the grid.

## Type the dialog

![The Text panel open with Line Height 1.5, and two lines of white pixel text inside the dialog box under a gold VIXEN name tag](36-dialog-text.webp)

In **Press Start 2P** at **Size** `32`:

- Click inside the name plate and type `VIXEN` in gold `#FFD45C`. Rename it `Name Tag`.
- Click inside the dialog box and type `Season's greetings, traveler!` in white. Press [[Enter]] and type `The inn is warm. Rest till the new year.` Rename it `Dialog Text`.

Open the **Text panel** from the right-hand strip and set **Line height** to `1.5`. That spaces the lines exactly 48 px apart, so both sit on whole pixels and stay crisp.

Now seat the text. Nudge `Name Tag` until it's 18 px in from both sides of the blue and 10 px from its top and bottom. Nudge `Dialog Text` until the gap above the first line matches the gap below the second, about 12 px each.

## Colour one word gold

![The word traveler highlighted inside the text box, with the text colour picker open and set to gold](37-gold-word.webp)

RPG dialog often colours key words. With the **Text** tool, click into the dialog text and double-click `traveler` to select it. Click the **Text color** swatch in the options bar and type `FFD45C`. Only that word changes. Click outside the text to finish.

## Draw the continue arrow

![A small gold down-pointing arrow with a hard shadow at the right end of the second line](38-continue-arrow.webp)

Click `Name Tag` and add a layer called `Continue Arrow`. With the Pencil at size `8` in `#FFD45C`, draw a little down-pointing triangle near the bottom right of the box: a row of five squares, three under it, then one. Leave 32 px between its tip and the right side of the blue, matching the text's left margin. Give it a **Drop Shadow** of `4`, `4` with no blur.

## Erase stray snowflakes

![The Eraser active at size 16, with the flakes that had landed on the fox's face and around the subtitle removed](39-erase-flakes.webp)

The snowfall sits above the fox, so a few flakes landed on its face, and some crowd the subtitle letters. Click `Snowfall`, pick the **Eraser** (**E**) at size `16`, and click each one away.

## Sharpen the light pools

![Stepped cream light pools on the snow in front of the three houses, two rows of art pixels each, with no soft edges](40-stepped-pools.webp)

The pixel pass averaged the soft edges of the light pools into blurry blocks. Click `Pixel Pass` and use the **Eyedropper** on plain snow. Draw a **Rectangular Marquee** over each pool and choose **Edit → Fill** to paint it out. Then add a layer called `Light Pools` and redraw each pool as two flat 8 px rows of `#F6E4C2`, centred under its door. Under the inn, that's an 80 px row at **y 768** over a 128 px row at **y 776**. Under the cottage, 48 px over 80 px, and under the shed, 32 px over 48 px.

Save with **File → Save Project**, and choose **File → Quick Export PNG** for a card ready to send.
