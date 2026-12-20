---
title: Design a Y2K Fiber-Optic Album Cover with Chrome Type
description: Make a bright Y2K album cover in Lopsy with a holographic CD, a fiber-optic lamp drawn with the Pen tool, glossy bubbles, sparkles and chrome type.
published: 2026-12-20 16:00
updated: 2026-12-20
level: Advanced
duration: 150
tags: album cover, y2k, frutiger aero, chrome text, holographic, pen tool, sunburst, halftone, custom brush, layer effects, layer masks, transforms, groups, typography
related: y2k-book-cover, y2k-restaurant-menu, liquid-metal-ouroboros-album-cover
cover: cover.jpg
coverAlt: Lopsy with the finished Fiber Optics album cover open. A holographic CD sits behind a glowing fiber-optic lamp in a bright blue sky, with glossy bubbles, white sparkles, a pink FEAT. PRISM KISS sticker and the chrome title FIBER OPTICS. The Layers panel lists the Title group with Title Chrome, FIBER OPTICS and Title Rim.
finished: fiber-optics-album-cover-finished.webp
finishedAlt: The finished Fiber Optics album cover by Aqua Halo. A cobalt-to-aqua sky has soft white light rays fanning out from the centre and a bank of white clouds along the bottom third. In the middle, a large holographic CD shimmers in pastel pink, yellow, mint and cyan, with two narrow white glints and a glowing frosted hub. In front of it a chrome fiber-optic lamp sprays dozens of thin strands that fade from white at the base through cyan and violet to hot pink, each ending in a small glowing bead. Six transparent soap bubbles and white four-point sparkles float around the disc. AQUA HALO and THE SECOND ALBUM sit in the top left. A tilted hot-pink pill sticker in the top right reads FEAT. PRISM KISS. Big rounded chrome letters reading FIBER OPTICS, outlined in navy with a thin white rim, fill the lower third. Below them a frosted pill reads 12 TRACKS, ENHANCED CD, HALO RECORDS 2000, between two navy hairlines, over fine aqua halftone dots.
project: tutorials/y2k-fiber-optic-album-cover/cc0a5940c342/y2k-fiber-optic-album-cover.lopsy
---

Around 2000, pop sleeves looked like the inside of a new computer: glossy plastic, liquid chrome lettering, bubbles, lens glare and endless blue skies. That bright side of Y2K, which people now call **Frutiger Aero**, is what this cover goes for. It's for an invented pop act, **Aqua Halo**, and their second album, **Fiber Optics**. The centrepiece is a 2000s bedroom classic: a fiber-optic lamp spraying coloured light, set in front of a holographic CD.

Everything is drawn in Lopsy. Along the way you'll use:

- the **Sunburst** filter for light rays and, with two-ray soft bursts, a holographic CD
- **layer masks** painted with gradients and the brush
- **Shift**-added elliptical marquees and **Gaussian Blur** for a cloud bank
- **Halftone** and **Invert** for a dot texture
- the **Pen** tool to draw and stroke 34 fibre strands, and **Path to Selection** for a chrome lamp base
- **Duplicate**, **Flip Horizontal** and a handle scale to double the fibres
- **copy and paste**, **Copy effects** and **Paste effects** to repeat a bubble
- **Define Brush** to turn a sparkle into a brush tip
- chrome type from a gradient clipped to the letters, with a duplicated text layer for a second outline
- the **Shape** tool for pill stickers, and a rotated **group**
- **group adjustments** (Saturation & Vibrance)

The document is **1600 × 1600 px**, a square CD sleeve.

The fonts are free Google Fonts:

- **Bagel Fat One** for the title
- **Krona One** for the artist name
- **Space Mono** (Bold) for the subtitle and the info line
- **Righteous** for the sticker

The palette:

- Sky `#0B2FA8` → `#2C86E6` → `#8EE0FF` → `#EEFBFF` → `#BDF0E6` → `#4FC7C0`
- Disc base `#D8C6FF`, holo bands `#FF8FD6`, `#8CF6FF`, `#FFF39A`, `#9CFFC4`
- Fibres `#FFFFFF` → `#E4FCFF` → `#62E6FF` → `#B98BFF` → `#FF5FCB`
- Fibre tips `#FF6FD2`, `#7FF1FF`, `#C79BFF`, `#FFF59C`
- Lamp chrome `#34446A` → `#E6F0FF` → `#FFFFFF` → `#8E9EC4` → `#26304E` → `#B6C5EA` → `#FFFFFF` → `#5E6E96`
- Title chrome `#FFFFFF` → `#CFE0FF` → `#7F95D8` → `#142060` → `#3A3F96` → `#A6DEFF` → `#F3E3FF` → `#FFFFFF`
- Navy ink `#16246E`, shadow navy `#0B1650`, lamp shadow `#1A2A6B`
- Sticker pink `#FF4FC4`, bubble rim `#FF9BE6`, glow cyan `#9FF3FF`

A few habits make the build easier:

- **New layers appear right above the selected layer.** Click the layer you want to build on before you click **Add Layer**, and rename layers as you go (double-click the name). Later steps refer to them by name.
- **⌘-click a thumbnail** in the Layers panel to select that layer's pixels. That's how the colour stays inside the fibres and the letters.
- **The sparkle icon** on a layer's row opens its effects drawer, which also holds the **Blend** mode. Click the percentage on a row to change the layer's opacity.
- **Filter dialogs open at their defaults every time.** When a step runs the same filter twice, type every value again.
- **Select a non-text layer before you start new text.** If a text layer is selected, changing the font or size restyles that layer instead. New text also takes the last **Letter spacing** you used, so check it in the Text panel.
- **Read the pointer position in the status bar.** The X and Y at the bottom left are in document pixels, so you can drag to the numbers in the steps.
- **Exact marquees.** With nothing selected, click once on the canvas with the Rectangular or Elliptical Marquee and type the corners (From X/Y, To X/Y). It's the easiest way to get the circles in this tutorial exactly where they belong.

## Set up the guides

![A blank white 1600 by 1600 document with vertical guides at 96, 800 and 1504 and horizontal guides at 96, 704 and 1504](01-guides.webp)

Create a **1600 × 1600** document. Click the top ruler at **96**, **800** and **1504** to drop the left margin, the centre line and the right margin. Click the left ruler at **96**, **704** and **1504**: the top margin, the centre of the CD and the bottom margin. Everything on the cover lines up with one of these.

## Paint the sky

![The Add Noise dialog with Amount 3 over a canvas filled with a sky gradient from deep cobalt at the top to pale aqua at the bottom](02-sky-gradient-noise.webp)

Select **Layer 1** and rename it `Sky`. Choose the **Gradient** tool, set **Type** to **Linear** and click **Advanced…**. Make six stops: `#0B2FA8` at the left, `#2C86E6` at about 34%, `#8EE0FF` at 60%, `#EEFBFF` at 76%, `#BDF0E6` at 88% and `#4FC7C0` at the right. Drag from the top edge of the canvas straight down to the bottom.

A long, smooth gradient can band. Run **Filter → Add Noise...** with an **Amount** of **3** to break it up. At this strength you won't see the grain, only smoother steps.

## Add a burst of light

![The Sunburst dialog previewing 32 soft white rays fanning out from just above the centre of the sky](03-sunburst-rays.webp)

Click **Add Layer** and name it `Light Rays`. Set the foreground to white and run **Filter → Sunburst...** with **Rays 32**, **Length 90**, **Width 38**, **Fade 85**, **Softness 40**, **Center Y 44** and **Jitter 35**. Center Y is a percentage of the height, so 44% lands on the 704 guide. Click **Apply**.

In the effects drawer set **Blend** to **Screen**, and set the layer's opacity to **30%**.

## Fade the rays at the edges

