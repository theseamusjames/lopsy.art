---
title: Design a Neo-Pop Opal Jewelry Website Landing Page
description: Design a neo-pop landing page for a black-opal jewelry shop in Lopsy, with a glossy cartoon ring, a Voronoi harlequin opal and text on a wavy ribbon.
published: 2026-12-07 16:30
updated: 2026-12-07
level: Advanced
duration: 150
tags: website design, landing page, neo-pop, jewelry, voronoi, halftone, pen tool, text on path, layer effects, groups, transforms, typography
related: neo-pop-sushi-bar-website-landing-page, neo-pop-roller-disco-app-mockup, neo-pop-dandelion-zine-cover
cover: cover.jpg
coverAlt: Lopsy with the finished Opal Jubilee landing page on the canvas. A glossy gold cartoon ring set with a rainbow harlequin opal sits on a violet halftone hero next to a yellow OPAL JUBILEE headline, above an orange ribbon, three product cards on aqua and a dark footer, with the Layers panel open on the right
finished: finished-opal-jubilee.webp
finishedAlt: The finished Opal Jubilee landing page. A cream nav bar holds a small opal logo, the OPAL JUBILEE wordmark, four links and a dark BAG · 2 pill. The violet hero has a dot pattern that thickens towards the right, where a big tilted gold ring with an ink outline holds a black opal full of red, orange, yellow, green, blue and pink patches, a white gloss streak and three white sparkles with yellow halos. On the left, OPAL and JUBILEE are set in fat yellow letters with ink outlines and hot-pink shadows, above the line Black opal, worn loud., a short paragraph and two pill buttons. A wavy orange ribbon reads LIGHTNING RIDGE · HAND-CUT HARLEQUIN · RECYCLED 18K GOLD · SHIPS WORLDWIDE. Below, on aqua, THE DROP heads three cream cards with a small ring, a pair of opal studs and an opal pendant on a beaded chain, each with a tilted starburst price sticker. A dark footer has the logo, a newsletter field with a yellow JOIN button and small links
project: tutorials/neo-pop-opal-jewelry-website-landing-page/d9e97a8c0680/neo-pop-opal-jewelry-website-landing-page.lopsy
---

Neo-pop takes the flat colour and comic outlines of 1960s pop art and blows them up: candy colours that almost glow, thick ink lines around everything, glossy balloon highlights and stickers slapped on at an angle. That loudness suits jewelry that's loud already. Harlequin black opal has big, blocky patches of colour on a dark body, and it looks like stained glass that's been through a disco. In this tutorial you'll design the landing page for **Opal Jubilee**, a made-up opal jeweler, as a 1440 × 2000 px desktop comp.

Top to bottom, the page has a cream **nav bar**, a violet **hero** with a giant cartoon ring, a wavy **ribbon** of text, a product section called **The Drop** with three cards, and a dark **footer**. You'll draw the ring and its opal by hand, then copy the opal into the logo and the product shots.

Along the way you'll use:

- **guides**, the **Elliptical Marquee** with add and subtract, the **Lasso**, **Select → Grow** and **Ctrl/Cmd-click** to load a layer's shape as a selection
- **Filter → Halftone**, **Filter → Voronoi**, the **Gradient** tool and the **Multiply** blend mode
- the **Pen** tool, **Stroke Path** and text bound to a path
- the **Brush** with wide **Spacing** for beads, the **Pencil** with [[Shift]]-click lines and the **Shape** tool for pills and cards
- **Stroke**, **Inner Glow**, **Outer Glow** and **Drop Shadow** effects, copied and pasted between layers
- **groups**, **Edit → Copy Merged**, **Duplicate Layer**, scaling with [[Cmd]]-drag, rotating with the **Move** tool and **Rotate 90°**
- **Bagel Fat One**, **Space Grotesk** and **Rubik Mono One**

The palette:

- Cream `#FFF6E8`, ink `#17122B`
- Hero violet `#8B5CF6`, dot violet `#5B2FD6`
- Gold `#FFC23D`, deep gold `#D98A12`, gold shine `#FFF6D6`
- Butter `#FFE45C`, hot pink `#FF3FA4`, tangerine `#FF7A3D`, aqua `#3FE0C8`
- Opal body `#141B4D`, dome shadow `#0B0F33`
- Opal fire `#FF2D55` / `#FF8A1F` / `#FFE14D` / `#2EF29B` / `#1FC8FF` / `#3A5BFF` / `#B14DFF` / `#FF4FD8`

