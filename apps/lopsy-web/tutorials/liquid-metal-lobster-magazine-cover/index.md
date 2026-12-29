---
title: Make a Liquid Metal Lobster Magazine Cover
description: Trace a vintage lobster, model it in grey clay, then turn it into poured chrome with Emboss, a wavy Curve and a Gradient Map for a magazine cover.
published: 2026-12-22 23:30
updated: 2026-12-22
level: Advanced
duration: 180
tags: liquid metal, chrome, magazine cover, editorial design, pen tool, curves, gradient map, emboss, layer masks, group adjustments, texture filter, typography
related: liquid-metal-dragonfly-digital-painting, liquid-chrome-text-billboard, liquid-metal-ouroboros-album-cover
cover: cover.jpg
coverAlt: Lopsy with the finished MOLT magazine cover open. A chrome lobster hangs on a red wall with one claw through the dripping cream masthead, and the Layers panel on the right lists the cover lines above the Liquid Feelers and Liquid Metal groups
finished: finished-molt-lobster-dinner-cover.webp
finishedAlt: The finished cover of MOLT magazine. A lobster made of polished liquid chrome hangs on a tomato red wall, its tail melting into five long drips. The big cream masthead drips too. The left claw covers part of the O, and the right claw passes behind the L and in front of the T. The main cover line reads Lobster on the left of the tail in cream and Dinner on the right in butter yellow, with a real half lemon at the bottom left and a barcode at the bottom right
---

Chrome has no colour of its own. It bends whatever is around it into light and
dark bands, and those bands follow the shape underneath. So the hard part of a
liquid metal lobster isn't the metal. It's the shape.

In this tutorial you'll model a lobster in soft grey "clay", the way a sculptor
would rough it out, and let three things turn it into metal: an **Emboss**
filter to light it, a **Curves** adjustment shaped like a wave to fold the greys
into bands, and a **Gradient Map** to tint them. Then you'll build the cover of
an invented food magazine, MOLT, around it, with a masthead that melts as well.

You need two pictures, both in the public domain on Wikimedia Commons:

- the lobster plate from *The New Student's Reference Work* (search Commons for "Lobster NSRW")
- a lemon cut in half on white ("Lemon-Whole-Split")

Crop both before you start: the lobster close to its claws, feelers and tail,
and the lemon to the cut half. Get the lemon at 1280 px wide, because the
full-size file is much bigger than you need. The lobster is only there to
trace. None of its pixels end up on the cover.

The palette:

- Red wall `#D04632` → `#AE2C22` → `#6A1616`
- Masthead cream `#FFECC4`, drip shade `#D9A566`, butter yellow `#F6CE62`
- Shadow `#2A0408`
- Chrome map `#12060A` → `#50161A` → `#6E7688` → `#C3CBD8` → `#F4F6FA` → `#FFFFFF`

> **Tip:** The metal looks convincing on this cover because its darkest tones are oxblood, not black. A mirror hung on a red wall reflects red.

## Paint the wall and set your margins

![A tall canvas filled with a red radial gradient, bright in the middle and dark at the corners, with three vertical and two horizontal guides](01-red-wall-and-guides.webp)

1. Choose **File → New** and create a **1650 × 2150** document. That's a US magazine page at 200 dpi.
2. Click **Background**. Pick the **Gradient** tool, set **Type** to **Radial**, click **Advanced…** and set three stops: `#D04632` at 0 %, `#AE2C22` at 50 % and `#6A1616` at 100 %.
3. Drag from a little above the middle of the page down past the bottom right corner.
4. Click the top ruler to drop vertical guides at `75`, `825` and `1575`: two margins and the centre. Click the left ruler for horizontal guides at `530`, where the masthead will sit, and `2075`, the bottom margin. Watch the readout beside the pointer. A pixel or two either way is fine.

## Set the masthead

![The word MOLT in a huge cream high-contrast serif, spanning the page from margin to margin and sitting on the upper guide](02-masthead.webp)

