---
title: Design a Vaporwave Magazine Cover with a Duotone Airship
description: Build a vaporwave travel magazine cover in Lopsy with a sliced sunset, a perspective neon grid, a duotoned 1933 airship photo, a neon masthead and a Windows 95 dialog.
published: 2026-12-26 18:00
updated: 2026-12-26
level: Advanced
duration: 100
tags: vaporwave, magazine cover, editorial, retro, synthwave, photo cutout, lasso, gradient map, duotone, perspective transform, glitch, vertical text, text, layer effects, groups, guides, grid
related: vaporwave-windows-95-udon-menu, vaporwave-sunset-billboard, blueprint-violin-craft-magazine-cover
cover: cover.jpg
coverAlt: Lopsy with the finished Royal Zeppelin cover open. A pink duotone airship floats in front of a striped sunset and a cyan perspective grid, under a pink neon ZEPHYR masthead, with the Layers panel open on the right
finished: finished-royal-zeppelin-cover.webp
finishedAlt: The finished ZEPHYR magazine cover. A 1930s airship, duotoned in pink and indigo with a few horizontal glitch slices, floats over a gold-to-pink sun cut into slats, with neon-outlined purple mountains on the horizon and a glowing cyan perspective grid below. Its top fin overlaps the pink neon masthead ZEPHYR. The script title Royal Zeppelin is tilted across the grid in white with a pink outline and an indigo shadow, above the deck line FIRST CLASS ABOVE THE CLOUDS on a dark band. Vertical cyan katakana run down the right margin, white sparkles dot the sky, a grey Windows 95 dialog titled COVER_STORIES.TXT lists three cover lines at the bottom left, and a barcode sits at the bottom right, all under fine scanlines and grain
project: tutorials/vaporwave-royal-zeppelin-magazine-cover/4b69c452c07b/vaporwave-royal-zeppelin-magazine-cover.lopsy
---

Vaporwave borrows its look from the mid-90s idea of the future: sunsets cut
into slats, neon grids running to the horizon, Windows 95 dialogs and
Japanese type, all washed in pink and cyan. It suits a travel magazine about
something that never really happened, like flying first class in an airship.
In this tutorial you'll make the cover of a made-up quarterly, *Zephyr*, at
1275 × 1650 px (US Letter at 150 dpi):

- a dusk sky, a sun cut into slats and neon mountains
- a cyan grid made flat, then put into perspective with one drag
- a 1933 airship photo cut out with the Lasso and duotoned with a Gradient Map on its group
- VHS-style glitch slices made by moving thin bands of the photo
- a neon masthead tucked behind the airship's fin, a tilted script title and vertical katakana
- a Windows 95 dialog, a barcode, scanlines and grain