> **Tip:** Positions are written as `x, y` in document pixels. The status bar at the bottom of the window shows where the cursor is, so you can hover to find a spot. Key names are Mac keys: on Windows and Linux use Ctrl for Cmd. A new layer always lands just above the one you have selected, so each step tells you which layer to click first. Lopsy names a text layer after its words, so rename every layer, text included, to the name given in backticks by double-clicking it. Later steps refer to layers by those names.

## Set up the page and the guides

![A tall cream document with guides near both side edges, through the middle, and across the page at the nav, hero and footer lines](01-document-guides.webp)

Choose **File → New**, set the size to **1440 × 2000** px and click **Create**. Click the `Background` row, set the foreground colour to cream `#FFF6E8` and choose **Edit → Fill**.

Now drop the guides. Click the top ruler at **96**, **720** and **1344**: the outer two are the page margins and the middle one is the centre line. Then click the left ruler at **100** (the bottom of the nav bar), **1060** (the bottom of the hero) and **1680** (the top of the footer).

## Fill the hero and add a dot gradient

![The violet hero band with a darker radial gradient blooming from the right-hand side, still inside the marquee](02-hero-gradient.webp)

Double-click `Layer 1`'s name and rename it `Hero Violet`. Pick the **Rectangular Marquee** (**M**) and drag from just off the left edge on the **100** guide to just off the right edge on the **1060** guide. Set the foreground to violet `#8B5CF6` and choose **Edit → Fill**. Keep the selection.

Click **Add Layer** in the Layers panel and name the new layer `Hero Dots`. Pick the **Gradient** tool, set **Type** to **Radial** and click **Advanced…**. Make a two-stop gradient that runs from dot violet `#5B2FD6` at full opacity to the same colour at zero opacity, then click **Done**. Drag from about **1040, 560** (where the ring will go) out past the right edge of the page. The colour blooms from under the ring and fades out towards the headline. The marquee keeps it inside the hero.

## Turn the gradient into halftone dots

![The Halftone dialog with Dot Size 18 and Softness 0.4, previewing big violet dots over the hero](03-halftone-dots.webp)

With `Hero Dots` still selected, choose **Filter → Halftone…** and set:

- **Dot Size** `18`, **Density** `1`, **Angle** `45`, **Softness** `0.4`

Tick **Preview** to see the dots, click **Apply**, then press [[Cmd+D]] to deselect. The dots are biggest where the gradient was darkest and shrink away to nothing on the left, so the hero gets that printed comic-book look without any dots behind the headline.

## Cut the ring band from two ellipses

![A gold-ready ring-shaped marquee: a large ellipse with a slightly lower, smaller ellipse subtracted from it](04-band-marquee.webp)

Click **Add Layer** and name it `Ring Band`. Pick the **Elliptical Marquee** and drag from **780, 485** to **1280, 915**: an oval 500 px wide. Then hold [[Alt]] and drag a second, smaller oval from **848, 568** to **1212, 868** to cut the hole. The hole sits a little lower than the centre of the outer oval, so the band looks thicker at the bottom, as a ring seen from slightly above would.

Set the foreground to gold `#FFC23D`, choose **Edit → Fill** and press [[Cmd+D]].

## Build the bezel with prongs and a collar

![An oval bezel marquee over the top of the gold band, with four small prong ovals added around its rim](05-bezel-marquee.webp)

Click **Add Layer** and name it `Bezel`. This is the gold cup that will hold the stone. With the **Elliptical Marquee**, drag an oval from **848, 296** to **1212, 584**.

Now add four prongs. Hold [[Shift]] and drag a small oval about **44 × 52** px over the rim at each of the bezel's four diagonals: top-left, top-right, bottom-left and bottom-right. Each prong should sit half on and half off the edge. The marching ants merge everything into one lumpy outline, which is what you want. The bottom of the bezel overlaps the top of the band, and that overlap is what joins the two pieces.

Choose **Edit → Fill** (gold is still the foreground) and press [[Cmd+D]].

Click the **✦** button on the `Bezel` row to open the effects drawer and tick **Inner Glow**: **Size** `30`, **Opacity** `75`, colour deep gold `#D98A12`. It darkens the edges so the gold looks rounded. Click the **Copy effects** button at the top of the drawer, close it, then open the drawer on `Ring Band` and click **Paste effects**.