![The light rays fading out towards the corners, with a soft clear patch where they meet in the middle, and the rays layer's mask selected in the Layers panel](04-rays-mask.webp)

Click **Add Mask** at the bottom of the Layers panel. The new mask is selected for editing, so gradients and brush strokes now paint into it. Pick a **Radial** gradient with three stops: white at the left, white again at about 55%, and black at the right. Drag from the centre of the CD (800, 704) straight out past the right edge of the canvas, about 900 px. The rays stay full strength near the middle and melt away into the corners.

The rays all meet at one point, and that point will show through the hole in the CD as a busy little starburst. Take the **Brush** at **Size 300**, **Hardness 0**, with black as the foreground, and click once on (800, 704) to hide the rays there. Then click the **Light Rays** name to stop editing the mask.

## Rough out a cloud bank

![More than a dozen overlapping elliptical marquee outlines along the lower third of the canvas, plus two small ovals higher up](05-cloud-ovals.webp)

Add a layer called `Clouds`. With the **Elliptical Marquee**, drag a wide oval that hangs off the left edge at about y 1180. Hold [[Shift]] and keep dragging more ovals, so each one adds to the selection. Overlap them in a lumpy row along y 1100 to 1300, some 340 px wide and some 520. Let the end ones run off both edges, and add one long flat oval under the middle. Add two small ovals higher up, around (260, 990) and (1340, 950).

## Blur the clouds soft

![A soft white cloud bank across the lower third of the sky, with two small puffs above it](06-cloud-bank.webp)

Set the foreground to white, choose **Edit → Fill**, and press [[⌘D]]. Run **Filter → Gaussian Blur...** with a **Radius** of **24**, and set the layer's opacity to **90%**. The ovals melt into one soft cumulus bank, with no brush marks.

## Make halftone dots

![Black halftone dots over the bottom of the canvas, tiny near the clouds and growing until they merge along the bottom edge](07-halftone-dots.webp)

Add a layer called `Halftone Dots`. Draw a linear gradient from **white** to **black**, dragging from y **1150** straight down to the bottom edge. Run **Filter → Halftone...** with **Dot Size 18**, **Density 1**, **Angle 45** and **Softness 0.5**. Pure white prints no dots, so the dots grow from nothing into a dark band at the bottom.

## Fade the dots in

![Pale aqua dots showing only along the bottom of the cover, fading out towards the clouds](08-halftone-faded.webp)

Run **Filter → Invert** so the dots turn white. Set **Blend** to **Screen** and the opacity to **40%**. Then click **Add Mask** and drag a linear gradient from **black** at y **1300** down to **white** at y **1480**. The dots now rise gently out of the bottom edge instead of starting with a hard line. Click the **Halftone Dots** name to stop editing the mask.

## Start the CD

![A large lilac circle centred on the canvas with marching ants around it](09-disc-fill.webp)

Select **Halftone Dots** and add a layer called `Holo Disc`. With the Elliptical Marquee, hold [[⌘]] and drag a circle from (370, 274) to (1230, 1134): 860 px across, centred on the guide crossing at (800, 704). Fill it with `#D8C6FF` and keep the selection.

## Paint the holographic bands

![The Sunburst dialog with Rays 2 and Softness 100, previewing soft pink, cyan, yellow and mint wedges that turn around the centre of the disc](10-holographic-bursts.webp)

A CD's rainbow changes with the angle around the hole, and a two-ray Sunburst with full softness paints exactly that kind of wedge. With the selection still active, run **Filter → Sunburst...** four times. Each time use **Rays 2**, **Length 60**, **Width 42**, **Softness 100**, **Center Y 44** and **Opacity 85**, and change only the colour and **Rotation**:

1. Foreground `#FF8FD6`, Rotation **0**.
2. Foreground `#8CF6FF`, Rotation **45**.
3. Foreground `#FFF39A`, Rotation **90**.
4. Foreground `#9CFFC4`, Rotation **135**.

The later bursts cover most of the first pink one, so run a fifth burst in `#FF8FD6` with **Width 20**, **Rotation 67** and **Opacity 80** to bring a narrow pink band back.

## Add the CD glint

![The Sunburst dialog previewing two narrow white wedges on opposite sides of the disc](11-cd-glint.webp)

Real discs catch the light in two thin, opposite streaks. Set the foreground to white and run Sunburst once more with **Rays 2**, **Length 60**, **Width 7**, **Softness 100**, **Center Y 44**, **Rotation 30** and **Opacity 75**.

## Punch the centre hole

![The holographic disc with a clear 300 px hole in the middle, a thin white rim and a soft white glow around its edge](12-disc-hole-glow.webp)

Draw a circle with a 150 px radius on the disc's centre, from (650, 554) to (950, 854). Press [[Delete]] to clear it, then [[⌘D]]. In the Holo Disc effects drawer, turn on **Outer Glow** (`#FFFFFF`, **Size 45**, **Opacity 55**) and **Stroke** (`#FFFFFF`, **Width 3**).

## Add a frosted hub ring

![A semi-transparent frosted white ring filling the hole, with a smaller clear hole at its centre](13-frosted-hub.webp)

Add a layer called `Disc Hub`. Select the same 300 px circle again, then hold [[Option]] and drag a 116 px circle on the same centre, from (742, 646) to (858, 762). Option subtracts it, leaving a ring.

Make a **Radial** gradient with four stops: white at **30%** opacity on the left, `#E9FBFF` at **55%** opacity at about 60%, white at **85%** opacity at 90%, and solid white on the right. Use the opacity strip under the colour picker for each stop. Drag from the centre of the disc out to the edge of the ring, 150 px, and press [[⌘D]]. The ring reads as the clear plastic hub of a real disc.

## Light the core

![A bright white glow at the bottom of the disc where the lamp will stand, and a second glow filling the frosted hub](14-core-glow.webp)

Add a layer called `Core Glow`. The hottest point of a fiber-optic lamp is where the strands leave the base. Make a radial gradient: solid white, then `#E8FDFF` at **90%** opacity at about 35%, then `#7FF6FF` at **35%** opacity at 70%, and fully transparent `#7FF6FF` at the right. Drag from (800, 930) out about 190 px.

Give the hub the same treatment so the centre of the disc glows instead of showing a dark hole. Make a second radial gradient on the same layer: solid white, `#F2FEFF` at **85%** opacity in the middle, and transparent `#BFF8FF` at the right. Drag from the disc's centre (800, 704) out **135 px**. Set the layer's **Blend** to **Screen**.

## Draw the first fibre with the Pen

![A single curved path rising from the lamp position and arching over to the right, with its anchor handle showing](15-pen-first-fibre.webp)

Add a layer called `Fibers`, set the foreground to white, choose the **Pen** tool and set **Stroke** to **3**.

Each fibre is a two-point curve. Press at the **tip** of the fibre, then drag up and in towards the centre line before you release. That pulls out a handle so the strand bulges up and then droops into its tip, like water from a fountain. Then click once at the **base**, (800, 1010). Press [[Enter]] to stroke the path in the foreground colour.

The first fibre's tip is on the left, at about (404, 788). For a tip out at the side like this one, drag the handle about 120 px in and 120 px up. For a tip near the top, drag it about 70 px straight up.

## Draw the rest of the fibres

![Thirty-four thin white fibres fanning out from one point at the bottom of the disc, spreading into a dome across the upper half](16-all-fibres.webp)

Repeat for **34** fibres, about one every 24 px along the arch. Work outwards from the top: tilt the handle gradually from straight up for the top tips to about 45° up and in for the side tips, and make it longer the lower the tip sits. Space their tips evenly around an arch, from about (404, 788) on the left, over the top near (800, 330), and down to about (1196, 788) on the right. Pull most tips 30–100 px in towards the lamp, some more than others, so they sit at different depths and don't form a neat semicircle. Start every strand within a few pixels of (800, 1010).

Each stroke adds a path to the Paths panel. You can leave them there.

## Double the fibres

![A second, smaller set of fibres selected with marching ants and squashed toward the base with the top scale handle](17-inner-fibres-scale.webp)

Press [[⌘J]] to duplicate the layer and name it `Fibers Inner`. ⌘-click its thumbnail, press [[V]] for the **Move** tool, click **Flip Horizontal** in the options bar, and press [[⌘D]]. The mirrored copy now falls between the original strands.

⌘-click the thumbnail again. Hold [[⌘]] and drag the **top middle** handle down by about 44% of the box's height, to about y 620. With ⌘ on an edge handle, both axes shrink evenly and the bottom edge stays pinned, so the copy still starts at the base. Press [[Enter]] and [[⌘D]], then [[⌘E]] to merge it into **Fibers**.

## Colour the fibres

![Every fibre filled with a radial gradient: white at the base, cyan in the middle and violet to hot pink at the tips](18-fibre-colour.webp)

⌘-click the **Fibers** thumbnail. Make a radial gradient with stops white, `#E4FCFF` at 30%, `#62E6FF` at 55%, `#B98BFF` at 76% and `#FF5FCB` at 92% and at the right. Drag from the base (800, 1010) straight up **560 px**. Because the selection is the strands themselves, only the fibres take the colour. Press [[⌘D]] and add an **Outer Glow** in `#BFF7FF` with **Size 8** and **Opacity 60**.

## Light the tips

![A small glowing bead in pink, cyan, white, violet or yellow at the end of every fibre](19-fibre-tips.webp)

Add a layer called `Fiber Tips`. Choose the **Brush** with **Hardness 85** and **Opacity 100**. Click once on the end of every fibre: **Size 16** on the long outer strands and **Size 12** on the inner ones. Cycle the colours as you go: `#FF6FD2`, `#7FF1FF`, white, `#C79BFF` and `#FFF59C`. Then add an **Outer Glow** in white with **Size 16**, **Spread 10** and **Opacity 85**.

## Add a contact shadow

![A soft dark oval on the clouds under where the lamp will stand](20-contact-shadow.webp)

Add a layer called `Lamp Shadow`. Draw an oval about 225 × 36 px centred at (800, 1180), from (688, 1162) to (912, 1198). Fill it with `#1A2A6B`, press [[⌘D]], blur it with a **Radius** of **10**, and set the opacity to **35%**. It's the shadow the lamp casts on the clouds.

## Draw the lamp base with the Pen

![A closed pen path in the shape of a cone with a rounded bottom, sitting over the base of the fibres](21-pen-lamp-base.webp)

Add a layer called `Lamp Base` and choose the Pen. Click at (772, 998) and (828, 998) for the narrow top, then at (910, 1148) for the bottom right corner. Press at (800, 1180) and drag left to about (735, 1180) to round the bottom, then click at (690, 1148). Click the first anchor to close the path.

## Fill it with chrome

![The cone filled with vertical chrome bands of white, steel blue and dark navy, with a soft inner glow on its edges](22-chrome-base.webp)

Open the **Paths** panel and click **Path to Selection**. Make a linear gradient with eight stops: `#34446A`, `#E6F0FF` at 16%, white at 30%, `#8E9EC4` at 44%, `#26304E` at 58%, `#B6C5EA` at 74%, white at 88% and `#5E6E96`. Drag across the cone from (690, 1090) to (910, 1090). The alternating light and dark bands read as polished metal. Press [[⌘D]] and add an **Inner Glow** in white with **Size 8** and **Opacity 70**.

## Polish the cap

![A small bright oval cap on top of the cone with a darker opening in its middle, outlined in white with a pale cyan glow](23-lamp-cap.webp)

Add a layer called `Lamp Cap`. Draw an oval 88 × 26 px centred at (800, 1000) and fill it with a linear gradient from white through `#9FB0D8` to `#E8F2FF`, dragging from its top edge to its bottom edge. Then select a 56 × 14 px oval in the middle of the cap and fill it with `#8FA0D8`, so the cap reads as an opening the fibres come out of. Press [[⌘D]], then add a white **Stroke** of **2** and an **Outer Glow** in `#CFFBFF` with **Size 14** and **Opacity 80**.

## Group the lamp and boost its colour

![The Fiber Lamp group's adjustment drawer with Saturation 10 and Vibrance 35](24-lamp-group-vibrance.webp)

Click **Lamp Cap**, then [[Shift]]-click **Holo Disc** to select everything from the disc up. Press [[⌘G]] and name the group `Fiber Lamp`. From now on you can move or hide the whole lamp in one go.

Click the sparkle icon on the group's row, click **Add Adjustment → Saturation & Vibrance**, and set **Saturation 10** and **Vibrance 35**. It lifts the holographic pastels without touching the sky.

## Blow a glossy bubble

![A transparent soap bubble on the left of the sky, with a pale cyan rim, a pink inner glow, a white window highlight and a small catchlight](25-glossy-bubble.webp)

Select **Halftone Dots** and add a layer called `Bubble`, so the bubbles sit behind the lamp. Draw a circle with a 95 px radius centred at (210, 600), from (115, 505) to (305, 695). Make a radial gradient that's almost clear in the middle: white at **4%** opacity, `#CFF7FF` at **12%** opacity at 62%, `#8FE6FF` at **50%** opacity at 86%, and white at **95%** opacity on the right. Drag it from the centre to the edge.

Press [[⌘D]]. Fill a small white oval in the top left of the bubble, about 48 × 30 px, for the window reflection. Click once with a hard 16 px white brush near the lower right for a catchlight. Add an **Inner Glow** in `#FF9BE6` with **Size 16** and **Opacity 60**: the thin pink film on the rim.

## Copy, paste and scale more bubbles

![A pasted copy of the bubble moved to the lower right and scaled down with the corner handle, with marching ants and transform handles around it](26-paste-scale-bubble.webp)

⌘-click the **Bubble** thumbnail, then press [[⌘C]] and [[⌘V]]. The copy pastes in place on a new layer with the Move tool active. Drag it to a new spot, then hold [[⌘]] and drag a corner handle to resize it. Press [[Enter]] and [[⌘D]], and rename the copy `Bubble 2`.

Make five copies in all, `Bubble 2` to `Bubble 6`, and keep the sizes and placement uneven so they don't mirror each other:

- radius 28 at (400, 290)
- radius 48 at (1390, 420)
- radius 72 at (1370, 1030)
- radius 36 at (120, 1010)
- radius 22 at (1488, 770)

## Copy the bubble's effects

![Six bubbles of different sizes around the disc, all with the pink inner glow, grouped as Bubbles in the Layers panel](27-bubbles-group.webp)

Pasting copies pixels, not effects, so the copies have no pink rim yet. Open the effects drawer on **Bubble** and click **Copy effects**. Open each copy's drawer and click **Paste effects**. Then [[⌘]]-click all six bubble layers, press [[⌘G]] and name the group `Bubbles`.

## Make a sparkle brush

![The Brush options bar showing the new four-point sparkle tip, with the first big sparkle stamped above the disc](28-sparkle-brush.webp)

Collapse the **Fiber Lamp** group with the arrow on its row, select the row and click **Add Layer**. With the group closed, the new layer lands just above it rather than inside it. Name it `Sparkles`.

Draw a four-point star in an empty spot with the **Lasso**: four long, thin points with sides that curve inwards, about 140 px tip to tip. Fill it with **black**. ⌘-click the thumbnail and choose **Edit → Define Brush...**. Brushes paint with dark pixels, which is why the star is black. Name it `Y2K Sparkle`. The new tip becomes the active brush. Press [[Delete]] and [[⌘D]] to clear the star off the layer.

## Stamp the sparkles

![Ten white four-point sparkles of different sizes scattered around the disc, each with a faint cyan glow](29-sparkles.webp)

With the **Brush** and white as the foreground, click once for each sparkle, changing **Size** between clicks from about **24** up to **80**. I used ten: big ones at (500, 280) and (1500, 600), mid ones at (330, 830), (140, 380) and (1080, 1120), and small ones scattered near the disc rim and the clouds. Keep them clear of the top right, where the sticker goes. Add an **Outer Glow** in `#9FF3FF` with **Size 18** and **Opacity 90**.

## Type the title

![The words FIBER OPTICS in white rounded Bagel Fat One letters across the lower third, centred on the canvas](30-title-type.webp)

With **Sparkles** still selected, choose the **Text** tool. Set the font to **Bagel Fat One**, **Size 190** and **Align** to **Center**. Click on the centre guide at y **1175** and type `FIBER  OPTICS` with **two** spaces, because one space in this font makes the words run together. Press [[Shift+Enter]] to commit.

Switch to the Move tool and nudge with the arrow keys ([[Shift]] moves 10 px) until the tops of the letters sit at y **1250** and the word is centred on the 800 guide.

## Outline the title twice

![The title outlined in thick navy with a thin white rim outside that and a soft navy drop shadow underneath](31-title-outline.webp)

Give **FIBER OPTICS** a **Stroke** in `#16246E`, **Width 19**, position **Outside**. It's thick on purpose: where letters nearly touch, as the E and R do, a thinner stroke leaves little pockets for the next outline to peek through.

A layer has only one Stroke, so the white rim goes on a copy. Press [[⌘J]], name the copy `Title Rim`, and change its Stroke to white at **Width 22**. Add a **Drop Shadow** in `#0B1650` with **Offset Y 14**, **Blur 12** and **Opacity 55**. Drag **Title Rim** below **FIBER OPTICS** in the Layers panel. The white stroke now shows only as a thin rim outside the navy one.

## Fill the letters with chrome

![The letters filled with a chrome gradient: white at the top, a dark navy horizon line across the middle, then pale blue and lilac below](32-title-chrome.webp)

Select **FIBER OPTICS** and ⌘-click its thumbnail, then click **Add Layer** and name the new layer `Title Chrome`. Make a linear gradient with eight stops: white, `#CFE0FF` at 30%, `#7F95D8` at 46%, `#142060` at 50%, `#3A3F96` at 56%, `#A6DEFF` at 72%, `#F3E3FF` at 88% and white. Drag from the top of the letters (y 1250) straight down to their bottom (y 1390).

The trick to Y2K chrome is the sudden dark horizon line just below the middle, like a reflection of the ground in a polished ball.

## Add a highlight line and group the title

![The chrome letters with a crisp thin white line across their upper third, and a Title group in the Layers panel](33-title-highlight.webp)

The selection is still active, so a hard line stays inside the letters. Take a white **Brush** at **Size 5**, **Hardness 100** and **Opacity 90**. Click just left of the F at y **1296**, then [[Shift]]-click just right of the S for a straight line. Press [[⌘D]] and add an **Inner Glow** in white with **Size 5** and **Opacity 80**.

Click **Title Chrome**, [[Shift]]-click **Title Rim**, press [[⌘G]] and name the group `Title`.

## Set the artist name

![AQUA HALO in wide white Krona One capitals in the top left corner, with THE SECOND ALBUM in small bold monospace underneath](34-artist-name.webp)

Select **Sparkles** so the next text is new. Set the Text tool to **Krona One**, **Size 46**, **Align Left**, click near (95, 83) and type `AQUA HALO`. Commit, then set **Letter spacing** to **14** in the Text panel. Nudge it so the top left of the A sits exactly on the 96 × 96 guide corner. Add a **Drop Shadow** in `#0B1650`, **Offset Y 4**, **Blur 8**, **Opacity 45**.

Select **Sparkles** again. Set the Text tool to **Space Mono**, **Bold**, **Size 22**, click at about (96, 142) and type `THE SECOND ALBUM`. Commit it and set **Letter spacing** to **6**. Nudge it so its left edge lines up with the A and its top is 20 px below the artist name. Give it a smaller drop shadow (**Offset Y 3**, **Blur 6**).

## Draw the sticker pill

![A hot pink pill with a white outline in the top right corner, and the Shape tool options set to Rectangle with Corner Radius 200](35-sticker-pill.webp)

Select **Sparkles** and add a layer called `Sticker Pill`. Choose the **Shape** tool and set **Shape** to **Rectangle** and **Corner Radius** to **200**. A radius that big is capped at half the height, which makes a pill. Click the **Fill** swatch and type `FF4FC4`. Click the dash next to **Stroke**, type `FFFFFF`, and set **Width** to **5**.

Shapes grow from the point you press. Press at (1330, 168) and drag to (1495, 210) for a 330 × 84 px pill. Add a **Drop Shadow** in `#0B1650` with **Offset Y 6**, **Blur 10** and **Opacity 45**.

## Letter and tilt the sticker

![The pink sticker reading FEAT. PRISM KISS in white, tilted up to the right and tucked into the top right margin](36-sticker-rotated.webp)

Select **Sparkles**, set the Text tool to **Righteous**, **Size 30**, **Align Center**, click on the pill's centre line at about (1330, 150) and type `FEAT. PRISM KISS`. Commit it and set its **Letter spacing** to **1**, because it will have picked up the 6 from the subtitle. Nudge it until it's centred in the pill, with about 30 px clear at each end. Drag it above **Sticker Pill** in the Layers panel.

Click the text layer, [[Shift]]-click **Sticker Pill**, press [[⌘G]] and name the group `Sticker`. With the group selected and the Move tool active, the handles frame both layers. Drag the top right rotation handle (the round one outside the corner) anticlockwise by about **8°**. The text rotates with the pill and stays editable. Finally, nudge the group with the arrow keys until the pill's right tip touches the 1504 guide and its top is level with the top of AQUA HALO.

## Add the info line

![A frosted white pill reading 12 TRACKS, ENHANCED CD, HALO RECORDS 2000 in navy monospace at the bottom, between two thin navy hairlines, with the halftone dots cleared behind it](37-info-line.webp)

Select **Sparkles** and add a layer called `Info Pill`. With the same Shape settings, set the fill and stroke to white and **Width** to **2**. Press at (800, 1480) and drag to (1230, 1504). Set the layer to **45%** opacity for a frosted look.

Select **Sparkles** and type `12 TRACKS  ✦  ENHANCED CD  ✦  HALO RECORDS 2000` in **Space Mono Bold 22**, colour `#16246E`, **Align Center**, **Letter spacing 3**. Nudge it to the centre of the pill and drag it above **Info Pill**.

Select **Halftone Dots** and take the **Eraser** at **Size 70**. Drag once along the pill to clear the dots behind it. Finally, select **Info Pill**, add a layer called `Hairlines`, and choose the **Pencil** at **Size 2** in `#16246E`. Click at (96, 1480) and [[Shift]]-click about 24 px short of the pill's left end. Then click 24 px past its right end and [[Shift]]-click at (1504, 1480).

## Export the cover

![Lopsy at fit-to-screen zoom showing the finished cover with the title group selected and its Title Chrome, FIBER OPTICS and Title Rim layers in the Layers panel](38-final-editor.webp)

Turn off **View → Show Guides** and take a last look at the spacing: the lamp's base should clear the title's outline by about 50 px, and the info pill should sit on the bottom margin. Choose **File → Quick Export PNG**, then save the project with **File → Save Project** so you can come back and change the sticker or the tracklist later.
