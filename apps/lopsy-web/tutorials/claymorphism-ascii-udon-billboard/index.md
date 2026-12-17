---
title: Make a Claymorphism Udon Billboard with ASCII Art
description: Build a puffy clay billboard for an udon shop in Lopsy, with noodles, steam and lettering made from Fill with ASCII and bent into waves with Liquify.
published: 2026-12-16 17:30
updated: 2026-12-16
level: Intermediate
duration: 150
tags: billboard, claymorphism, ascii art, fill with ascii, liquify, layer effects, gradients, pen tool, shape tool, text, line height, groups, transforms, food illustration
related: claymorphism-yogurt-zeppelin-poster, claymorphism-fishbowl-city-concept-art, ascii-art-dot-matrix-diner-menu, steampunk-ramen-billboard
cover: cover.jpg
coverAlt: Lopsy with the finished Nami Udon billboard open. A coral clay bowl of wavy noodles sits in front of a mint circle on the left, and NAMI UDON, Slurp the wave. and a mint EXIT 14 pill with a plum arrow fill the right. The Layers panel lists Grain and the Message, Bowl and Backdrop groups.
finished: finished-nami-udon-billboard.webp
finishedAlt: The finished Nami Udon billboard, a wide peach board patterned with faint tildes. On the left, a puffy coral bowl holds a pile of thick wavy udon made of fused ~ characters, with a soft-boiled egg, a scalloped naruto with a pink spiral, green scallion rings, a rounded nori sheet, two white steam plumes made of tildes, and two chopsticks lifting a pair of strands. The bowl's band reads NAMI ~ UDON in cream, and a ring of ASCII characters circles the mint disc behind it. On the right, NAMI UDON in chunky plum letters, Slurp the wave. in bold plum, a mint pill reading EXIT 14 and a long plum arrow lined with lilac > chevrons.
project: tutorials/claymorphism-ascii-udon-billboard/bdce902960a3/claymorphism-ascii-udon-billboard.lopsy
---

Claymorphism makes flat shapes look as if they were pressed out of soft modelling clay. Every shape is puffy and matte, lit from the top left, with a soft coloured shadow under it and a pale rim of light just inside its edge. Pastel colours and big rounded corners finish the look.

This tutorial builds a roadside billboard in that style for **Nami Udon**, an invented noodle shop. *Nami* is Japanese for "wave", so the board is full of tildes. Almost everything that isn't a plain shape comes from **Edit → Fill with ASCII…**, which fills a selection with typed characters as a live text layer:

- a tiled `~` wallpaper behind everything
- a traced ring of `| / \ _` characters around the backdrop circle
- the shop name repeated around the bowl
- the noodles: rows of `~` fused together and bent into waves
- green `o` scallions, white `~` steam and `>` chevrons on the exit arrow

A billboard is read in about five seconds from a moving car, so the copy is seven words: *NAMI UDON*, *Slurp the wave.* and *EXIT 14*. The board is 2400 × 700, the proportions of a standard 48 × 14 ft bulletin.

Along the way you'll use:

- **Fill with ASCII…** with all three orders (*Random*, *Repeat* and *Tile*), **Trace edges**, **Preview** and **Regenerate**
- the Text panel's **Line height** to squeeze rows of characters together, and the **Text** tool to edit a fill after it's made
- **Filter → Liquify…** (*Push Forward*) to bend characters into waves
- radial **gradients** inside selections, **Drop Shadow**, **Inner Glow** and **Stroke**, and **Copy effects** / **Paste effects**
- marquee add, subtract and intersect, the **Lasso**, the **Pen** tool with **Path to Selection**, and **Select → Shrink** / **Grow**
- the **Shape** tool's rounded rectangles, rotation and scale handles, **Merge Down**, guides, groups and a group nudge

The palette:

- Peach board `#FFE4D2` → `#FFC2A6`, wallpaper tildes `#F6A98C`
- Mint `#D9FBEC` → `#A8E6CF` → `#72C4A6`, ring `#6FC4A4`
- Coral bowl `#FFB7A6` → `#FF7F6E` → `#D8524A`, band `#EF7466`
- Rim cream `#FFFFFF` → `#FFF2DC` → `#EEC9A0`, broth `#FFE0A0` → `#F5B85C` → `#D38A30`
- Noodles `#FFF6E6`, noodle shading `#E8B66A`, noodle shadow `#B9772E`
- Nori `#5C9A7E` → `#3F7A62` → `#285342`, scallions `#7CC58A` / `#C9ECC4`
- Yolk `#FFC24A` → `#F59A23` → `#D9741A`, naruto pink `#FF8FB1`
- Chopstick wood `#F8D9A8` → `#E4B06E` → `#B47A3A`
- Plum type `#8A4A80` → `#5A2A55`, lilac `#CDB8F5`, butter `#FFE08A`
- Clay shadow `#C9614F`