## Grow a smooth outline under the ring

![A marquee around both gold pieces, grown 6 px outward, with the Grow Selection dialog just applied](06-outline-grow.webp)

The **Stroke** effect draws a hard, aliased edge. That's fine for small things, but on a big curve like this it stair-steps. For the ring's outline you'll make a separate ink layer from a grown selection instead.

Click the `Hero Dots` row, then **Add Layer**, and name it `Ring Outline`. It sits under both gold layers. [[Cmd]]-click the `Ring Band` thumbnail to load its shape as a selection, then [[Cmd+Shift]]-click the `Bezel` thumbnail to add the bezel's shape. Choose **Select → Grow…**, enter `6` and click **Apply**.

Set the foreground to ink `#17122B`, choose **Edit → Fill** and press [[Cmd+D]].

## Outline the bezel and drop the shadow

![The gold ring with a smooth ink outline all round, a second outline separating the bezel from the band, and a hard dark shadow down and to the right](07-ring-outlines.webp)

On `Ring Outline`, open the effects drawer and tick **Drop Shadow**: **Offset X** `14`, **Offset Y** `14`, **Blur** `0`, **Spread** `0`, **Opacity** `100`, colour ink. One layer casts the whole ring's shadow.

Right now the bezel and band melt into one gold blob. Click `Ring Band`, then **Add Layer**, and name it `Bezel Outline`. It sits between the band and the bezel. [[Cmd]]-click the `Bezel` thumbnail, choose **Select → Grow…** `6` again, fill with ink and deselect. The bezel now overlaps the band with its own line.

## Paint the opal's fire

![The oval cabochon filled with overlapping round dabs of red, orange, yellow, green, cyan, blue, purple and pink](08-fire-dabs.webp)

Click `Bezel`, then **Add Layer**, and name it `Opal Body`. With the **Elliptical Marquee**, drag from **870, 318** to **1190, 562**, fill with opal body `#141B4D` and **keep the selection**. Give it a **Stroke** effect of **Width** `4` in ink.

Click **Add Layer** and name it `Opal Fire`. Fill the same selection with cyan `#1FC8FF`. Then press **B** for the **Brush**, open the **Brushes** panel and on the **Shape** tab set **Size** `78`, **Hardness** `100`. Scatter short drags all over the oval, changing the foreground between every few strokes to each of the eight fire colours in the palette. You want lots of overlapping blobs with no colour in big runs. The selection keeps the paint inside the stone.

## Shatter it into harlequin patches

![The Voronoi dialog set to 40 cells and an edge width of 3, previewing blocky patches of colour inside the oval](09-voronoi-harlequin.webp)

With the oval still selected, choose **Filter → Voronoi…** and set **Cells** `40`, **Edge Width** `3`, **Seed** `7`. Tick **Preview**: every cell takes the single colour under its centre, so the blobs turn into the big, angular patches of a harlequin opal, with thin dark lines between them. If two big patches of the same colour touch, try another **Seed**. When you like it, click **Apply** and press [[Cmd+D]].

**Cells** counts patches down the whole page height, not just the stone, so `40` gives patches about 50 px tall. A smaller number gives bigger patches.

## Give the stone a dome and a gloss

![A thin crescent marquee across the top-left of the opal, made by subtracting one oval from another](10-gloss-marquee.webp)

Click **Add Layer** and name it `Opal Dome`. [[Cmd]]-click the `Opal Body` thumbnail. With the **Gradient** tool, open **Advanced…** and make a radial gradient with three stops: white at **0** opacity on the left and dome shadow `#0B0F33` at full opacity on the right, then click the gradient bar a little past halfway to add a third stop and make it white at **0** opacity too. The middle of the stone stays clear and only the outer rim darkens. Drag from just above-left of the stone's centre to its bottom-right edge, deselect, and set the layer's blend mode to **Multiply** in the effects drawer. The rim darkens, so the stone looks domed.

Click **Add Layer** and name it `Opal Gloss`. With the **Elliptical Marquee**, drag an oval from **890, 338** to **1090, 442**, then hold [[Alt]] and drag a slightly lower, longer oval from **904, 356** to **1112, 464** to cut a crescent. Fill it with white. Add a small highlight dot too: drag an oval from **1108, 363** to **1136, 385** and fill it. Deselect and set the layer's opacity to **90** %.

## Add hard shine to the gold

