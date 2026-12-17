---
title: Paint an Outsider Art Farm Stand Flier
description: Paint a roadside okra stand flier in Lopsy in the outsider-art style, with a radial-symmetry sun, a bunch of okra, a naive farmer and lettering on chipped plywood.
published: 2026-12-17 14:00
updated: 2026-12-17
level: Advanced
duration: 150
tags: flier, small business flier, outsider art, folk art, hand-painted sign, radial symmetry, brush dynamics, lasso, eraser, text on path, text colour, layer effects, stroke, drop shadow, copy and paste, transforms, groups, fibers, texture, clouds
related: outsider-art-lighthouse-gospel-book-cover, outsider-art-thanksgiving-card, americana-strawberry-festival-flier
cover: cover.jpg
coverAlt: Lopsy with the finished Uncle Odell's flier open. A bunch of okra tied with a red bow hangs in front of a mustard sun with wavy rays, under the arched words UNCLE ODELL'S, with OKRA in big red letters below. A farmer in a straw hat holds up an okra pod on the left. The Layers panel lists Grime, Okra Flower, Lettering, Price Tag, Odell, Okra Bunch, Sun and Board.
finished: finished-uncle-odells-okra-flier.webp
finishedAlt: The finished flier, painted on a teal board with chipped edges over raw plywood. A black hand-painted frame and a row of uneven cream dots run around the edge. UNCLE ODELL'S arches over a mustard sun with wavy yellow and red rays. In front of the sun hangs a bunch of five okra pods tied with a red bow. A cream price tag reads $3 A POUND and hangs from a nail. FRESH PICKED EVERY MORNIN' is scrawled in the top-left corner. A smiling farmer in a straw hat, red shirt and blue overalls holds an okra pod over his head. A cream okra flower with a dark red centre sits on the right. OKRA is set in big red letters with a mustard shadow, with Y'ALL COME! beside it. The bottom lines read ALSO TOMATOES * PEACHES * BOILED PEANUTS and, in mustard, HWY 17, MILE 42 ~ SAT & SUN 7AM 'TIL SOLD OUT. Side lines read FRIED ~ STEWED ~ PICKLED and HONK 2X ~ WE'RE OUT BACK, and small four-point twinkles fill the empty corners.
project: tutorials/outsider-art-okra-farm-stand-flier/62092ee8507e/outsider-art-okra-farm-stand-flier.lopsy
---

Outsider art is made by self-taught painters working outside the gallery world. The roadside version is the hand-painted farm-stand sign, done in house paint on whatever board was in the barn. The look is flat, bright colour with heavy black outlines, a cheerful naive figure or two, and words squeezed into every gap. Nothing is quite straight, and the paint is chipped where the board has been propped against a fence all summer.

This tutorial paints a letter-size flier in that style for **Uncle Odell's**, an invented okra stand on Highway 17. The centrepiece is a bunch of okra pods tied with a red bow, hanging in front of a sun with wavy rays. Uncle Odell himself stands at the side holding up a pod. The flier is 1700 × 2200 px, the proportions of a US Letter page.

Along the way you'll use:

- **Filter → Fibers…**, **Filter → Texture…**, **Filter → Clouds…** and **Add Noise…** for the plywood, paint and grime
- the **Lasso** with [[Shift]] to add, the **Elliptical Marquee**, **Edit → Fill** and [[Delete]] to chip paint away
- the **Eraser** for worn patches, and the **Brush** with **Spacing**, **Size Jitter**, **Scatter** and **Taper** from the Brushes dialog
- **Radial Symmetry**, with [[Cmd]]-click to set its centre, for the sun's rays, the okra flower and the twinkles
- **Duplicate Layer**, loading a layer as a selection, and rotating, scaling and flipping it with the **Move** tool's handles
- **Copy** and **Paste**, **Copy effects** and **Paste effects**, and the **Stroke** and **Drop Shadow** effects
- the **Pen** tool and **text on a path**, colouring one line of a text layer, the Text panel's **Line height**, and **Rotate 90°** for side lettering
- groups, dragging layers to restack them, arrow-key nudges, guides, and the **Overlay** and **Multiply** blend modes