> **Tip:** Most shapes here get the same **clay shading**. Select the shape, pick the **Gradient** tool, set **Type** to **Radial** and click **Advanced…**. Give it three stops: the light colour at the left, the base colour in the middle and the dark colour at the right. Then drag from a point about a third of the way into the shape from its top-left corner to just past its bottom-right corner. The shape looks lit from the top left and rounds off into shadow at the bottom right. Steps that say "clay-shade it" mean this, with the three colours given.

> **Tip:** To fill a selection with a flat colour, set the foreground colour and choose **Edit → Fill**. The **Info** panel shows the pointer's position while you work, so you can find the places these steps mention. Positions are in canvas pixels, with 0, 0 at the top left.

> **Tip:** **Fill with ASCII** adds a new text layer named something like *ASCII Fill 1*, just above the layer that's selected. The steps ask you to rename each one (double-click its name), because later steps refer to them by name. To turn a text layer into ordinary pixels, click **Rasterize Layer**: the **T** button at the bottom of the Layers panel, which only appears while a text layer is selected.

> **Tip:** Ellipse and rectangle positions are given as the two corners of the marquee drag, top left first. **Snap to Guides** is on, so an edge you drag within a few pixels of a guide jumps onto it. If a circle comes out slightly squashed, undo and draw it again a little further from the guide.

## Make the board and its guides

![A wide 2400 by 700 canvas with a soft peach gradient from top to bottom and blue guides near each edge](01-peach-gradient-and-guides.webp)

Open [Lopsy](/). In the **New Document** dialog, set **Width** to `2400` and **Height** to `700` and click **Create**. Select the empty **Layer 1** and delete it with the trash button at the bottom of the Layers panel. Every step adds its own layers.

Add four guides by clicking on the rulers. Click the top ruler at `1100` and `2320` for two vertical guides: the type will hang off the first, and the second is the right margin. Click the left ruler at `80` and `620` for the top and bottom margins.

Select **Background**, pick the **Gradient** tool, set **Type** to **Linear** and open **Advanced…**. Make the left stop `#FFE4D2` and the right stop `#FFC2A6`. Drag from the top edge of the canvas straight down to the bottom edge.

## Fill the board with a tilde wallpaper

![The Fill with ASCII dialog with Space Mono, Size 34, a tilde and a space in Characters and Order set to Tile; the preview shows neat rows of faint tildes over the whole board](02-fill-with-ascii-wallpaper.webp)

Make sure nothing is selected ([[Cmd+D]]) and set the foreground colour to `#F6A98C`. With no selection, Fill with ASCII fills the whole document.

Choose **Edit → Fill with ASCII…**. Set **Font** to **Space Mono** and **Size** to `34`. In **Characters**, type a tilde followed by a space (`~ `). Set **Order** to **Tile** and tick **Preview**.

The three orders differ in where the string starts. *Random* picks a character from it for every position. *Repeat* runs it along the rows and carries on from wherever the last row stopped. *Tile* starts it again at the beginning of every row. Space Mono is a monospace font, so every character is the same width, and with *Tile* the tildes stack into neat columns, like wallpaper. Click **Apply** and rename the new layer `Wave Wallpaper`.

## Quiet the wallpaper and rasterize it

![The wallpaper at 45% opacity, now a faint texture on the peach board; the Layers panel shows Wave Wallpaper above Background](03-rasterized-wallpaper.webp)

Lower **Wave Wallpaper**'s opacity to `45%` so the pattern sits back behind everything else.

Then click **Rasterize Layer**. An ASCII fill is a text layer, and a click with the Text tool anywhere inside a text layer edits it. This one covers the whole board, so it would catch every Text tool click you make later. You won't need to edit these tildes again.

## Add a clay mint circle

![A mint circle on the left of the board, lit from the top left, with a soft coral shadow below and to the right](04-clay-mint-circle.webp)

Zoom in so the left third of the board fills the window: choose **View → Zoom In** ([[Cmd+=]]) until the zoom reads 100%, then hold [[Space]] and drag the left part of the board into the middle of the window. You'll build the circle and the whole bowl at this zoom.