*Molt* is what a lobster does when it outgrows its shell, and it's one letter off *melt*. Short names make good mastheads, because you can set them enormous.

1. Rename **Layer 1** to `Melt`. It stays empty. It's just somewhere to click when you want nothing important selected.
2. With the **Text** tool, choose **Abril Fatface** at size **560** in `#FFECC4`. Click near the left margin and type `MOLT`. Press [[Tab]] to finish.
3. In the **Text** panel, set **Letter spacing** to about `-8`, so the word runs exactly from margin to margin.
4. Pick the **Move** tool and nudge the word with the arrow keys until the M touches the left guide and the feet of the letters sit on the `530` guide. [[Shift]] nudges by 10.
5. Rename the layer `Masthead`, then click **Rasterize Layer** at the bottom of the Layers panel so you can paint on it.

## Draw the drips with the Pen

![A long narrow drip outlined with the Pen tool under the right leg of the M, with two finished cream drips beside it](03a-pen-drip.webp)

Zoom in so the bottom of the masthead fills the window, and open the **Paths** panel.

1. With the **Pen**, start on the bottom edge of a serif. Go in and down to make a narrow neck, swell out into a rounded bulb, come back up the other side and flare out into the serif again. Click for the two corners at the top, and drag for everything else.
2. Click the first point to close the path.
3. In the Paths panel, click **Path to Selection**, then **Delete Path**. Choose **Edit → Fill**, which fills with the foreground colour (still cream), and press [[Cmd+D]].
4. Repeat for seven more drips. Hang the two longest from the thick strokes of the M and the T, and keep the rest short.

> **Tip:** Vary the length a lot. Two long, two medium and a few stubby ones look like a melt. Eight equal ones look like a fringe.

## Give the drips some volume

![The masthead selected with marching ants, its drips now shaded darker on the right and lit with a thin white streak on the left](03b-drip-shading.webp)

1. [[Cmd]]-click the `Masthead` thumbnail, so you can only paint inside the letters.
2. Pick the **Brush** with **Hardness** `0` and colour `#D9A566`. Paint down the right side of each bulb, with a brush a bit narrower than the bulb.
3. Switch to white, a much smaller brush and **Hardness** `30`. Click near the top left of the bulb, then [[Shift]]-click a little lower for a short, straight highlight.
4. Press [[Cmd+D]]. Open the layer's effects (the ✦ button on its row) and turn on **Drop Shadow**: **Offset X** `10`, **Offset Y** `16`, **Blur** `26`, **Opacity** `38`, colour `#2A0408`.

## Place the lobster as a tracing guide

![The lobster plate on its white background, scaled down over the masthead and tilted a few degrees clockwise by its rotation handle](04c-reference-rotate.webp)

1. Drag the lobster picture from your desktop onto the canvas. Rename the new layer `Reference`.
2. With the **Move** tool, hold [[Cmd]] and drag the bottom right corner handle inward until the picture is about 1000 px wide.
3. Drag it to the middle of the page, with the claw tips halfway up the masthead.
4. Drag one of the round handles outside a corner to tilt it about **7°** clockwise. A slight tilt makes it look alive.
5. Press [[Enter]], then lower the layer's opacity to **45 %** and press [[Cmd+D]].

## Trace the first claw

![The left claw of the faded lobster outlined with a smooth Pen path](05a-pen-claw.webp)

1. Click **New Group** at the bottom of the Layers panel and name it `Liquid Metal`. With the group selected, click **Add Layer** and name the layer `Clay`.
2. Zoom in on the left claw. Trace the big, fixed part of it with the **Pen**, but not the thumb. Drag gently at every point for smooth curves, and click without dragging for the sharp tip.
3. Ignore the bumps and spines. Liquid metal pulls itself smooth, so the simpler the outline, the better the chrome.
4. Close the path, then click **Path to Selection** and **Delete Path**.

## Start the clay

