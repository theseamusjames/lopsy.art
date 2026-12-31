---
title: Make an Anti-Design Album Cover from a Train Board Photo
description: Make a rule-breaking anti-design album cover in Lopsy from a sliced departure-board photo, skewed type, frozen error dialogs, red pen and photocopy grain.
published: 2026-12-30 18:00
updated: 2026-12-30
level: Advanced
duration: 120
tags: album cover, anti-design, photomontage, collage, glitch, pixel stretch, halftone, layer masks, skew transform, magic wand, groups, transforms, typography, grid, texture
related: anti-design-magazine-cover, anti-design-misprint-book-cover, 8-bit-zx-spectrum-loading-screen-album-cover
cover: cover.jpg
coverAlt: Lopsy with the finished Late Arrivals album cover open at fit-to-screen zoom. Huge black LATE and pink italic arrivals frame a torn, glitched yellow departure board on a cobalt field, with a stack of frozen error dialogs, red-pen marks and a paper-tape band name, and the Layers panel open on the right
finished: finished-late-arrivals.webp
finishedAlt: The finished Late Arrivals album cover. On a grainy cobalt field ruled with a faint, uneven timetable grid, a huge black LATE in heavy grotesque capitals leans forward across the top and runs off the left edge. A halftone pink sun peeks out behind the T and E. A strip of cream paper tape reading POINTS FAILURE is stuck crooked across the top-right corner. A yellow split-flap departure board, torn along its top and left edges, crosses the middle at a slant. It has two rows shoved sideways out of register, red and green fringes, and a glitched vertical strip. On it, red pen strikes through 12:53, circles 12:57 and points to it from a scrawled +45 MIN. A cascade of three grey Departures.exe error dialogs reads Train 12:55 to Waldwick is not responding, with Wait and Wait longer buttons. A pink italic serif arrivals with a hard black shadow tilts across the bottom. A worn, torn barcode sits on the left edge, a small catalogue line runs along the top, and a black and white SCHEDULE ADVISORY / EXPLICIT DELAYS sticker sits in the bottom-right corner
project: tutorials/anti-design-late-arrivals-album-cover/bb00fb9f2c35/anti-design-late-arrivals-album-cover.lopsy
---

*Anti-design* breaks the rules on purpose. It uses clashing type, crooked
grids, default system fonts, things stuck on top of other things, and work
that looks half finished. David Carson's *Ray Gun* pages and a lot of 2010s
web brutalism live here. The trick is that it still has to be *designed*. The
mess is arranged, and the cover still has to read at thumbnail size.

In this tutorial you'll make the cover for **Late Arrivals**, a 2000 × 2000 px
album by **Points Failure**, a made-up band. The whole cover is about a
delayed train. A real split-flap departure board is sliced, glitched and torn.
Then type, frozen error dialogs and red-pen corrections pile up on top of it,
the way a commuter's patience piles up on a bad morning.

