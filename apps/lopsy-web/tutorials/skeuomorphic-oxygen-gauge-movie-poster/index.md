---
title: Design a Skeuomorphic Sci-Fi Movie Poster in Lopsy
description: Build a sci-fi thriller poster as a spacecraft control panel in Lopsy, with brushed metal, a porthole onto Earth, an analog O₂ gauge and an engraved title plate.
published: 2027-01-01 18:00
updated: 2027-01-01
level: Advanced
duration: 150
tags: movie poster, skeuomorphic, sci-fi, gradient, layer mask, radial symmetry, selections, transforms, perspective, skew, text on path, layer effects, groups, typography, texture
related: steampunk-orrery-movie-poster, skeuomorphic-enigma-machine-magazine-cover, halftone-tunguska-sci-fi-movie-poster
cover: cover.jpg
coverAlt: Lopsy with the finished Out of Oxygen poster open at fit-to-screen zoom. A dark brushed-metal panel holds a porthole onto Earth, an amber warning lamp, a red-guarded switch and a big cream O₂ gauge, over a steel plate reading OUT OF OXYGEN and a yellow and black hazard band, with the Layers panel open on the right
finished: finished-out-of-oxygen.webp
finishedAlt: The finished Out of Oxygen poster. The whole poster is a dark gunmetal control panel with fine horizontal brushing, grime at the edges and a slotted screw in each corner. A red label-maker strip at the top, stuck on slightly crooked, reads IN SPACE, EVERY BREATH IS COUNTED. Top left, a chrome porthole with eight bolts looks out on black space and the curved edge of the Earth. Top right, an amber warning lamp sits over a black plate reading O₂ LOW, and below it a toggle switch in a dark housing has a red flip guard tipped open on its hinge above a plate reading MANUAL PURGE. In the centre a large chrome-bezelled gauge with a cream dial reads O₂ CABIN SUPPLY %, numbered 0 to 100, with a red zone from 0 to 20 and an amber zone to 30. Its red needle points deep into the red, and the words LIFE SUPPORT, PRIMARY O2 LOOP and DO NOT ISOLATE curve round the top of the bezel. Below an engraved seam, a brushed steel plate with four screws carries OUT OF OXYGEN in dark stencil capitals, over a three-line billing block, the line MARCH 27 • ONLY IN CINEMAS, and a worn yellow and black hazard-striped band along the bottom edge
project: tutorials/skeuomorphic-oxygen-gauge-movie-poster/a8d139611180/skeuomorphic-oxygen-gauge-movie-poster.lopsy
---

*Skeuomorphism* means drawing a thing to look like the physical object it
stands for: the leather-stitched calendar, the wooden bookshelf, the
brushed-aluminium music app. It went out of fashion in interfaces around 2013,
but on a poster it's a great storytelling trick. Instead of showing the danger,
you show the instrument that reports it, and let the viewer fill in the rest.

In this tutorial you'll make a one-sheet for ***Out of Oxygen***, a made-up
survival thriller. The whole poster is a spacecraft life-support panel at
1600 × 2400 px: brushed gunmetal with rivets, a porthole onto Earth, an amber
warning lamp, a guarded purge switch, a big analog O₂ gauge with its needle in
the red, an engraved title plate and a hazard-striped kick plate. Almost
everything is drawn from shapes, selections and gradients. The only photo is
NASA's Apollo 17 picture of Earth, which is in the public domain. Download it
from NASA or Wikimedia Commons (search for *The Blue Marble*) before you start. A copy about 1200 px square is plenty.

Along the way you'll learn how to:

- make brushed metal from **Add Noise** and **Motion Blur**, and light it with an **Overlay** gradient
- duplicate small parts with [[Alt]]-drag, and paste them in place with [[Cmd+C]] / [[Cmd+V]]
- scale a dropped photo with its corner handle and clip it with a **layer mask**
- build rings and wedges by adding, subtracting and intersecting selections
- paint a whole dial of tick marks, and a ring of bolts, with **Radial Symmetry**
- bend an object back in space with **Perspective**, and make hazard stripes with **Skew**
- run lettering round a bezel with the **Pen** tool and **text on a path**
- fake chrome, glass and engraving with gradients and layer effects
- group the parts, then scale and move a whole group at once

The palette:

- Gunmetal `#3C4247`, seam shadow `#1D2024`
- Steel `#7D858C` / `#8E979F` / `#C9D0D6`
- Ivory dial `#E9E2CD`, ink `#16181B`
- Alarm red `#D8261C`, hinge red `#8E1812`, tape red `#B3121B`
- Amber `#FFE2A0` → `#FFB020` → `#E07000` → `#8A3A00`
- Zone amber `#FFB01F`
- Hazard yellow `#F2C230`
- Grime `#2A1E12` (Multiply only)

> **Tip:** Shortcuts are written for a Mac. On Windows or Linux use [[Ctrl]] wherever it says [[Cmd]]. Positions are given as `x, y` in document pixels. The status bar at the bottom of the window shows where the pointer is. Name every layer as you make it (double-click its name), because later steps refer to layers by name.

> **Tip:** When a text layer is selected, changing the Text tool's font, size or colour restyles that layer. Before you set up new type, click a picture layer. A click inside an existing text box edits that text, so start new type somewhere empty, even off the page, and drag it into place with the **Move** tool.

> **Tip:** Lopsy's gradient editor keeps each stop's opacity when you type a new colour into it. After a fading gradient, check that every stop of the next one is back at 100 % opacity.

## Brush the gunmetal panel

![A tall grey document with fine horizontal brushing, guides at both margins and the centre, and a soft light pool in the upper half](01-brushed-gunmetal.webp)

1. Choose **File → New**, set **Width** `1600` and **Height** `2400`, and click **Create**.
2. Click **Background**, set the foreground colour to gunmetal `#3C4247` and choose **Edit → Fill**.
3. Run **Filter → Add Noise…** with **Amount** `70`, **Mono** and **Gaussian**. Then run **Filter → Motion Blur…** with **Angle** `0` and **Distance** `90`. The noise is pulled sideways into long streaks, which is exactly what brushed metal looks like up close.
4. Click the top ruler at x `70`, `800` and `1530` to drop guides for the margins and the centre. Click the left ruler at y `1255` (the gauge centre), `1830` and `2290` (two panel seams).
5. Rename `Layer 1` to `Lighting`. Pick the **Gradient** tool, set **Type** to **Radial**, and in **Advanced…** make two stops: white at 30 % opacity and black at 75 %. Drag from `800, 800` a long way out to the right, about 1500 px. Set the layer's blend mode to **Overlay**. The panel is now brighter in the middle and falls off to dark at the corners, as if lit from above.

## Engrave the seams and Alt-drag the rivets

![Four slotted screws in the corners of the upper panel, the last copy still selected with its transform handles](02-rivet-alt-drag-copies.webp)

1. Add a layer called `Seams`. With the **Pencil**, **Size** `4`, seam shadow `#1D2024`, click just off the left edge at y `1830` and [[Shift]]-click just off the right edge to draw a straight line. Do the same at y `2290`.
2. Give `Seams` a **Drop Shadow** in white: **Offset X** `0`, **Offset Y** `3`, **Blur** `0`, **Opacity** `28`. A dark groove with a light lip under it reads as cut into the metal.
3. Add a layer called `Rivets`. With the **Shape** tool on **Ellipse**, fill `#7D858C` and no stroke, click at `110, 110` and create a `34` × `34` circle. With the **Pencil**, **Size** `5`, seam shadow, draw a short diagonal slot across it.
4. Give `Rivets` an **Inner Glow** in `#15181B` (**Size** `8`, **Opacity** `55`) and a **Drop Shadow** (**Offset X** `3`, **Offset Y** `5`, **Blur** `6`, **Opacity** `70`).
5. With the **Rectangular Marquee**, draw a small box around the screw. Switch to the **Move** tool, hold [[Alt]] and drag from the screw to `1490, 110`. That leaves the original and moves a copy. [[Alt]]-drag the copy down to `1490, 1790`, then across to `110, 1790`.
6. Each [[Alt]]-drag is its own undo step, so if a copy lands badly, [[Cmd+Z]] removes just that one and you can drag it again.
7. Real screws never line up. Marquee the bottom-left screw and drag the rotation handle (just outside a corner of the box) about 70° clockwise, then press [[Enter]]. Turn the top-right one about 40° the other way.

## Drop in the Earth and scale it down

![The Apollo 17 photo of Earth in the top-left corner of the page, selected, with its bottom-right handle being dragged inward to shrink it](03-earth-photo-scaling.webp)