The fonts are **Caveat Brush**, **Knewave** and **Rock Salt**.

The palette:

- Plywood `#D6AE78`, paint teal `#2D8A86`
- Ink `#14110F`, cream `#FFF1CF`, dot cream `#F6E7C1`
- Sun mustard `#F2B134`, ray red `#D8392B`
- Okra `#62A336` / `#3F7A27` / `#1E3A12`, cap `#2F5A1A`, stem `#7A5A2E`
- Flower `#F7E38A` / `#E2B94E`, flower centre `#7A1F2B`
- Shirt `#C42E26`, overalls `#2F4F8F`, skin `#A0673F`, straw hat `#E8B23A`

> **Tip:** Positions are given in canvas pixels, with 0, 0 at the top left. The **Info** panel shows where the pointer is. To fill a selection with a flat colour, set the foreground colour and choose **Edit → Fill**. Every outline in this flier is the **Stroke** effect in `#14110F`, set to **outside**.

> **Tip:** With the **Text** tool active, the options bar restyles whichever text layer is selected. Before you set the font for a *new* piece of text, click a non-text layer in the Layers panel first, or you'll change the font of the text you made last. To start a new text layer, click on the bare plywood strip along the bottom edge of the canvas, away from your other text, and move the text into place afterwards.

> **Tip:** **Add Layer** puts the new layer just above the selected one. If the selected layer is an *expanded* group, the new layer goes inside the group; a collapsed group gets the new layer above it instead.

## Start a plywood board

![The Fibers dialog with Variance 28 and Strength 48 and Preview on, showing grey vertical wood fibres over the whole canvas](01-fibers-dialog.webp)

Open [Lopsy](/). In the **New Document** dialog, set **Width** to `1700` and **Height** to `2200` and click **Create**.

Select **Background**, set the foreground to `#D6AE78` and choose **Edit → Fill**. That's the bare plywood.

Select **Layer 1** and double-click its name to rename it `Wood Grain`. Choose **Filter → Fibers…**, set **Variance** to `28` and **Strength** to `48`, tick **Preview** and click **Apply**. Fibers paints grey streaks that run top to bottom, like the grain of a sheet of plywood.

## Turn the fibres into grain and add guides

![The canvas is now warm plywood with visible grain. Blue guides run down at 240, 850 and 1460 and across at 230 and 1975.](02-plywood-and-guides.webp)

Click the **Layer effects** button on the Wood Grain row and set **Blend** to **Overlay**. Then click the row's opacity (**100%**) and drag it down to `70%`. The grey fibres now tint the plywood instead of covering it.

Add some guides to keep the layout honest. Click the top ruler at `240`, `850` and `1460` for three vertical guides: the left margin, the centre line and the right margin. Click the left ruler at `230` and `1975` for the top and bottom margins.

## Lasso the painted panel

![A wobbly lasso selection with marching ants runs around the board about 90 px in from every edge](03-lasso-panel.webp)

Click **Add Layer** and rename the new layer `Blue Paint`.

Pick the **Lasso** and drag a rough rectangle about 90 px in from all four edges. Let your hand wobble a little: the panel was painted with a brush, not cut with a saw, so the edges shouldn't be straight. Finish back where you started.

## Fill and texture the paint

![The Texture dialog set to Rough, Amount 18, Size 6, Detail 70, Stretch 4, Angle 90, previewing a brushy teal panel](04-texture-rough.webp)

Set the foreground to `#2D8A86` and choose **Edit → Fill**.

With the selection still active, choose **Filter → Texture…**. Set **Type** to **Rough**, **Amount** `18`, **Size** `6`, **Detail** `70`, **Stretch** `4` and **Angle** `90`. Tick **Preview** to check it, then click **Apply**. The stretch pulls the texture into short vertical streaks, so the teal looks brushed on rather than poured. Press [[Cmd+D]] to deselect.

## Select some chips around the edge

![Eleven small blobby lasso selections with marching ants sit along the edges of the teal panel](05-chip-selection.webp)