![The finished opal with its patches, dome and gloss, and white specular streaks along the band and the bezel](11-gold-shine.webp)

Neo-pop gold reads like a balloon: a flat colour with a crisp white streak, not a soft airbrushed glow. Click `Bezel`, then **Add Layer**, and name it `Gold Shine`. It lands between the bezel and the stone.

Pick the **Brush** with **Size** `12` and **Hardness** `100`, set the foreground to gold shine `#FFF6D6`, and paint three short curved strokes that follow the metal:

- a long curved streak down the outer left side of the band
- a short one on the upper right of the band, beside the hole
- a short arc along the upper-left rim of the bezel

## Pop in three sparkles

![Three four-pointed white sparkles with ink outlines and yellow halos: one above the ring, one by its right side and one in the hole](12-sparkles.webp)

Click `Opal Gloss`, then **Add Layer**, and name it `Sparkles`. With the **Lasso**, draw a four-pointed star with pinched sides above the ring's right shoulder, about **90** px across, centred near **1262, 300**. Hold [[Shift]] and add a smaller one by the right side of the band near **1300, 610**, and another inside the ring's hole near **1000, 770**. Fill them with white and deselect.

Give the layer a **Stroke** of **Width** `5` in ink, then an **Outer Glow** with **Size** `7`, **Spread** `100`, **Opacity** `100` and colour butter `#FFE45C`. A Spread of 100 turns the soft glow into a hard yellow halo, which looks like a sticker.

## Group the ring and scale it up

