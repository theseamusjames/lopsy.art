---
title: Design a Maximalist Magazine Cover with a Masked Photo
description: Build a maximalist textile magazine cover in Lopsy, with woven borders, a masked alpaca photo in an arched window, symmetry rosettes and seated cover lines.
published: 2026-12-23 16:00
updated: 2026-12-23
level: Advanced
duration: 120
tags: maximalist, magazine cover, editorial, layer mask, magic wand, radial symmetry, pattern fill, define pattern, group adjustments, text, shape tool, transforms, groups, guides
related: maximalist-zine-cover, maximalist-absinthe-album-cover, mid-century-modern-nesting-season-magazine-cover
cover: cover.jpg
coverAlt: Lopsy with the finished Andean Yarns magazine cover open. A curly alpaca looks out of a gold-framed arched window on a magenta woven ground under a five-colour YARNS masthead, with the Layers panel on the right
finished: finished-andean-yarns-cover.webp
finishedAlt: The finished Andean Yarns cover. A cochineal-magenta page with a tone-on-tone diamond lattice is edged by green, saffron and violet woven bands and a dotted cream stitch line. Across the top, a strap line, the word ANDEAN in wide-spaced capitals between double gold rules, and a huge rounded YARNS with each letter in a different dye colour, outlined in ink with a hard shadow. Below, a curly alpaca's face fills a gold, cream and green arched window patterned with teal stepped crosses, with pink, gold and teal yarn pom-poms tied by its ears. Embroidered rosettes sit on the arch's corners, a gold 12-point seal reads FREE PULL-OUT PATTERN, the left column reads 37 PATTERNS TO KNIT THIS WINTER and Cochineal, indigo & q'olle above a violet MEET THE WEAVERS OF CHINCHERO box, a tilted gold tag reads +12 DYE RECIPES, and the footer holds three INSIDE lines, a price and a barcode
project: tutorials/maximalist-andean-yarns-magazine-cover/2cbf6715ba90/maximalist-andean-yarns-magazine-cover.lopsy
---

Maximalism is the opposite of a white-space cover: every surface carries
pattern, colour and ornament, and the skill is in keeping it readable. Andean
weaving suits it well. The striped *aguayo* carrying cloths, the stepped
*chakana* cross and the bright embroidered flowers of the Colca Valley all
pile colour on colour. In this tutorial you'll make the cover of a made-up
craft magazine, *Andean Yarns*, at 1200 × 1600 px:

- a cochineal ground with a woven lattice and striped side bands
- a five-colour masthead built from live text
- an alpaca photo cut out with the Magic Wand and masked into an arched window
- embroidered rosettes painted with radial symmetry, and yarn pom-poms
- a seal badge, a column of cover lines, a recipe tag and a barcode footer

