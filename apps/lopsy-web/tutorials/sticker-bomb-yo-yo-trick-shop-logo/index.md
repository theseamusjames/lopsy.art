---
title: Design a Sticker-Bomb Yo-Yo Shop Logo
description: Build a sticker-bomb logo for a yo-yo trick shop in Lopsy: die-cut stickers with Stroke and Drop Shadow, a pattern-filled checker and a grown-selection lockup.
published: 2026-12-16 15:00
updated: 2026-12-16
level: Intermediate
duration: 120
tags: logo, sticker bomb, stickers, die-cut, layer effects, copy and paste effects, lasso, shape tool, define pattern, pattern fill, halftone, spray, magic wand, grow selection, groups, transforms, typography
related: sticker-bomb-magazine-cover, sticker-bomb-boombox-digital-painting, sticker-bomb-hanukkah-latke-holiday-card
cover: cover.jpg
coverAlt: Lopsy with the finished Hyper Yo-Yo logo open. A pink yo-yo with a lime rim and a cyan hub sits between the words HYPER and YO-YO on a cream die-cut backing, over a wall of stickers. The Layers panel lists Grain, the Logo group and its layers Banner Text, Banner, YO-YO, HYPER, Swooshes and Gloss.
finished: finished-hyper-yo-yo-logo.webp
finishedAlt: The finished Hyper Yo-Yo logo. In the middle, a hot pink yo-yo with a lime rim, a cyan hub and three motion swooshes sits behind the word HYPER in chunky yellow letters and YO-YO in cyan, both outlined in black with a hard offset shadow. Under them a black pill reads TRICK SHOP • EST. 2026, and the whole lockup sits on one cream die-cut sticker. Around it is a dense wall of white-bordered stickers on a dark indigo, spray-painted, halftoned wall. There's an orange lightning bolt, a violet AROUND THE WORLD pill, a lime RAD star, a pink heart, a magenta and black checkerboard, an orange 3A disc, a violet WALK THE DOG label, a lime smiley, plus small 1A, 2A and LOOP stickers, a bearing, a sparkle, a mini bolt, a mini star and confetti dots.
project: tutorials/sticker-bomb-yo-yo-trick-shop-logo/fef6139a8bbd/sticker-bomb-yo-yo-trick-shop-logo.lopsy
---

Sticker bombing means covering a surface edge to edge with stickers until they overlap into one loud collage. Skateboards, guitar cases, laptop lids and lamp posts all get it. The look depends on variety: a few big anchor stickers, lots of small fillers, and a thick white die-cut border on every one so they stay readable where they overlap.

This tutorial builds a logo for **Hyper Yo-Yo**, an invented yo-yo trick shop. The stickers carry yo-yo culture: trick names (*Walk the Dog*, *Around the World*, *Loop*) and play styles (*1A* is a single yo-yo on a string, *2A* is two looping yo-yos, *3A* is two yo-yos doing string tricks). The logo itself is one big die-cut sticker slapped over the top.

Along the way you'll use:

- the **Spray** tool for a graffiti haze, and the **Halftone** filter on a gradient
- the **Lasso** and the **Shape** tool's rectangles, pills and circles for sticker bodies
- a **Stroke** and **Drop Shadow** die-cut, shared between stickers with **Copy effects** and **Paste effects**
- **Merge Down** to bake each label into its sticker, and arrow-key nudges to centre it
- the rotation handle, a [[Cmd]]-corner scale, and **Copy** / **Paste** for small copies
- **Define Pattern** and **Edit → Fill with Pattern…** for a checkerboard
- the **Magic Wand** with Contiguous off, to recolour every square at once
- selections from layer transparency, added together with [[Cmd+Shift]]-click and expanded with **Select → Grow…**
- guides, the grid and **Snap to Grid**, groups, and a whole group turned in one drag

The palette:

- Wall `#2C2156` → `#1A1430` → `#0C0918`
- Spray magenta `#FF2E88`, cyan `#2EE6FF`, violet `#7B4DFF`
- Bolt `#FFB04A` → `#FF5A1F`, star `#E4FF7A` → `#7BD600`
- Hot pink `#FF2E88`, violet `#7B4DFF`, tangerine `#FF8A1F`, acid lime `#C6FF2E`
- Yo-yo `#FF8CC2` → `#FF2E88` → `#A3004F`, hub cyan `#2EE6FF`
- Wordmark yellow `#FFE14D`, wordmark cyan `#2EE6FF`
- Ink `#141018`, cream `#FFF8EC`

Wherever a step says *black*, use the ink colour `#141018`. The wordmark's yellow and cyan don't appear on any of the stickers. That keeps the logo the brightest thing on the wall even though everything around it is saturated.

> **Tip:** To *fill* a selection with a colour, set the foreground to that colour and choose **Edit → Fill**. The **Info** panel shows the pointer position while you work, so you can find the places these steps mention.

> **Tip:** The Elliptical Marquee draws from corner to corner. To select a circle of a given size around a centre point, start the drag half that size up and left of the centre and stop the same distance down and right. The Info panel shows the selection's size while you drag. The **Shape** tool is different: a shape grows out from where you press, so press on the centre and drag outwards.

> **Tip:** Text layers take their name from what you type. The steps ask you to rename a few of them, because later steps refer to them by name.

> **Tip:** Every sticker ends the same way: **Paste effects**, then a turn with the rotation handle. To turn a layer, [[Cmd]]-click its thumbnail in the Layers panel to select its pixels, pick the **Move** tool ([[V]]) and drag one of the round handles just outside the corners of the box. Press [[Enter]] to commit and [[Cmd+D]] to deselect.

## Create the canvas and the wall

![A 1500 by 1500 canvas filled with a dark indigo radial gradient, slightly lighter in the middle](01-radial-gradient-wall.webp)

Open [Lopsy](/). In the **New Document** dialog, set **Width** and **Height** to `1500` and click **Create**.

Select **Background** and pick the **Gradient** tool. Set **Type** to **Radial**, click **Advanced…** and give it three stops: `#2C2156` at the left, `#1A1430` a little past the middle and `#0C0918` at the right. Drag from just above the centre of the canvas out past the right edge. The wall glows faintly behind where the logo will go.

## Spray-paint a haze

![Big soft clouds of sprayed dots: magenta in the bottom left, cyan in the top right and violet down both sides](02-spray-paint-haze.webp)

Select **Layer 1** and rename it `Spray Haze` (double-click its name). Pick the **Spray** tool ([[J]]) and set **Size** to `420` and **Density** to `100`.

Scrub a loose zig-zag of `#FF2E88` across the bottom-left corner and one of `#2EE6FF` across the top-right corner. Then add two passes of `#7B4DFF`, one down the left edge and one down the right. Lower the layer's opacity to `55%` so the clouds sit back like old paint on a wall.

## Add a halftone screen

![The Halftone dialog previewing a grid of dots over the wall, larger and darker towards the edges](03-halftone-filter.webp)

Add a layer named `Halftone`. With the Gradient tool still set to **Radial**, open **Advanced…**, delete the middle stop (click it and press the delete button), and make the two remaining stops white on the left and black on the right. Drag from the centre of the canvas out about 950 px.

Choose **Filter → Halftone…**. Set **Dot Size** to `26` and leave **Angle** at `45`. Turn on **Preview**. White prints no dots, so the screen is empty in the middle and the dots grow towards the edges. Click **Apply**.

## Blend the dots into the wall

![The halftone dots now darken the spray haze, set to Overlay at 85%](04-halftone-overlay.webp)

Open the layer's effects drawer (the sparkle button on its row) and set the blend mode to **Overlay**. Close the drawer and set the opacity to `85%`. Now the dots darken the spray clouds like a printed screen and leave the middle clean.