Add a layer named `Mint Blob`. With the **Elliptical Marquee** ([[M]] until it shows the ellipse), drag a circle about 550 px across from `195, 70` to `745, 620`. The bowl will sit in front of its lower half.

Clay-shade it with `#D9FBEC`, `#A8E6CF` and `#72C4A6`, then deselect.

Open the layer's effects (the ✦ button on its row). Turn on **Drop Shadow** with colour `#C9614F`, **Offset X** `14`, **Offset Y** `22`, **Blur** `40` and **Opacity** `40`. Turn on **Inner Glow** in white with **Size** `22` and **Opacity** `60`. The glow is the pale rim that makes the circle look puffed up rather than painted.

## Select a ring around the circle

![A thin ring selection around the mint circle, open at the bottom where the bowl will go](05-ring-selection.webp)

Now make a ring of characters around the circle. With the Elliptical Marquee, drag a circle from about `149, 24` to `791, 666`, slightly bigger than the mint circle. Hold [[Alt]] and drag a second circle from `173, 48` to `767, 642` to subtract it. That leaves a ring about 24 px wide.

The bowl will hide the bottom of the ring, so switch to the **Rectangular Marquee** ([[M]] again), hold [[Alt]] and drag a rectangle from `100, 520` to `840, 690` to remove the lower part.

## Trace the ring with ASCII