The porthole goes in the upper left, centred at `430, 575`. Build what you see through it first, then the frame on top.

1. Click `Lighting` and add a layer called `Space`. With the **Elliptical Marquee**, drag a circle about 450 px across round `430, 575`. Fill it with `#04060A`, then press [[Cmd+D]].
2. With the **Pencil** in `#E8EEF8`, click thirty or so stars inside the circle. Use **Size** `2` for most and `4` for a few.
3. Drag the Earth photo from your desktop onto the canvas. It arrives as a new layer in the top-left corner with its pixels selected. Name it `Earth`.
4. With the **Move** tool, hold [[Cmd]] and drag the bottom-right corner handle inward until the photo is about 70 % of its size (840 px if you used the 1200 px version).
5. Drag the photo over the porthole until a crescent of planet fills the lower right third of it, with black space above. Press [[Enter]].

## Clip the Earth to the glass with a mask

![A circular marquee round the porthole position, over the scaled Earth photo and its black square background](04-porthole-glass-selection.webp)

1. Press [[Cmd+D]]. With the **Elliptical Marquee**, drag a circle about 446 px across round `430, 575`, just inside the black disc, so the photo's square edges will hide under the frame.
2. Click **Add Mask** in the Layers panel. Everything outside the circle is hidden. The photo itself isn't touched, so you can still slide it about later.
3. Adding a mask puts you in mask-edit mode. Click the `Earth` row's name to go back to painting pixels.

## Build the porthole frame and lip

![The chrome porthole ring with a ring-shaped selection inside it, made by subtracting one circle from another](05-porthole-lip-ring-selection.webp)

1. Add a layer called `Porthole Frame`. Drag a circle 600 px across round the porthole centre.
2. With the **Gradient** tool on **Linear**, make four stops: `#EEF2F5`, `#7D868E` at 45 %, `#3B4147` at 60 % and `#B9C1C8`. Drag from the circle's top-left edge to its bottom-right edge. Light and dark bands across a circle are what makes it read as chrome.
3. Drag a circle 490 px across on the same centre and press [[Delete]] to punch out the middle. Press [[Cmd+D]].
4. Give the frame a **Drop Shadow**: **Offset Y** `22`, **Blur** `40`, **Opacity** `75`.
5. Add a layer called `Porthole Lip`. Select the same 490 px circle, then hold [[Alt]] and drag a 430 px circle on the same centre. Holding [[Alt]] subtracts it, leaving a thin ring.
6. Fill the ring with a linear gradient from `#4A5158` at the top left to `#D6DCE1` at the bottom right. It's shaded the opposite way to the frame, so it reads as a step down into the glass.

## Bolt it on with Radial Symmetry

![Eight evenly spaced chrome bolts round the porthole frame, each with a dark rim and a soft shadow](06-porthole-bolts-radial-symmetry.webp)

1. Add a layer called `Bolts`. Pick the **Brush**, **Size** `30`, **Hardness** `100`, **Opacity** `100`, colour `#C9D0D6`.
2. Turn on **Radial Symmetry** in the options bar, set it to `8`, and [[Cmd]]-click the porthole centre to put the symmetry centre there.
3. Click once on the frame straight above the centre, at `430, 302`. You get eight dots, evenly spaced. Turn **Radial Symmetry** off again.
4. Give `Bolts` an **Inner Glow** in `#1B1F23` (**Size** `10`, **Opacity** `80`) and a **Drop Shadow** (**Offset X** `3`, **Offset Y** `5`, **Blur** `5`, **Opacity** `75`). Flat dots become domed bolt heads.

## Fog and shine on the glass

![The finished porthole: thick chrome frame, eight bolts, a faint haze and a pale crescent of reflection across the left of the glass](07-porthole-glass.webp)

1. Add a layer called `Glass Fog`. Select a circle just inside the glass and run **Filter → Smoke…** with **Scale** `6` and **Turbulence** `60`. Set the layer to **Screen** at `22 %` opacity for a faint breath of condensation.
2. Add a layer called `Glass Shine`. Select a circle about 400 px across on the porthole centre. Hold [[Alt]] and drag a larger circle that starts up and to the right of it and runs off past the bottom right. What's left is a crescent along the upper left of the glass.
3. Fill it with a linear gradient from white at 22 % opacity to white at 0 %, dragged from the top left of the glass towards its centre. Press [[Cmd+D]].

