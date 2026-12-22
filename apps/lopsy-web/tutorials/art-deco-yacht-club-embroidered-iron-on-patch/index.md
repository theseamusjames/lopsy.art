---
title: Make an Art Deco Yacht Club Embroidered Patch Set
description: Design an art deco iron-on patch set in Lopsy: a stitched yacht club roundel with arc lettering, a swallowtail burgee and a crew tab, on sailcloth.
published: 2026-12-22 18:00
updated: 2026-12-22
level: Advanced
duration: 120
tags: art deco, iron-on patch, embroidery, badge, sunburst, text on path, pen tool, pattern fill, define pattern, layer effects, transforms, groups, selections
related: futurist-jetfoil-ferry-iron-on-patch, kawaii-froyo-embroidered-iron-on-patch, op-art-surf-club-iron-on-patch
cover: cover.jpg
coverAlt: Lopsy with the finished Cobalt Yacht Club patch set open. A gold-edged roundel with a sloop in front of a striped deco sun sits on sailcloth next to a tilted blue swallowtail burgee and a REGATTA CREW tab, with the Layers panel on the right
finished: finished-cobalt-yacht-club-patches.webp
finishedAlt: The finished Cobalt Yacht Club patch set on pale sailcloth. A large round patch has a ribbed gold merrowed edge and a cream twill band lettered COBALT YACHT CLUB around the top and EST. 1931 around the bottom in a navy art deco face, with gold stars at nine and three o'clock. Inside a gold ring, a cobalt sky with sunburst rays and three stepped gold arches frames a gold-to-brick striped sun. A cream sloop with a navy hull and gold boot stripe sails on navy water with cream wave lines and a brass reflection. To the right, a blue swallowtail burgee with a gold band and a brick roundel holding a cream star, and a cream REGATTA CREW tab, both edged in a twisted gold wrap and tilted slightly
project: tutorials/art-deco-yacht-club-embroidered-iron-on-patch/a79ba2e4daf3/art-deco-yacht-club-embroidered-iron-on-patch.lopsy
---

Art deco loved a few shapes: the sunburst, the stepped arch, the striped
setting sun and the streamlined hull. Yacht clubs of the 1930s stitched all
of them onto blazer badges. In this tutorial you'll make a set of three
iron-on patches for a made-up club, the Cobalt Yacht Club, on a 2000 × 1400 px
sheet of sailcloth:

- a round club badge with a gold merrowed edge and lettering that follows the curve
- a swallowtail burgee, the triangular flag every club flies
- a small REGATTA CREW tab

The circles are marquees snapped to guides, the stitching comes from
filters, and the boat and stars are simple lasso shapes. The lettering is
live text bound to curved paths, so you can still fix a typo at the end.

Along the way you'll use:

- ruler **guides**, the elliptical marquee with [[Shift]] to add and [[Alt]] to subtract, and the exact-corners marquee dialog
- the **Sunburst** filter, twice, for satin stitches and sky rays
- **Texture** (Canvas, Streaks and Grain, with the Relief mode) for twill and thread
- **Merge Down**, **Select → Inverse**, **Select → Grow**, and [[Cmd]]-clicking layer thumbnails to load and subtract shapes
- the **Lasso**, the **Pencil** with [[Shift]]-click lines, the **Brush** and the **Eraser**
- **copy and paste**, **Flip Vertical** and an edge-handle squash for a reflection
- layer effects (**Drop Shadow**, **Inner Glow**, **Stroke**, **Color Overlay**), plus **Copy effects** and **Paste effects**
- the **Pen** tool and **text on a path**, with letter spacing from the **Text** panel
- **Define Pattern** and **Fill with Pattern** with a row stagger
- the **Shape** tool's rounded rectangle
- groups, then a uniform scale, a rotation and a grid-snapped move of whole groups

The palette:

- Sailcloth `#D6D0C0`, cloth shadow `#2B2414`
- Gold thread `#C99A34`, wrap shadow `#7E5810`, bright gold `#E2B54E`, gold ring `#D7A73E`, brass glint `#D9A73E`, rolled edge `#4A3006`
- Twill cream `#EFE4C8`, navy ink `#11205E`
- Cobalt `#1E40A3`, ray blue `#2F55A8`, field shade `#08123A`, hull `#0D1233`
- Sun `#F4C95A` → `#E0892F` → `#B8412C` (brick)
- Sails `#FBF4E2` → `#EADBB6` → `#D7C08C`, seams `#B79E62`
- Thread shadow `#050A24`, thread shade `#7A6234`