![The Fill with ASCII dialog with Trace edges ticked; the preview draws the ring's edges with slashes, pipes and underscores, with tildes in between](06-trace-edges-halo.webp)

Set the foreground to `#6FC4A4` and open **Edit → Fill with ASCII…**. Choose **Space Mono**, **Size** `16`, Characters `~` and Order **Random**. Then tick **Trace edges**.

The fill lays its characters out on a grid of cells, one per character. With Trace edges on, every cell that the selection's edge cuts through gets a character that draws the edge: `|` for upright edges, `/` and `\` for slopes, and `_`, `-` or `"` for level ones. The two edges of the ring come out as an ASCII outline, with tildes in the cells between them. Click **Apply** and rename the layer `ASCII Halo`. Like the wallpaper, it's big enough to catch stray Text tool clicks, so click **Rasterize Layer**, then deselect.

## Float two clay balls

![A small butter-yellow ball and a smaller mint ball floating in the gap between the circle and the right side of the board](07-clay-balls.webp)

Add a layer named `Clay Balls`. Select a small circle from `976, 206` to `1024, 254` and clay-shade it with `#FFF6C8`, `#FFE08A` and `#E9B94E`. Select a smaller one from `1009, 384` to `1041, 416` and clay-shade it with the three mints. Deselect.

Give the layer a **Drop Shadow** (`#C9614F`, offset `8`, `12`, blur `18`, opacity `40`) and a white **Inner Glow** (size `10`, opacity `60`).

## Select the bowl

![Lopsy zoomed to 100% on the left side of the board, with a bowl-shaped selection: the lower half of a wide ellipse plus a trapezoid foot](08-bowl-selection.webp)

Add a layer named `Bowl Shadow`. Select a flat ellipse from `160, 662` to `820, 702`, along the bottom edge (it's fine to drag past the canvas). Fill it with `#D9826A` and deselect. Run **Filter → Gaussian Blur…** with **Radius** `16`, set the layer's blend mode to **Multiply** and its opacity to `60%`.

Add a layer named `Bowl Body`. Drag an ellipse from `105, 195` to `835, 665`. To keep only its lower half, switch to the **Rectangular Marquee**, hold [[Shift+Alt]] and drag from `80, 430` down past the bottom of the canvas. Shift+Alt intersects, so only the part inside both shapes stays selected. Finally, pick the **Lasso**, hold [[Shift]] and draw a trapezoid for the foot, centred under the bowl: from `345, 630` across to `595, 630`, down to `575, 684`, across to `365, 684` and back up.

## Shade the bowl

![The bowl shape filled with a coral clay gradient: light at the upper left, deep coral at the lower right, with a soft shadow on the board](09-clay-bowl-body.webp)

Clay-shade the selection with `#FFB7A6`, `#FF7F6E` and `#D8524A`, then deselect.

Add a **Drop Shadow** of `#C9614F` with **Offset X** `0`, **Offset Y** `20`, **Blur** `36` and **Opacity** `40`, and a white **Inner Glow** with **Size** `18` and **Opacity** `55`.

## Letter the band with a Repeat fill

![A band across the bowl filled with deeper coral, and the Fill with ASCII dialog previewing NAMI ~ UDON repeated along it in cream](10-repeat-band-lettering.webp)

[[Cmd]]-click **Bowl Body**'s thumbnail to select its pixels. With the **Rectangular Marquee**, hold [[Shift+Alt]] and drag from `70, 512` to `870, 552` to keep only a 40 px band across the bowl.

Add a layer named `Bowl Band` and fill the band with `#EF7466`. Keep the selection.

Set the foreground to `#FFF2DC` and open **Fill with ASCII…**. Choose **Bagel Fat One** at **Size** `26`. In Characters type `NAMI ~ UDON ~ `, with a space after the last tilde, and set **Order** to **Repeat**. *Repeat* runs the string along the row, so the band reads like a printed label. Click **Apply**, deselect, and rename the layer `Band Lettering`.

## Trim the last word with the Text tool

![The Text tool editing the band lettering, with the caret at the end of the line after the dangling partial word has been deleted](11-trim-band-text.webp)

The fill cuts the string off wherever the selection ends, so the line probably ends partway through a word, like `~ U`. Because an ASCII fill is ordinary text, you can fix it by hand.

Pick the **Text** tool ([[T]]) and click on the lettering. Press [[End]], then [[Backspace]] until the line ends on a complete word (*NAMI* or *UDON*). Click the ✓ beside the text to commit.

Switch to the **Move** tool ([[V]]) and use the arrow keys to centre the line on the band. Then click **Rasterize Layer** and choose **Layer → Merge Down** to merge the lettering into **Bowl Band**.

## Curve the band with Liquify

![The Liquify panel set to Push Forward, Brush Size 500, Pressure 60; the band now dips slightly in the middle, following the bowl's curve](12-curve-band-liquify.webp)

The band is straight, but the bowl is round. With **Bowl Band** selected, choose **Filter → Liquify…**. Set **Mode** to **Push Forward**, **Brush Size** to `500` and **Pressure** to `60`.

Press in the middle of the band and drag straight down about 16 px. The big brush pushes the middle down most and fades out towards the ends, so the band and its letters bow into a gentle curve. Click **Apply**.

## Add the rim, the broth and a sheet of nori

![A cream rim and a golden broth ellipse on top of the bowl, and a rounded dark green nori sheet being turned with the rotation handle](13-rim-broth-nori-rotate.webp)

Add a layer named `Bowl Rim`. Select an ellipse from `105, 366` to `835, 494` and clay-shade it with `#FFFFFF`, `#FFF2DC` and `#EEC9A0`. Add a layer named `Broth`, select a slightly smaller ellipse from `142, 386` to `798, 486`, and clay-shade it with `#FFE0A0`, `#F5B85C` and `#D38A30`.

Add a layer named `Nori`. Pick the **Shape** tool ([[U]]), set **Shape** to **Rectangle** and **Corner Radius** to `16`. A shape grows out from its centre, so press at `335, 330` and drag out until the sheet is about 124 × 176. [[Cmd]]-click its thumbnail and clay-shade it with `#5C9A7E`, `#3F7A62` and `#285342`.

With the pixels still selected, pick the **Move** tool and drag the round handle outside the top-right corner anticlockwise by about 12°, so the sheet leans left. Press [[Enter]] and deselect.

## Scale the nori down

![The nori sheet's transform box being dragged smaller from its top-left corner](14-scale-nori.webp)

The sheet is a little big. [[Cmd]]-click its thumbnail again. With the Move tool, hold [[Cmd]] and drag the top-left corner handle about 20 px in towards the middle. Cmd keeps the proportions. Press [[Enter]] and deselect.

Give **Nori** an **Inner Glow** of `#9FD6BC` (size `8`, opacity `50`) and a **Drop Shadow** of `#285342` (offset `6`, `10`, blur `12`, opacity `45`). Most of the sheet will end up behind the noodles, with its top sticking up out of the bowl.

## Fill two noodle strands

![A rectangle selection above the broth, with the Fill with ASCII dialog previewing two rows of fat cream tildes in Bagel Fat One](15-lifted-strand-fill.webp)

The chopsticks will lift two strands out of the bowl. Start them as two rows of characters lying on their side.

With **Nori** selected, drag a rectangle from `440, 222` to `710, 348`. Set the foreground to `#FFF6E6`. Open **Fill with ASCII…**, choose **Bagel Fat One** at **Size** `46` and type `~` in Characters. With only one character, the order makes no difference. Bagel Fat One isn't a monospace font, so instead of a grid of equal cells, each tilde takes only its own width and the row packs tightly. Click **Apply**, deselect, and rename the layer `Lifted Noodles`.

## Fuse the strands and turn them upright

![The two strands rotated to vertical, with the transform box and selection still showing, rising from the broth](16-turn-strands-upright.webp)

Open the **Text** panel and set **Line height** to `0.55`. That pulls the two rows together.

Now make the tildes look like noodles. Add a **Stroke** of `#FFF6E6`, **Width** `4`, on the outside: it fattens every tilde until each one touches its neighbours, so a row becomes one continuous lumpy rope. Add an **Inner Glow** of `#E8B66A` (size `5`, opacity `70`) for soft golden edges, and a **Drop Shadow** of `#B9772E` (offset `2`, `6`, blur `6`, opacity `60`).

Click **Rasterize Layer**. With the Move tool, nudge the strands until they're centred at about `575, 285`. [[Cmd]]-click the thumbnail, hold [[Cmd]] and drag the rotation handle through a quarter turn (Cmd snaps to 15° steps), so the strands hang straight down. Press [[Enter]] and deselect.

## Bend the strands with Liquify

![The Liquify panel with Push Forward at Brush Size 150; the two hanging strands now bend in a gentle S](17-bend-strands-liquify.webp)

Straight strands look like ladders. Open **Filter → Liquify…**, keep **Push Forward**, and set **Brush Size** to `150` and **Pressure** to `70`.

Press on the upper part of the strands (around `y 225`) and drag about 20 px to the right. Then press on the lower part (around `y 345`) and drag about 20 px to the left. Small, slow drags work best. The strands now sway in a gentle S. Click **Apply**.

## Fill the noodle pile

![A tall elliptical selection over the bowl and the Fill with ASCII dialog previewing loose rows of fat tildes](18-noodle-pile-fill.webp)

With **Lifted Noodles** selected, select a tall ellipse from `195, 270` to `745, 540`. It's taller than the pile will be, because the next step squeezes the rows together.

The foreground should still be `#FFF6E6`. Open **Fill with ASCII…** with the same settings: **Bagel Fat One**, **Size** `46`, Characters `~`, **Random**. Each row is as long as the ellipse is wide at that height, so the rows get shorter towards the top and bottom and the pile ends up domed. Click **Apply**, deselect, and rename the layer `Noodles`.

## Squeeze the rows into a pile

![The Noodles text layer with Line height set to 0.55 in the Text panel, the rows now packed into a low mound, before it's nudged down into the broth](19-squeeze-line-height.webp)

In the **Text** panel, set **Line height** to `0.55`. The rows close up into a mound. With the Move tool, nudge the pile so it sits in the broth, centred at about `470, 420`.

Give it the same look as the strands. Select **Lifted Noodles**, open its effects and click **Copy effects** in the drawer's header. Select **Noodles** and click **Paste effects**. Then click **Rasterize Layer**.

## Push the noodles into waves

![The Liquify panel with Push Forward at Brush Size 140; the rows of noodles now rise and fall in waves](20-noodle-waves-liquify.webp)

This is the "nami". Open **Filter → Liquify…** with **Push Forward**, **Brush Size** `140` and **Pressure** `80`.

Working from left to right across the middle of the pile, make five short drags about 110 px apart: up about 18 px at `x 260`, down at `x 370`, up at `x 480`, down at `x 590` and up at `x 690`. The rows now rise and fall together.

To stop them looking like one stiff sheet, make four more pushes of about 10 px along the lowest rows, halfway between the first ones: down at `x 315`, up at `x 425`, down at `x 535` and up at `x 645`. Click **Apply**.

## Add a front lip to the rim

![A crescent selection along the front edge of the rim, in front of the noodle pile](21-rim-front-lip.webp)

The noodles should sit *inside* the bowl, behind its front edge. With **Noodles** selected, add a layer named `Rim Front`.

Select the same ellipse as the rim, from `105, 366` to `835, 494`. Hold [[Alt]] and drag the broth's ellipse, from `142, 386` to `798, 486`, to cut out the middle. Then switch to the **Rectangular Marquee**, hold [[Shift+Alt]] and drag from `80, 436` to `860, 520` to keep only the front half. That leaves a crescent along the front of the rim. Clay-shade it with the rim colours (`#FFFFFF`, `#FFF2DC`, `#EEC9A0`) and deselect. The pile now tucks in behind the lip.

## Scatter scallions

![Three small elliptical selections over the noodles and the Fill with ASCII dialog previewing scattered green o characters](22-scallion-fill.webp)

With **Rim Front** selected, select three small clusters with the Elliptical Marquee, holding [[Shift]] to add each one after the first: `338, 366` to `462, 434`, then `466, 394` to `580, 456`, then `596, 420` to `690, 470`, just in front of where the naruto will sit.

Set the foreground to `#7CC58A` and open **Fill with ASCII…**. Choose **Bagel Fat One** at **Size** `26`. In Characters type `o` followed by two spaces. A space in the string leaves its spot empty, so with **Random** only about one spot in three gets an `o`. Click **Regenerate** (the circular arrows beside Preview, offered only for *Random*) until the rings land in loose clusters you like. Apply keeps exactly what the preview shows. Rename the layer `Scallions` and deselect.

## Give the scallions a pale edge

![Green ring scallions scattered on the noodles, each with a pale green outline and a small shadow](23-scallion-effects.webp)

Plain green rings look like beads. Add a **Stroke** of `#C9ECC4`, **Width** `2`, **Position** *outside*, so each `o` gets a pale green edge like a sliced scallion's skin, and a small **Drop Shadow** of `#4C8A55` (offset `1`, `3`, blur `3`, opacity `50`).

## Add a soft-boiled egg

![A halved egg with a jammy orange yolk on the left of the pile, being turned slightly with the rotation handle](24-soft-boiled-egg.webp)

With **Scallions** selected, add a layer named `Egg`. Select an ellipse from `224, 358` to `356, 450` and clay-shade it with `#FFFFFF`, `#FFF8EE` and `#E6D3BC`. Select the yolk from `252, 375` to `320, 427` and clay-shade it with `#FFC24A`, `#F59A23` and `#D9741A`. For the shine, select a tiny ellipse from `268, 388` to `284, 398`, fill it with white and deselect.

Give the egg a **Drop Shadow** of `#B9772E` (offset `4`, `10`, blur `12`, opacity `55`) so it casts onto the noodles, and a white **Inner Glow** (size `6`, opacity `60`). Then [[Cmd]]-click its thumbnail, pick the **Move** tool and drag the rotation handle anticlockwise by about 14° so the egg tilts. Press [[Enter]] and deselect.

## Make the naruto

![A scalloped white fish-cake slice on the right of the pile with a pink spiral brushed on it](25-naruto-spiral.webp)

Add a layer named `Naruto`. With the **Lasso**, draw an oval about 112 wide and 72 tall around `655, 400`, just right of the strands. Go round slowly and wobble the edge in and out about 14 times, so it has the scalloped rim of a real naruto slice. It doesn't need to be perfect. Clay-shade it with `#FFFFFF`, `#FFF6F8` and `#EBCFD9` and deselect.

Pick the **Brush** ([[B]]), set **Size** to `7` and the foreground to `#FF8FB1`. Starting at the centre, draw a spiral outwards for about two and a half turns, keeping it squashed to match the oval. Give the layer a **Drop Shadow** of `#B9772E` (offset `3`, `8`, blur `10`, opacity `50`) and a white **Inner Glow** (size `6`, opacity `60`).

## Draw a chopstick with the Pen

![A tapered chopstick outline drawn with the Pen tool, from the top of the strands up to the right](26-chopstick-pen-path.webp)

With **Naruto** selected, add a layer named `Chopsticks`. Real chopsticks taper, so draw each one with the **Pen** tool ([[P]]), clicking its corners.

Click just above the top of the left strand, at about `562, 148`, then out at about `872, 82` for one long side. For the rounded back end, press at about `877, 92` and drag a little to pull out a handle. Click at about `868, 102`, then back near the tip at about `563, 156`, and click the first point to close the path. The stick is about 9 px wide at the tip and 20 px at the end.

Open the **Paths** panel and click **Path to Selection**, then **Delete Path**.

## Shade the chopsticks

![Two wooden chopsticks pinching the strands, with a soft teal shadow cast onto the mint circle](27-chopsticks-shadow.webp)

Pick the **Gradient** tool, set it to **Linear** with stops `#F8D9A8`, `#E4B06E` and `#B47A3A`, and drag across the stick's width from its top edge to its bottom edge. Deselect.

Draw the second chopstick the same way, from a tip at about `570, 162` back to an end at about `890, 140`. Its tip nearly touches the first one, so the two pinch the strands. Turn it into a selection, shade it the same way and deselect.

Give **Chopsticks** a **Drop Shadow** of `#3F8F73` (offset `10`, `18`, blur `14`, opacity `35`), a cool shadow that reads on the mint, and a white **Inner Glow** (size `4`, opacity `50`).

## Draw two steam plumes

![Two narrow wavy lasso selections rising from the broth to near the top of the mint circle](28-steam-plume-selection.webp)

With **Chopsticks** selected, pick the **Lasso** and draw a narrow wavy plume rising from the broth. Start about 50 px wide at `x 440, y 370`, sway left and right as you go up, and taper to about 25 px wide near `y 100`. Hold [[Shift]] and draw a second plume just to its right, from `x 500, y 372` up to about `y 80`, swaying in step with the first. Keep both clear of the nori.

## Fill the steam with tildes

![The Fill with ASCII dialog previewing white tildes inside the two plumes](29-steam-fill.webp)

Set the foreground to white. Open **Fill with ASCII…**, choose **Bagel Fat One** at **Size** `26`, Characters `~`, **Random**, and click **Apply**. The plumes fill with rows of small white waves, two or three to a row. Deselect and rename the layer `Steam`.

## Make the steam show on mint

![The steam plumes with a warm peach shadow that separates the white tildes from the mint circle](30-steam-shadow.webp)

White on pale mint hardly shows. Set **Steam**'s opacity to `92%` and give it a tight **Drop Shadow** of `#E9A98F` (offset `2`, `3`, blur `2`, opacity `80`). The warm edge outlines every tilde.

## Set the headline

![The whole board fitted to the window, with NAMI UDON set in plum Bagel Fat One along the top of the type column](31-headline-type.webp)

Choose **View → Fit to Screen** ([[Cmd+0]]) to see the whole board again.

Select **Steam** and add an empty layer named `Exit Pill`. The pill comes later; for now it gives you an ordinary (non-text) layer to select before typing. If a text layer is selected, the Text tool's settings restyle that layer instead of the new one.

Pick the **Text** tool. Set the font to **Bagel Fat One**, the size to `210` and the foreground to `#5A2A55`. Click in the empty right half and type `NAMI UDON`, then commit. Rename the layer `Headline`. With the Move tool, place it so the N sits on the `1100` guide and the tops of the letters are at about `y 110`.

## Light the top of the letters

![The headline rasterized and selected, with a short linear gradient making the top of each letter a lighter plum](32-headline-highlight.webp)

Click **Rasterize Layer**, then [[Cmd]]-click the headline's thumbnail. Pick the **Gradient** tool, set it to **Linear** with `#8A4A80` at the left and `#5A2A55` at the right, and drag from the top of the letters straight down about 50 px. Past the end of the drag the gradient stays solid plum. The letters stay one plum with a lighter top, like clay catching the light. Deselect.

## Puff up the headline

![The headline with a thin pink inner rim and a soft warm shadow, reading as raised clay letters](33-headline-clay-effects.webp)

Give **Headline** an **Inner Glow** of `#C98AB8` (size `4`, opacity `45`) and a **Drop Shadow** of `#B85C47` (offset `6`, `12`, blur `16`, opacity `45`). Keep the glow small. A big blurry glow makes letters look out of focus from far away, not puffy.

## Set the tagline

![Slurp the wave. in bold plum Fredoka under the headline, its left edge on the guide](34-tagline.webp)

Select **Exit Pill** again, so typing doesn't restyle the headline. With the Text tool, choose **Fredoka**, set the weight to **Bold**, the size to `96` and the foreground to `#5A2A55`. Click in empty space and type `Slurp the wave.` Rename the layer `Tagline`.

Move it so the S sits on the `1100` guide and the top of the S is 64 px below the bottom of the headline, at about `y 328`. Bold matters here: thin strokes disappear when a board is read from a few hundred feet away.

## Seat EXIT 14 in a clay pill

![A mint clay pill under the tagline with EXIT 14 centred inside it in plum Bagel Fat One](35-exit-pill.webp)

Select **Exit Pill**, pick the **Text** tool and click in empty space below the tagline. Type `EXIT  14` (with two spaces, which opens up the gap a little) in **Bagel Fat One** at size `100`, plum. Rename it `Exit Text`.

Select **Exit Pill** and pick the **Shape** tool with **Rectangle** and **Corner Radius** `70`. The pill's centre is `1355, 550`, so press there and drag out until it spans from the `1100` guide to `x 1611` (in line with the end of NAMI above it) and from `y 480` to `y 620`. That puts its top 64 px below the bottom of the tagline's p. [[Cmd]]-click the thumbnail and clay-shade it with the three mints. Add a **Drop Shadow** of `#C9614F` (offset `8`, `14`, blur `22`, opacity `45`) and a white **Inner Glow** (size `14`, opacity `60`).

Select **Exit Text** and nudge it with the arrow keys until it sits in the middle of the pill, with even space to the left and right.

## Draw an arrow to the exit

![An arrow-shaped selection with rounded corners running from the pill to below the end of the headline](36-arrow-selection.webp)

Select **Exit Pill** and add a layer named `Arrow`. With the **Pen**, click these corners in order: `1665, 524`, `2107, 524`, `2107, 488`, the tip at `2217, 550`, `2107, 612`, `2107, 576` and `1665, 576`, then click the first point to close the path. The arrow is centred on the pill's middle line, and its tip ends exactly under the last N of the headline, so it lines up with the type above. Click **Path to Selection**, then **Delete Path**.

Choose **Select → Shrink…** with `8` px, then **Select → Grow…** with `8` px. Shrinking then growing rounds off the sharp corners, which suits the clay style.

Pick the **Gradient** tool, **Linear**, from `#8A4A80` to `#5A2A55`, and drag from the top of the arrow down about 40 px. Deselect.

## Line the arrow with ASCII chevrons

![A short rectangle selection inside the arrow's shaft and the Fill with ASCII dialog previewing a row of lilac > characters](37-ascii-chevrons.webp)

With the **Rectangular Marquee**, select a strip inside the shaft from `1695, 530` to `2087, 570`. Set the foreground to `#CDB8F5` and open **Fill with ASCII…**. Choose **Bagel Fat One** at **Size** `34`, type `>` followed by two spaces, and set **Order** to **Repeat**. The chevrons repeat evenly along the shaft and point the driver towards the exit. Click **Apply**, rename the layer `Chevrons`, and deselect.

## Finish the arrow

![The plum arrow with lilac chevrons and a soft shadow, beside the EXIT 14 pill](38-clay-arrow.webp)

Select **Arrow** and give it the same clay shadow as the pill (`#C9614F`, offset `8`, `14`, blur `22`, opacity `45`) and a white **Inner Glow** (size `6`, opacity `45`).

## Add a matte grain

![The finished board with a fine grain over everything; the Grain layer is selected at the top of the Layers panel](39-grain.webp)

Select the top layer and add a layer named `Grain`. Fill it with `#808080`, run **Filter → Add Noise…** with **Amount** `10` and **Mono**, and set the layer to **Overlay** at `40%`. Mid-grey disappears in Overlay, so only the speckle shows. It takes the digital smoothness off the clay.

## Group the board

![The Layers panel showing Grain at the top and the Message, Bowl and Backdrop groups](40-groups.webp)

Click **Exit Pill**, [[Shift]]-click **Headline** and choose **Layer → Group Layers**. Rename the group `Message`. Do the same from **Bowl Shadow** to **Steam** for a group named `Bowl`, and from **Wave Wallpaper** to **Clay Balls** for a group named `Backdrop`. **Grain** stays on top and **Background** at the bottom, outside the groups.

## Balance the bowl and export

![The Bowl group selected with the Move tool, its box around the whole bowl after it has been nudged up 40 px off the bottom edge](41-lift-bowl-group.webp)

Step back and look at the whole board. The bowl's foot ends only 16 px above the bottom edge, so the bowl looks as if it's sliding off, and its shadow is cut off. Grouping makes this an easy fix. Select the **Bowl** group, pick the **Move** tool and press [[Shift+Up]] four times. The whole bowl rises 40 px as one piece, along with its shadow, noodles, steam and chopsticks.

> **Tip:** To compare, press [[Cmd+Z]] four times to put the bowl back down and [[Cmd+Shift+Z]] four times to lift it again.

Choose **File → Quick Export PNG** for the image and **File → Save Project** to keep the layers. The scallions, the steam and the chevrons are still live text layers, so you can change their characters, colour or font later. Click into one with the Text tool, or restyle it in the Text panel.