![The ring and sparkles selected as one group, with the Move tool's transform box being dragged out from the bottom-left corner](13-ring-group-scale.webp)

Click `Sparkles`, then [[Shift]]-click `Ring Outline` to select everything from the sparkles down to the outline, and press [[Cmd+G]]. Rename the group `Ring`.

Press **V** for the **Move** tool. With a group selected and nothing marqueed, the transform box frames the whole group. Hold [[Cmd]] (so the ring keeps its shape) and drag the **bottom-left** corner handle a little down and to the left, until the ring is about **6** % bigger. The top-right corner stays pinned.

## Tilt the ring

![The ring group rotated about 9° anticlockwise, with the transform box tilted to match](14-ring-group-rotate.webp)

Still with the **Move** tool, hover just outside the top-right corner of the box until the cursor turns into a rotate arrow, then drag upwards to turn the ring about **9°** anticlockwise. Don't hold [[Cmd]] here: with Cmd held, rotation snaps to 15° steps. Press [[Esc]] to finish.

Notice that the shadows still fall down and to the right: effects are drawn after the transform, so the light doesn't rotate with the ring.

## Set the headline

![OPAL and JUBILEE in fat yellow letters with ink outlines and hot-pink offset shadows, and the effects drawer open on the Drop Shadow settings](15-headline-effects.webp)

Click `Hero Dots` so the type lands under the ring. Press **T** for the **Text** tool, choose **Bagel Fat One** in the font menu, set **Size** to `150` and the colour to butter `#FFE45C`. Click a little in from the left margin, about halfway down the hero, type `JUBILEE`, press [[Tab]] to commit, and rename the layer `Headline JUBILEE`. Click `Hero Dots` again, set **Size** to `240`, click near the top-left of the hero, type `OPAL`, press [[Tab]] and rename it `Headline OPAL`.

> **Tip:** Set JUBILEE first. If you click inside an existing text layer's box, Lopsy edits that text instead of starting a new layer, and OPAL's box is tall enough to reach down to where JUBILEE goes. Selecting a picture layer before you change the Size also matters: with a text layer selected, the options bar resizes *that* layer.

On `Headline OPAL`, add a **Stroke** of **Width** `9` in ink and a **Drop Shadow** of **12**, **12**, **Blur** `0`, **Spread** `0`, in hot pink `#FF3FA4`. Copy the effects and paste them onto `Headline JUBILEE`.

With the **Move** tool and the arrow keys, nudge each line so its ink outline touches the **96** guide. Leave about 38 px between the bottom of OPAL and the top of JUBILEE, with OPAL's letters starting about 100 px below the nav. Hold [[Shift]] to nudge 10 px at a time.

## Add the copy and the buttons

![The hero with Black opal, worn loud. in bold under the headline, three lines of body copy and two pill buttons: a dark SHOP THE DROP and a cream BOOK A FITTING, both with pink shadows](16-hero-copy-buttons.webp)

Click `Hero Dots` before each line. Set `Black opal, worn loud.` in **Space Grotesk** at `50`, ink, with the **Style** set to **Bold**, about **45** px below JUBILEE's pink shadow, and name it `Subhead`. Under it, set the body copy in **Space Grotesk** **Regular** at `27`, pressing [[Return]] for the line breaks, and name it `Hero Copy`:

`Harlequin opals from Lightning Ridge,` / `hand-cut and set in recycled gold.` / `Small batches. Big fire.`

Click `Hero Copy`, then **Add Layer**, and name it `Button Shop`. Press **U** for the **Shape** tool, set **Shape** to **Rectangle**, **Corner Radius** `40`, the fill swatch to ink and no stroke. Shapes draw from the centre, so press at **236, 845** and drag out to **376, 885** for a pill **280 × 80**. Click **Add Layer**, name it `Button Fitting`, change the fill to cream, add an ink stroke with **Width** `6`, and draw a **300 × 80** pill from **550, 845**. It starts on **400**, leaving a 24 px gap.

Give `Button Shop` a **Drop Shadow** of **8**, **8**, **Blur** `0` in hot pink, and copy it onto `Button Fitting`.

For the labels, use **Rubik Mono One** at `19`: `SHOP THE DROP` in butter (name it `Label Shop`) and `BOOK A FITTING` in ink (`Label Fitting`). Click somewhere empty to type each one, then use the **Move** tool and arrow keys to centre it on its pill. Both buttons end up with about 36–40 px of space either side of the words.

## Copy the opal into a logo mark

![A copy of the opal pasted into the nav bar and being scaled down with the Move tool's corner handle](17-logo-mark-scale.webp)

Click `Hero Copy`, then **Add Layer**, and name it `Nav Rule`. Press **N** for the **Pencil**, set **Size** `6` and ink, click the left edge of the page on the **100** guide, then [[Shift]]-click the right edge. You get a straight rule under the nav.

Now reuse the opal. With the **Elliptical Marquee**, drag an oval just inside the hero stone's outline and choose **Edit → Copy Merged** ([[Cmd+Shift+C]]). Copy Merged copies what you see, all the layers flattened, rather than one layer. Press [[Cmd+D]], click `Nav Rule` and press [[Cmd+V]]. The paste lands in place on a new layer. Rename it `Logo Mark`.

With the **Move** tool, hold [[Cmd]] and drag the bottom-right corner handle in until the stone is about **80** px wide. Then drag it into the left end of the nav, centred on **y 50** and starting at the **96** guide. Press [[Esc]] and give it a **Stroke** of `3` in ink.

## Fill in the nav bar

![The cream nav with the opal mark, OPAL JUBILEE in Bagel Fat One, four links and a dark BAG · 2 pill on the right margin](18-nav-bar.webp)

Click `Logo Mark` before each piece:

- `OPAL JUBILEE` (name it `Logo Type`) in **Bagel Fat One** at `40`, ink, just right of the mark and centred on it vertically
- `Shop       Custom       Stories       Visit` (seven spaces between words, named `Nav Links`) in **Space Grotesk** **Medium** at `23`, ink, centred vertically in the bar and a little right of the centre guide
- an **Add Layer** named `Bag Pill`: a **Shape** rectangle in ink with **Corner Radius** `24`, drawn from **1270, 50** out to **1344, 74**, so its right end sits on the margin
- `BAG · 2` (`Bag Label`) in **Rubik Mono One** at `17`, butter, centred on the pill

## Draw a wavy ribbon with the Pen

![The Pen tool's blue path running in a gentle S across the bottom of the hero, with long horizontal handles on each anchor](19-ribbon-pen-path.webp)

Click the arrow on the `Ring` group's row to collapse it, then click the group and **Add Layer**. With a collapsed group selected, the new layer goes above the group, not inside it. Name it `Ribbon Edge`.

Press **P** for the **Pen** tool, set **Stroke** to `50` and the foreground to ink. Place four anchors from left to right, and for each one press and drag **170** px straight to the right to pull out smooth handles:

- **-40, 1006** (just off the left edge)
- **450, 958**
- **960, 1034**
- **1480, 972** (just off the right edge)

The path rises, dips under the ring and rises again. Press [[Return]] to save the path and stroke it 50 px wide in ink. Give `Ribbon Edge` a **Drop Shadow** of **8**, **8**, **Blur** `0` in ink.

## Fill the ribbon with Stroke Path

![The Stroke Path dialog set to 38 px in the foreground colour, over the ink ribbon edge](20-stroke-path.webp)

Click **Add Layer** and name it `Ribbon`. Set the foreground to tangerine `#FF7A3D`. Open the **Paths** panel from the right-hand toolbar, make sure `Path 1` is selected, click **Stroke Path**, enter `38` and click **Stroke**. The narrower tangerine stroke sits right on top of the ink one, leaving a smooth 6 px ink border on each side.

## Run text along the ribbon

![The words LIGHTNING RIDGE · HAND-CUT HARLEQUIN · RECYCLED 18K GOLD · SHIPS WORLDWIDE · following the curve of the orange ribbon](21-text-on-path.webp)

Click `Ribbon`, press **T**, and set **Rubik Mono One** at `22` in ink. Click on an empty part of the cream page below the hero and type:

`LIGHTNING RIDGE · HAND-CUT HARLEQUIN · RECYCLED 18K GOLD · SHIPS WORLDWIDE ·`

Press [[Tab]] and name the layer `Ribbon Text`. With it still selected, choose `Path 1` in the options bar's **Path** menu and set **Align** to **Center**. Each letter turns to follow the curve.

The letters sit on the path, so they ride in the top half of the band. Switch to the **Move** tool and press the down arrow **8** times to drop them into the middle. Path text keeps that offset. Finally, click `Path 1` in the Paths panel again to deselect it, so its blue line stops showing.

## Clear the hero below the ribbon

![A lasso selection that runs along the middle of the ribbon and wraps around the hero below it](22-lasso-under-ribbon.webp)

The hero's straight bottom edge pokes out under the ribbon on the left. Click `Hero Violet`, pick the **Lasso** and trace along the middle of the ribbon from off the left edge to off the right edge, then come back underneath, below the hero. The ribbon hides the cut, so you only need to stay inside its band. Press [[Delete]]. Click `Hero Dots`, press [[Delete]] again, then deselect.

Click `Background`, then **Add Layer**, and name it `Drop Aqua`. Drag a rectangular marquee from just off the left edge at **y 960** to just off the right edge on the **1680** guide, fill it with aqua `#3FE0C8` and deselect. Now the ribbon is the border between violet and aqua.

## Title the product section

![THE DROP in yellow outlined letters with pink shadows on aqua, and No. 07 — six stones, then they’re gone. right-aligned on the same baseline](23-drop-title.webp)

Click `Drop Aqua`, press **T** and set **Align** to **Left**. Type `THE  DROP` with **two** spaces, because Bagel Fat One's word space is tight, in **Bagel Fat One** at `110`, butter, and name it `Drop Title`. Open `Headline OPAL`'s effects, copy them, and paste them onto the new layer. Move it so its outline touches the **96** guide and its letters start at **y 1120**, 80 px below the ribbon.

Click `Drop Aqua` again and type `No. 07 — six stones, then they’re gone.` in **Space Grotesk** at `28`, ink. Name it `Drop Note`. Move it so its right edge is on the **1344** guide and its baseline lines up with the bottom of THE DROP.

## Lay out three cards

![Three cream cards with ink outlines, rounded corners and hard dark shadows sitting in a row on the aqua section](24-cards.webp)

Click `Drop Aqua`, then **Add Layer**, and name it `Card 1`. With the **Shape** tool set to **Rectangle**, a cream fill, an ink stroke of **Width** `6` and **Corner Radius** `28`, press at **286, 1415** and drag out to **473, 1587**. With its 6 px stroke, that's a **380 × 350** card starting at **96, 1240**. Add a **Drop Shadow** of **10**, **10**, **Blur** `0` in ink.

Press [[Cmd+J]] to duplicate it, rename the copy `Card 2`, and with the **Move** tool drag it **428** px to the right, so it starts at **x 524**. Duplicate again, rename it `Card 3` and drag it to **x 952**. The third card's shadow stops at **1342**, inside the margin.

## Put a small ring on the first card

![A shrunken copy of the hero ring sitting in the first card, with the transform handles still around it](25-small-ring.webp)

Click the `Ring` group and press [[Cmd+J]]. Duplicating a group copies everything inside it. Rename the copy `Ring Small`, expand it, click `Sparkles copy` and click **Delete Layer**: the product shot doesn't need sparkles.

Click `Ring Small`, then with the **Move** tool hold [[Cmd]] and drag the bottom-right corner handle in until the ring is about **210** px tall. Drag it into the upper part of `Card 1`, centred near **272, 1366**, and press [[Esc]]. Because the outlines are pixels rather than effects, they shrink with the ring and stay in proportion.

## Make a pair of studs

![A pasted opal on the second card with a gold rim, ink edge and shadow, being rotated a little with the corner rotate handle](26-stud-rotate.webp)

Marquee the hero stone again and choose **Edit → Copy Merged**. Deselect, click `Card 2` and paste. Rename the layer `Stud Left`. The pasted pixels come in selected, with the **Move** tool active, so the handles are already there. [[Cmd]]-drag a corner handle until the stone is **112** px wide and drag it to about **646, 1380**. Press [[Esc]].

Give it three effects. A gold bezel is easy to fake with effects stacked outside the stone:

- **Stroke**: **Width** `8`, gold, position **outside**
- **Outer Glow**: **Size** `5`, **Spread** `100`, **Opacity** `100`, ink. It starts at the edge of the stroke, so it outlines the gold.
- **Drop Shadow**: **8**, **8**, **Blur** `0`, ink

A single picture layer only gets transform handles from a selection, so [[Cmd]]-click its thumbnail to select it again, then turn it about **14°** anticlockwise with the rotate handle (no [[Cmd]], or it snaps to 15° steps). Press [[Esc]].

## Duplicate the second stud

![Two matching opal studs side by side in the second card, both tilted the same way with their gloss at the top left](27-studs.webp)

Press [[Cmd+J]], rename the copy `Stud Right` and drag it **168** px to the right. Keep both studs tilted the same way so their gloss highlights agree on where the light comes from. If you flip one to make a mirror pair, its highlight jumps to the other side.

## String a pendant on a beaded chain

![An upright opal pendant on a small gold loop, hanging from a sagging chain of gold beads that runs across the top of the third card](28-pendant.webp)

Click `Card 3`, then **Add Layer**, and name it `Pendant Chain`. Press **B**, open the **Brushes** panel and on the **Shape** tab set **Size** `11`, **Hardness** `100` and **Spacing** `135`. Spacing above 100 % pulls the dabs apart into separate beads. Set the foreground to gold. Click near the top-left corner of the card at about **974, 1244**, then [[Shift]]-click a row of points along a gentle sag that dips to about **y 1306** in the middle and rises to the top-right corner at **1310, 1244**. Add a **Stroke** of `3` in ink.

Click **Add Layer** and name it `Pendant Bail`. Draw a small **Shape** ellipse with no fill and a gold stroke of `8`, from **1142, 1316** out **14 × 18**, so the chain runs through its top. Add an ink **Stroke** effect of `3`.

For the stone, Copy Merged the hero opal again, click `Pendant Bail` and paste. Rename the layer `Pendant Stone`. With the **Move** tool, click **Rotate 90° CW** in the options bar to stand it upright, press [[Esc]], then [[Cmd]]-click its thumbnail, scale it to **104** px wide and hang it just below the bail, centred on **x 1142**. Copy the effects from `Stud Left` and paste them here.

## Name the products

![Each card now has a bold product name and a small detail line at the bottom: Harlequin Ring, Fire Studs and Drop Pendant](29-card-type.webp)

For each card, click the card's layer first, then type in an empty spot below the cards and move the text into place. That way the click never lands inside another text layer. Use **Space Grotesk**, ink:

- names in **Bold** at `30`: `Harlequin Ring`, `Fire Studs`, `Drop Pendant` (named `Name 1` to `Name 3`)
- details in **Regular** at `20`: `18k gold  ·  one of one`, `Pair  ·  9 × 7 mm stones`, `Black opal  ·  45 cm chain` (named `Detail 1` to `Detail 3`)

Line them up 30 px in from each card's left edge, with the name about 30 px below the product art and the detail line just under it, leaving roughly the same space below the detail as there is beside it.

## Draw the price stickers

![A hot-pink fourteen-point starburst drawn over the top-right corner of the first card](30-sticker-star.webp)

Click `Name 1`, then **Add Layer**, and name it `Sticker 1`. With the **Lasso**, draw a starburst about **90** px across over the card's top-right corner, about 60 px in from its right edge. There's no star shape, so drag a zigzag around an imaginary circle, out to a point and back in, fourteen times. Stickers look hand-cut, so it doesn't need to be even. Fill it with hot pink.

Make the other two the same way: `Sticker 2`, a butter burst on card 2 (click `Name 2` first), and `Sticker 3`, a hot-pink one on card 3. For card 3, click `Pendant Stone` first, so the sticker sits above the bead chain rather than under it.

Type the prices in **Space Grotesk** **Bold** at `26`, one per card and each named after its sticker: `$1,280` (`Price 1`) in cream, `$640` (`Price 2`) in ink so it reads on butter, and `$890` (`Price 3`) in cream. Space Grotesk's narrow comma keeps "$1,280" tight in a way a monospace font won't.

Then [[Cmd]]-click each sticker's thumbnail and [[Cmd]]-drag a corner to make it **30** % bigger. Move it back onto its centre so the burst sits inside the card's right edge. Give `Sticker 1` a **Stroke** of `5` in ink and a **Drop Shadow** of **6**, **6**, **Blur** `0` in ink, and paste those effects onto the other two. Centre each price on its sticker with the arrow keys.

## Tilt each sticker with its price

![A close-up at 100 % of the three product cards: Sticker 1 and Price 1 are selected together in the Layers panel and framed by one transform box over the tilted pink $1,280 burst](31-sticker-rotate.webp)

Click `Sticker 1`, then [[Cmd]]-click `Price 1` so both are selected. With the **Move** tool and no marquee, one transform box frames both, and the text stays live text while it turns. Choose **View → Actual Size** to get in close, then drag the rotate handle to tilt them about **12°** anticlockwise (without [[Cmd]], which snaps to 15° steps) and press [[Esc]]. Do the same for card 2 (about **10°** clockwise) and card 3 (about **8°** anticlockwise). Mixing the directions makes the stickers look slapped on by hand.

## Finish the footer

![The dark footer with the opal mark and a yellow OPAL JUBILEE wordmark, a newsletter field outlined in yellow with a yellow JOIN button, a thin rule, and small links](32-footer.webp)

Click `Drop Aqua`, then **Add Layer**, and name it `Footer`. Marquee from the **1680** guide to the bottom of the page and fill it with ink.

Click `Logo Mark`, press [[Cmd+J]], rename the copy `Footer Mark` and drag it straight down so it's centred on **y 1776**. In the Layers panel, drag its row up above `Footer` so the footer doesn't hide it. Then click `Footer` before each piece:

- `OPAL JUBILEE` (`Footer Logo`) in **Bagel Fat One** at `56`, butter, just right of the mark and centred on it
- `Cut in Lightning Ridge. Worn everywhere.` (`Footer Tagline`) in **Space Grotesk** at `22`, cream, on the **96** guide about 30 px under the logo
- `Get first dibs on Drop No. 08` (`Newsletter Label`) in **Space Grotesk Bold** at `26`, cream, level with the top of the mark and lined up with the left end of the field below it
- an `Email Field`: a cream **Shape** rectangle with **Corner Radius** `32`, **400 × 64**, centred on **960, 1820**, with a **Stroke** effect of `3` in butter
- a `Join Button`: a butter rectangle with **Corner Radius** `32`, **156 × 64**, centred on **1262, 1820**, ending on the margin, with a hot-pink **Drop Shadow** of **6**, **6**, **Blur** `0`
- `you@email.com` in **Space Grotesk** at `22`, grey `#8A8399`, about 32 px in from the field's left end and centred vertically, and `JOIN` in **Rubik Mono One** at `20`, ink, centred on the button. Add both above the shapes (click `Join Button` first) or they'll be hidden underneath.

Click `Footer`, add a layer named `Footer Rule`, and draw a **2** px **Pencil** line in `#4A4266` from the **96** guide to the **1344** guide at **y 1906**. Below it, set `© 2026 Opal Jubilee Studio` on the left and `Instagram      TikTok      Shipping & returns      Care guide` against the right margin, both in **Space Grotesk** at `18` in `#B9B2CF`, on the same baseline.

Turn off **View → Show Guides**, save with **File → Save Project**, and export with **File → Quick Export PNG**.

> **Tip:** To sell a different stone, recolour the Voronoi patches: paint new fire colours on `Opal Fire` and run Voronoi again. Then redo the three Copy Merged steps for the logo and the cards. Everything else carries over.