Keep the **Info** panel open. It shows the pointer's position and the size
of the current selection. Lopsy has no numeric fields for moving things, so
it's how you check a placement.

## Set up the sheet and guides

![A blank 2000 by 1400 document with blue guides marking the roundel's edges, its centre and the horizon line](01-guides.webp)

The badge is a circle 1200 px across, centred at `710, 700`. Guides around
it make every circle in this tutorial snap into place.

1. Choose **File → New**, set **Width** `2000` and **Height** `1400`, and click **Create**.
2. Click the top ruler to drop vertical guides at `x 110`, `710` and `1310`. Watch **X** in the status bar as you hover so each click lands on the right pixel.
3. Click the left ruler to drop horizontal guides at `y 100`, `700` and `1300`, plus one at `784`. That last one is the horizon of the picture inside the badge.

## Weave the sailcloth

![The whole canvas filled with a pale grey-beige plain-weave canvas texture](02-sailcloth.webp)

1. Click **Background**, set the foreground colour to `#D6D0C0` and choose **Edit → Fill**.
2. Run **Filter → Texture…** with **Type** set to **Canvas**, **Amount** `26`, **Size** `3` and **Detail** `55`. Canvas draws a plain over-and-under weave.
3. Run **Texture…** again with **Grain**, **Amount** `8` and **Size** `1.5`, so the weave isn't too perfect.

## Select the merrow ring

![A ring-shaped selection: marching ants around a 1200 px circle and a slightly smaller circle inside it](03-ring-selection.webp)

A *merrowed* edge is the thick overlocked border on real patches. Start with
a ring 44 px wide.

1. Rename **Layer 1** to `Merrow Edge`.
2. Pick the **Elliptical Marquee** and drag from where the `110` and `100` guides cross to where `1310` and `1300` cross. The marquee snaps to the guides.
3. Hold [[Alt]] and drag a second circle from `154, 144` to `1266, 1256`. [[Alt]] subtracts it, leaving a ring.
4. Set the foreground to `#C99A34` and choose **Edit → Fill**. Keep the ring selected.

## Rake satin stitches with Sunburst

![The gold ring covered with fine dark radial ticks, the ring selection still active](04-sunburst-stitches.webp)

The **Sunburst** filter paints rays from a point. Aim it at the badge's
centre, and the rays cross the ring like the wraps of a satin stitch.

1. Click **Add Layer** and name it `Merrow Stitches`. Set the foreground to `#7E5810`.
2. Run **Filter → Sunburst…** with **Rays** `120`, **Width** `34`, **Length** `100`, **Softness** `40`, **Center X** `35.5` and **Center Y** `50`. The centre is measured in percent of the document, so `35.5 %` of 2000 is the `710` guide. The rays only land inside the ring selection.
3. Run **Sunburst…** again with the same settings and **Rotation** `1.5`. That turns the second set half a slot, so there are 240 fine stitches instead of 120 chunky ones.
4. Press [[Cmd+D]] and choose **Layer → Merge Down**, so the stitches and the ring become one `Merrow Edge` layer.

## Roll the edge

![The gold stitched ring now shaded darker at both its inner and outer edges, with a soft shadow on the sailcloth](05-rolled-edge.webp)

1. Open the effects drawer for `Merrow Edge` (the ✦ button on its row).
2. Turn on **Drop Shadow**: **Offset X** `10`, **Offset Y** `16`, **Blur** `26`, **Opacity** `60`, colour `#2B2414`.
3. Turn on **Inner Glow**: **Size** `14`, **Opacity** `85`, colour `#4A3006`. Because the layer is a ring, the glow darkens both edges and the border reads as a rolled tube.

## Add the twill band and the cobalt field

![The ring now filled: a cream twill band with a thin navy line inside the stitching, and a cobalt circle with a gold ring in the middle](06-band-and-field.webp)

1. Click **Add Layer** and name it `Twill Band`. Drag an ellipse from `154, 144` to `1266, 1256` (the inner edge of the ring) and fill it with `#EFE4C8`.
2. Run **Texture…** with **Canvas**, **Amount** `18`, **Size** `2`, **Detail** `40` and **Angle** `45` for a diagonal twill. Press [[Cmd+D]].
3. Turn on **Stroke** with **Width** `6`, colour `#11205E`, and set its position to **inside**. A navy line now runs just inside the stitches.
4. Add a layer called `Field` and drag an ellipse from `304, 294` to `1116, 1106`, a circle 406 px in radius. Fill it with `#1E40A3` and run **Canvas** texture again with **Amount** `14` and **Angle** `135`.
5. Give `Field` a **Stroke** of `10` in `#D7A73E` (leave it **outside**) and an **Inner Glow** of **Size** `40`, **Opacity** `55` in `#08123A`.

## Paint the sky rays

![The upper half of the cobalt circle filled with lighter blue sunburst rays that meet at the horizon line](07-sky-rays.webp)

1. Add a layer called `Sky Rays`.
2. [[Cmd]]-click the `Field` thumbnail to load the circle as a selection. Then pick the **Rectangular Marquee**, hold [[Alt]] and drag a box over everything below the `784` guide. Only the sky is left selected.
3. Set the foreground to `#2F55A8` and run **Sunburst…** with **Rays** `32`, **Width** `42`, **Length** `100`, **Center X** `35.5` and **Center Y** `56`. `56 %` of 1400 is the horizon.
4. Press [[Cmd+D]].

## Step out three gold arches

![Marching ants outlining three concentric half rings above the horizon](08-arch-selection.webp)

Stepped arches are pure deco. Build all three as one selection, working from
the outside in, and fill once.

1. Add a layer called `Arches` and pick the **Elliptical Marquee**.
2. Every circle here is centred on the horizon point `710, 784`, where the `710` and `784` guides cross. Drag the first circle from `348, 422` to `1072, 1146` (radius 362). Hold [[Alt]] and drag a second from `358, 432` to `1062, 1136`. That leaves a 10 px ring.
3. Hold [[Shift]] and drag from `388, 462` to `1032, 1106` (radius 322). It fills the hole. Then [[Alt]]-drag from `398, 472` to `1022, 1096` to punch a new one. Repeat with [[Shift]] from `428, 502` to `992, 1066` and [[Alt]] from `438, 512` to `982, 1056`. Each circle's corners are just 10 px or 30 px in from the last, so watch the **Info** panel as you drag.
4. With the **Rectangular Marquee**, [[Alt]]-drag over everything below the horizon so only the half rings are left.
5. Fill with `#E2B54E` and press [[Cmd+D]].

> **Tip:** Work from the largest circle down. A [[Shift]]-added circle fills everything inside it, so if you start small the next big circle wipes out your inner rings.

## Cut the striped sun

![A gold-to-brick half sun on the horizon with six thin horizontal selections across its lower half](09-sun-band-selection.webp)

1. Add a layer called `Sun`. Drag an elliptical marquee of radius `240` centred on `710, 784`, then [[Alt]]-drag a rectangle over the part below the horizon.
2. Pick the **Gradient** tool, set it to **Linear**, and open the gradient editor. Use three stops: `#F4C95A` at the left, `#E0892F` at 55 % and `#B8412C` at the right.
3. Drag from the top of the sun straight down to the horizon. Press [[Cmd+D]].
4. With the **Rectangular Marquee**, drag a hairline box (about 3 px tall) right across the sun, about 150 px above the horizon. Hold [[Shift]] and add five more boxes lower down. Make each one a little taller than the last and space them a little closer together, so the last and thickest (about 10 px) ends just above the horizon.
5. Press **Delete**. The sun is now sliced into venetian-blind bands that thicken toward the water. Press [[Cmd+D]].

## Add the sea and waves

![The lower half of the field filled with streaky navy water and five cream wavy lines, flatter and closer together near the horizon](10-waves.webp)

1. Click `Field`, add a layer called `Sea`, and [[Cmd]]-click the `Field` thumbnail. [[Alt]]-drag a rectangle over everything above the horizon.
2. Fill with `#11205E` and run **Texture…** with **Streaks**, **Amount** `16`, **Size** `2`, **Detail** `40`, **Stretch** `6` and **Angle** `0`. The streaks look like satin stitches running sideways. **Keep the selection.**
3. Click `Sun` and add a layer called `Waves` above it. Pick the **Brush** with **Hardness** `100` and the foreground `#EFE4C8`.
4. Paint five wavy lines straight across the sea, left to right, with a smooth up-and-down motion. The selection trims their ends to the circle, so start and finish outside it. Begin just below the horizon with a size `5` brush and small, short ripples. Then work down with sizes `6`, `8`, `10` and `12`, making each line's waves taller and longer and leaving a bigger gap below it. The growing gaps give the water depth.
5. Press [[Cmd+D]].

> **Tip:** Don't chase perfect ripples. Embroidered waves wobble, and a line you don't like is one [[Cmd+Z]] away.

## Draw the hull

![A long, low navy hull sitting on the horizon in front of the sun, with a gold stripe along its waterline](11-hull.webp)

1. Click `Waves` and add a layer called `Hull`.
2. With the **Lasso**, draw a long racing hull heading right. Run the deck line (the *sheer*) in a gentle sweep from about `480, 760` to `942, 746`. Bring the bow down in a long rake to the waterline, run the bottom back along about `y 812`, and sweep the stern up in a short overhang to where you started. Fill with `#0D1233`.
3. Add a layer called `Boot Stripe`. Lasso a thin band about 8 px deep that follows the waterline along the hull, and fill it with `#E2B54E`.

## Select the sails

![Lasso outlines of a tall mainsail behind the mast position and a jib ahead of it, with a narrow gap between them](12-sail-selection.webp)

The mast stands at `x 688`. The mainsail hangs behind it (to the left) and
the jib flies in front.

1. Add a layer called `Sails` and pick the **Lasso**.
2. Mainsail: start just left of the mast near the top, about `y 360`. Go straight down the mast to the boom at `y 750` and along the boom about 135 px to the left. Then curve back up to the top with a full, rounded back edge.
3. Jib: hold [[Shift]] and lasso a triangle from high on the mast line down to the bow, along the foot at `y 750` and back up. Keep its back edge about 8 px ahead of the mast, so the two sails read as two sails.
4. Set up a **Linear** gradient from `#FBF4E2` through `#EADBB6` at 70 % to `#D7C08C`. Drag from the masthead down and back to the boom end, and press [[Cmd+D]].

## Add seams and rigging

![The two sails with evenly spaced horizontal seam lines, a gold mast, boom and forestay, and a small brick pennant at the masthead](13-rigging.webp)

1. Add a layer called `Seams`. Pick the **Pencil** at **Size** `2` and colour `#B79E62`.
2. Click at one end of a seam, then [[Shift]]-click the other end for a straight line. Draw a seam about every 60 px down each sail, parallel to the boom, stopping a few pixels short of the edges.
3. Add a layer called `Rigging`. In `#E2B54E`, draw the mast with the Pencil at size `6` (click the top, [[Shift]]-click the deck). Draw the boom at size `5`, and the forestay from high on the mast to the bow at size `2`.
4. Lasso a small pennant at the masthead streaming back toward the stern, and fill it with `#B8412C`.

## Flip and squash a reflection

![A flipped copy of the sails selected with the Move tool, its bottom edge handle dragged up to squash it to about half height](14-reflection-squash.webp)

1. Make sure nothing is selected, click `Sails` and press [[Cmd+C]].
2. Click `Sun` and press [[Cmd+V]]. The copy lands in place just above `Sun`, under the waves. Rename it `Reflection`.
3. The Move tool is active with the pasted pixels selected. Click **Flip Vertical** in the options bar.
4. Drag the bottom-centre handle up until the copy is a little over half its height. Reflections in rippled water look shorter than the boat.
5. Drag the squashed copy down until its top sits just under the hull, around `y 812`.

## Clip and tint the reflection

![The reflection trimmed to the water, faded at its tips and tinted brass, with the cream wave lines crossing over it](15-reflection.webp)

1. [[Cmd]]-click the `Sea` thumbnail, choose **Select → Inverse**, click `Reflection` and press **Delete**. That trims anything outside the water. Press [[Cmd+D]].
2. Pick the **Eraser** at **Size** `140` and **Opacity** `60`. Make one pass along the bottom of the reflection to fade its tips.
3. Run **Filter → Motion Blur…** with **Angle** `0` and **Distance** `12`.
4. In the effects drawer, turn on **Color Overlay** in `#D9A73E` and set the **Blend** dropdown to **Screen**. Set the layer opacity to `45 %`. The result is a warm brass glint rather than a grey patch, and the waves above cut through it.

## Give the appliqué thread texture

![The sails, sun, arches, waves and hull with fine directional thread texture and a slight raised shadow](16-raised-stitches.webp)

Embroidery is made of parallel threads. The **Streaks** texture in
**Relief** mode looks just like them.

1. Click `Sails` and run **Texture…** with **Streaks**, **Relief**, **Amount** `22`, **Size** `1.5`, **Detail** `30`, **Stretch** `12` and **Angle** `75`, so the threads run up the sails.
2. Run the same texture with **Angle** `0` on `Sun`, `Waves` and `Arches`, and with **Amount** `30` on `Hull`.
3. On `Sails`, turn on **Drop Shadow** (**Offset X** `2`, **Offset Y** `3`, **Blur** `3`, **Opacity** `55`, `#050A24`) and **Inner Glow** (**Size** `5`, **Opacity** `40`, `#7A6234`). Click **Copy effects** in the drawer header.
4. Open the drawer on `Sun`, `Hull`, `Waves` and `Arches` in turn and click **Paste effects** on each.
5. On `Hull`, add a **Stroke** of `2` in `#EFE4C8`. The thin cream outline lifts the dark hull off the dark water.

## Group the badge

![The Layers panel showing the badge's layers gathered into an Emblem group and a Patch Body group](17-emblem-groups.webp)

1. Click `Field`, then [[Shift]]-click `Rigging` to select everything from the field up to the rigging. Press [[Cmd+G]] and name the group `Emblem`.
2. Group `Merrow Edge` and `Twill Band` the same way, as `Patch Body`.

## Draw two arcs with the Pen

![The Pen tool active, with a half-circle path curving under the badge through the cream band](18-arc-paths.webp)

Text on a path follows the path's direction. An arc drawn left → over the
top → right gives upright letters at the top. One drawn left → under the
bottom → right gives upright letters at the bottom.

1. Pick the **Pen** tool (**P**). The top arc has a radius of 456, just inside the band's middle. Press at `254, 700` and drag straight up about 250 px before letting go. Dragging pulls out curve handles, and handles a little over half the radius long make a round arc. Press at the top, `710, 244`, and drag right about 250 px. Press at `1166, 700` and drag straight down. Click the ✓ (**Commit path**) in the options bar.
2. The bottom arc has a radius of 506. Press at `204, 700` and drag down, press at `710, 1206` and drag right, press at `1216, 700` and drag up. Click ✓.

> **Tip:** Don't press Enter to finish a path here. Enter also strokes the path onto the active layer.

## Bind the lettering to the arcs

![COBALT YACHT CLUB curving over the top of the cream band and EST. 1931 curving along the bottom, both in navy deco capitals](19-text-on-arcs.webp)

1. Click the `Emblem` group, so the new text layers land inside it. Pick the **Text** tool, choose the font **Limelight**, set **Size** `80` and the colour `#11205E`.
2. Click an empty bit of sailcloth, type `COBALT YACHT CLUB` and click **Commit text**.
3. With that layer active, choose **Path 1** in the options bar's **Path** dropdown and set **Align** to **Center**. The words jump onto the top arc, centred at twelve o'clock.
4. Make a second text layer the same way: `EST. 1931` at **Size** `64`, bound to **Path 2**, aligned **Center**.

## Space, star and thicken the lettering

![The arc lettering more evenly spread with a raised look, gold stars in the band at nine and three o'clock](20-lettering.webp)

1. Open the **Text** panel. With `COBALT YACHT CLUB` selected, set **Letter spacing** to `4`. Set `EST. 1931` to `26`, so the short line spans a wider arc and balances the top.
2. Add a layer called `Band Stars`. With the Lasso, draw a small five-point star (about 48 px across) centred in the band at nine o'clock, around `224, 700`. [[Shift]]-lasso a matching one at three o'clock, `1196, 700`. Fill with `#E2B54E`.
3. **Copy effects** from `Sails` again and paste them onto both text layers and `Band Stars`. Then add a **Stroke** of `2` in `#11205E` to each text layer. Limelight has hairline strokes that would vanish in thread, and the stroke beefs them up.
4. Check that `EST. 1931` is centred under the `710` guide. **Center** centres the run including its letter spacing, so a widely spaced line can sit a few pixels off. If it does, select it, press **V** and nudge it with the arrow keys.
5. Group the two text layers and the stars as `Lettering`. It sits inside `Emblem`.

## Make a satin-wrap pattern

![A tiny 12 by 3 pixel tile selected in the corner of a new layer, a 5 px dark brown stripe beside 7 px of gold](21-wrap-tile.webp)

The small patches get a wrapped edge too. This time it's a tiled pattern.

1. Click **Background** and add a layer called `Wrap Tile`.
2. Pick the **Rectangular Marquee** and click once on the canvas without dragging. The **Rectangular Selection** dialog opens. Enter **From** `1900`, `1300` and **To** `1912`, `1303`, and click **Select**. That's a 12 × 3 px box. Fill it with `#C99A34`.
3. Open the dialog again with **To** `1905`, `1303` and fill that with `#7E5810`.
4. Select the full 12 × 3 box once more and choose **Edit → Define Pattern**. Press [[Cmd+D]] and delete the `Wrap Tile` layer. The pattern is saved, so you don't need the layer any more.

## Start the burgee

![A blue swallowtail burgee on the right with a gold band across it, and marching ants around everything except the flag](22-burgee-band.webp)

1. Click **Background** and add a layer called `Burgee Field`. Pick the **Lasso** and click from point to point instead of dragging, so each side is straight. Outline a swallowtail flag: the hoist runs from `1420, 200` down to `1420, 760`, the two tips are at `1960, 380` and `1960, 580`, and the notch is at `1780, 480`. Fill with `#1E40A3` and run the **Canvas** texture (**Amount** `14`, **Angle** `135`).
2. Add a layer called `Burgee Band` and fill a rectangle 72 px tall right across the flag's middle, centred on `y 480`, with `#E2B54E`.
3. [[Cmd]]-click the `Burgee Field` thumbnail and choose **Select → Inverse**. Click `Burgee Band` and press **Delete**. The band is trimmed to the flag, notch and all. Press [[Cmd+D]].
4. Add a layer called `Burgee Star`. Fill a circle of radius `84` at `1545, 480` with `#B8412C`, then lasso a five-point star inside it and fill it with `#EFE4C8`.
5. Give the band and the star the **Streaks / Relief** texture (angle `0` for the band, `90` for the star), and paste the `Sails` effects onto both.

## Wrap the edge with the pattern

![The Pattern Fill dialog showing the 12 by 3 tile, Scale 100 and Row Stagger 25 percent](23-pattern-fill.webp)

1. [[Cmd]]-click the `Burgee Field` thumbnail and choose **Select → Grow…** with `18` px.
2. Hold [[Cmd+Alt]] and click the same thumbnail. That subtracts the flag, leaving an 18 px ring around it.
3. Click `Burgee Field`, add a layer called `Burgee Merrow`, and fill the ring with `#C99A34`.
4. Choose **Edit → Fill with Pattern…**, pick your tile and set **Row Stagger** to `25 %`. Each 3 px row shifts 3 px sideways, so the dark stripes run at 45° like twisted wraps. Click **Apply**.
5. Turn on **Inner Glow** (**Size** `8`, **Opacity** `85`, `#4A3006`) and **Drop Shadow** (**Offset X** `8`, **Offset Y** `12`, **Blur** `20`, **Opacity** `55`, `#2B2414`).

## Group the burgee

![The finished burgee with its wrapped gold edge, gold band and brick star roundel, casting a soft shadow](24-burgee.webp)

Select `Burgee Field` through `Burgee Star` and press [[Cmd+G]]. Name the
group `Burgee`.

## Shape the crew tab

![A cream rounded rectangle with a navy outline drawn under the burgee](25-crew-tab-shape.webp)

1. Click **Background** and add a layer called `Crew Tab`.
2. Pick the **Shape** tool (**U**) and set **Shape** to **Rectangle** and **Corner Radius** to `26`. Set the **Fill** swatch to `#EFE4C8`, add a **Stroke** in `#11205E` and set its **Width** to `8`.
3. A shape grows from where you press. Press at the tab's centre, `1660, 1135`, and drag to `1910, 1200` for a tab 500 × 130 px.
4. Run the **Canvas** texture (**Amount** `18`, **Angle** `45`).
5. Wrap it like the burgee. [[Cmd]]-click the `Crew Tab` thumbnail and choose **Select → Grow…** with `14` px. Then [[Cmd+Alt]]-click the thumbnail to subtract the tab itself. Click `Crew Tab`, add a layer called `Tab Merrow` and fill it with `#C99A34`. Run **Fill with Pattern…** with **Row Stagger** `25 %`, then give it the same **Inner Glow** and **Drop Shadow** as `Burgee Merrow`.

## Seat the tab lettering

![REGATTA CREW in navy Limelight centred inside the cream tab with even margins on all sides](26-crew-tab-lettering.webp)

1. Click `Tab Merrow`, so the text lands above the tab. Pick the Text tool with **Limelight**, **Size** `50`, `#11205E` and **Align** **Left**. Click on empty cloth, type `REGATTA CREW` and commit.
2. The Text panel keeps the last letter spacing you used (26 from `EST. 1931`), so set **Letter spacing** back to `0`.
3. Press **V** and drag the text into the tab. Then nudge it with the arrow keys until the gap on the left matches the gap on the right, and the space above the capitals matches the space below them. Check the gaps with the **Info** panel. The capitals should fill about a third of the tab's height, with a good 50 px clear at each end.
4. Paste the `Sails` effects onto the text and add a 1 px navy **Stroke**.

## Scale and tilt the burgee

![The Burgee group just after a uniform scale to 90 percent, its transform box framing the smaller flag](27-burgee-scale.webp)

1. Click the `Burgee` group and press **V**. The handles frame the whole flag.
2. Hold [[Cmd]] and drag the bottom-right corner handle in toward the middle until the **Info** panel shows the flag at about 90 % of its width. [[Cmd]] keeps the proportions. Press Enter.

## Rotate it into place

![The burgee group mid-rotation, its transform box turned a few degrees counter-clockwise](28-burgee-rotate.webp)

1. Press just outside the top-right corner handle and drag up a little, turning the flag about 6° counter-clockwise. Press Enter.
2. Drag the flag so it's centred on `x 1640` with its top edge about 150 px from the top of the sheet.

## Tilt and drop the tab with the grid

![The crew tab group rotated slightly and being dragged down with Show Grid on, the grid lines visible across the sheet](29-tab-grid.webp)

1. Select `Crew Tab` through `REGATTA CREW` and group them as `Crew Tab Patch`.
2. Rotate the group about 3° counter-clockwise, the same direction as the burgee, and press Enter.
3. Turn on **View → Show Grid** and **View → Snap to Grid**, then drag the tab down about 20 px. With the grid snapping, the move jumps in whole grid steps, so it's easy to drop it a set distance. Turn the grid and snapping off again.
4. Centre the tab on `x 1640` too, so the burgee and tab line up, with the tab's bottom edge about 170 px above the bottom of the sheet.

## Light the cloth, save and export

![The finished patch set in Lopsy: the roundel, the tilted burgee and the crew tab on softly lit sailcloth](30-light-and-grain.webp)

1. Click **Background** and add a layer called `Window Light`. Set up a **Radial** gradient from `#FFF6E0` at full opacity to `#FFF6E0` at zero opacity. Drag from the top left of the badge toward the sheet's bottom-right corner. Set its blend mode to **Soft Light** and its opacity to `70 %`.
2. Add a layer called `Grain` above it, fill it with `#808080` and run **Filter → Add Noise…** with **Amount** `18`, **Mono** and **Gaussian**. Set it to **Overlay** at `22 %`. That gives the cloth a little tooth.
3. Choose **File → Save Project** to keep every layer, path and live text, then **File → Quick Export PNG**.

Swap the name, the year and the boat for your own club. The same badge works
with a biplane, a locomotive or a skyscraper in front of the sun.