## Lasso a lightning bolt

![A lightning-bolt-shaped lasso selection in the top-left corner of the canvas](05-bolt-lasso.webp)

The first sticker is a big anchor in the top-left corner. Add a layer named `Bolt`. Pick the **Lasso** ([[L]]) and drag out a zig-zag lightning bolt about 330 px wide and 500 px tall. Go from the top, down to the left, across, down to a point at the bottom, back up to the right, across and up again. Close it where you started.

## Light the bolt from the top

![The bolt filled with an orange gradient, lighter at the top](06-bolt-gradient.webp)

Fill the selection with `#FF8A1F` and deselect. Then [[Cmd]]-click the **Bolt** thumbnail to select its pixels again and draw a **Linear** gradient from `#FFB04A` at the top of the bolt to `#FF5A1F` at the bottom. Deselect.

Re-selecting from the thumbnail keeps the gradient inside the bolt. You'll use that trick a lot.

## Give it a die-cut and a turn

![The bolt with a thick white border, being rotated anticlockwise with the Move tool's rotation handle](07-bolt-die-cut-rotate.webp)

Open the effects drawer and add:

- **Stroke**: Width `16`, colour white. The default position, outside, is what you want: it's the die-cut border.
- **Drop Shadow**: Offset X `6`, Offset Y `10`, Blur `12`, Opacity `45`. A soft lift, so the sticker looks stuck on.

Every sticker shares these two effects. Click **Copy effects** at the top of the drawer now. You'll paste them onto everything else.

Then turn the bolt. [[Cmd]]-click the **Bolt** thumbnail, pick the **Move** tool and drag the round handle outside the top-right corner of the box about 14° anticlockwise. Press [[Enter]] and deselect.

## Make a RAD star

![A lime five-pointed star in the top-right corner with the word RAD centred on it, still selected after moving](08-star-label.webp)

Add a layer named `Star`. With the Lasso, select a five-pointed star about 500 px across in the top-right corner. It's fine if the top point hangs off the canvas. Draw a linear gradient from `#E4FF7A` at the top to `#7BD600` at the bottom, then deselect.

Pick the **Text** tool ([[T]]), choose the **Bangers** font, set the size to `100` and the colour to `#141018`, and type `RAD` on the star. Press [[Tab]] to commit. Pick the **Move** tool and nudge the word with the arrow keys ([[Shift]] moves 10 px at a time) until it sits in the middle of the star's body.

Choose **Layer → Merge Down** ([[Cmd+E]]). The label is now part of the star's pixels, so the die-cut will go round the whole sticker and it will turn as one piece.

## Paste the die-cut and turn the star

![The RAD star with a white die-cut border, being rotated clockwise](09-star-sticker.webp)

Open the drawer on **Star** and click **Paste effects**. It gets the same white border and shadow as the bolt. Turn it about 12° clockwise.

## A glossy heart

![A hot pink heart on the left edge with a white highlight curving over its upper-left lobe](10-heart-gloss.webp)

Add a layer named `Heart`. Lasso a heart about 350 px wide halfway down the left edge, and fill it with `#FF2E88`. Deselect.

For the gloss, [[Cmd]]-click the **Heart** thumbnail so you can't paint outside it. Pick the **Brush** ([[B]]) at **Size** `34`, **Hardness** `90`, in white, and paint one short curved stroke just inside the upper-left lobe. Deselect, paste effects and turn the heart about 10° anticlockwise.

## A WALK THE DOG label

![A violet rounded rectangle at the bottom-left with WALK THE DOG in cream capitals centred on it](11-walk-the-dog-label.webp)

*Walk the Dog* is the trick where the yo-yo rolls along the floor on a sleeping spin. Add a layer named `Walk The Dog`. Pick the **Shape** tool ([[U]]) and set **Shape** to **Rectangle**, **Corner Radius** to `36`, **Fill** to `#7B4DFF` and **Stroke** to none.

Press about 270 px in from the left edge and 95 px up from the bottom, then drag outwards until the box is about 540 × 190. Its left end sits right on the edge of the canvas; after the turn it pokes off it a little, the way a real sticker gets slapped half off a board.

Type `WALK THE DOG` in **Bowlby One** at `56` in cream `#FFF8EC`, with **Align** set to center. Nudge it until the margins above and below are equal, merge it down, paste effects and turn the label about 5° clockwise.

## An orange 3A disc

![An orange circle in the bottom-right corner with 3A in heavy black letters, turned slightly clockwise](12-3a-disc.webp)

Add a layer named `3A Disc`. Set the Shape tool to **Ellipse** with **Fill** `#FF8A1F`. Press about 235 px in from the right edge and 195 px up from the bottom, then drag out a circle about 320 px across.

Type `3A` in **Bungee** at `170` in `#141018`. Centre it on the disc, merge it down, paste effects and turn it about 14° clockwise.

## Define a checkerboard tile

![A 120 px square in the top-left corner made of two black and two white squares, selected](13-checker-tile.webp)

Every sticker wall needs a checkerboard. Add a layer named `Checker Tile`. Using the **Rectangular Marquee** ([[M]]):

1. Select a 120 × 120 square in the top-left corner of the canvas and fill it with white.
2. Select the top-left 60 × 60 quarter and fill it with `#141018`. Do the same for the bottom-right quarter.
3. Select the whole 120 × 120 square again and choose **Edit → Define Pattern**.

Deselect and delete the **Checker Tile** layer. The pattern stays saved.

## Fill a square with the pattern

![The Pattern Fill dialog with the checker pattern selected, previewing a checkerboard in a square selection on the right side of the canvas](14-pattern-fill.webp)

Select **3A Disc** and add a layer named `Checker` above it. Draw a 300 × 300 marquee on the right side of the canvas, a little below the star. Choose **Edit → Fill with Pattern…**, click the checker pattern, leave **Scale** at `100`% and turn on **Preview**. That gives five rows of 60 px squares. Click **Apply**.

Deselect, paste effects and turn it about 22° clockwise.

## An AROUND THE WORLD pill

![A violet pill along the top of the canvas reading AROUND THE WORLD in cream](15-around-the-world.webp)

*Around the World* is the trick where the yo-yo swings a full circle at arm's length. Add a layer named `Around The World`. Set the Shape tool to **Rectangle** with **Corner Radius** `200` and **Fill** `#7B4DFF`. The radius is capped at half the shorter side, so this makes a perfect pill. Press at the top middle, about 640 px in and 150 px down, and drag out about 620 × 150.

Type `AROUND THE WORLD` in **Luckiest Guy** at `62` in `#FFF8EC`. Centre it, merge it down, paste effects and turn the pill about 5° anticlockwise.

## A lime smiley

![A lime circle at the bottom of the canvas with two black dot eyes and a curved smile](16-smiley.webp)

Add a layer named `Smiley`. With the Shape tool on **Ellipse** and **Fill** `#C6FF2E`, draw a circle about 270 px across, centred a little right of the middle and about 100 px up from the bottom edge, so it runs off the bottom.

Pick the **Brush** at **Size** `30`, **Hardness** `100`, in black. Click once for each eye, about 45 px either side of the centre and 35 px above it. Drop to **Size** `18` and drag a smile in a slow arc below them. Paste effects and turn the smiley about 14° anticlockwise.

## Paste a mini star

![A half-size copy of the RAD star with its transform handles, scaled down towards the top-left corner of its box](17-mini-star-scale.webp)

Small fillers are what turn a few stickers into a sticker bomb. The quickest way to get one is to copy a big one.

[[Cmd]]-click the **Star** thumbnail, press [[Cmd+C]], and deselect. Select **Smiley** and press [[Cmd+V]]. The copy lands on a new **Pasted Layer** in the same place, already selected, with the Move tool active. Rename it `Mini Star`.

Hold [[Cmd]] and drag the bottom-right handle up and to the left until the star is a little under half its size. [[Cmd]] keeps the proportions. Drag inside the box to move it to the bottom of the canvas, between the WALK THE DOG label and the smiley. Press [[Enter]] and deselect. Pasted pixels don't bring effects with them, so paste effects onto it too.

## Tuck fillers under the anchors

![Small stickers peeking out from behind the big ones: a magenta 1A disc on the left edge, a lime LOOP pill, a small violet heart on the right edge and a violet 2A disc at the top](18-fillers-underneath.webp)

Real sticker walls have stickers *under* stickers. Select **Halftone** before you add each of these, so the new layer lands below all the big stickers. Build each one like the big ones: draw the body, type, centre and merge the label, paste effects, then turn it.

- `1A Dot`: a `#FF2E88` circle about 155 px across, touching the left edge above the heart, with `1A` in **Bowlby One** `60`, cream. Turn it 10° clockwise.
- `Loop`: a `#C6FF2E` pill (**Corner Radius** `60`) about 250 × 95 below the heart, with `LOOP` in **Bowlby One** `50`, black. Turn it 16° clockwise.
- `Mini Heart`: a small `#7B4DFF` heart about 120 px wide on the right edge, above the 3A disc. Turn it 15° anticlockwise.
- `2A Dot`: a `#7B4DFF` circle about 125 px across at the top, between the pill and the star, with `2A` in **Bowlby One** `48`, cream. Turn it 8° anticlockwise.

## A bearing, a sparkle and a mini bolt

![A small copy of the bolt with transform handles being moved into place on the right, below the checkerboard, with a black and lime bearing sticker on the right edge and a lime sparkle at the bottom left](19-mini-bolt.webp)

These go on top. Select **Mini Star** and add each new layer above the last:

- `Bearing`: with the Shape tool on **Ellipse** and **Fill** `#141018`, a circle about 145 px across on the right edge, below the star. Then draw an elliptical marquee about 100 px across on its centre, hold [[Alt]] and drag a 64 px one inside it to subtract a hole, and fill the ring with `#C6FF2E`. Deselect and paste effects.
- `Sparkle`: with the Lasso, draw a four-pointed sparkle about 125 px across, with curved, pinched sides. Put it in the gap left of where the logo's banner will go, above the WALK THE DOG label. Fill it with `#C6FF2E` and paste effects.
- `Mini Bolt`: [[Cmd]]-click the **Bolt** thumbnail, copy, select **Sparkle**, paste and rename it. [[Cmd]]-drag a corner until it's about 40% of the size, then drag it to the right side of the canvas, below the checkerboard. Press [[Enter]], deselect, paste effects and turn it about 24° clockwise.

## Throw confetti

![Small round dots in lime, magenta and orange scattered into the gaps around the edges, each with its own white border](20-confetti-dots.webp)

Add a layer named `Dots`. With the Shape tool on **Ellipse**, drag out half a dozen small dots about 48 px across into the empty gaps near the edges. Switch the **Fill** between `#C6FF2E`, `#FF2E88` and `#FF8A1F` as you go. Paste effects once and every dot gets its own die-cut.

## Draw the yo-yo

![A large hot pink disc with a soft lighter spot at the upper left, inside a circular selection, centred on two blue guides](21-yo-yo-disc.webp)

Now for the logo. Click the top ruler at **750** to drop a vertical guide at x 750, and the left ruler at **700** for a horizontal guide at y 700. Where they cross, (750, 700), is the yo-yo's centre.

With **Dots** selected, add a layer named `Yo-Yo`. Draw an elliptical marquee 640 px across, centred on the guides: from (430, 380) to (1070, 1020). Use a **Radial** gradient from `#FF8CC2`, through `#FF2E88` at about 60%, to `#A3004F`. Drag from a little above and left of the centre down to the lower right, past the edge of the circle. Deselect, then give the layer a black **Stroke** of Width `10`.

## Cut a ring for the rim

![A ring-shaped selection inside the pink disc: a circle with a slightly smaller circle subtracted from it](22-rim-ring-selection.webp)

Add a layer named `Rim`. Draw an elliptical marquee 540 px across on the centre, from (480, 430) to (1020, 970). Then hold [[Alt]] and drag a 456 px circle, from (522, 472) to (978, 928), to subtract it. Fill the ring with `#C6FF2E`, deselect, and add an **Inner Glow** (Size `8`, Opacity `70`, colour `#3E7A00`) to round it off.

## Add the hub and a gloss

![The yo-yo with its lime rim, a cyan hub with a black axle in the middle, and a soft white crescent of light along the upper-left edge](23-hub-and-gloss.webp)

Add a layer named `Hub`. With the Shape tool on **Ellipse**, press on the centre and drag out a `#2EE6FF` circle about 170 px across. Then draw a black one about 54 px across on the same centre for the axle. Give the layer a black **Stroke** of `8`.

Add a layer named `Gloss`. Lasso a thin crescent just inside the upper-left edge of the disc and fill it with white. Deselect, run **Filter → Gaussian Blur…** at Radius `6`, set the layer to **Screen** and lower it to `60%`.

## Add motion swooshes

![Three curved lines to the left of the yo-yo, white, lime and white, getting thinner as they move away from the disc](24-swooshes.webp)

Add a layer named `Swooshes` and pick the Brush at **Hardness** `100`. Paint three arcs that follow the curve of the disc on its left side, from about the 8 o'clock position up to the 10 o'clock position. Each one sits a little further out and is a little thinner than the last:

1. White, Size `18`, about 65 px outside the disc.
2. `#C6FF2E`, Size `13`, 35 px further out.
3. White, Size `8`, another 30 px out.

## Set the wordmark

![HYPER in chunky yellow across the top of the yo-yo and YO-YO in cyan across the bottom, both outlined in black with a hard offset shadow](25-hyper-yo-yo-wordmark.webp)

The words go across the top and bottom edges of the disc, so the hub stays visible between them.

Pick the Text tool, set the font to **Bagel Fat One**, the size to `228`, **Align** to center and the colour to `#FFE14D`. Click on the vertical guide above the yo-yo, type `HYPER` and press [[Tab]]. Rename the layer `HYPER`. Nudge it until the middle of the word sits on the top edge of the disc. Add a black **Stroke** of `14` and a **Drop Shadow** with Offset X `10`, Offset Y `14`, Blur `0` and Opacity `100`. A shadow with no blur is a hard offset, the classic sticker-type look.

Click **Copy effects**. Click on the vertical guide below the yo-yo and type `YO-YO` at size `246` in `#2EE6FF`. Rename the layer `YO-YO`, nudge it onto the bottom edge of the disc and **Paste effects**.

## Draw the banner on the grid

![The grid is showing and a black pill is being drawn under YO-YO, centred on the vertical guide](26-banner-on-grid.webp)

Choose **View → Show Grid** and **View → Snap to Grid**. Add a layer named `Banner`. Set the Shape tool to **Rectangle**, **Corner Radius** `60`, **Fill** `#141018`. Press on the vertical guide just below YO-YO and drag out a pill about 680 × 100. The centre and corner both snap to grid lines, so the pill is exactly centred on the guide.

Turn the grid and snapping off again. Give the banner a `6` px **Stroke** in `#C6FF2E`.

## Seat the tagline

![TRICK SHOP • EST. 2026 in cream capitals centred in the black pill, selected](27-banner-text.webp)

Type `TRICK SHOP • EST. 2026` in **Bowlby One** at `42` in cream, and rename the layer `Banner Text`. On a Mac, [[Option+8]] types the bullet. Nudge it until it's centred in the pill. Check the margins: there should be about 35 px of black above and below the capitals and about 55 px at each end. The tagline has no descenders, so centring the capitals' height is enough.

## Select the whole lockup

![Marching ants around the yo-yo, HYPER, YO-YO and the banner together](28-lockup-selection.webp)

The logo needs one big die-cut so it reads as a single sticker. Layer effects follow a single layer, so build the shape from a selection instead:

1. [[Cmd]]-click the **Yo-Yo** thumbnail.
2. [[Cmd+Shift]]-click the thumbnails of **HYPER**, **YO-YO** and **Banner**. [[Shift]] adds each one to the selection.

## Grow it into a die-cut

![The selection grown outwards into one rounded outline that bridges the gaps between the words and the disc](29-grow-selection.webp)

Choose **Select → Grow…**, set it to `34` px and click **Apply**. The selection swells outwards, covering the words' black outlines and hard shadows, and bridges the little gaps between the words and the disc.

## Fill the backing

![A cream die-cut shape behind the whole logo, with a soft shadow on the wall](30-lockup-die-cut.webp)

Select **Dots** and add a layer named `Logo Backing`. It lands under **Yo-Yo**, behind the whole logo. Fill the selection with `#FFF8EC` and deselect. Give it a **Drop Shadow**: Offset X `8`, Offset Y `14`, Blur `18`, Opacity `55`.

## Group the logo and turn it

![The Logo group selected, its transform box being turned a few degrees clockwise with the rotation handle](31-rotate-logo-group.webp)

Select **Banner Text** and add a layer named `Grain`. Leave it empty for now: because it's above everything you're about to group, it stays outside the group.

Click **Logo Backing**, [[Shift]]-click **Banner Text** and press [[Cmd+G]]. Rename the group `Logo`. With the group selected, pick the **Move** tool. The box now covers the whole logo. Drag the top-right rotation handle about 4° clockwise and press [[Enter]]. The whole lockup now leans slightly, as if it was stuck on by hand. The words are still live text inside the turned group.

> **Tip:** Press [[Cmd+Z]] to step back to the straight logo and [[Cmd+Shift+Z]] to bring the turn back. Every layer in the group returns to exactly the same place.

## Group the sticker wall

![Every sticker layer from 2A Dot to Dots selected in the Layers panel](32-group-stickers.webp)

Click **2A Dot** (the lowest sticker), [[Shift]]-click **Dots** and press [[Cmd+G]]. Rename the group `Sticker Wall`. Now you can move the whole wall at once. With the Move tool, press [[Shift+Up]] and then [[Up]] twice to lift it 12 px, so the stickers hang a little further off the top edge.

## Recolour the checker with the Magic Wand

![The Magic Wand with Contiguous turned off; every white square of the checkerboard is selected](33-magic-wand-checker.webp)

Black and white is a bit plain next to everything else. Select **Checker**, pick the **Magic Wand** ([[W]]) and untick **Contiguous** in the options bar. Click one of the white squares. Every white square on the layer is selected, not just the one you clicked.

Fill the selection with `#FF2E88` and deselect.

## Add print grain and export

![The finished logo in Lopsy with a fine grain over everything; the Grain layer is selected at the top of the Layers panel](34-print-grain.webp)

Select **Grain**, set the foreground to `#808080` and fill the layer. Run **Filter → Add Noise…** with **Amount** `18` and **Mono** on. Set the layer to **Overlay** at `45%`. Mid-grey disappears in Overlay, so only the noise shows. It takes the clean digital edge off the stickers.

Choose **File → Quick Export PNG** for the image and **File → Save Project** to keep the layers. To make a merch version, hide the **Sticker Wall** group and the **Background**, **Spray Haze**, **Halftone** and **Grain** layers. The logo then stands on its own as one die-cut sticker on transparency.