Old signs lose paint at the edges first. With the **Lasso**, draw a small irregular blob, about 40–60 px across, that overlaps the edge of the teal panel. Then hold [[Shift]] and draw more, so each new blob is added to the selection. Put ten or so around the board: a few on each side, and a couple on the top and bottom edges.

## Chip and wear the paint

![The teal panel now has notches bitten out of its edges, showing plywood, and three faded patches where the paint is worn thin](06-chipped-paint.webp)

Press [[Delete]] to clear the chips, then [[Cmd+D]].

For worn patches, pick the **Eraser** and set **Size** to `70` and **Opacity** to `30`. Make three short strokes, each about 150 px long: one near the left edge around a third of the way down, one near the right edge below the middle, and one along the top edge left of centre. The eraser is strong even at 30%, so keep each stroke to a single pass.

## Paint the black frame

![A thick black hand-painted line runs around the board about 150 px in from the edges](07-black-frame.webp)

Click **Add Layer** and rename the new layer `Frame`. Pick the **Brush** and click the brush tip at the left of the options bar to open the **Brushes** dialog. On the **Shape** tab, set **Size** `26`, **Spacing** `8` and **Hardness** `85`, then close it.

Set the foreground to `#14110F` and paint one rectangle in a single stroke, about 150 px inside each edge of the canvas, finishing back where you started. A slightly wobbly line looks more hand-painted than a perfect one.

## Set up a jittery dot brush