![The claw filled black with a soft grey shape inside it, a smaller selection marking the grey area](05c-claw-grey.webp)

Every part of the lobster is a little hill: black at the edge, light on top.

1. Set the foreground colour to black in the **Color** panel and choose **Edit → Fill**. Every fill from here works the same way: pick the colour, then fill.
2. Choose **Select → Shrink…** and enter `19`. Then **Select → Feather…** with `32`.
3. Fill with mid grey, `#737373`.

## Raise the claw into a dome

![The claw as a smooth dome, black at the rim and pale grey along the middle, with the shrunken selection still active](05d-claw-dome.webp)

1. With the selection still active, run **Shrink…** again with `26` and **Feather…** with `41`.
2. Fill with light grey, `#D6D6D6`, and press [[Cmd+D]].

The claw now looks inflated. That one recipe (*black, shrink, feather, grey, shrink, feather, light grey*) makes the whole animal. Only the numbers change, because a thin part needs a smaller hill. Before you trace a part, guess how far it is from its edge to its middle. Then use:

- about a quarter of that distance for the first **Shrink**, and just under half for the first **Feather**
- about a third for the second **Shrink**, and a bit over half for the second **Feather**

## Build the legs, arms and claws

![Six thin curved legs, two jointed arms and both claws modelled in grey clay over the faded lobster](06-dacR.webp)

Where two parts overlap, whichever you make last sits in front. I've started with the claw because it's a good size to learn on, but the legs belong behind everything. If you're following exactly, press [[Cmd+Z]] back to the empty `Clay` layer, or start again on it, and work in this order:

1. **Legs.** Three on each side. The plate tucks them in close, so ignore it and sweep them outward in long curves. Make each from two tapered pieces that meet at a joint. They're about 20 px from edge to middle, so use `5` and `8`, then `7` and `11`.
2. **Arms.** Two chunky segments on each side, from the body out to the claw. Use `16` and `28`, then `23` and `37`.
3. **Claws.** On each side, the big fixed part first, then the thumb over it. The thumbs are narrower: `12` and `20`, then `17` and `27`.

> **Tip:** Set the zoom so one part fills the window. It's much easier to draw a smooth curve with six big drags than with twenty small ones.

## Melt the tail

![The four outer lobes of the tail fan in grey clay, each running down into a black drip](06-fanR1.webp)

This is where the lobster starts to pour. Make the four outer lobes of the tail fan first, then the middle one, all with `15` and `25`, then `21` and `32`.

As you trace each lobe, don't close it off at the bottom. Run the path straight down into a narrow neck with a rounded bulb on the end, like the drips on the masthead. Draw them straight down the page even though the lobster is tilted, because gravity doesn't tilt. Give each a different length.

The necks will stay black for now. They're too thin for the recipe, and you'll light them by hand in a moment.

## Stack the tail and the shell

![The complete lobster body in grey clay: head, shell, six tail segments, fan, arms, claws and legs](06-clay-body.webp)

1. Make the six tail segments from the **bottom up**, so each overlaps the one below it like roof tiles. Trace each as a wide, soft-cornered band that bows down in the middle. Use `12` and `20`, then `17` and `26`.
2. Add the big shell piece behind the head, then the head itself, coming to a sharp spike between the claws. Both use the same numbers as the first claw.

This is most of the work, and it's worth an unhurried hour. When you squint, the clay should look like a balloon animal.

## Add the feelers and eyes