## Add the amber warning lamp

![An amber lamp in a steel bezel at the top right, glowing softly, over a black plate reading O₂ LOW](08-warning-lamp.webp)

The controls go in a column at x `1130`.

1. Click `Glass Shine` and add a layer called `Lamp Bezel`. With the **Shape** tool on **Ellipse**, fill `#202428`, stroke `#8E979F` at **Width** `12`, create a `184` × `184` circle at `1130, 290`. Add a **Drop Shadow** (**Offset Y** `14`, **Blur** `24`, **Opacity** `70`).
2. Add a layer called `Lamp Lens`. Select a circle 136 px across on the same centre. With the **Gradient** tool on **Radial**, make four stops: `#FFE2A0`, `#FFB020` at 30 %, `#E07000` at 78 % and `#8A3A00`. Drag from a point a little up and left of the centre out past the bottom right of the lens. The hot spot is off-centre, the way a light catches curved glass.
3. Give the lens an **Outer Glow** in `#FF7A00` (**Size** `60`, **Opacity** `60`) and an **Inner Glow** in `#6E3000` (**Size** `16`, **Opacity** `65`). For a touch of light spill, run **Filter → Bloom…** on it with **Threshold** `75`, **Soft Knee** `40`, **Radius** `24` and **Intensity** `45`.
4. Add a layer called `Lamp Label`. With the **Shape** tool on **Rectangle**, fill `#0E1012` and no stroke, create a `236` × `56` rectangle at `1130, 430` with **Corner Radius** `6`.
5. Type `O₂ LOW` in **Michroma** `26`, `#F1F1EC`, centred, **Letter spacing** `4`, and centre it on the plate. Name the layer `O2 LOW`. Michroma has a real subscript ₂, so use it rather than a plain 2.

## Build the purge switch and tip its guard back

![A red rectangle above the switch housing being bent in Perspective mode: its top corners pulled inward so it narrows away from the hinge](09-flip-guard-perspective.webp)

1. Click `Lamp Label` and add a layer called `Switch Plate`. Create a `240` × `250` rectangle at `1130, 700`: fill `#2A2F34`, stroke `#5C646C` at **Width** `4`, **Corner Radius** `16`. Add a **Drop Shadow** (**Offset Y** `10`, **Blur** `18`, **Opacity** `70`).
2. Add a layer called `Switch Lever`. Create an `82` × `82` circle at `1130, 720` in `#6F7880` with a `#1F2327` stroke at **Width** `4`. This is the collar.
3. With the **Lasso**, outline the lever: a tapered bar from the collar's centre up about 100 px, 22 px wide at the bottom and 32 px at the top. Fill it with a linear gradient from `#8B949C` through `#F3F6F8` at 40 % to `#59626A`, dragged straight across the lever from left to right. That's a lit cylinder.
4. Select a circle 42 px across at the top of the lever and fill it with a radial gradient from white to `#6B747C`, starting up and left of its centre. Give the layer a **Drop Shadow** (**Offset X** `8`, **Offset Y** `12`, **Blur** `8`, **Opacity** `60`).
5. Add a layer called `Guard`. Create a `160` × `120` rectangle centred at `1130, 515` in alarm red `#D8261C`, **Corner Radius** `10`, so its bottom edge sits on the housing's top edge at y `575`.
6. [[Cmd]]-click the `Guard` thumbnail to select it. With the **Move** tool, choose **Perspective** in the options bar and drag the top-left corner handle in and down about 30 px. The top-right corner mirrors it, so the lid narrows away from you as if it's tipped back on its hinge. Press [[Enter]], then switch back to **Free**.

## Finish the switch with a hinge and a label

![The finished controls column: amber lamp, O₂ LOW plate, the red guard tipped open on a dark-red hinge over the toggle switch, and a black MANUAL PURGE plate under the housing](10-purge-switch.webp)

1. On the `Guard` layer, create a `176` × `18` rectangle centred at `1130, 575` in `#8E1812` with **Corner Radius** `9`, right across the housing's top edge. That's the hinge barrel.
2. Give `Guard` a **Stroke** in `#7A1010` at **Width** `4`, and a **Drop Shadow** in `#2A0000` (**Offset Y** `12`, **Blur** `14`, **Opacity** `55`). Set its opacity to `88 %`.
3. Click `Switch Lever` and add a layer called `Purge Label`. Create a `270` × `46` rectangle in `#0E1012`, **Corner Radius** `6`, centred at `1130, 862`, just under the housing.
4. Type `MANUAL PURGE` in **Michroma** `16`, `#D8D8D8`, **Letter spacing** `4`, and centre it on the plate. Name it `MANUAL PURGE`. Keep it small: a label that overhangs its plate looks like a mistake.