![The Brushes dialog's Dynamics tab with Scatter 8 and Size Jitter 40](07-dot-brush-dynamics.webp)

Click **Add Layer** and rename the new layer `Polka Dots`.

Open the **Brushes** dialog again. On the **Shape** tab set **Size** `19`, **Hardness** `100` and **Spacing** `200`. At 200% spacing the dabs no longer touch, so a stroke paints a row of dots. On the **Dynamics** tab set **Size Jitter** `40` and **Scatter** `8`. The dots now come out in slightly different sizes and a little off the line, as if each was dabbed by hand.

## Paint the dotted border

![An uneven row of cream dots runs around the inside of the black frame](08-polka-dots.webp)

Set the foreground to `#F6E7C1`. Click once at (196, 204) and then hold [[Shift]] and click (1506, 204), (1506, 1998), (196, 1998) and (196, 204) again. Each [[Shift]]-click paints a straight line from the last point, so four clicks make the whole border.

## Draw the sun disc

![An elliptical marquee, a perfect circle, centred on the board above the middle](09-sun-marquee.webp)

Click **Add Layer** and rename the new layer `Sun`. Pick the **Elliptical Marquee** and drag from (610, 735) to (1090, 1215). That's a 480 px circle centred on (850, 975), right on the centre guide.

Set the foreground to `#F2B134`, choose **Edit → Fill** and deselect.

## Paint rays with radial symmetry

![Sixteen identical wavy yellow rays fan out evenly around the sun, with the symmetry centre marker in the middle](10-radial-rays.webp)

Pick the **Brush**. In the Brushes dialog, set **Size Jitter** and **Scatter** back to `0`. On the **Shape** tab set **Spacing** `6`, **Size** `36`, **Hardness** `90` and **Taper** `200`. Taper shrinks the stroke to nothing over its first 200 px, so each ray starts fat and ends in a point.

Click **Radial Symmetry** in the options bar and set **Segments** to `16`. Then [[Cmd]]-click (on Windows and Linux, [[Ctrl]]-click) the middle of the sun, (850, 975). That moves the symmetry centre there without painting anything.

Now paint just one ray. Start just outside the top of the disc at (850, 705) and drag straight up to about (850, 505), letting the line snake gently left and right. Lopsy paints the same ray 16 times around the centre.

## Add red rays and outline the sun

![Short red rays now sit between the yellow ones, and the whole sun has a black outline](11-sun-stroke.webp)

Set the foreground to `#D8392B`. In the Brushes dialog set **Size** to `24` and **Taper** to `110`. Paint one short straight ray that starts between the top yellow ray and the one to its right, just outside the disc, and runs outward about 110 px. Symmetry again makes 16 of them.

Click **Radial Symmetry** again to turn it off.

Open the Sun layer's **Layer effects**, tick **Stroke**, set **Width** to `6` and the colour to `#14110F`. Every ray gets its own outline, like a sign painter's black edging.

## Lasso the first okra pod

![A long tapered pod shape filled with flat green, still selected, over the sun](12-pod-lasso-fill.webp)

Click **Add Layer** and rename the new layer `Okra Pod`. With the **Lasso**, draw a long, tapering pod. Start at the shoulder at (788, 790), go down the left side to a pointed tip at about (910, 1290), and come back up the right side to (912, 790). Make it about 124 px wide near the top and curve the last third slightly to the right. Close it with a rounded top.

Set the foreground to `#62A336` and choose **Edit → Fill**. Keep the selection.

## Shade the pod and paint its ridges

![The pod has a darker green band down its right side and three thin dark ridge lines running to the tip](13-pod-ridges.webp)

The selection keeps the brush inside the pod. Pick the **Brush**, and in the Brushes dialog set **Size** `56`, **Hardness** `100` and **Taper** `0`. Set the foreground to `#3F7A27` and paint one stroke down the right edge of the pod, from top to tip. That's a flat second shade of green, the way a sign painter shades: no gradient.

Set the foreground to `#1E3A12`, **Size** `7` and **Taper** `470`. Paint three lines from the top of the pod down towards the tip, one left of centre, one in the middle and one right of centre, following its curve. With that taper they thin out and disappear before the tip, like the ridges on a real okra pod. Press [[Cmd+D]].

## Add the cap and stem

![The pod now has a dark green zigzag cap and a brown stem curling up from the top, all outlined in black](14-pod-done.webp)

With the **Lasso**, draw the cap over the top of the pod: a low dome as wide as the pod's shoulders, whose bottom edge is a zigzag of five points dipping about 40 px down over the pod. Fill it with `#2F5A1A` and deselect.

Lasso a short stem that curls up and to the right from the top of the cap, ending near (880, 700). Fill it with `#7A5A2E` and deselect.

Give the layer a **Stroke** of `6` in `#14110F`.

## Duplicate the pod and rotate a copy

![A copy of the pod is selected with transform handles, rotated so its tip swings to the right, its cap beside the original's cap](15-rotate-pod-pending.webp)

Press [[Cmd+J]] to duplicate the layer and rename the copy `Pod Right`. [[Cmd]]-click its thumbnail in the Layers panel to load its outline as a selection. On an ordinary pixel layer the Move tool's transform handles work on a selection (only text layers and groups get handles without one), so this frames just the pod.

Pick the **Move** tool. Drag the small circle beyond the top-right corner (the rotate handle) to turn the pod about 16° counterclockwise, so its tip swings out to the right. Then drag inside the box until its cap sits just right of the original cap, around (866, 836). Press [[Enter]] to apply, then [[Cmd+D]].

## Fan out five pods

![Five okra pods fan out from one point at the top like a bouquet, all with black outlines](16-five-pods.webp)

Repeat the last step three more times. Each time, click the original **Okra Pod** layer first and then press [[Cmd+J]], so you always copy the upright pod:

- `Pod Left`: rotate 16° clockwise, cap at about (834, 836)
- `Pod Far Right`: rotate 31° counterclockwise, cap at about (884, 850)
- `Pod Far Left`: rotate 31° clockwise, cap at about (816, 850)

Rename the original layer `Pod Center`.

## Put the middle pod in front

![Pod Center being dragged by its grip to the top of the stack of pod layers](17-drag-layer-order.webp)

In a real bunch the middle pod hangs in front. Drag the **Pod Center** row by its grip (the dotted handle at the left of the row) up above **Pod Right**, and let go. The two far pods stay at the back.

## Tie the bunch and group it

![A red string bow with two tails is tied around the tops of the pods, and the Layers panel shows them collapsed into an Okra Bunch group](18-okra-bunch-group.webp)

With **Pod Center** selected, click **Add Layer** and rename the new layer `Twine`. Set the foreground to `#D8392B` and the brush to **Size** `14`, **Hardness** `90` and **Taper** `0`, so the string doesn't thin out. Taper stays at 0 for the rest of the tutorial until the twinkles.

Paint two short horizontal wraps across the pods just under the caps, around y 822 and y 842. Then paint two oval loops either side of centre for the bow, about 70 px wide, and two wavy tails hanging down from the middle about 120 px. Give the layer a **Stroke** of `5`.

Click **Twine**, then [[Cmd]]-click all five pod layers so all six are selected. Press [[Cmd+G]] to group them and rename the group `Okra Bunch`.

## Draw an arch for the title

![A blue pen path arcs over the sun from left to right, with its top point's handles stretched out sideways](19-pen-arc.webp)

Pick the **Pen** tool. Click at (313, 665) for the left end of the arch. At the top, press at (850, 355) and drag right to about (1200, 355) before you let go: that pulls out handles and makes the anchor smooth. Click at (1387, 665) for the right end, then click the **✓** (**Commit path**) button in the options bar. This saves the arch to the Paths panel without painting it.

## Set the title on the arch

![UNCLE ODELL'S in cream Caveat Brush letters now follows the arch over the sun](20-text-on-path.webp)

Pick the **Text** tool. Set **Font** to **Caveat Brush**, **Size** to `136`, **Align** to **Center** and the foreground to `#FFF1CF`. Click on the plywood strip at the bottom of the canvas, type `UNCLE ODELL'S` and press [[Shift+Enter]] to finish.

In the options bar, set **Path** to **Path 1**. The letters jump onto the arch, and with **Center** alignment they sit in the middle of it.

## Outline the title

![The title now has a black outline and a hard red drop shadow](21-title-effects.webp)

Give the title a **Stroke** of `6`. Then tick **Drop Shadow** and set **Offset X** `7`, **Offset Y** `9`, **Blur** `0`, **Spread** `0`, **Opacity** `100` and the colour `#D8392B`. A shadow with no blur reads as a second coat of paint, not a glow.

## Set OKRA big and bold

![OKRA in red Knewave letters with a black outline and a mustard shadow, framed by the Move tool's handles near the bottom of the board](22-okra-handles.webp)

Click a non-text layer first (see the tip at the top). Pick the **Text** tool and set **Font** to **Knewave**, **Size** to `330` and the foreground to `#D8392B`. Click near the bottom of the board, type `OKRA` and press [[Shift+Enter]].

Add a **Stroke** of `12` and a **Drop Shadow** with **Offset X** `16`, **Offset Y** `18`, **Blur** `0`, **Spread** `4`, **Opacity** `100` and the colour `#F2B134`.

## Tilt OKRA

![OKRA being rotated a few degrees counterclockwise by its rotate handle](23-okra-rotating.webp)

Pick the **Move** tool. Handles appear around the text with no selection needed. Drag the top-right rotate handle to tilt OKRA about 5° counterclockwise. Nothing on a hand-painted sign is quite level.

Drag the word so it's centred on the middle guide, with its letters running from about y 1460 to y 1780. That leaves a clear gap below the sun's lowest rays.

## Add the stand's details

![Two lines of cream text under OKRA, with the second line highlighted for editing](24-select-second-line.webp)

Click **Polka Dots**, then pick the **Text** tool. Set **Font** to **Caveat Brush**, **Size** `60` and the foreground to `#FFF1CF`. Click on the plywood strip at the bottom of the canvas and type the two lines, pressing [[Enter]] between them:

- `ALSO TOMATOES * PEACHES * BOILED PEANUTS`
- `HWY 17, MILE 42 ~ SAT & SUN 7AM 'TIL SOLD OUT`

Press [[Shift+Enter]] and rename the layer `Stand Info`. In the **Text** panel, set **Line height** to `1.12` to bring the lines closer together. Give it a **Stroke** of `4`, then move it so it's centred under OKRA, about 40 px above the bottom dots.

To pick out the address, click into the text with the **Text** tool. Press [[Cmd+End]] to jump to the end, then [[Shift+Home]] to select the whole second line.

## Colour one line mustard

![The text colour picker is open, set to F2B134, and the second line has turned mustard](25-recolor-line.webp)

With the line still selected, click the **Text color** swatch in the options bar and type `F2B134` into its hex field. Only the selected line changes. Press [[Escape]] to close the picker and [[Shift+Enter]] to finish editing.

## Cut out a price tag

![A cream tag shape with a pointed left end, and a small circular marquee over its left end for the string hole](26-tag-hole-marquee.webp)

Click **OKRA**, then **Add Layer**, and rename the new layer `Tag`. With the **Lasso**, click out a luggage-tag shape in the top-right corner, below the end of the title: a box about 280 px wide and 175 px tall, centred near (1300, 590), with its left end pulled out to a point. Fill it with `#FFF1CF` and deselect.

For the string hole, drag a 30 px **Elliptical Marquee** circle just inside the pointed end and press [[Delete]], then deselect. Give the tag a **Stroke** of `6` and a **Drop Shadow** of **Offset X** `8`, **Offset Y** `10`, **Blur** `0` and **Opacity** `100` in `#14110F`. The black shadow shows through the hole, like a tag hung a little off the board.

## Letter the tag and hang it on a nail

![The tag reads $3 in red over A POUND in black, with a black string running from its hole up to a nail head](27-tag-parts.webp)

Click **Tag**, then set `$3` in **Knewave** at `96` in `#D8392B`. Click **Tag** again before setting `A POUND` in **Caveat Brush** at `44` in `#14110F`, so you don't restyle the $3. Move both onto the tag: centre them right of the hole at about x 1326, with $3 on top and A POUND just under it.

Click **Tag**, add a layer named `Tag String`, and with a **Size** `6` brush in `#14110F` paint a wiggly string from the hole up to about (1209, 446). Click once there with the brush at **Size** `22` for the nail head.

## Group and tilt the tag

![The Price Tag group framed by transform handles, rotated clockwise and hanging lower](28-tag-rotate-pending.webp)

Select **Tag String**, **Tag**, **$3** and **A POUND** and press [[Cmd+G]]. Rename the group `Price Tag`.

With the group selected and the **Move** tool active, the handles frame the whole group. Drag the rotate handle to turn it about 12° clockwise, then drag the group down about 50 px and left about 10 px, so the nail sits clear of the title's final S. Press [[Enter]]. The text inside turns with the tag and stays editable.

## Scrawl FRESH PICKED in the corner

![FRESH PICKED EVERY MORNIN' in cream Rock Salt letters with a black outline, in the top-left corner](29-fresh-picked-handles.webp)

Click **Polka Dots**. With the **Text** tool, set **Font** to **Rock Salt**, **Size** `42` and the foreground to `#FFF1CF`. Click on the plywood strip at the bottom and type four lines, pressing [[Enter]] between them: `FRESH`, `PICKED`, `EVERY` and `MORNIN'`. Press [[Shift+Enter]] to finish and rename the layer `Fresh Picked`.

Rock Salt has tall, scratchy capitals that run into each other, so set **Line height** in the Text panel to `1.55`. Give it a **Stroke** of `4` and centre it at about (352, 600), between the title and the left margin.

## Tilt the scrawl

![The FRESH PICKED block rotated slightly clockwise](30-fresh-picked-rotated.webp)

Use the **Move** tool's rotate handle to turn the block about 7° clockwise. Then nudge it 14 px right with the arrow keys ([[Shift]]+arrow moves 10 px). Turning it this way swings its top-right corner away from the title's U.

## Paint Uncle Odell's body

![A simple figure's body: a red shirt, blue overalls with straps, one arm down and one arm raised](31-odell-body.webp)

Click the collapsed **Okra Bunch** group and add a layer named `Uncle Odell`. He stands in the lower-left corner, his shoulders at about y 1265, just above where OKRA starts on the right.

1. **Lasso** a shirt: a block about 150 px wide and 80 px tall, a little wider at the bottom, centred near x 355. Fill it with `#C42E26`.
2. **Lasso** the overall bib: a slightly flared block about 100 px wide, from the middle of the shirt down to about y 1440. Fill it with `#2F4F8F`.
3. Deselect. With a **Size** `16` brush in the same blue, paint two short straps up from the bib to the shoulders.
4. With a **Size** `30` brush in `#C42E26`, paint his left arm hanging down from the shoulder to about the bottom of the shirt. Paint his right arm raised up and out, ending at about (466, 1176).

## Add his head, hands and straw hat

![An elliptical head, two round hands, and a mustard straw hat selection with marching ants](32-odell-hat-selection.webp)

With the **Elliptical Marquee**, drag the head from (315, 1168) to (395, 1258). Hold [[Shift]] and add a circle about 30 px across at the end of each arm for the hands. Fill with `#A0673F` and deselect.

For the hat, drag an **Elliptical Marquee** brim from (278, 1158) to (432, 1190). Switch to the **Lasso**, hold [[Shift]] and add a rounded crown on top of it, about 70 px wide and 60 px tall. Fill with `#E8B23A` and deselect.

## Give him a face

![The farmer has a red hat band, two dot eyes and a smile, all outlined in black](33-odell-face.webp)

Paint a red hat band across the crown with a **Size** `10` brush in `#C42E26`. With `#14110F`, click two **Size** `10` dots for eyes, and drag a little **Size** `5` curve for the smile.

Give the layer a **Stroke** of `5`.

## Copy a pod into his hand

![A small, upside-down copy of the okra pod with transform handles beside the farmer](34-paste-flip-scale.webp)

Expand the **Okra Bunch** group, click **Pod Center**, then [[Cmd]]-click its thumbnail to select its pixels. Press [[Cmd+C]]. Click **Uncle Odell** and press [[Cmd+V]]. The pod is pasted in place, on a new layer above. Rename it `Odell Okra`.

With the **Move** tool, click **Flip Vertical** in the options bar so the tip points up. Hold [[Cmd]] and drag the bottom-right corner handle in until the pod is about 40% of its size. [[Cmd]] keeps its proportions.

## Put the pod in his raised hand

![The small pod rotated and moved so its cap sits in the farmer's raised hand, still with handles](35-okra-in-hand-pending.webp)

Rotate the pod about 16° clockwise with the rotate handle, then drag it until its cap sits on the raised hand at about (474, 1150). Press [[Enter]] and deselect.

The paste copied the pixels but not the outline. Open **Pod Center**'s **Layer effects** and click **Copy effects**. Then open **Odell Okra**'s and click **Paste effects**.

## Paint an okra flower

![Five pale yellow petals painted around a point on the right side of the board with radial symmetry](36-flower-petals.webp)

Okra flowers are pale yellow with a dark red eye. Click **Price Tag** and add a layer named `Okra Flower`. The Price Tag group is still expanded, so the new layer lands inside it. That does no harm, and you'll move it out later.

With the **Brush** at **Size** `80`, **Hardness** `95` and **Taper** `0`, turn on **Radial Symmetry** with **Segments** `5`. [[Cmd]]-click (1345, 1300) to centre it there. In `#F7E38A`, paint one short stroke from 32 px above the centre to about 104 px above it: that's one fat, rounded petal, painted five times. Paint a thin **Size** `9` vein up the middle of it in `#E2B94E`, then turn **Radial Symmetry** off.

Drag an **Elliptical Marquee** from (1307, 1262) to (1383, 1338), fill it with `#7A1F2B` and deselect. Add a **Stroke** of `5`.

## Run lettering up the sides

![FRIED ~ STEWED ~ PICKLED runs up the left side and HONK 2X ~ WE'RE OUT BACK runs down the right side, in small mustard letters](37-vertical-slogans.webp)

Outsider painters fill the margins with words. Make a **Caveat Brush** text layer at size `38` in `#F2B134` reading `FRIED ~ STEWED ~ PICKLED`, give it a **Stroke** of `3` and rename it `Slogan Left`. With the **Move** tool, click **Rotate 90° CCW** so it reads upwards. It's a little long for the gap, so set its size to `33`, then move it to x 272, centred at y 924, between FRESH PICKED and Uncle Odell's hat.

Click **Okra Flower** so you don't restyle the first slogan, then make a second one at size `36` reading `HONK 2X ~ WE'RE OUT BACK`, named `Slogan Right`, with the same stroke. Click **Rotate 90° CW** and centre it at (1443, 985), down the right side.

## Add Y'ALL COME! and twinkles

![Y'ALL COME! in tilted cream letters beside OKRA, and four-point twinkles in the empty corners](38-twinkles.webp)

Click **Okra Flower** again, then set `Y'ALL` and `COME!` on two lines in **Knewave** at `64` in `#FFF1CF`, with **Line height** `1.0`. Add a **Stroke** of `5` and a **Drop Shadow** with **Offset X** `6`, **Offset Y** `7`, **Blur** `0`, **Spread** `0`, **Opacity** `100` and the colour `#D8392B`. Rename it `Y'all Come`, tilt it about 8° counterclockwise and place it right of OKRA, centred at about (1358, 1598).

Click **Polka Dots** and add a layer named `Twinkles`. Set the brush to **Size** `22`, **Hardness** `95` and **Taper** `48`, and turn on **Radial Symmetry** with **Segments** `4`. For each twinkle, [[Cmd]]-click its centre, then drag straight up about 30–55 px. Put them in the empty corners: at (330, 330) and (1390, 335) beside the title, and at (335, 1575), (425, 1715), (300, 1790) and (1395, 1765) beside OKRA. Alternate `#F2B134` and `#FFF1CF`, and turn symmetry off when you're done.

## Group Uncle Odell and try a nudge

![The Odell group framed by the Move tool's handles, nudged 10 px left and 6 px up](39-odell-group-nudge.webp)

Tidy the Layers panel. First drag **Okra Flower**, **Y'all Come**, **Slogan Right** and **Slogan Left** out of the Price Tag group. Drag each by its grip onto the top edge of the **Price Tag** row.

Select **Odell Okra** and **Uncle Odell** and press [[Cmd+G]]. Name the group `Odell`. With the **Move** tool, the arrow keys nudge the whole group. Try it: press [[Shift+Left]] once and [[Up]] six times to move him 10 px left and 6 px up. I preferred the first spot, so I nudged him straight back with [[Shift+Right]] and six presses of [[Down]]. Each nudge is its own undo step, so [[Cmd+Z]] works too.

## Group the lettering and the board

![Seven text layers selected in the Layers panel, ready to group](40-select-lettering.webp)

First select **Background**, **Wood Grain**, **Blue Paint**, **Frame**, **Polka Dots** and **Twinkles**, press [[Cmd+G]] and name the group `Board`.

Then select the seven text layers, as in the screenshot outside the price tag (**OKRA**, **UNCLE ODELL'S**, **Stand Info**, **Fresh Picked**, both slogans and **Y'all Come**), press [[Cmd+G]] and name the group `Lettering`.

## Make a grime layer

![A grey cloud texture covers the whole canvas on a new Grime layer at the top of the stack](41-grime-clouds.webp)

Click **Okra Flower** and add a layer named `Grime` at the top. Choose **Filter → Clouds…**, set **Scale** to `10` and click **Apply**. Then choose **Filter → Add Noise…**, set **Amount** to `12` and **Mode** to **Mono**, and click **Apply**.

## Weather the whole sign

![The grime layer set to Multiply at 14% opacity: the sign looks faintly smudged and aged](42-grime-multiply.webp)

Set the Grime layer's **Blend** to **Multiply** and its opacity to `14%`. Multiply only ever darkens, so the clouds become faint, uneven dirt across everything below, as if the sign has been out in the weather.

## Final touches and export

![Lopsy with the finished flier and the Layers panel grouped into Board, Sun, Okra Bunch, Odell, Price Tag, Lettering, Okra Flower and Grime](43-final-editor.webp)

Step back and check the gaps. Small changes make a big difference to the hand-made feel:

- At full size, the thin mustard side slogans are hard to read against the teal. Switch both to `#FFF1CF`: select each one, and with the **Text** tool active, pick the colour from the **Text color** swatch.
- Nudge **Y'all Come** so the gap to OKRA's shadow matches the gap to the dots, and nudge the **Price Tag** group down another 20 px if its nail is close to the title.

Then choose **File → Quick Export PNG** for the flier, and **File → Save Project** to keep every layer editable.