![Close-up of the lobster's head with two long tapering feelers and two small round eyes with a highlight at the upper left](06b-feelers-close.webp)

These go in a group of their own, so the chrome on the feelers doesn't blur into the claws behind them.

1. Collapse `Liquid Metal`, click its row and click **New Group**. Name it `Liquid Feelers` and add a layer inside it called `Feelers`.
2. Trace each feeler as a long, thin shape that starts beside the head spike and whips out over the claw. Use `3` and `6`, then `5` and `8`.
3. For the eyes, trace two small circles on either side of the spike. Fill them black, **Shrink** and **Feather** by `4`, and fill with `#3A3A3A`.
4. Press [[Cmd+D]], then drag a small elliptical marquee toward the upper left of each eye, feather it by `4` and fill it with `#D6D6D6`. Press [[Cmd+D]] after each one. Keep the highlight off-centre, or the eye looks like a target.

## Light the drips

![Close-up of the tail drips, each with a soft pale line down its neck and a brighter spot in its bulb](07-drip-highlights.webp)

1. Hide `Reference` by clicking its eye. You're done with it.
2. Open `Liquid Metal` and click `Clay`.
3. With a soft **Brush** (**Size** `14`, **Hardness** `0`) in `#C4C4C4`, click inside a lobe just above a drip, then [[Shift]]-click just above the bulb.
4. Set the size to `26` and click once in the middle of the bulb. Do the same for all five drips.

## Fill in around the lobster

![The clay lobster on a solid black page, with marching ants around the lobster and the edge of the page](08-black-surround.webp)

The next filters read a few pixels to each side. If they find empty canvas beyond the lobster, they leave a hard line just inside its edge. So give them black to read, and save the lobster's outline for later.

1. Click `Reference` and add a layer called `Shadow`.
2. [[Cmd]]-click the `Clay` thumbnail to select the lobster. Run **Select → Shrink…** with `1` and **Select → Feather…** with `1` for a clean edge.
3. With `Shadow` still selected, fill with `#2A0408`. This will be the cast shadow, and until then it stores the outline.
4. Choose **Select → Inverse**, click `Clay` and fill with black. Press [[Cmd+D]].

## Soften the clay

![The clay lobster with softer seams between its parts, on a page that has gone from black to dark grey](08a-contrast.webp)

1. Run **Filter → Gaussian Blur…** with **Radius** `6`. The seams between the parts melt together.
2. Run **Filter → Brightness/Contrast…** with **Brightness** `4` and **Contrast** `-34`. This lifts the blacks and lowers the whites, so the next two filters have room to push both ways.

## Disturb the surface

![Broad, soft light and dark streaks flowing across the whole page and over the clay lobster](08c-texture.webp)

A perfect dome makes perfect rings, and rings look like a bullseye. Real liquid metal ripples.

Run **Filter → Texture…** with **Type** set to **Grain**, **Amount** `36`, **Size** `110`, **Detail** `0`, **Stretch** `2.4`, **Angle** `160` and **Seed** `9`. It covers the whole page, not just the lobster, and that's fine. At that size the grain isn't grain any more. It's slow, stretched-out swells. Try other seeds if you like. Each one gives you a different set of reflections.

## Light it with Emboss

![The streaky clay lobster with stronger light on one side of each part and deep shade on the other](09-emboss.webp)

Run **Filter → Emboss…** with **Angle** `225` and **Strength** `78`. It lightens the slopes that face one way and darkens the ones that face the other, so every part has a lit side and a shaded side.

It still looks like plaster. That's right. The chrome comes from the colours, a few steps from now.

## Cut the lobster back out with a mask

![Mask editing mode, with everything outside the lobster tinted blue](09b-mask.webp)

1. [[Cmd]]-click the `Shadow` thumbnail to load the outline you saved.
2. Click `Clay`, then click **Add Mask**. The selection becomes the mask, and everything it hides turns blue while you're editing it.
3. Click another layer's name to leave mask editing. The blue and the streaky background both disappear.

## Drop the shadow on the wall

![The grey clay lobster on the red wall over the cream masthead, with a soft dark red shadow down and to the right](09c-shadow.webp)

1. Click `Feelers`. Run **Gaussian Blur…** with **Radius** `2`, then turn on a **Drop Shadow** effect: **Offset X** `5`, **Offset Y** `9`, **Blur** `10`, **Opacity** `60`, black. It lifts the feelers off the claws.
2. [[Cmd]]-click the `Feelers` thumbnail, click `Shadow` and fill with `#2A0408`, so the feelers cast a shadow too. Press [[Cmd+D]].
3. Run **Gaussian Blur…** on `Shadow` with **Radius** `26`.
4. With the **Move** tool, nudge it `26` px right and `40` px down.
5. Set its **Blend** to **Multiply** in the effects drawer, and its opacity to **50 %**.

## Bend the greys into chrome

![The Curves adjustment on the Liquid Metal group with a wave-shaped curve, and the lobster now banded like polished steel](10-curves-wave.webp)

This is the moment it turns to metal.

1. Click the ✦ button on the `Liquid Metal` row, click **Add Adjustment** and choose **Curves**.
2. Drag the left end of the line up a little, to about 10 % of the height, and the right end down to a bit over half.
3. Click to add five points, alternating high and low: up to just over half at 12 % across, down to a tenth at 26 %, up to four fifths at 45 %, down to a third at 60 %, and almost to the top at 74 %.

A straight line would leave the greys alone. A wave sends neighbouring greys to opposite ends of the scale, so one smooth slope becomes a stripe of light, a stripe of dark and a stripe of light again. That's what a curved mirror does.

> **Tip:** Drag the points around and watch the lobster. Deeper dips make harder, shinier metal. Shallow ones look like brushed aluminium.

## Tint the metal

![The Gradient Map adjustment with six stops from oxblood through slate to white, and the lobster in cool silver with dark red reflections](11-gradient-map.webp)

1. Collapse **Curves**, click **Add Adjustment** again and choose **Gradient Map**.
2. Set the left stop to `#12060A` and the right one to `#FFFFFF`.
3. Click the bar to add four more: `#50161A` at 20 %, `#6E7688` at 38 %, `#C3CBD8` at 60 % and `#F4F6FA` at 80 %.

The darks pick up the red of the wall, and the midtones go cool and silvery. Because both adjustments belong to the group, the clay underneath is untouched. You can still paint on it and watch the chrome follow your brush.

## Copy the chrome to the feelers

![The feelers and eyes in the same silver chrome as the body, with the Liquid Feelers adjustments listing Curves and Gradient Map](11b-paste-adjustments.webp)

1. At the bottom of the `Liquid Metal` panel, click **Copy adjustments**.
2. Open the ✦ panel on `Liquid Feelers` and click **Paste adjustments**.

## Select the L

![A marquee around the L of the masthead with a second marquee added over its foot](13a-select-L.webp)

Letting the lobster overlap the masthead is an old magazine trick, but the claw hides the foot of the L, and without its foot the word stops being MOLT. So put that one letter back in front.

1. Click `Masthead`. With the **Rectangular Marquee**, drag around the L and its drips, stopping before you reach the T.
2. Hold [[Shift]] and drag a second box over the end of the L's foot, below the T's left arm.
3. Press [[Cmd+C]].

## Bring it in front of the claw

![The L now sits in front of the right claw, which still passes in front of the T](13-front-L.webp)

1. Collapse `Liquid Feelers`, click its row, press [[Cmd+D]] and then [[Cmd+V]]. The L lands in exactly the same place, above the lobster. Rename it `Front L`.
2. Give it a **Drop Shadow**: **Offset X** `6`, **Offset Y** `12`, **Blur** `20`, **Opacity** `45`, `#2A0408`.

The claw now goes behind the L and in front of the T, as if it were climbing through the word.

## Cut out a real lemon

![A photo of half a lemon on white at the top left of the page, with the white background selected by the Magic Wand](14b-lemon-wand.webp)

One real thing on the page makes everything else look more like metal.

1. Drag in the lemon photo, name the layer `Lemon` and press [[Cmd+D]].
2. Pick the **Magic Wand** with **Tolerance** `24` and click the white background.
3. Choose **Select → Grow…** with `2`, so the selection eats the pale fringe. Press **Delete**, then [[Cmd+D]].
4. Run **Filter → Hue/Saturation…** with **Saturation** `28`, then **Brightness/Contrast…** with `5` and `10`, so the lemon looks fresh next to the red.

## Seat the lemon in the corner

![The half lemon in the bottom left corner, tilted anticlockwise with its rotation handle](14c-lemon-rotate.webp)

1. [[Cmd]]-click the `Lemon` thumbnail. With the **Move** tool, [[Cmd]]-drag a corner until the lemon is about 350 px wide.
2. Press [[Enter]] and [[Cmd+D]], then drag it into the bottom left corner, resting on both margins.
3. [[Cmd]]-click the thumbnail again and turn the lemon about 14° anticlockwise. Press [[Enter]] and [[Cmd+D]].
4. Add a **Drop Shadow**: **Offset X** `14`, **Offset Y** `24`, **Blur** `34`, **Opacity** `60`, `#2A0408`.

## Draw a barcode

![Close-up of a cream rectangle with dark vertical bars of different widths](15-barcode.webp)

1. Add a layer called `Barcode`. Drag a marquee about 180 × 115 px into the bottom right corner of the margins, fill it with `#FFECC4` and press [[Cmd+D]].
2. Zoom right in. With the **Pencil** in `#2A0408`, click near the top of the box and [[Shift]]-click lower down for a straight bar. Leave room for the digits underneath.
3. Repeat across the box, changing the Pencil's **Size** between `2` and `7` as you go. About twenty bars will do.

## Set the main cover line

![The word Lobster in cream to the left of the tail and Dinner in yellow lower down on the right, with a two-line deck under it](16-main-line.webp)

The two words sit on either side of the tail, one higher than the other, so your eye crosses the lobster to read them.

1. Click the `Barcode` layer before you start each new piece of text. If a text layer is selected, changing the font changes that text. In the **Text** panel, set **Letter spacing** back to `0`, because it still has the masthead's `-8`.
2. In **Abril Fatface** at **154**, type `Lobster` in `#FFECC4`. Nudge it to the left margin, clear of both the tail and the lemon.
3. Type `Dinner` in `#F6CE62` at the same size. Line its last letter up with the right margin, and drop it about 160 px lower than `Lobster`.
4. Under `Dinner`, set the deck in **DM Sans**, weight **500**, size **30**, in `#FFECC4`, with a **Line height** of `1.35`: *How a poor man's catch became / the fanciest thing on the table*. Line it up with the D.
5. Add the barcode digits in `#2A0408`, in **DM Sans**, weight **700**, size **17**. Leave as much space under them as there is beside the bars.

## Add the cover lines

![The complete cover with story lines at the left and right edges and a line of small capitals above the masthead](17-cover-lines.webp)

1. On the left, level with the lobster's arm, set `Butter, browned four ways` over three lines in **Abril Fatface**, size **54**, **Line height** `1.05`, in `#F6CE62`. Put a two-line deck under it in **DM Sans**, weight **500**, size **26**, **Line height** `1.35`, in `#FFECC4`: *A pan, a timer / and some nerve*.
2. On the right, a little lower, set `Knives worth the money` and its deck, *Six cooks, six blades, / one that isn't for sale*, in the same two styles. Keep both clear of the leg tips.
3. Above the masthead, set *FOOD, FIRE & THE TABLE* at the left margin and *ISSUE 14 • WINTER 2026 • $18* at the right, in `#FFECC4`. Use **DM Sans**, weight **700**, size **24**, with **Letter spacing** `2`. Make sure both sit on the same baseline.
4. Turn off **View → Show Guides** and look at the edges. The M, `Butter`, `Lobster` and the lemon should share one line on the left, and the T, `Dinner` and the barcode one on the right.

Choose **File → Quick Export PNG** for the cover, and **File → Save Project** to keep the layers. The clay is still in there, so next month's issue could be a chrome crab.