Everything except the photo is drawn in Lopsy. The photo is
[Alpaca face](https://commons.wikimedia.org/wiki/File:Alpaca_face.jpg) by
Daniella00, a public domain image on Wikimedia Commons. Download it before you
start. Any front-on animal portrait on a dark background will also work.

Along the way you'll use:

- **Fibers**, **Halftone**, **Define Pattern** and **Fill with Pattern**
- the **Pencil** and **Brush** with [[Shift]]-click straight lines, and the brush **Spacing** setting
- copy, paste, **Merge Down**, **Flip Horizontal** and **Snap to Layers**
- live text with per-letter colours, letter spacing and layer effects
- the elliptical and rectangular marquees, **Select → Shrink**, **Grow**, **Feather** and **Inverse**
- the **Magic Wand**, **Add Mask**, and a gradient on a layer mask
- group adjustments (**Saturation & Vibrance**, **Contrast**, **Photo Filter**)
- **Radial Symmetry**, **Spray**, **Smudge** and **Dodge / Burn**
- the **Shape** tool's polygon, ellipse and rounded rectangle
- scale and rotate handles on selections, layers and whole groups, plus **Show Grid** snapping

The palette:

- Cochineal `#A3124A`, deep cochineal `#6E0B33`, pink `#F0568C`
- Saffron `#F5A81C`, marigold `#FFCF3F`, orange `#EE5A24`
- Turquoise `#4FD6C8` → `#1BA9A4` → `#0B5E63`
- Emerald `#1F8A4C`, violet `#4A2C8F`
- Cream `#F7ECD2`, ink `#1E1222`

Keep the **Info** panel handy. It shows the pointer's position in document
pixels, and every placement below is given in those coordinates.

> **Note:** Shortcuts are written for a Mac. On Windows or Linux use [[Ctrl]] wherever it says [[Cmd]].

## Dye the ground

![A 1200 by 1600 document filled with deep magenta, with fine vertical fibre streaks across it](01-dyed-ground.webp)

1. Choose **File → New**, set **Width** `1200` and **Height** `1600`, and click **Create**.
2. Click **Background**, set the foreground colour to `#A3124A` and choose **Edit → Fill**.
3. Click **Layer 1** and rename it `Warp Texture` (double-click the name). Run **Filter → Fibers…** with **Variance** `24` and **Strength** `40`. Fibers paints long vertical strands, like the warp threads on a loom.
4. Open the layer's effects drawer, set the blend mode to **Soft Light**, and set the layer's opacity to `55 %`. The strands now just shade the magenta.

## Weave a lattice over it

![The magenta ground crossed by a fine darker diamond lattice running at 45 degrees](02-lattice.webp)

1. Add a layer called `Lattice` above `Warp Texture`.
2. Pick the **Pencil**, set **Size** to `3` and the colour to `#6E0B33`.
3. Draw diagonal lines at 45° across the whole page, about 64 px apart: click on one edge, then hold [[Shift]] and click on the opposite edge to get a straight line. Do one set running down to the right, then a second set running down to the left, so they cross into diamonds. It's around 40 lines each way, so put some music on. Being a pixel off here and there won't show once the layer is blended.
4. Set the layer's blend mode to **Multiply** and its opacity to `45 %`. It's subtle, but it makes the ground feel woven rather than flat.

## Stripe the left band

![A narrow vertical band down the left edge with ink, saffron, cream, green and violet stripes, and a gold zigzag lattice at the top of the green stripe](03-band-stripes.webp)

The side bands copy an *aguayo*, the striped cloth used to carry babies and
market goods. Each stripe is a rectangle marquee filled with a colour.

1. Add a layer called `Band Left`.
2. With the **Rectangular Marquee**, select each stripe from the top of the page to the bottom and choose **Edit → Fill** in its colour. From left to right:
   - x `0–10` ink `#1E1222`
   - x `10–22` saffron `#F5A81C`
   - x `22–28` cream `#F7ECD2`
   - x `28–62` emerald `#1F8A4C`
   - x `62–68` cream
   - x `68–80` saffron
   - x `80–90` violet `#4A2C8F`
3. Press [[Cmd+D]] to deselect. Pick the **Pencil** at size `3` in marigold `#FFCF3F`. Draw a zigzag down the green stripe from the top, bouncing between x `31` and x `59` every 17 px: click the first point, then [[Shift]]-click each next corner. Stop at about y `408`.
4. Draw a second zigzag starting on the opposite side so the two cross into a chain of diamonds. Then switch to pink `#F0568C` and click a dot in the middle of each diamond.

## Copy the lattice down the band

![The left band finished, with the gold diamond chain running the full height of the green stripe](04-band-copied.webp)

Drawing 1600 px of zigzag by hand is slow. Draw it once and copy it instead.

1. Select the strip x `28–62`, y `0–408` with the Rectangular Marquee and press [[Cmd+C]], then [[Cmd+V]]. The paste lands in place on a new layer.
2. Move it down so it starts exactly where the original ends, at y `408`. Arrow keys are the precise way: [[Shift]]+↓ moves 10 px a press and ↓ moves 1 px. Watch the **Info** panel until the strip's top reads `408`.
3. Press [[Cmd+D]], then [[Cmd+E]] (**Merge Down**) to fold it back into `Band Left`.
4. Paste twice more and nudge the copies to y `816` and y `1224`, merging down each time, until the chain reaches the bottom.

## Mirror the band to the right edge

![The duplicated band being dragged to the right edge of the page, with pink alignment lines showing it snapping flush to the canvas edge](05-band-snap.webp)

1. Click **Duplicate Layer** at the bottom of the Layers panel and rename the copy `Band Right`.
2. Choose **Image → Flip Horizontal**, so the violet stripe faces into the page on this side too.
3. Turn on **View → Snap to Layers**. Without it the pink alignment lines still appear, but the layer doesn't snap, and it's easy to drop it a few pixels short.
4. Press **V** and drag the band to the right edge. When the pink line runs down the canvas edge, let go. It lands flush at x `1110–1199`.

## Drop the guides

![Blue guides marking the left text margin, the page centre, the right margin, and lines near the top, under the masthead and above the footer](06-guides.webp)

Click the top ruler to drop vertical guides at x `136` (the left edge of all
the cover lines), `600` (the centre) and `1080` (the right margin). Click the
left ruler to drop horizontal guides at y `56`, `400` and `1420` (the top of
the footer). Watch the **Info** panel so each click lands on the right
pixel.

## Set the masthead letter by letter

![YARNS in a fat rounded typeface across the top, with the A selected in the text editor and the first letter already saffron](07-yarns-letters.webp)

1. Click `Band Right` in the Layers panel first. With a text layer active, the Text tool's settings restyle that layer instead of the next one.
2. Pick the **Text** tool. Set the font to **Bagel Fat One**, **Size** `290`, **Align** **Center**, and the colour to cream.
3. Click on the centre guide near the top of the page and type `YARNS`.
4. Now colour each letter. Press **Home**, then [[Shift]]+→ to select the Y, and type `F5A81C` in the Color panel's hex field and press Enter. The text stays in edit mode, so press → to move past the letter, then do the same for each letter: A turquoise `#1BA9A4`, R stays cream, N marigold `#FFCF3F`, S emerald `#1F8A4C`.
5. Press **Tab** to commit. The glyphs should run from about x `136` to x `1064`, with their tops at about y `200`.

## Outline YARNS and add the kicker

![The finished masthead: a small gold strap line, ANDEAN in wide-spaced cream capitals between double gold rules, and YARNS outlined in ink with a hard shadow](08-masthead.webp)

1. With `YARNS` selected, open its effects. Turn on **Stroke** with **Width** `7` in ink, and **Drop Shadow** with **Offset X** `9`, **Offset Y** `11`, **Blur** `0` and **Opacity** `100` in ink. With zero blur the shadow is a solid offset copy, so the letters look like felt cut-outs stacked on the page.
2. Click `Band Right` again. Then, with the Text tool, set **Bricolage Grotesque**, weight **ExtraBold**, size `58`, cream, and click in an empty part of the page to type `ANDEAN`. Press **Tab**. In the **Text** panel, set **Letter spacing** to `34`. Then move it with the arrow keys until it's centred on the centre guide at about y `150`.
3. Do the same for the strap line `THE DYE ISSUE · No. 47 · WINTER 2026`: Bricolage Grotesque **SemiBold**, size `22`, marigold, letter spacing `5`, centred at about y `82`. Rename the layer `Strap`.
4. Add a layer called `Kicker Rules`. With the Pencil at size `3` in saffron, [[Shift]]-click two pairs of lines at y `144` and `156`. Run them from x `140` to about 26 px before the A, and from 26 px after the N to x `1060`.

## Select the arch

![A marching-ants selection in the shape of a tall arch: a circle on top merged with a rectangle below it](09-arch-marquee.webp)

The window is a semicircle on top of a rectangle. It's 600 px wide, centred
on x `744`, with a 36 px frame around it.

1. Click `Kicker Rules` and add a layer called `Arch Frame`.
2. Pick the **Elliptical Marquee**, hold [[Cmd]] for a circle, and drag from `408, 464` to `1080, 1136`. The right edge snaps to the 1080 guide.
3. Switch to the **Rectangular Marquee**, hold [[Shift]] to add, and drag from `408, 800` (the circle's middle) to `1080, 1400`. The two merge into an arch.

## Fill the frame in bands

![The arch filled with a thin ink edge, a wide saffron band, an ink line, a cream line and a green band, with a smaller arch selection inside](10-frame-bands.webp)

**Select → Shrink** keeps the arch shape while you step inward, so each band
is a fill and then a shrink.

1. Fill the selection with ink.
2. **Select → Shrink…** by `5` and fill with saffron `#F5A81C`.
3. Shrink by `14` and fill with ink. Shrink by `3` and fill with cream. Shrink by `8` and fill with emerald.
4. Shrink by `6` more. That's the window itself. Press **Delete** to clear it, then [[Cmd+D]].

## Light the window

![The arch's window filled with a glowing turquoise radial gradient and a soft halftone dot screen that gets bigger toward the corners](11-window-halftone.webp)

1. Click `Kicker Rules`, add a layer called `Window`, and select the window: an elliptical circle from `444, 500` to `1044, 1100`, plus a rectangle with [[Shift]] from `444, 800` to `1044, 1364`.
2. Pick the **Gradient** tool, set **Type** to **Radial**, and click **Advanced…** to set three stops: `#4FD6C8`, `#1BA9A4` at the middle and `#0B5E63`. Drag from just below the window's centre out toward its bottom-right corner.
3. Add a layer called `Halftone Dots`. In **Advanced…**, delete the middle stop and set the two that remain to white and black. Draw the gradient the same way, then run **Filter → Halftone…** with **Dot Size** `18` and **Angle** `45`.
4. Press [[Cmd+D]]. Set the layer to **Soft Light** at `60 %`. The dots fade toward the centre, like a printed glow.

## Draw a chakana tile

![A tiny teal stepped cross with a square hole in its centre, selected with a square marquee near the bottom-left corner of the page](12-chakana-tile.webp)

The *chakana* is the Andean stepped cross: four arms, three steps each, and
a hole in the middle.

1. Add a layer called `Chakana Tile`. Zoom in on an empty corner and trace a stepped cross about 40 px across with the **Lasso**, in steps of 5 px, moving in short straight runs. Fill it with `#0B5E63`. If tracing is fiddly, build the same shape from small rectangle marquees added with [[Shift]].
2. Select a 10 × 10 px square at its centre and press **Delete** to punch the hole.
3. Select a 56 × 56 px square with the cross in the middle and choose **Edit → Define Pattern**. The transparent space around the cross becomes the gap between repeats.
4. Delete the `Chakana Tile` layer. The pattern is stored, so you don't need it any more.

## Fill the window with the pattern

![The turquoise window covered in rows of teal stepped crosses](13-chakana-window.webp)

1. Click `Halftone Dots` and add a layer called `Chakana`.
2. Select the window again (circle plus rectangle, as before).
3. Choose **Edit → Fill with Pattern…** and click **Apply**. Press [[Cmd+D]] and set the layer's opacity to `45 %`.

## Place the photo

![The alpaca photo scaled down and dragged so its face sits in the arched window, its dark stable background and bars showing to the left](14-photo-placed.webp)

1. Click `Chakana` so the photo lands above it, then drag the alpaca photo from your file manager onto the canvas. Lopsy fits it to the page and selects it. Rename the layer `Alpaca`.
2. Hold [[Cmd]] and drag the bottom-right corner handle in until the photo is 85 % of its size, about 1020 px wide. [[Cmd]] keeps the proportions.
3. Drag the photo so the face is centred on x `744`, with the photo's top edge at about y `598`. The top edge crops the crown flat. You'll hide that later.
4. Press [[Cmd+D]].

## Knock out the stall with the Magic Wand

![Marching ants around the dark stall background on the left of the alpaca's neck, the dark gap at the top of the head and the dark strip on the right](15-magic-wand.webp)

1. Pick the **Magic Wand**, turn on **Contiguous**, and set **Tolerance** to `42`.
2. Click the dark stall to the left of the neck. [[Shift]]-click below it, and between the ears at the top of the photo, to add those regions.
3. The fleece on the right side is in deep shadow, so it's close in colour to the background. Drop the **Tolerance** to `20` before you [[Shift]]-click the dark strip there, so the wand doesn't bite into the fur.
4. Choose **Select → Grow…** `2` and **Select → Feather…** `2` to soften the edge, then press **Delete**. Press [[Cmd+D]].

## Mask the photo to the arch

![The photo masked to the arch: outside the window the canvas has a blue mask-edit tint, inside the alpaca shows on the turquoise pattern](16-arch-mask.webp)

1. Select the window shape once more (circle plus rectangle).
2. Click **Add Mask** in the Layers panel. With a selection active, the mask shows only what's selected, and the photo is now inside the window. Lopsy switches to editing the mask and tints everything the mask hides.

## Fade the crown on the mask

![The mask after a black-to-white gradient across the top of the head: the crown now fades into the window, but the photo's stray stable bars show again on the left outside the arch](17-mask-gradient.webp)

1. **Add Mask** used up the selection, so nothing is selected now. Pick the **Gradient** tool, set **Type** to **Linear**, and open **Advanced…** to set the stops to black (`#000000`) and white (`#FFFFFF`).
2. Drag straight down the middle of the window from y `604` to y `700`. Black hides and white shows, so the flat crop at the top now melts into the teal.
3. Look at the left side of the page. A gradient on a mask ignores the selection and covers the whole mask, so everything below the drag is white again. That includes the stable bars outside the arch. The next step fixes that.

## Hide everything outside the arch again

![The masked alpaca cleanly inside the arch again, with the crown fading softly into the patterned dome](18-mask-cleanup.webp)

1. Select the window shape again, then choose **Select → Inverse**. Now everything outside the arch is selected.
2. Set the foreground colour to black and choose **Edit → Fill**. In mask edit mode, Fill writes into the mask, so the outside is hidden again.
3. Press [[Cmd+D]].

## Warm the portrait in a group

![The Portrait group's adjustment drawer open with Saturation & Vibrance, Contrast and Photo Filter nodes, and the alpaca slightly warmer and richer](19-portrait-grade.webp)

1. Click the `Alpaca` row's name and press [[Cmd+G]] to wrap it in a group. Rename the group `Portrait`.
2. Open the group's drawer (the effects button on its row) and click **Add Adjustment** three times:
   - **Saturation & Vibrance** with **Vibrance** `35`
   - **Contrast** at `14`
   - **Photo Filter** with **Density** `30` (its default warm amber)
3. Close the drawer. The fur warms up toward the saffrons and magentas of the page.

## Paint a rosette with radial symmetry

![One pink rosette painted on the arch's top-right corner: ten capsule-shaped petals from a single brush stroke, with the radial symmetry centre marker over it](20-rosette-petals.webp)

Colca Valley embroidery is full of round, many-petalled flowers. With radial
symmetry, one stroke becomes all the petals.

1. Click `Arch Frame` and add a layer called `Rosettes`.
2. Pick the **Brush**, set **Hardness** to `90`, and click **Radial Symmetry** in the options bar. Set **Segments** to `10`.
3. [[Cmd]]-click at `1046, 526` (the top-right shoulder of the arch) to move the symmetry centre there.
4. Set the colour to pink `#F0568C` and **Size** to `35`. Drag one short stroke straight up from 25 px above the centre to 66 px above it. Ten petals appear at once.

## Finish three rosettes

![Three embroidered rosettes: a pink and cream one on the top-right of the arch, a saffron, orange and violet one on the bottom-left corner, and a small turquoise one halfway down the right side](21-rosettes.webp)

Every rosette is built in the same layers. Keep the centre where it is and
paint each layer over the last:

1. **Inner petals:** cream at size `13`, from 25 px to 52 px above the centre.
2. **Outer dots:** saffron at size `14`. Click once 78 px out, halfway between two petals, and the symmetry puts a dot between every pair.
3. **Inner dots:** size `10`, 36 px out, also between the petals.
4. **The eye:** ink at size `42`, one click on the centre. Then marigold at size `20` on top.

Then make two more rosettes. [[Cmd]]-click a new centre each time and scale the sizes with the flower:

- a big one at `430, 1326` on the arch's bottom-left corner, with **Segments** `12`: saffron petals, orange inner petals, turquoise dots and a violet eye;
- a small one at `1072, 1090` on the right edge, with **Segments** `8`: turquoise petals, cream inner petals, pink dots and an ink eye.

## Rough out a pom-pom

![A pink disc on the alpaca's left ear with a ring of sprayed pink specks around it](22-pom-spray.webp)

Alpacas in the Andes are often decorated with yarn pom-poms tied through the
ears. Each pom-pom starts as a disc and gets roughed up.

1. Turn **Radial Symmetry** off. Click `Arch Frame` and add a layer called `Pom-poms` above it, so the yarn sits in front of the frame.
2. **Ties:** pick the **Pencil** at size `2` in ink. Draw a line from the ear at `594, 684` to where each ball's centre will be: `548, 740`, `604, 764` and `554, 798`. The balls will cover the ends.
3. **Pink ball:** select a circle of radius 32 around `548, 740` with the Elliptical Marquee, fill it pink, and deselect.
4. **Speckled rim:** pick **Spray** with **Size** `34`, **Density** `45`, **Opacity** `100` and **Softness** `20`. Drag once around the rim of the disc.

## Fluff and shade the pom-poms

![Three fuzzy pom-poms, pink, saffron and turquoise, hanging from ink ties by the alpaca's left ear](23-pom-poms.webp)

1. Pick **Smudge** with **Size** `6` and **Strength** `60`. Drag short strokes outward from just inside the rim, all the way around, at slightly uneven angles and lengths. The colour drags out into fibres. If the strokes are too regular, it looks like a gear instead of wool.
2. Make the saffron ball (radius `26` at `604, 764`) and the turquoise ball (radius `23` at `554, 798`) the same way.
3. Click the **Brush** and set **Hardness** to `0`. **Dodge / Burn** shares the Brush's tip, so this makes it soft. Pick **Dodge / Burn**, set **Mode** to **Burn** and **Exposure** to `22`, and click once on the lower right of each ball. Switch to **Dodge** at `30` and click once on the upper left of each ball for a highlight.

## Hang a copy on the other ear

![The copied pom-pom cluster flipped, scaled up slightly and being rotated with the transform handles](24-pom-copy.webp)

1. Draw a rectangle marquee around the whole cluster and press [[Cmd+C]], then [[Cmd+V]]. Rename the new layer `Pom-poms Right`.
2. Choose **Image → Flip Horizontal**.
3. [[Cmd]]-click the layer's thumbnail to select its pixels and press **V**. Hold [[Cmd]] and drag the bottom-right handle out about 10 %, then drag just outside a corner to rotate it about 14° counter-clockwise.
4. Drag the cluster to the right ear, centred at about `972, 762`. Press [[Cmd+D]].

## Build a 12-point seal

![A golden hexagon and a copy of it being rotated 30 degrees on top, forming the start of a 12-point seal on the left of the page](25-seal-polygons.webp)

1. Click `Rosettes` and add a layer called `Seal`.
2. Pick the **Shape** tool. Set **Shape** to **Polygon**, **Sides** `6`, **Output** **Pixels**, a marigold fill and no stroke.
3. A shape grows from its centre. Press at `244, 566` and drag out to `348, 670`.
4. Click **Duplicate Layer**, [[Cmd]]-click the copy's thumbnail, press **V**, and rotate the copy 30° with the corner handle. Press **Enter**, then [[Cmd+E]] to merge it down. Two hexagons offset by half a point make a 12-point seal.
5. Add a layer called `Seal Ring`. Draw an **Ellipse** with no fill and a `3` px ink stroke, from the same centre out to `324, 646`.

## Letter and tilt the badge

![The seal group with FREE PULL-OUT PATTERN inside, mid-rotation with its transform box turned about 20 degrees](26-badge-rotate.webp)

1. Click `Seal Ring` (a raster layer). With the Text tool, set Bricolage Grotesque **ExtraBold** at `25` in ink, **Align** **Center**. Type `FREE`, press **Enter**, type `PULL-OUT`, press **Enter**, type `PATTERN`. Commit with **Tab** and rename the layer `Badge Text`.
2. In the **Text** panel, set **Line height** to `1.05` and **Letter spacing** to `5`. Nudge the text with the arrow keys until it's centred in the ring, with even space all round.
3. Click `Seal`, then [[Shift]]-click `Badge Text` to select all three layers, and press [[Cmd+G]]. Rename the group `Badge`.
4. Press **V**. The handles frame the whole group. Rotate it about 20° counter-clockwise and press **Enter**. The text turns with it and stays editable.
5. Nudge the group left until the seal's left point touches the x `136` guide.

## Stack the cover lines

![The left column: a big outlined 37, PATTERNS TO KNIT THIS WINTER in bold cream capitals, Cochineal, indigo & q'olle in a gold serif, and a two-line standfirst, all on the 136 guide](27-cover-lines.webp)

Each line is its own text layer. Click `Arch Frame` before each one so the
Text tool starts a new layer. Then nudge it so its left edge sits on the
x `136` guide, and rename it as listed.

1. **37** (the layer names itself `37`): Bagel Fat One, size `150`, saffron. Give it the masthead's treatment: **Stroke** `5` in ink, and a **Drop Shadow** of `6` and `7` with zero blur. Its top sits at y `736`.
2. **PATTERNS / TO KNIT THIS / WINTER:** Bricolage Grotesque ExtraBold, `30`, cream, **Line height** `1.0`, **Letter spacing** `1`. Leave 18 px between it and the bottom of the 37, so the pair reads as one headline. Name it `Cover Line 1`.
3. **Cochineal, / indigo & / q'olle:** **Young Serif** at `44` in marigold, line height `1.0`, 34 px below. Name it `Cover Line 2`.
4. **Twelve plant dyes / from the Sacred Valley:** Bricolage Grotesque Regular, `21`, cream, line height `1.25`, 14 px below the serif. Name it `Standfirst`.

## Box the third cover line

![A violet rounded box with a cream outline holding MEET THE WEAVERS OF CHINCHERO in bold cream capitals, centred with even padding](28-ribbon.webp)

1. Add a layer called `Ribbon`. Pick the **Shape** tool, set **Shape** to **Rectangle**, fill violet `#4A2C8F`, stroke cream at **Width** `3`, and **Corner Radius** `14`.
2. The box is 190 × 98 px, with its left edge on the x `136` guide and its top 30 px below the standfirst. Press at its centre and drag out to the bottom-right corner.
3. Type `MEET THE`, `WEAVERS OF` and `CHINCHERO` on three lines, in Bricolage Grotesque ExtraBold at `24`, cream, centred, line height `1.05`, and name the layer `Ribbon Text`. Nudge it until the space above and below the text is the same, and the same on both sides. All-caps text has no descenders, so centring the letters' ink box centres it visually.

## Set the footer

![The footer: double gold and cream rules across the page, three lines of INSIDE cover lines, a gold price and a cream barcode label](29-footer.webp)

1. Add a layer called `Footer Rules`. With the Pencil, [[Shift]]-click a saffron line at size `4` across the page at y `1426`, from x `104` to `1096`, and a cream line at size `2` at y `1436`.
2. Type three lines in Bricolage Grotesque Bold at `17`, cream, line height `1.55`, letter spacing `1.5`:
   - `INSIDE — ALPACA SHEARING IN PITUMARCA`
   - `PALLAY MOTIFS DECODED · A CHULLO FOR EVERY HEAD`
   - `WALKING THE GRASS BRIDGE OF Q’ESWACHAKA`

   Name the layer `Inside Line` and put the top-left of the text at `136, 1474`.
3. Add a layer called `Barcode`. Draw a cream rounded **Rectangle** (corner radius `6`) from x `912` to `1064` and y `1458` to `1580`. Its right margin then matches the INSIDE lines' left margin.
4. With the Pencil in ink, [[Shift]]-click vertical bars across the label, varying the size between `1` and `3` and the gaps between 2 and 4 px. Make the outer bars a little longer, like real guard bars. Click `Barcode` and add the digits `9 771234 567003` in Bricolage Grotesque Medium at `12`, centred below the bars, as `Barcode Digits`.
5. Click `Barcode` again and type `US $12.99` in Bricolage Grotesque ExtraBold at `28`, marigold, as `Price`. Seat it 30 px to the left of the label, with its baseline level with the bottom of the bars.

## Pin a recipe tag to the frame

![A small marigold tag with an ink outline reading +12 DYE RECIPES, rotated about 8 degrees across the right edge of the arch frame](30-recipe-tag.webp)

The right edge needs a little type to balance the left column.

1. Add a layer called `Tag`. Draw a marigold **Rectangle** with a `3` px ink stroke and **Corner Radius** `10`: press at `1022, 1196` and drag out to `1084, 1232`.
2. Type `+12 DYE` and `RECIPES` in Bricolage Grotesque ExtraBold at `21`, in ink, centred in the tag, and name the layer `Tag Text`.
3. Click `Tag`, [[Shift]]-click `Tag Text`, and press [[Cmd+G]]. Name the group `Recipe Tag`, press **V** and rotate it about 8° clockwise.

## Add a small rosette and calm the lattice

![A smaller copy of the pink rosette, pasted over the original at the top right of the arch, mid-rotation with its transform handles showing](31-rosette-copy.webp)

1. Click `Rosettes`. Draw an elliptical marquee around the pink rosette and press [[Cmd+C]], then [[Cmd+V]]. Rename the copy `Rosette Small`.
2. [[Cmd]]-click its thumbnail, press **V**, and [[Cmd]]-drag a corner in until it's about 60 % of its size. Rotate it about 20°, so it doesn't look stamped. The copy sits on top of the original while you do this.
3. Drag it to the lower-right corner of the arch, centred at about `1068, 1318`. Press [[Cmd+D]].
4. Click `Lattice`, pick the **Eraser** at **Size** `190` and **Opacity** `70`, and make one stroke down the left column behind the cover lines. The lattice fades there, so the text reads cleanly.

## Space the brush into stitches

![The Brushes panel's Shape tab with Size 6, Spacing 320 and Hardness 100](32-brush-spacing.webp)

1. Click `Band Right` and add a layer called `Stitches`.
2. Pick the **Brush** and open the brush presets (the tip button in the options bar). On the **Shape** tab set **Size** `6`, **Spacing** `200` (its maximum) and **Hardness** `100`. With each dab two tip-widths from the last, a stroke turns into a row of dots, like a running stitch.

## Stitch the borders

![Dotted cream stitch lines running down the inside of both side bands and across the top and bottom of the page](33-stitches.webp)

Set the colour to cream. [[Shift]]-click straight lines down the page at
x `102` and x `1098`, just inside the bands, and across it at y `24` and
y `1576`.

## Group the cover lines and drop them onto the grid

![The grid shown over the page while the Cover Lines group is dragged down, its transform box framing the whole left column](34-grid-move.webp)

1. Click `37`, then [[Cmd]]-click `Cover Line 1`, `Cover Line 2`, `Standfirst`, `Ribbon` and `Ribbon Text`. Press [[Cmd+G]] and name the group `Cover Lines`.
2. Turn on **View → Show Grid**. It turns **Snap to Grid** on too, with 16 px cells.
3. Press **V** and drag the column down a little. With the grid on, the move jumps in whole cells, and the left edge stays on a grid line.
4. Turn **Show Grid** off again.

> **Tip:** If a move lands somewhere you don't like, [[Cmd+Z]] steps back through it (and the rename and grouping before it), and [[Cmd+Shift+Z]] steps forward again. Lopsy restores the pixels exactly, so it's safe to experiment.

## Save and export

![The finished Andean Yarns cover in Lopsy with the guides hidden and the Layers panel on the right](35-finished-in-editor.webp)

1. Turn off **View → Show Guides**.
2. Choose **File → Save Project** to keep every layer, mask, group adjustment and live text.
3. Choose **File → Quick Export PNG** for the cover.

Swap the alpaca for a llama, a guanaco or a sheep, and the dyes for your own
palette. The arch, the stepped-cross pattern and the stitched bands work for
any craft or textile theme.