## Lay in the gauge bezel, dial and warning zones

![A cream dial inside a chrome bezel, with a ring-shaped selection cut down to a wedge on the lower left, ready to fill red](11-red-zone-selection.webp)

The gauge is built big, centred on the `1255` guide, and scaled down at the end.

1. Click `Lighting` and add a layer called `Bezel`. Select a circle 960 px across round `800, 1255`. Fill it with a linear gradient: `#F6F8FA`, `#C3CAD0` at 30 %, `#727A82` at 62 % and `#3A4046`, dragged from its top left to its bottom right. The light comes from the top left, the same as on the porthole and the lamp. Add a **Drop Shadow** (**Offset Y** `30`, **Blur** `60`, **Opacity** `80`).
2. Add a layer called `Bezel Step`. Fill an 866 px circle with a linear gradient from `#2A2F34` through `#6D767E` at 50 % to `#E3E8EC`, in the same direction as before.
3. Add a layer called `Dial`. Fill an 810 px circle with ivory `#E9E2CD`. While it's still selected, run **Add Noise** with **Amount** `6`, **Mono** and **Gaussian** for a faint printed-card texture. Give it an **Inner Glow** in `#4A4232` (**Size** `70`, **Opacity** `60`). That's the shadow the bezel casts onto the face.
4. The dial runs through 300°, from 0 at seven o'clock round the top to 100 at five o'clock. Each 10 on the scale is 30°. Add a layer called `Zones`. Select a circle 796 px across, then [[Alt]]-drag a 704 px circle on the same centre to leave a ring.
5. Hold [[Shift+Alt]] and, with the **Lasso**, draw a wedge from the dial centre out past the ring, covering the arc from 0 (seven o'clock) up to 20 (nine o'clock). [[Shift+Alt]] *intersects*, so only the part of the ring inside the wedge stays selected. Fill it with alarm red.
6. Repeat for 20 to 30 (nine to ten o'clock) and fill it with `#FFB01F`. Press [[Cmd+D]].

## Paint the tick marks with Radial Symmetry

![Black tick marks all round the dial, and a wedge selection over the bottom, where the scale shouldn't run](12-tick-marks-gap-selection.webp)

1. Add a layer called `Ticks`. Pick the **Brush**, **Hardness** `100`, **Opacity** `100`, ink `#16181B`, **Size** `5`.
2. Turn on **Radial Symmetry**, set it to `60` and [[Cmd]]-click the dial centre. Drag a short stroke straight down from the dial's top edge, about 22 px long. Sixty minor ticks appear, one every 6°, which is 2 on the scale.
3. Set **Size** `11`, set the symmetry to `12`, and drag a longer stroke of about 50 px from the same spot. Those are the major ticks, one per 10. Turn **Radial Symmetry** off.
4. With the **Lasso**, draw a wedge from the centre over the bottom of the dial, between the 0 and 100 ticks but not touching them, and press [[Delete]].

## Number the dial

![The dial numbered 0 to 100 in condensed black figures beside the major ticks, with O₂ and CABIN SUPPLY % in the upper middle](13-dial-numerals.webp)

1. Type each number as its own layer in **Barlow Condensed** **SemiBold** `64`, ink, centred, and name it after its value (`n0`, `n20` and so on). Centre each one about 300 px from the dial centre, beside its major tick:
   - `0` at `650, 1515` and `100` at `950, 1515`
   - `20` at `500, 1255` and `80` at `1100, 1255`
   - `40` at `650, 995` and `60` at `950, 995`
2. Type `O₂` in **Michroma** `74`, ink, and centre it at `800, 1080`. Name it `O2 mark`.
3. Type `CABIN SUPPLY %` in **Barlow Condensed** **SemiBold** `27`, `#2E2B25`, **Letter spacing** `4`, and centre it at `800, 1147`. Name it `Supply caption`. Michroma draws a stylised % that reads as `o/o` at small sizes, so the caption uses Barlow instead.

## Draw the needle upright, then swing it into the red

![A red needle on its own layer inside a rotated transform box, swung round to point low into the red zone](14-needle-rotating.webp)

Drawing the needle straight up and then turning it is far easier than lassoing it at an angle.

1. Click `Supply caption` and add a layer called `Needle`. With the **Lasso**, draw a long thin spike pointing straight up from the dial centre to just short of the ticks (about 370 px). Make it about 26 px wide at the centre, tapering to a point, with a short stub of tail (about 85 px) below the centre. Fill it with alarm red.
2. Fill a 50 px circle at the end of the tail, at `800, 1345`, for the counterweight.
3. Draw a tall, narrow marquee round the whole needle. With the **Move** tool, drag a rotation handle about 129° anticlockwise, until the point aims at about 7 %, deep in the red.
4. The box turns about its own centre, not the needle's pivot. Drag inside the box until the needle's pivot is back on the dial centre, then press [[Enter]].
5. Give `Needle` a **Drop Shadow** in `#2B2415` (**Offset X** `16`, **Offset Y** `20`, **Blur** `10`, **Opacity** `40`). The offset lifts the needle off the face.

## Cap the pivot and add glass glare

![The gauge with a chrome hub over the needle's pivot, a broad pale crescent of glare across the upper left of the dial and a small glint](15-hub-and-glass-glare.webp)

1. Add a layer called `Hub`. Fill a 92 px circle on the dial centre with a radial gradient from white through `#9AA3AB` at 50 % to `#30363C`, starting up and left of the centre. Fill a 20 px circle in `#1B1F23` in the middle for the pin. Add a **Drop Shadow** (**Offset X** `8`, **Offset Y** `10`, **Blur** `10`, **Opacity** `55`).
2. Add a layer called `Dial Glass`. Select the 810 px dial circle, then [[Alt]]-drag a larger circle offset down and to the right, from about `475, 960` to past the bottom right of the gauge. That leaves a crescent along the upper left.
3. Fill the crescent with a linear gradient from white at 55 % to white at 0 %, dragged from the top left of the dial towards its centre.
4. For a glint, fill a small 92 × 28 px ellipse in white at about `575, 1015`. Turn it 42° anticlockwise with its rotation handle so it follows the curve of the glass, then press [[Enter]] and [[Cmd+D]].
5. Run **Filter → Gaussian Blur…** at **Radius** `6`, and set the layer to **Screen**.

## Run engraved lettering round the bezel

![A Pen-tool arc over the top of the gauge with its handles showing, and LIFE SUPPORT • PRIMARY O2 LOOP • DO NOT ISOLATE curving along the bezel](16-bezel-text-on-path.webp)

1. Click `Bezel Step`. Pick the **Pen** tool. Lay down three smooth anchors on the middle of the bezel ring, at about half past nine, twelve and half past two. Drag each one clockwise along the curve, so its handles follow the ring:
   - at `366, 1147`, drag up and slightly right to about `416, 948`
   - at `800, 808`, drag straight right to about `1005, 808`
   - at `1234, 1147`, drag down and slightly right to about `1284, 1346`
2. Click the **Commit path** check button in the options bar. Don't press [[Enter]]: that strokes the path onto the layer.
3. Type `LIFE SUPPORT  •  PRIMARY O2 LOOP  •  DO NOT ISOLATE` in **Barlow Condensed** **SemiBold** `25`, `#1C2024`, centred, **Letter spacing** `5`. Name it `Bezel text`.
4. With the **Text** tool, choose **Path 1** from the **Path** menu in the options bar. The text leaps onto the arc, centred over the top. The end of the line runs under the purge label for now; you'll fix that when you shrink the gauge at the end. The blue path outline is only a guide and doesn't export.
5. Give it a white **Drop Shadow** (**Offset Y** `2`, **Blur** `0`, **Opacity** `55`) so it looks stamped into the chrome.

## Make the title plate and paste on its screws

![A brushed steel plate across the lower panel, with one screw just pasted and moved onto its top-left corner](17-title-plate-screw-pasted.webp)

1. Click `Seams` and add a layer called `Title Plate`. Create a `1380` × `240` rectangle at `800, 1975` in `#AAB2B9`, **Corner Radius** `14`.
2. [[Cmd]]-click its thumbnail to select it, and run **Add Noise** (**Amount** `30`, **Mono**, **Gaussian**) and **Motion Blur** (**Angle** `0`, **Distance** `70`), the same brushing as the panel. Press [[Cmd+D]].
3. Give it a **Drop Shadow** (**Offset Y** `12`, **Blur** `22`, **Opacity** `75`), a white **Inner Glow** in `#F4F7F9` (**Size** `6`, **Opacity** `80`) for a bright edge, and a **Stroke** in `#3E454C` at **Width** `2`.
4. Click `Rivets`, marquee the top-left screw, and press [[Cmd+C]] then [[Cmd+V]]. The copy pastes in place as a new layer. Name it `Plate Screws`, and drag the screw onto the plate's top-left corner, about 36 px in from each edge.
5. [[Alt]]-drag copies to the other three corners, then press [[Enter]] and [[Cmd+D]]. Copy `Rivets`' effects (**Copy effects** in the effects drawer) and paste them onto `Plate Screws`.
6. Click `Title Plate`. Pick the **Dodge** tool, set it to **Burn**, **Exposure** `14`, **Size** `90`, and dab once over each screw. It leaves a faint dark patch, the wear from fingers and screwdrivers.

## Engrave the title in stencil capitals

![OUT OF OXYGEN in dark stencil capitals, centred on the steel plate between the four screws](18-engraved-title.webp)

1. Type `OUT OF OXYGEN` in **Stardos Stencil** **Bold** `134`, `#262B30`, centred, **Letter spacing** `8`. Name it `Title`.
2. Centre it on the plate with the **Move** tool. It should leave about 60 px clear of the screws on each side.
3. Give it an **Inner Glow** in black (**Size** `7`, **Opacity** `85`) and a **Drop Shadow** in `#F2F5F7` (**Offset Y** `3`, **Blur** `0`, **Opacity** `70`). A dark inner edge plus a light lip below is what engraving looks like under a top light.

## Stick on a label-maker tagline

![A red label-maker strip reading IN SPACE, EVERY BREATH IS COUNTED. at the top of the poster, grouped and being turned slightly with its rotation handle](19-dymo-tape-tagline.webp)

1. Click `Rivets` and add a layer called `Tape`. Create an `880` × `64` rectangle at `800, 120` in `#B3121B`, **Corner Radius** `12`. [[Cmd]]-click its thumbnail and run **Add Noise** at **Amount** `8` (**Mono**, **Gaussian**) for a plastic grain. Add a **Drop Shadow** (**Offset X** `2`, **Offset Y** `5`, **Blur** `5`, **Opacity** `65`).
2. Type `IN SPACE, EVERY BREATH IS COUNTED.` in **Share Tech Mono** `36`, `#F6F2EA`, **Letter spacing** `3`, and centre it on the tape. Name it `Tagline`. Give it a **Drop Shadow** in `#4A0000` (**Offset Y** `2`, **Blur** `0`, **Opacity** `60`) so the letters look pressed up out of the strip.
3. With `Tagline` selected, [[Cmd]]-click `Tape` so both layers are selected, press [[Cmd+G]] and name the group `Tagline Label`.
4. With the **Move** tool, drag the group's top-right rotation handle up about 1.5°, then press [[Enter]]. A label stuck on by hand is never quite level.

## Set the billing, then lay out the hazard stripes

![The grid showing over the poster, with a row of narrow marquees along the bottom band, all part of one selection](20-hazard-stripe-marquees.webp)

1. Click `Title` and type the billing block in **Barlow Condensed** **Medium** `25`, `#A3ABB2`, centred, **Letter spacing** `2`, **Line height** `1.3`. Use three lines of credits (production company, director, cast, crew). Centre it about 60 px below the plate. Name it `Credits`.
2. Type `MARCH 27  •  ONLY IN CINEMAS` in **Michroma** `22`, `#D4D8DB`, **Letter spacing** `6`, and centre it about 50 px above the lower seam. Name it `Release`.
3. Click `Seams` and add a layer called `Hazard`. Select from the `2290` seam down past the bottom edge, fill it with hazard yellow `#F2C230`, and press [[Cmd+D]].
4. Add a layer called `Stripes`. Turn on **View → Show Grid** and **View → Snap to Grid**, and turn off **View → Snap to Guides** for now.
5. With the **Rectangular Marquee**, drag a 64 px-wide bar from the left edge, from just above the band to past the bottom. Hold [[Shift]] and drag another every 160 px across the page. [[Shift]] adds each bar to the selection. Start the first bar right at the left edge of the page.
6. Fill with ink and turn the grid, grid snapping and guide snapping back to how they were.

## Skew the stripes to 45°

![The stripes in Skew mode, the top edge being dragged right so every bar leans into a diagonal](21-hazard-stripes-skewing.webp)

1. Marquee the whole band, from a little above the stripes to past the bottom edge.
2. With the **Move** tool, choose **Skew** in the options bar. Drag the top-middle handle to the right by about the height of the band (roughly 124 px), which leans the bars to 45°. The bottom edge stays pinned, so the bars lean over into diagonals. Press [[Enter]] and switch back to **Free**.
3. Because the yellow gaps are wider than the slide, the corners stay filled. If a triangle of bare metal shows at the bottom left, add one more bar there.

## Clip and chip the hazard band

![The finished hazard band in worn yellow and black stripes below the billing block and the release line](22-hazard-band-and-billing.webp)

1. Select the band from the seam down, press [[Shift+Cmd+I]] to invert the selection, and press [[Delete]] to trim the stripes above the band. Press [[Cmd+D]].
2. Pick the **Eraser**, **Size** `14`, **Opacity** `70`. On `Stripes`, drag short nicks along the edges of a few black bars, where boots and trolleys would chip the paint.
3. Give `Hazard` an **Inner Glow** in black (**Size** `16`, **Opacity** `70`) so the band sits slightly recessed.

## Age it with grime and scratches

![The poster with darker sprayed grime round the edges and fine light scratches in the metal between the fixtures](23-grime-and-scratches.webp)

1. Click `Stripes` and add a layer called `Grime`. Pick the **Spray** tool, **Size** `240`, **Density** `18`, **Opacity** `55`, colour `#2A1E12`. Drag one long stroke all round the edges of the page.
2. Drop to **Size** `120` and spray a little under the porthole and under the plate's two bottom corners, where dirt collects.
3. Set `Grime` to **Multiply** at `70 %`.
4. Click `Lighting` and add a layer called `Scratches`, so it sits under every fixture. Pick the **Brush**, **Size** `2`, **Hardness** `100`, **Opacity** `80`, `#E6EBEF`, and drag about twenty short, slightly angled strokes across the bare metal.
5. Set `Scratches` to **Screen** at `35 %`. Scratches belong on the panel, not on the glass or the labels, which is why this layer sits low in the stack.

## Add a vignette to the whole poster

![The effects drawer for the Project group, with its adjustment list open and a new Vignette node added](24-vignette-adjustment.webp)

1. Click the `Project` group at the top of the Layers panel and open its effects drawer. For a group, the drawer lists adjustments instead of layer effects.
2. Click **Add Adjustment** and choose **Vignette**. Set it to `40`. The corners darken and the eye is pulled towards the gauge.

## Group the parts and scale the gauge down

![The O2 Gauge group selected with its transform box, being scaled down from the bottom-right corner](25-gauge-group-scaling.webp)

1. A box transform can't carry text that's bound to a path, so click `Bezel text` and click **Rasterize Layer** in the Layers panel's toolbar.
2. Tidy the stack into groups. For each group, click the first layer, [[Cmd]]-click the rest, press [[Cmd+G]] and name it:
   - `Porthole`: `Space`, `Earth`, `Porthole Frame`, `Porthole Lip`, `Bolts`, `Glass Fog` and `Glass Shine`
   - `O2 Gauge`: everything from `Bezel` to `Dial Glass`, including the numbers and `Bezel text`
   - `Controls`: `Lamp Bezel`, `Lamp Lens`, `Lamp Label`, `O2 LOW`, `Switch Plate`, `Switch Lever`, `Purge Label`, `MANUAL PURGE` and `Guard`
   - `Title Block`: `Title Plate`, `Plate Screws`, `Title`, `Credits` and `Release`
3. The gauge crowds the purge label. Click the `O2 Gauge` group and pick the **Move** tool. Hold [[Cmd]] and drag the bottom-right corner handle inward to scale every layer in the group to 90 % together.
4. Drag the group down until the dial centre sits at `800, 1300`, halfway between the controls and the plate, then press [[Enter]].
5. Choose **File → Save Project** to keep the layers, and **File → Quick Export PNG** for the finished poster.