The photo is the US Navy airship USS Macon at its mooring mast at Moffett
Field in 1933: [ARC-1933-A91-0261-5](https://commons.wikimedia.org/wiki/File:ARC-1933-A91-0261-5.jpg),
from the NASA Ames archive, in the public domain. Download it before you
start. Any side-on photo of an airship, a plane or a car against a plain sky
will work the same way.

Along the way you'll use:

- the **Gradient** tool with multi-stop gradients, inside and outside a marquee
- the **Rectangular** and **Elliptical Marquee**, adding to a selection with [[Shift]], and the **Lasso**
- the **Pencil** with [[Shift]]-click lines, and duplicate, nudge and **Merge Down** to repeat lines
- the Move tool's **Perspective** mode, scale and rotate handles, and moving pixels inside a marquee
- **Select → Feather**, **Select → Inverse**, **Brightness/Contrast** and **Add Noise**
- a **Gradient Map** adjustment on a group, **Group Layers** and a grid-snapped group move
- live text with **Outer Glow**, **Stroke** and **Drop Shadow**, rotated by its own handle, and **Vertical text**

The palette:

- Sky `#140832` → `#2B0F5C` → `#7A2A9C` → `#FF3D8B` → `#FFB38A`
- Sun `#FFE66B` → `#FF9A3C` → `#FF3D8B`
- Neon cyan `#3DF5FF`, mint `#B9FFF4`
- Masthead pink `#FF71CE`, glow `#FF2E97`
- Duotone `#2A1060` → `#7E1E8C` → `#FF4F9E` → `#F7A6DA`
- Floor `#12052B`, Windows grey `#C3C3C3`, title-bar navy `#0A1E7A` → `#1084D0`

Keep the **Info** panel open: it shows the pointer's position in document
pixels, which is how positions are given below. The horizon sits at y `1080`
and the page has a 60 px margin all round. Name each layer as you go, as in
the screenshots: later steps refer to them by name.

> **Tip:** Shortcuts are written for a Mac. On Windows or Linux use [[Ctrl]] wherever it says [[Cmd]].

> **Tip:** When a text layer is selected, changing the Text tool's font, size, colour or alignment restyles that layer. Before you set up the next piece of type, click a picture layer or a group, as the steps below say.

> **Tip:** For an exact rectangle, click with the Rectangular Marquee instead of dragging (with nothing selected). A dialog opens where you can type the From and To corners.

## Paint the dusk sky

![A tall document filled with a gradient from deep indigo at the top through purple and hot pink to peach](01-dusk-sky.webp)

1. Choose **File → New**, set **Width** `1275` and **Height** `1650`, and click **Create**.
2. Click **Background**, set the foreground colour to `#140832` and choose **Edit → Fill**. The sky will cover it, but a dark base means no gap ever shows white.
3. Click **Layer 1** and rename it `Sky` (double-click the name).
4. Pick the **Gradient** tool, leave **Type** on **Linear** and click **Advanced…**. Build five stops: `#140832` at the left, `#2B0F5C` at about 40 %, `#7A2A9C` at about 68 %, `#FF3D8B` at about 88 % and `#FFB38A` at the right. Click **Done**.
5. Hold [[Shift]] and drag from the top centre of the page straight down to the horizon at y `1080`. Everything below the horizon turns peach, which is fine: the floor will cover it.

## Cut the sun into slats

![A gold-to-pink circle on the horizon with six horizontal marquees of increasing height across its lower half](02-slat-marquees.webp)

1. Click in the top ruler at x `60`, `638` and `1215`, and in the left ruler at y `60`, `1080` and `1590`. That drops guides for the margins, the centre line and the horizon.
2. Add a layer called `Sun`. Pick the **Elliptical Marquee** and drag a 660 px circle centred on the centre guide, with its centre at y `870`, so the bottom fifth hangs below the horizon.
3. With the **Gradient** tool, make three stops: `#FFE66B`, `#FF9A3C` in the middle and `#FF3D8B`. Drag from the top of the circle down to the horizon. The gradient stays inside the marquee.
4. Press [[Cmd+D]] to deselect. With the **Rectangular Marquee**, drag a thin band across the sun's lower half, a little wider than the sun, about 7 px tall at y `860`.
5. Hold [[Shift]] and drag five more bands below it, each one thicker than the last and a little further apart: about 11, 15, 19, 24 and 30 px tall, the last one sitting on the horizon. Holding [[Shift]] adds each band to the selection.

## Make the sun glow

![The sun with six transparent slats cut through its lower half and a soft pink glow around it](03-sliced-sun.webp)

1. Press [[Delete]] to cut the slats out, then [[Cmd+D]].
2. Click the effects button on the `Sun` row to open the effects drawer. Tick **Outer Glow** and set **Size** `70`, **Opacity** `55` and the colour to `#FF3D8B`.
3. Close the drawer. Thin slats near the top and thick ones near the horizon make the sun look like it's sinking.

## Add neon mountains

![Two jagged purple mountain ranges on the horizon, left and right of the sun, outlined in glowing cyan](04-neon-mountains.webp)

1. Add a layer called `Mountains`. With the **Lasso**, drag a jagged ridge from the left edge of the page: up to a few peaks between y `870` and `950`, then down to the horizon about a third of the way across. Close the shape back at the left edge, below the horizon.
2. Hold [[Shift]] and lasso a second ridge on the right. Start on the horizon about two thirds of the way across, climb to peaks around y `880` to `1000`, run off the right edge and close below the horizon.
3. Pick the **Gradient** tool with two stops, `#7A2A9C` and `#12052B`, and drag from y `870` down to the horizon inside the selection. Press [[Cmd+D]].
4. In the effects drawer, tick **Stroke** with **Width** `3` in `#3DF5FF`, and **Outer Glow** with **Size** `18`, **Opacity** `60`, also in `#3DF5FF`. The sun shows through the gap between the ranges.

## Lay the floor

![A dark purple floor below the horizon, fading to near black at the bottom of the page](05a-floor.webp)

1. Add a layer called `Floor`. Drag a **Rectangular Marquee** from the horizon to the bottom of the page, the full width.
2. Fill it with a three-stop gradient, `#3A0F5E` → `#12052B` → `#05010F`, dragged from the horizon down to the bottom. Press [[Cmd+D]].

## Draw a flat grid

![A dark floor below the horizon covered with evenly spaced cyan vertical and horizontal lines](05-flat-grid.webp)

1. Add a layer called `Grid`. Pick the **Pencil**, set **Size** `3` and the colour to `#3DF5FF`. Click on the horizon at x `78`, then [[Shift]]-click straight below it at the bottom edge to draw one vertical line.
2. Now repeat it without drawing each line by hand. Click **Duplicate Layer** at the bottom of the Layers panel, switch to the **Move** tool, and press [[Shift+→]] eight times to nudge the copy 80 px right ([[Shift]] makes each arrow press 10 px). Press [[Cmd+E]] to merge it down. You now have two lines.
3. Do it again, moving the copy 160 px, then 320 px, then 640 px. For the long moves it's quicker to drag the copy sideways with the Move tool while you watch the Info panel, then finish with the arrow keys. Each round doubles the lines, so you end with fifteen lines across the page, 80 px apart (the sixteenth falls just off the right edge).
4. Add a layer called `Grid Rows`. With the Pencil, click at the left edge on the horizon and [[Shift]]-click at the right edge. Double it the same way, nudging down 80, 160 and 320 px, to get eight rows. Press [[Cmd+E]] once more to merge the rows into `Grid`.

## Put the grid into perspective

![A marquee around the floor with transform handles, its bottom corners dragged far outside the page so the grid lines fan out](06-perspective-drag.webp)

1. Drag a **Rectangular Marquee** around the whole floor, from the horizon to the bottom corners of the page.
2. Switch to the **Move** tool and click **Perspective** in the options bar.
3. Drag the bottom-left corner handle about 1100 px to the left, well off the page. The bottom-right corner mirrors it, so the bottom edge stretches while the top stays on the horizon.
4. The rows bunch up toward the horizon on their own. Perspective mode foreshortens the content instead of just stretching it. Press [[Enter]] to apply, click **Free** to leave Perspective mode, and press [[Cmd+D]].

## Make the grid glow

![The finished perspective grid, cyan lines with a soft glow converging on the horizon below the sun](07-perspective-grid.webp)

1. With `Grid` selected, open the effects drawer and tick **Outer Glow**. Set **Size** `14`, **Opacity** `70` and the colour to `#3DF5FF`.
2. Close the drawer. That's the whole backdrop: sky, sun, mountains and floor.

## Drop in the airship photo

![The black and white airship photo dropped onto the page, fitted to its width, covering the middle of the cover](08-photo-dropped.webp)

1. Click `Grid` so the photo lands above it.
2. Drag the airship photo from your desktop onto the canvas. Lopsy shrinks it to fit the page width and selects it.
3. Rename the new layer `Airship` and press [[Cmd+D]].

## Trace the airship with the Lasso

![A lasso selection with marching ants running around the airship's hull, top fin, lower fin and side fin, leaving out the mast and hangar](09-lasso-trace.webp)

1. Zoom in so the airship fills the window. Pick the **Lasso** and hold the mouse button down as you trace round the airship. Start at the tip of the top fin and go clockwise: along the top of the hull, round the nose, along the belly, down and around the lower fin, out along the side fin and back up the tail cone.
2. Leave out the struts, cables and the mooring mast under the nose. They would read as debris once the sky is gone. Take your time on the curves. Short, smooth strokes give a cleaner edge than long straight jumps.
3. Choose **Select → Feather…** and set `1.5` px so the edge isn't razor sharp.

## Knock out the sky

![The airship cut out cleanly, floating over the sun and grid with no sky or ground left around it](10-sky-knocked-out.webp)

1. Choose **Select → Inverse** ([[Cmd+Shift+I]]) so everything except the airship is selected.
2. Press [[Delete]], then [[Cmd+D]]. The sky, the ground and the hangar are gone.

## Scale and tilt the airship

![The cut-out airship inside a rotated transform box, tilted so its nose rises slightly](11-airship-rotated.webp)

1. Switch to the **Move** tool, then [[Cmd]]-click the `Airship` thumbnail in the Layers panel to select its pixels. Transform handles appear around it.
2. Hold [[Cmd]] and drag the bottom-right corner handle out a little, to about 106 % of the size. [[Cmd]] keeps the proportions.
3. Drag the round rotate handle outside the top-right corner counter-clockwise by about 9°. The nose comes up a little, so the ship looks like it's levelling off.
4. Press [[Cmd+D]] to apply, then drag the airship so its middle sits just left of the centre guide, around y `590`. Its top fin should cross the area where the masthead will go.

## Duotone it with a Gradient Map

![The Airship Duotone group's drawer open with a Gradient Map adjustment, and the airship now in pinks and indigo](12-gradient-map.webp)

1. With `Airship` selected, press [[Cmd+G]] to put it in a group. Rename the group `Airship Duotone`.
2. Click the group's effects button. For a group the drawer shows adjustments instead of effects. Click **Add Adjustment → Gradient Map**.
3. Click the left stop and type `2A1060` in its hex field. Click the right stop and type `F7A6DA`. Click the bar at about 40 % to add a stop and make it `7E1E8C`, then add one at about 72 % in `FF4F9E`.
4. The adjustment recolours only what's inside the group, so the sky and the grid keep their colours. Shadows map to indigo and highlights to soft pink. Close the drawer.
5. Click the `Airship` layer inside the group and choose **Filter → Brightness/Contrast…**. Set **Brightness** `8` and **Contrast** `34`. The extra contrast spreads the photo's greys across more of the gradient, so you see indigo, magenta and pink rather than one flat mauve.

## Slice in some glitches

![A thin full-width marquee across the middle of the airship with transform handles, ready to be dragged sideways](13-glitch-band.webp)

1. Keep the `Airship` layer selected. With the **Rectangular Marquee**, drag a band about 14 px tall right across the page through the middle of the hull.
2. Switch to the **Move** tool and drag inside the marquee about 25 px to the left. Only the band of pixels moves, so the hull looks torn like a bad VHS tape.
3. Press [[Cmd+D]] before each new band: a drag that starts inside the old marquee would move the outline instead of drawing a new one. Repeat with three more thin bands at different heights: one 10 px tall near the top of the hull pushed right about 20 px, one 6 px tall pushed 16 px right, and one 12 px tall lower down pushed 28 px right. Keep them thin and few. Too many and it looks like a broken mask rather than a glitch.

## Check the glitched airship

![The airship with four thin horizontal slices shifted left and right against the sun](14-glitched-airship.webp)

Press [[Cmd+D]] and zoom out to look at the whole page. The slices should catch the eye without breaking the airship's silhouette. If one juts too far, press [[Cmd+Z]] and drag it again with a smaller offset.

## Set the masthead behind the fin

![A pink neon ZEPHYR masthead across the top of the page, with the airship's top fin crossing in front of it](15-masthead.webp)

1. Click the `Grid` layer. The masthead will be created just above it, so it sits under the airship group.
2. Pick the **Text** tool. Choose the **Monoton** font, set **Size** `237`, **Align** **Center** and the colour to `#FF71CE`. Click on the centre guide near the top and type `ZEPHYR`. Press [[Tab]] to commit.
3. Rename the layer `Masthead`. With the **Move** tool, use the arrow keys to centre it on the page with the tops of the letters at about y `118`. It should run from the left margin to the right margin.
4. Add an **Outer Glow** with **Size** `26`, **Opacity** `80` in `#FF2E97`. The fin now cuts across the E and P, the classic magazine trick of letting the cover star stand in front of the title.

## Add the kicker line

![Small mint VT323 text along the top margin, the magazine's strapline on the left and issue details on the right](16-kicker.webp)

1. Click the `Grid` layer first (see the tip at the top), then pick the **Text** tool. Choose **VT323**, **Size** `30`, colour `#B9FFF4`, **Align** **Left**, and set **Letter spacing** to `3` in the **Text** panel.
2. Click at the left margin just above the masthead, at y `52`, and type `THE QUARTERLY OF SLOW AIR TRAVEL`. Press [[Tab]] and rename the layer `Kicker Left`.
3. Click `Grid` again so the new settings don't restyle the kicker. Set **Align** to **Right**, click at the right margin at the same height, and type `VOL.07  SUMMER 1995  ¥980`. Rename it `Kicker Right`.

## Write the script title

![The words Royal Zeppelin in a white brush script with a pink outline, indigo drop shadow and pink glow across the grid](17-script-effects.webp)

1. Click the collapse arrow on the `Airship Duotone` group and keep the group selected. With a collapsed group selected, new layers go above it instead of inside it, so the duotone won't recolour the title.
2. Pick the **Text** tool. Choose **Mr Dafoe**, **Size** `190`, **Align** **Center**, colour `#FFF4FB` and **Letter spacing** `0`. Script fonts need their letters touching.
3. Click on the centre guide at about y `1104` and type `Royal  Zeppelin` with two spaces between the words. With one space the l and the Z run together. Press [[Tab]] and rename the layer `Title Script`.
4. In the effects drawer, tick **Stroke** with **Width** `5` in `#FF3D8B`. Tick **Drop Shadow** with **Offset X** `10`, **Offset Y** `12`, **Blur** `0`, **Opacity** `100` in `#2B0F5C`. Tick **Outer Glow** with **Size** `30`, **Opacity** `55` in `#FF3D8B`. A hard shadow with no blur gives the 80s chrome-sign look.

## Tilt the title

![The title text inside its own transform box, being rotated by its top-right handle](18-script-rotating.webp)

1. Switch to the **Move** tool. Live text gets its own transform box, so you don't need a selection.
2. Drag the round rotate handle outside the top-right corner up and to the left, about 7° counter-clockwise, so the words climb toward the right.
3. The text stays editable, so you can still fix a typo with the Text tool.

## Seat the deck line on a dark band

![A mint FIRST CLASS ABOVE THE CLOUDS line in wide capitals on a translucent dark band under the title](19-deck-band.webp)

A thin line of capitals placed straight on the grid would be struck through by the grid lines. A dark band underneath fixes that.

1. Click the `Airship Duotone` group again so the next layers land above it, not on the title. Add a layer called `Deck Band`.
2. Drag a **Rectangular Marquee** from the left margin to the right margin, 44 px tall, starting at y `1418`. Fill it with `#120A2E`, deselect, and set the layer's opacity to `82 %` (click the **100%** readout on the row to open its slider).
3. Pick the **Text** tool: **Syncopate**, **Bold**, **Size** `28`, colour `#B9FFF4`, **Align** **Center**, **Letter spacing** `6`. Click on the centre guide inside the band and type `FIRST CLASS ABOVE THE CLOUDS`. Rename it `Title Deck`.
4. Add a **Stroke** with **Width** `2` in `#0D0628`, then nudge the line with the arrow keys until it sits in the middle of the band.

## Group the cover line and snap it into place

![The Show Grid overlay on, with the Cover Line group's transform box around the title, deck and band after being moved up](20-group-moved.webp)

1. Click `Title Script` in the Layers panel and [[Shift]]-click `Deck Band` to select all three layers. Press [[Cmd+G]] and name the group `Cover Line`.
2. Press [[Cmd+']] to show the grid. Snap to Grid turns on with it.
3. With the **Move** tool, drag the title up about 35 px. The whole group moves as one and snaps to the grid. That leaves room for the footer.
4. Press [[Cmd+']] again to hide the grid.

## Run katakana down the right margin

![The katakana ロイヤル・ツェッペリン号 set as a single vertical column in cyan down the right margin](21-vertical-katakana.webp)

1. Collapse the `Cover Line` group and keep it selected. Pick the **Text** tool and click the **Vertical text** toggle (the stacked A over B) in the options bar.
2. Choose **Dela Gothic One**, **Size** `30`, colour `#3DF5FF`, **Letter spacing** `2`. Click near the right margin at y `340` and type `ロイヤル・ツェッペリン号` ("Royal Zeppelin" plus the character for a named ship). Press [[Tab]] and rename it `Katakana`.
3. With the **Move** tool, nudge it so its right edge sits on the right margin. It should finish just above the airship's nose. If it touches, lower the size.
4. Add an **Outer Glow** with **Size** `8`, **Opacity** `75` in `#3DF5FF`.

## Scatter a few sparkles

![Three white four-point sparkles with a pink glow in the sky, two on the left and one top right](22-sparkles.webp)

1. Click `Cover Line` and add a layer called `Sparkles`. With this picture layer selected, pick the **Text** tool and click **Vertical text** again to turn it off for the type still to come.
2. Set the foreground to white and zoom in to about 400 % over the upper-left sky. With the **Lasso**, draw a four-point star about 50 px wide and 70 px tall: four long, sharp points, with each side between two points curving inward toward the middle. Choose **Edit → Fill** and deselect.
3. Make two more the same way: a small one, about 25 px wide, below and to the right of the first, and a medium one, about 35 px wide, in the upper right next to the masthead.
4. Add an **Outer Glow** with **Size** `22`, **Opacity** `85` in `#FF9AD5`. Three is enough. More would scatter the eye.

## Build a Windows 95 dialog

![A flat grey box at the bottom left with a light top-left bevel, a dark bottom-right bevel and a hard black drop shadow](23-window-body.webp)

1. Click `Sparkles` and add a layer called `Window`. Drag a **Rectangular Marquee** from the left margin at y `1466` to x `580` on the bottom margin, fill it with `#C3C3C3` and deselect.
2. Pick the **Pencil** with **Size** `2`. In white, click the bottom-left corner of the box, [[Shift]]-click the top-left corner, then [[Shift]]-click the top-right corner. Switch to `#404040` and do the same along the bottom and right edges. That's the raised Windows 95 bevel.
3. Add a **Drop Shadow** with **Offset X** `9`, **Offset Y** `9`, **Blur** `0`, **Opacity** `100` in `#05010F`.

## Add the title bar and close button

![The grey box with a navy-to-blue gradient title bar across its top and a small grey close button with a black X](24-title-bar.webp)

1. Add a layer called `Title Bar`. Drag a marquee 4 px inside the top of the box, 26 px tall. Use the **Gradient** tool with `#0A1E7A` → `#1084D0` and drag from the left end to the right end.
2. Draw a small square marquee, about 19 px, at the right end of the title bar and fill it with `#C3C3C3`. Deselect.
3. With the **Pencil** in black, click one corner of the button and [[Shift]]-click the opposite corner, then do the other diagonal. That's the close X.

## Type the cover stories

![The dialog finished: COVER_STORIES.TXT in white in the title bar and three cover lines in black VT323 inside](25-window-text.webp)

1. Pick the **Text** tool: **VT323**, **Size** `24`, white, **Align** **Left**, **Letter spacing** `1`. Click just inside the left end of the title bar and type `COVER_STORIES.TXT`. Rename it `Window Title`.
2. Click `Title Bar`, set the colour to `#141414` and **Line height** to `1.1` in the Text panel. Click below the title bar and type three lines, pressing [[Enter]] between them: `> 47 HOURS TO RIO, BY AIR`, `> SLEEPING BERTHS AT 2,000 FT` and `> THE LAST MOORING MAST`. Rename it `Window Text`.
3. Nudge the text up or down so the space under the title bar matches the space above the bottom bevel. Check that the comma and the descenders sit fully inside the box.
4. Click `Window`, [[Shift]]-click `Window Title`, press [[Cmd+G]] and name the group `Win95 Window`. Collapse it.

## Add a barcode

![A pale lavender barcode box at the bottom right, aligned with the dialog, with black bars and digits](26-barcode.webp)

1. Add a layer called `Barcode`. Drag a marquee from x `1045` to the right margin, with the same top and bottom as the dialog, and fill it with `#F2ECFF`. Pure white would be the brightest thing on the page and pull the eye.
2. With the **Pencil** in black, draw about twenty vertical bars across the box, from near its top to about 34 px above its bottom. Change the **Size** between `2` and `5` as you go so the bars vary in width.
3. Pick the **Text** tool: **VT323**, **Size** `22`, black, **Align** **Center**. Click in the middle of the strip under the bars and type `4 910197 0795 07`. Rename the layer `Barcode Digits`. If the digits touch the sides of the box, make them a size smaller.

## Lay scanlines over everything

![The whole cover with fine horizontal dark lines every 4 pixels, like an old CRT screen](27-scanlines.webp)

1. Click the top layer in the panel (`Katakana`) and add a layer called `Scanlines`.
2. Pick the **Pencil** with **Size** `1` in black. Click just off the left edge at y `1` and [[Shift]]-click just off the right edge.
3. Double the line with duplicate, move and merge, as you did for the grid: move each copy down 4, 8, 16, 32, 64, 128, 256, 512 and 1024 px, merging each time. Use the arrow keys for the short moves and drag for the long ones. You end with a line every 4 px down the whole page.
4. Set the layer's opacity to `14 %`. The lines should be felt more than seen.

## Finish with grain

![The finished cover in the editor with a fine grain over everything, under the scanlines](28-grain.webp)

1. Add a layer called `Grain`, set the foreground to `#808080` and choose **Edit → Fill**.
2. Run **Filter → Add Noise…** with **Amount** `21`, **Mono** and **Gaussian**, and click **Apply**.
3. Set its blend mode to **Overlay** and its opacity to `40 %`. Mid grey disappears in Overlay, so only the grain is left.
4. Choose **File → Save Project** to keep the layers, and **File → Quick Export PNG** for the finished cover.