You'll need one photo. It's
[NJT Main Line Solari board at Secaucus Junction detail June 2026](https://commons.wikimedia.org/wiki/File:NJT_Main_Line_Solari_board_at_Secaucus_Junction_detail_June_2026.jpg)
by 4300streetcar, on Wikimedia Commons under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Download the
1920 px wide version before you start. Any close-up of a yellow or white
departure board will work the same way. Credit the photographer wherever you
share the result.

Along the way you'll learn how to:

- drop in a photo, rotate it, and shove marquee slices of it out of register with the **Move** tool
- glitch part of it with **Pixel Stretch**, and tear its edges with a **Lasso** selection turned into a **layer mask**
- make a real halftone from a grey gradient, then tint the dots with **Color Overlay**
- lean live type with the **Skew** transform mode, and tilt it with the rotation handle
- build a fake system dialog from marquees, a gradient title bar and a **Magic Wand** selection shrunk into a panel
- duplicate a group into a "freeze trail" and rotate three groups at once
- mark up the cover with the **Brush**, a **Permanent Marker** scrawl, a skewed strip of paper tape and a grid-snapped barcode
- finish with **Chromatic Aberration**, **Texture** grain and toner specks made with **Add Noise** and **Threshold**

The palette:

- Cobalt `#1C2BFF`, ink `#0D0D0D`
- Solari yellow `#F2E600` (the warning icon; the board brings its own)
- Signal red `#FF2E1F` (red pen)
- Hot pink `#FF4FA3`, sun pink `#FF9ED2`
- Paper `#F4F1E8`, window grey `#C3C3C3`
- Title bar `#0A1470` → `#1C2BFF`
- Grain grey `#808080` (Overlay only)

> **Tip:** Shortcuts are written for a Mac. On Windows or Linux use [[Ctrl]] wherever it says [[Cmd]]. Positions are given as `x, y` in document pixels. Keep the **Info** panel open to read the pointer's position. Name each layer as you make it (double-click its name), because later steps refer to layers by name.

> **Tip:** When a text layer is selected, changing the Text tool's font, size or colour restyles that layer. Before you set up new type, click a picture layer. A click inside an existing text box edits that text, so start new type somewhere empty, even off the page to the left, and then drag it into place with the **Move** tool.

> **Tip:** Layer effects (Drop Shadow, Stroke, Color Overlay) live in the effects drawer. Open it with the sparkles button (**Layer effects**) on the layer's row in the Layers panel, tick the effect, and set its values. Text layers and groups get Move-tool handles as soon as they're selected. A plain picture layer only gets handles around a selection, so before you rotate or skew one, [[Cmd]]-click its thumbnail to select its pixels. Press [[Return]] to commit a transform and [[Cmd+D]] to drop the selection afterwards.

## Set up the cobalt page

![A square cobalt-blue document with blue guides near all four edges and one extra guide about two thirds of the way across](01-cobalt-guides.webp)

1. Choose **File → New**, set **Width** and **Height** to `2000`, and click **Create**.
2. Click **Background**, set the foreground colour to `#1C2BFF` and choose **Edit → Fill**.
3. Click the top ruler at x `100` and `1900`, and the left ruler at y `100` and `1900`, to drop guides for a 100 px margin. Then click the top ruler at x `1290` for one deliberately "wrong" column. Anti-design still needs a grid. You just don't obey all of it.

## Rule a broken timetable grid

![Thin dark lines rule the cobalt page into even rows and unevenly spaced columns, faded back to a faint grid](02-timetable-grid.webp)

1. Rename `Layer 1` to `Timetable`. Pick the **Pencil** (**N**), set **Size** to `3` and the colour to `#0D0D0D`.
2. To draw a straight line, click just off one edge of the page and [[Shift]]-click just off the opposite edge.
3. Draw thirteen evenly spaced rows, about 125 px apart, from near the top of the page to near the bottom. Then draw six columns, spaced unevenly on purpose: two near the left edge that almost touch (about 40 px apart), one in the middle, one on the odd guide at `1290`, and one more to its right. Rough spacing is fine. The near-duplicate pair looks like a mistake, and that's the point.
4. Set the layer's opacity to `45 %` so the grid sits back.

## Drop in the departure board

![The departure board photo sits in the top-left corner of the page with transform handles around it](03-photo-dropped.webp)

1. Add an empty layer called `Sun` first. You'll paint on it later, and making it now keeps it under the photo.
2. Drag the downloaded photo from your file manager onto the canvas. It arrives as a new layer in the top-left corner, already selected, with transform handles around it.
3. Rename the new layer `Board`.

## Rotate and place the photo

![The photo is being turned clockwise with its corner rotation handle, so the slanted rows of the board sit closer to level](04-photo-rotating.webp)

1. With the photo still selected, hover just outside its top-right corner until the pointer becomes the rotate cursor. Drag clockwise about 12°. The board was photographed at a steep slant, and this brings its rows closer to level while the photo itself tilts.
2. Press [[Return]] to commit, then [[Cmd+D]] to drop the selection the drop left behind.
3. With the **Move** tool (**V**), drag the photo about 420 px down and 140 px right, so it crosses the middle of the page and runs off the right edge.

## Shove two slices out of register

![A full-width marquee band across the Waldwick row has been dragged right, so that strip of the photo no longer lines up with the rest](05-slice-shoved.webp)

Misregistration, where one colour or one strip lands in the wrong place, is a staple of anti-design. Here you'll fake it by cutting the photo into strips.

1. With the **Rectangular Marquee** (**M**), drag a band from just off the left edge to just off the right edge, from y `1020` to `1140`. It runs across the second row of the board.
2. Switch to **Move** and drag inside the band about 90 px to the right. Press [[Return]].
3. Do it again with a thinner band from y `1430` to `1500`, and drag it about 50 px right. Press [[Return]], then [[Cmd+D]].

> **Tip:** Press [[Cmd+Z]] twice to watch both slices snap back into place, then [[Cmd+Shift+Z]] twice to shove them out again. It's an easy way to compare the glitched photo with the clean one.

## Glitch a strip with Pixel Stretch

![A tall strip on the right of the board is smeared into horizontal bands with red and green fringes](06-pixel-stretch.webp)

1. Draw a tall, narrow marquee on the right of the board, about 240 px wide, from x `1480` to `1720` and from y `560` to `1740`.
2. Choose **Filter → Pixel Stretch…** and set **Amount** `160`, **Bands** `9`, **Seed** `42` and **RGB Split** `0.8`. Click **Apply**. Filters stay inside the selection, so only that strip smears, like a screen that has started to fail.
3. Press [[Cmd+D]].

## Tear the edges with a lasso mask

![A jagged lasso selection runs just under the transit logo, down the left side inside the board's dark frame, and along the bottom under the last row of flaps](07-torn-lasso.webp)

1. Pick the **Lasso** (**L**). Drag a jagged outline around the part of the board you want to keep. Start on the left, just below the transit logo, and run a ragged line up to the right edge, roughly parallel to the board's rows. Go down past the right edge, then come back along the bottom just under the last row of flaps, so the dark housing below it is left out. Finally, come up the left side just inside the board's dark frame. Small zigzags read as torn paper.
2. In the Layers panel, click **Add Mask**. With a selection active, the mask reveals only the selection, so everything outside it is hidden. It isn't deleted.

## Leave mask edit mode

![The torn board on cobalt, with the logo, the grey frame and the dark housing hidden by the mask](08-torn-mask.webp)

1. Adding a mask puts the layer into mask edit mode, which tints the hidden areas. Press [[Cmd+D]], then click the `Board` thumbnail (not the mask) to go back to editing the picture.
2. The board now has torn top, left and bottom edges. If any of the dark frame still shows along the left, click the mask thumbnail, paint black on it with the **Brush**, then click the `Board` thumbnail again.

## Paint the tones for a halftone sun

![A circle behind the board is filled with a radial gradient, black near the lower left of centre and fading to near white at the upper right rim](09-sun-gradient.webp)

1. Click the `Sun` layer you made earlier. It sits under `Board`.
2. With the **Elliptical Marquee**, drag from `1340, 50` to `2020, 730`. That's a circle 680 px across in the top-right corner, running just off the right edge.
3. Pick the **Gradient** tool, set **Type** to **Radial**, open **Advanced…** and make two stops: `#0D0D0D` on the left and `#F2F2F2` on the right.
4. Drag from a little below and left of the circle's centre out to its upper-right rim. Halftone makes dark tones into big dots and near-white into tiny ones, so this grey ramp decides how the dots shrink.

## Turn it into pink halftone dots

![The circle is now a field of pink dots that are large in the lower left and shrink toward the upper right, mostly hidden behind the board](10-halftone-sun.webp)

1. Keep the selection and run **Filter → Halftone…** with **Dot Size** `32`, **Angle** `30` and **Softness** `0.5`.
2. Press [[Cmd+D]].
3. Open the effects drawer (the sparkles button on the `Sun` row) and turn on **Color Overlay** in `#FF9ED2`. The dots keep their sizes but turn pink.

## Set LATE across the top

![Huge black LATE in heavy capitals fills the top of the page, its L running off the left edge and its T and E overlapping the sun and the top of the board](11-late-placed.webp)

1. Click `Board`, then pick the **Text** tool (**T**). Choose **Archivo Black**, size `700`, colour `#0D0D0D`. In the **Text** panel set **Line height** `0.9` and **Letter spacing** `-6`. The tight spacing makes the letters nearly touch.
2. Click off the page to the left and type `LATE`. Press [[Tab]] to finish, and name the layer `LATE`.
3. With **Move**, drag it so the tops of the letters sit about 110 px from the top edge, and the L runs about 30 px off the left edge.

## Lean LATE forward with Skew

![LATE is framed by a slanted parallelogram of skew handles, its letters leaning to the right](12-late-skewing.webp)

1. With `LATE` selected and the **Move** tool active, click **Skew** in the options bar.
2. Drag the middle handle on the top edge of the frame about 90 px to the right. The letters lean forward like someone running for a train. They're still live text, so you could fix a typo later.
3. Click **Free** to go back to the normal handles.

## Type arrivals in a clashing serif

![A huge pink italic serif arrivals sits across the bottom of the page, flat and not yet tilted](13-arrivals-placed.webp)

1. Click `Board` again. Set the Text tool to **Instrument Serif**, style **Italic**, size `570`, colour `#FF4FA3`, **Line height** `0.9`, **Letter spacing** `-2`.
2. Click off the page to the left, type `arrivals` and press [[Tab]]. Name it `arrivals`.
3. Drag it onto the bottom-left of the page. A delicate italic serif next to a black grotesque is the clash this style lives on.

## Tilt arrivals and give it a misprint shadow

![The pink arrivals now tilts upward to the right with a hard black shadow offset down and to the right, sitting mostly on blue below the board](14-arrivals-shadow.webp)

1. With the **Move** tool, hover just outside the top-right corner of the text's frame until you see the rotate cursor. Drag about 11° counterclockwise, so the word climbs to the right.
2. Use the arrow keys ([[Shift]] moves 10 px) to tuck it into the bottom-left corner, about 80 px from the left edge and 100 px from the bottom.
3. Add a **Drop Shadow** with **Offset X** and **Offset Y** `12`, **Blur** `0`, **Opacity** `100` and colour `#0D0D0D`. A hard shadow with no blur looks like a second ink printed off target. It also keeps the pink readable where it crosses the yellow board.

## Build the dialog window

![A grey window with a navy-to-blue gradient title bar, and a Magic Wand selection of its body shrunk into a smaller panel](15-wand-panel.webp)

1. Click `Board` and add a layer called `Window`. Draw a `720` × `300` marquee with its top-left corner at `1040, 630`. Fill it with `#C3C3C3`.
2. Draw a thin marquee 6 px inside the top of the window, `708` × `46`, for the title bar. With the **Gradient** tool on **Linear**, make the stops `#0A1470` and `#1C2BFF`, and drag from the left end of the bar to the right end. Press [[Cmd+D]].
3. Pick the **Magic Wand** (**W**) and click the grey body. With **Contiguous** on, it selects just the grey and stops at the title bar.
4. Choose **Select → Shrink…**, enter `14` and click **Apply**. Fill the smaller selection with `#F4F1E8`, then press [[Cmd+D]]. You now have a grey frame around a light panel.
5. Give the layer a **Stroke** of **Width** `4` in `#0D0D0D`, and a **Drop Shadow** with **Offset X** and **Offset Y** `16`, **Blur** `0` and **Opacity** `100`.

## Add the buttons

![Two button-shaped marquees side by side in the lower right of the dialog panel](16-buttons-marquee.webp)

1. Add a layer called `Buttons`. Draw a `160` × `50` marquee from `1370, 848`, near the bottom right of the panel.
2. Hold [[Shift]] and draw a second one of the same size from `1555, 848`. [[Shift]] adds to the selection.
3. Fill both with `#C3C3C3`, press [[Cmd+D]], and give the layer a `3` px `#0D0D0D` **Stroke**.

## Add the icon and the dialog text

![The finished dialog: a yellow warning triangle, a navy title bar reading Departures.exe, the message Train 12:55 to Waldwick is not responding., and Wait and Wait longer buttons](17-dialog-type.webp)

1. Add a layer called `Warning Icon`. Pick the **Shape** tool, set **Shape** to **Polygon** with **Sides** `3`, fill `#F2E600`, stroke `#0D0D0D` at **Width** `5`. Click once in the panel's left side, about 90 px in from the window's left edge, at `1132, 764`. A click opens the **Shape Size** dialog: enter `96` × `84` and click **Create**.
2. All the dialog type is **Arimo** with **Letter spacing** `0`. Arimo is metrically compatible with Arial, so it looks like a default system font. Type each piece off the page and drag it in:
   - `!` in **Bold** `54`, `#0D0D0D`, centred in the triangle. Name it `Bang`.
   - `Departures.exe` in **Bold** `26`, white, 22 px in from the left of the title bar. Name it `Title Text`.
   - `Train 12:55 to Waldwick` and `is not responding.` on two lines, **Regular** `34`, **Line height** `1.25`, to the right of the icon. Name it `Message`.
   - `Wait` and `Wait longer` in **Regular** `26`, one centred on each button. Name them `Wait 1` and `Wait 2`.

   Click `Warning Icon` before each one. New type lands just above the layer you clicked, so `Bang` ends up at the top of the dialog's layers.
3. Seat the two button labels by their capitals, not their overall height. Put the tops of the capitals 16 px below the top of each button. "Wait longer" has a descender, so centring the whole word would lift it above "Wait". Matching the cap line keeps both on the same baseline.
4. Click `Window`, [[Shift]]-click `Bang`, press [[Cmd+G]] and name the group `Dialog`.

## Duplicate it into a freeze trail

![Three copies of the dialog cascade down and to the right, each stepped 60 px from the last](18-freeze-trail.webp)

When an old computer froze, dragging a window left copies of itself behind it. Three copies of the dialog make that joke.

1. Collapse the `Dialog` group, select it, and choose **Layer → Duplicate Layer** twice.
2. Select the top copy and drag it 120 px right and 120 px down with **Move**. Select the middle copy and drag it 60 px right and down. Each window behind now shows a strip of its frame and title bar.

## Tilt the whole trail

![All three dialog groups are framed by one set of transform handles and are being rotated a few degrees clockwise](19-trail-rotating.webp)

1. Click the top dialog group and [[Shift]]-click the bottom one, so all three are selected. With **Move**, one frame goes around all of them.
2. Drag the frame's top-right rotation handle about 4° clockwise and press [[Return]]. The type inside stays live.

## Mark it up in red pen

![A red brush loop circles the 12:57 flap time, two red strokes cross out 12:53, and a hand-drawn arrow points down to the circle](20-red-marks.webp)

1. Click the top dialog group and add a layer called `Red Pen`. Pick the **Brush** (**B**), set **Size** `14`, **Hardness** `90` and colour `#FF2E1F`.
2. Draw a loose oval around the `12:57` flap time, going round a little more than once, like a quick pen loop.
3. Draw two quick strokes through `12:53`.
4. Draw a wobbly arrow down the left side of the board to the circle. For the arrowhead, click to one side of the tip, [[Shift]]-click the tip, then [[Shift]]-click the other side.

## Scrawl the new time

![+45 MIN in red marker lettering is being rotated a few degrees counterclockwise above the start of the arrow](21-scrawl-rotating.webp)

1. Click `Red Pen`. Type `+45 MIN` in **Permanent Marker**, size `112`, `#FF2E1F`, off the page, and name it `Scrawl`.
2. Drag it onto the blue gap under the L of LATE, at the top of the arrow.
3. Rotate it about 7° counterclockwise with the frame's corner handle. Handwriting is never level.

## Put the band name on paper tape

![A strip of cream paper tape across the top-right corner with POINTS FAILURE in black monospaced capitals](22-band-on-tape.webp)

1. Click `LATE` and add a layer called `Tape`. Draw an `860` × `100` marquee from x `1180`, starting 28 px below the top edge, so it runs off the right side of the page. Fill it with `#F4F1E8` and press [[Cmd+D]].
2. Type `POINTS FAILURE` in **Space Mono** **Bold** `56`, `#0D0D0D`, **Letter spacing** `3`. Drag it onto the tape, 50 px in from the tape's left end and centred top to bottom.
3. With the text layer selected, choose **Layer → Merge Down**. The type becomes part of the tape, so the next steps bend both together.

## Skew the tape

![The tape is framed by skew handles and slanted so its ends lean to the right, the type slanting with it](23-tape-skewed.webp)

1. [[Cmd]]-click the `Tape` thumbnail to select its pixels.
2. With **Move**, click **Skew** and drag the middle handle on the top edge about 70 px to the right. The ends of the tape slant like a piece torn off a roll.

## Stick the tape on crooked

![The skewed tape now tilts slightly counterclockwise across the corner with a soft shadow under it](24-tape-tilted.webp)

1. Click **Free**, then drag the top-right rotation handle about 5° counterclockwise. Press [[Return]] and [[Cmd+D]].
2. Add a **Drop Shadow**: **Offset X** `6`, **Offset Y** `8`, **Blur** `10`, **Opacity** `45`, black. The soft shadow lifts the tape off the page, unlike the hard print-style shadows elsewhere.

## Make a schedule advisory sticker

![A black sticker with a white outline reads SCHEDULE, ADVISORY and EXPLICIT DELAYS, being rotated a few degrees in the bottom-right corner](25-advisory-rotating.webp)

1. Click `Tape` and add a layer called `Advisory Box`. Draw a `330` × `200` marquee in the bottom-right corner, about 80 px from the right edge and 90 px from the bottom, and fill it with `#0D0D0D`.
2. Draw a band across the middle, 10 px in from each side and 80 px tall, from about y `1774` (62 px below the sticker's top). Fill it with `#F4F1E8`. Press [[Cmd+D]] and add a `6` px **Stroke** in `#F4F1E8`.
3. Set three lines of **Arimo** **Bold**, each centred on the sticker:
   - `SCHEDULE` at `34`, `#F4F1E8`, **Letter spacing** `2`, in the top black band. Name it `Adv Top`.
   - `ADVISORY` at `54`, `#0D0D0D`, **Letter spacing** `-1`, in the light band. Name it `Adv Mid`.
   - `EXPLICIT DELAYS` at `26`, `#F4F1E8`, **Letter spacing** `2`, in the bottom black band. Name it `Adv Bottom`.

   Centre each one by its capitals so the gaps above and below are even.
4. Click `Advisory Box`, [[Shift]]-click whichever of the three text layers is highest in the panel, press [[Cmd+G]] and name the group `Advisory`. Rotate it about 4° counterclockwise.

## Add the catalogue line and a barcode label

![The 16 px grid is showing and a tall, thin marquee on the left edge has snapped to it, while a small catalogue line runs along the top of the page](26-barcode-grid.webp)

1. Click the `Advisory` group (a group isn't text, so it's safe to click before new type) and type `PF-012  /  LP  /  33 1/3 RPM  /  SIDE A` in **Space Mono** `24`, `#F4F1E8`, **Letter spacing** `1`. Drag it to the top-left margin, above LATE. Name it `Catalogue`.
2. Add a layer called `Barcode`. Press [[Cmd+']] to show the grid. Showing it also turns on **Snap to Grid**.
3. Draw a tall, thin marquee on the blue strip left of the board, about 112 px wide and 400 px tall, from about y `824`. Its edges lock to the grid lines. Press [[Cmd+']] again to hide the grid, and fill the selection with `#F4F1E8`.

## Print and wear the barcode

![The barcode's horizontal black bars of three thicknesses, with a lasso selection around its bottom-right corner ready to be torn off](27-torn-corner.webp)

1. Press [[Cmd+D]]. With the **Pencil** and `#0D0D0D`, draw horizontal bars across the label, leaving about 14 px of paper at each side. Use **Size** `3`, `6` and `9` in an irregular mix, with 4 to 10 px gaps.
2. Pick the **Eraser** (**E**), set **Size** `70` and **Opacity** `35 %`, and drag a couple of light strokes across it, like a sticker that has been in a pocket. Set the opacity back to `100 %`.
3. With the **Lasso**, draw a ragged shape around the bottom-right corner and press [[Delete]] to tear it off. Press [[Cmd+D]].
4. [[Cmd]]-click the `Barcode` thumbnail and rotate it about 3° clockwise. Press [[Return]] and [[Cmd+D]].

## Punch up the board

![The board's yellow is brighter and every edge has red and green fringes, like a misprint](28-board-punched.webp)

1. Click `Board` and run **Filter → Hue/Saturation…** with **Saturation** `35` and **Lightness** `4`. The yellow goes acid against the cobalt.
2. Run **Filter → Chromatic Aberration…** with **Amount** `5` and **Direction** `20`. The channels split along the slant, like cheap printing. Keep the amount low so the flap times stay readable.

## Add photocopy grain

![A fine, rough grain over the whole cover](29-photocopy-grain.webp)

1. Click the top layer in the panel and add a layer called `Photocopy`. Choose **Select → All**, set the foreground to `#808080`, choose **Edit → Fill** and press [[Cmd+D]].
2. Run **Filter → Texture…** with **Type** **Rough**, **Amount** `70`, **Size** `2.5`, **Detail** `60` and **Contrast** `35`.
3. Set the blend mode to **Overlay** and the opacity to `55 %`. Mid grey disappears in Overlay, so only the grain is left.

## Scatter toner specks on the blue

![Marching ants run around the page edge and around the tilted rectangle of the board photo: its selection has been inverted](30-toner-inverse.webp)

1. Add a layer called `Toner`. Select all, fill it with white and press [[Cmd+D]].
2. Run **Filter → Add Noise…** with **Amount** `100` and **Mode** **Mono**. Then run **Filter → Threshold…** with **Level** `40`. Only the darkest specks survive as black.
3. Set the blend mode to **Multiply**, so the white vanishes and only the specks print.
4. [[Cmd]]-click the `Board` thumbnail. This loads the photo's own pixels, the whole tilted rectangle, and ignores the torn mask. That's close enough here. Press [[Cmd+Shift+I]] to invert the selection, so everything outside that rectangle is selected.
5. Click `Toner` and click **Add Mask**. The specks now stay off the photo. Press [[Cmd+D]] and click the `Toner` thumbnail to leave mask edit mode.

## Rough up the sticker and save

![The finished cover in the editor, with toner specks on the blue field and a rougher print on the advisory sticker](31-toner-sticker.webp)

1. Expand the `Advisory` group, click `Advisory Box` and run **Filter → Texture…** with **Type** **Rough**, **Amount** `45`, **Size** `2` and **Contrast** `50`. A crisp sticker looks out of place on a photocopied cover.
2. Choose **File → Save Project** to keep the layers, and **File → Quick Export PNG** for the finished cover.

> **Tip:** Before you call it done, zoom out until the cover is about the size of a phone thumbnail. LATE, the yellow board and the pink arrivals should still read. If they don't, the mess has won. Pull something back.
