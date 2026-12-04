---
title: Design a Voxel Logo for a Stationery Shop
description: Build a voxel quill-and-inkwell logo in Lopsy by stamping one grey cube with the Move tool, then colouring each material with a Gradient Map.
published: 2026-12-03 17:00
updated: 2026-12-03
level: Intermediate
duration: 120
tags: logo, voxel, isometric, branding, gradient map, pen tool, move tool, layer groups, typography, pixel art
related: voxel-hot-chocolate-tin-label, isometric-architecture-studio-logo, voxel-cabin-website-landing-page
cover: cover.jpg
coverAlt: Lopsy at fit-to-screen zoom with the finished Quill & Vellum logo on the canvas: a voxel quill in a cobalt inkwell inside a gold hexagon, above the cream wordmark, with the Layers panel open on the right
finished: finished-quill-and-vellum-logo.webp
finishedAlt: The finished Quill & Vellum logo on deep navy. Inside a gold double-line hexagon, a cream stack of vellum sheets holds a cobalt voxel inkwell with a brass collar. A voxel quill leans out of it to the upper right, with coral vanes either side of a cream spine, and its tip breaks out through the top-right edge of the hexagon. A violet-black ink spill wraps round the front of the bottle and three ink-drop cubes float to the left, the smallest one tumbling. Below, Quill & Vellum is set in cream serif type with a coral shadow, over STATIONERS · BOOKBINDERS in gold pixel type and EST. 1912 between two short gold rules
project: tutorials/voxel-quill-vellum-stationery-logo/674d6528340b/voxel-quill-vellum-stationery-logo.lopsy
---

**Voxel art** builds everything from identical little cubes. Seen from the classic 2:1 isometric angle, each cube shows a top diamond, a left face and a right face. Give each kind of face its own shade, keep the light coming from one side, and any pile of cubes reads as a solid object.

In this tutorial you'll make a 1600 × 1600 px logo for **Quill & Vellum**, an invented stationer and bookbinder. The mark is a voxel quill standing in an inkwell on a stack of vellum, with a spill of ink and a few flying drops, inside a gold hexagon. Under it sits a classic serif wordmark with a small pixel-type tagline.

There's a shortcut that makes voxel art fast in Lopsy. You draw **one** grey cube with the Pen, then build everything by copying it with the **Move** tool: an Alt-drag stamps a copy, and the grid snaps every copy into place. Each material lives in its own layer group, and a **Gradient Map** on the group turns the grey cubes into cream, cobalt, brass or coral. You never paint a coloured face by hand.

You'll use:

- the **Pen** with the Paths panel's **Path to Selection** and **Stroke Path**
- the **Pencil** with Shift-click straight lines
- the **Move** tool: Alt-drag copies, grid snapping, a uniform scale and a rotation
- **Copy**, **Cut** and **Paste**, **Merge Down** and **Layer → Group Layers**
- **Gradient Map** adjustments on groups
- **Brightness/Contrast**, **Texture**, **Gaussian Blur** and a radial **Gradient**
- the **Text** tool with a **Drop Shadow**

The fonts are free Google Fonts from Lopsy's font picker: **Young Serif** for the wordmark and **Silkscreen** for the small lines.

Here's the palette. Each material is a Gradient Map ramp, listed from its shadow end to its highlight end:

- Background navy `#161B36`, glow `#3A4A8C`, contact shadow `#03040C`
- Master cube greys `#555555` / `#888888` / `#BBBBBB` / `#EEEEEE` (right face, left face, top, bevel)
- Vellum `#3A2C1E` → `#C9B08A` → `#E6D7B8` → `#FAF1DE` → `#FFFDF6`
- Inkwell glass `#050824` → `#15277A` → `#2F5BD6` → `#6A98FF` → `#DCE8FF`
- Ink `#07040F` → `#1B1233` → `#33256B` → `#4F63D9` → `#C9D6FF`
- Brass `#1E1204` → `#8A5A12` → `#C98E26` → `#F2C14E` → `#FFF1C2`
- Quill horn `#2A1608` → `#A8743A` → `#D49E5A` → `#EBC48A` → `#FFF1D6`
- Feather `#3A0E18` → `#C8463E` → `#F06A50` → `#FF9070` → `#FFE3CF` → `#FFF8F0`
- Type cream `#F3E6C8`, gold `#E3B04B`, coral shadow `#C8463E`

> **Tip:** One cube is **64 px wide**: a 64 × 32 top diamond on two sides 32 px tall. With the grid at 16 px that's 4 squares wide, and every cube edge runs along a grid line or a diagonal through grid corners. Moving one cube along the sheet is always **2 squares across and 1 square down**, and stacking one on top is **2 squares straight up**.

> **Tip:** Key names are Mac keys. On Windows and Linux, use Ctrl for Cmd and Alt for Option.

## Set up a navy canvas with a 16 px grid

![A 1600 by 1600 canvas filled with deep navy, with a fine grid over it and the Grid slider in the options bar set to 16 px with Snap ticked](01-navy-canvas-grid.webp)

1. Open [Lopsy](/). In the **New Document** dialog set **Width** and **Height** to `1600`, and click **Create**.
2. Click the **Background** layer, type `#161B36` into the Color panel's hex field and choose **Edit → Fill**.
3. Choose **View → Show Grid**. Drag the **Grid** slider at the right of the options bar to **16px**, and make sure **Snap** is ticked.

## Trace the master cube with the Pen

![Zoomed in on the top-left corner of the canvas: a grey hexagon with its left face selected by marching ants, drawn with the Pen on the grid](02-pen-cube-faces.webp)

Every cube in the logo is a copy of this one, drawn in grey. Zoom in on the top-left corner with Cmd and the scroll wheel.

1. Click `Layer 1` and rename it `Master Cube` (double-click the name).
2. Pick the **Pen** ([[P]]). Click the grid corner 5 squares from the left edge and 3 down from the top (`80, 48`): that's the cube's top point. Then click, going clockwise: 2 squares right and 1 down, then 2 more down, then the bottom point (2 left, 1 down), then 2 left and 1 up, then 2 up. Click the first point again to close the hexagon.
3. Open the **Paths** panel from the strip on the right edge of the window. Click **Path to Selection** (the dotted square), then **Delete Path** (the bin). The hexagon is now a selection.
4. Set the colour to `#555555` and choose **Edit → Fill**. That's the right face, the darkest one, filled across the whole cube.
5. Pen the **left face**: the upper-left corner, the centre point (2 squares straight below the top point), the bottom point, and the lower-left corner. Click **Path to Selection**, then **Delete Path**, and fill with `#888888`.
6. Pen the **top diamond**: the top point, the right corner, the centre point and the left corner. Fill it with `#BBBBBB`, then [[Cmd+D]] to deselect.

## Bevel the edges with the Pencil

![The master cube close up with a thin near-white line along the two front edges of its top and down its front corner](03-master-cube-bevel.webp)

A thin light line on the front edges makes each cube catch the light. When cubes sit side by side, these lines become the seams between them.

1. Pick the **Pencil** ([[N]]), set **Size** to `2` and the colour to `#EEEEEE`.
2. Click the left corner of the top diamond, **Shift-click** the centre point, then Shift-click the right corner. Each Shift-click draws a straight line from the last point.
3. Click the centre point again and Shift-click the bottom point, to light the front vertical edge.

## Make a pale twin for the quill's spine

![The grey master cube with a much paler copy of it six grid squares below](04-pale-light-cube.webp)

The quill's spine (the rachis) needs paler cubes than the feather, so the same Gradient Map turns it cream instead of coral.

1. Click **Duplicate Layer** at the bottom of the Layers panel and rename the copy `Light Cube`.
2. Pick the **Move** tool ([[V]]) and drag the copy straight down 6 grid squares (96 px), so it sits just below the original.
3. Choose **Filter → Brightness/Contrast…**, set **Brightness** to `40` and **Contrast** to `-80`, and click **Apply**.

## Paste a cube and stamp the first row

![A row of six grey cubes running down to the right from the top of the sheet, with the last copy still selected and carrying transform handles](05-first-row-stamped.webp)

Now for the stamping trick.

1. While you're still zoomed in, click `Master Cube`. Pick the **Rectangular Marquee** ([[M]]) and drag a box tightly around the cube. Press [[Cmd+C]].
2. Zoom out so you can see the middle of the canvas. Around 100% is comfortable; the screenshots are at fit-to-screen.
3. Click **Background** and press [[Cmd+V]]. The cube is pasted onto a new layer, in place and selected, with the Move tool active. Rename the layer `Sheet`.
4. Drag the pasted cube to the middle of the canvas, a little above centre. This is the back corner of the vellum sheet. In the finished logo its top point is at `768, 800`, and the status bar shows the cursor's position as you drag.
5. Hold **Option** and drag the cube **2 squares right and 1 down**. Always start the drag in the middle of the cube: a press near its edge grabs a transform handle instead. Option-dragging a selection leaves the original where it was and moves a copy, and the grid snap lands the copy exactly against it.
6. Option-drag the new copy the same way four more times, for a row of six cubes.

Each copy is drawn on top of the one before, so always stamp from the back towards the front.

## Copy the row into a sheet

![A flat six by six slab of grey cubes on the grid, with the marquee on the last row that was stamped](06-sheet-slab.webp)

1. Press [[Cmd+D]]. With the **Rectangular Marquee**, drag a box around the whole row.
2. Pick the **Move** tool, hold **Option** and drag the row **2 squares left and 1 down**.
3. Option-drag again four more times. You now have a 6 × 6 slab: the vellum.
4. Press [[Cmd+D]].

## Draw the page edges

![The grey slab with two thin darker lines running along both of its side faces, like the edges of a stack of paper](07-page-edges.webp)

A slab of cubes looks like a box. Two lines along the sides make it a stack of paper instead.

1. Pick the **Pencil**, keep **Size** at `2` and set the colour to `#707070`.
2. Click the slab's left corner a third of the way down its side face. Shift-click the front corner at the same height, then Shift-click the right corner. The line follows the bottom edges exactly.
3. Do it again two thirds of the way down.
4. Choose **Layer → Group Layers** and name the group `Vellum`. Click the arrow on the group's row to collapse it, so new layers go above the group instead of into it.

## Build the inkwell body

![A four by four block of cubes two cubes high standing in the middle of the sheet, with the marquee around its top layer](08-inkwell-body.webp)

1. Click the `Vellum` group and press [[Cmd+V]]. The master cube is still on the clipboard, and it lands in place, up in the top-left corner where you drew it. Rename the new layer `Bottle`.
2. Drag the cube onto the sheet so it stands one cube in from the back corner along both edges. Its top point lands on `768, 800`, exactly where the sheet's back cube started.
3. Option-stamp a row of four, 2 squares right and 1 down each time. Marquee the row and Option-drag it 2 left and 1 down, three times, for a 4 × 4 block.
4. Marquee the whole block and Option-drag it **2 squares straight up**. That stacks a second layer of cubes on top.

## Add the neck

![The inkwell with a small two by two block of cubes on top of the body, forming the neck](09-inkwell-neck.webp)

1. Press [[Cmd+D]], then [[Cmd+V]] for another master cube.
2. Drag the cube up so its top point sits on `768, 768`, one cube in from the back of the body's top. Stamp a 2 × 2 block from there: a cube, an Option-drag copy 2 right and 1 down, then marquee those two and Option-drag them 2 left and 1 down.
3. Press [[Cmd+D]] and choose **Layer → Merge Down** to fold the neck into `Bottle`.
4. Choose **Layer → Group Layers**, name the group `Inkwell` and collapse it.

## Add the collar and the quill's base

![A two by two layer of cubes on the neck as a collar, and two single cubes climbing up and to the right from it as the bottom of the quill](10-collar-calamus.webp)

The quill leans to the right. Each cube of it goes **2 squares right and 3 squares up** from the last: one cube up and one cube back.

1. With `Inkwell` selected, press [[Cmd+V]], name the layer `Collar` and stamp a 2 × 2 block on top of the neck, starting with its top point on `768, 736`. Group it as `Brass` and collapse the group.
2. Press [[Cmd+V]] again and name the layer `Calamus`. Stand the cube on the back cube of the collar, with its top point on `768, 704`, then Option-drag a copy 2 squares right and 3 up. These two cubes are the bare end of the quill. Group the layer as `Shaft` and collapse it.

## Stamp the back vane and the rachis

![The pale rachis cubes climbing in a straight diagonal from the top of the calamus, with the grey back-vane cubes behind them](11-rachis.webp)

The quill carries on up the same diagonal for eight more cubes. That run is the rachis, the feather's spine, and the vanes hang off it in short rows. The feather goes on three layers, so the cubes in front always cover the ones behind: `Back Vane`, then `Rachis`, then `Front Vane`.

1. Click `Shaft` and press [[Cmd+V]]. Name the layer `Back Vane`.
2. The back vane is the feather's left side, and the spine isn't there yet, so count its positions on the grid: spine position 1 is 2 squares right and 3 up from the top calamus cube, and each position above it is another 2 right and 3 up. Counting the eight positions from the bottom, it has **0, 1, 2, 2, 1, 1, 0, 0** cubes. The first cube of a row is **2 squares left and 1 up** from the spine position, and a second cube goes another 2 left and 1 up. Stamp the rows from the bottom up, farthest cube first.
3. Press [[Cmd+D]]. Click `Light Cube`, marquee it and press [[Cmd+C]]. Click `Back Vane` and press [[Cmd+V]]. Name the new layer `Rachis`.
4. Drag the pale cube to 2 squares right and 3 up from the top calamus cube, then Option-drag seven more copies the same way, up the diagonal.

## Stamp the front vane

![The whole grey quill: a pale spine with rows of darker cubes either side of it, widest a third of the way up and tapering to the pale tip](12-feather-vanes.webp)

1. Press [[Cmd+D]]. Click `Master Cube`, marquee it and copy it again, click `Rachis` and paste. Name the layer `Front Vane`.
2. The front vane is the right side. From the bottom, its rows have **1, 2, 3, 3, 2, 2, 1, 0** cubes. Each cube is **2 squares right and 1 down** from the one before, starting next to the spine, so stamp each row from the spine outwards.
3. The last rachis cube has nothing either side of it. That's the tip. Press [[Cmd+D]].

## Group the feather and hide the master cubes

![The finished grey model of the inkwell, collar and quill on the sheet, with the Layers panel showing Feather, Shaft, Brass, Inkwell and Vellum groups](13-grey-model.webp)

1. Click `Back Vane`, Shift-click `Front Vane` and choose **Layer → Group Layers**. Name the group `Feather` and collapse it.
2. Hide `Master Cube` and `Light Cube` with their eye buttons. Keep them in the file in case you need another cube later.

Take a minute to check the model. Every seam should line up, and no cube should cover one that's in front of it.

## Colour the vellum with a Gradient Map

![The Vellum group's effects drawer open over the canvas with a Gradient Map added, and the sheet now cream while everything else is still grey](14-gradient-map-vellum.webp)

A Gradient Map recolours by brightness: the darkest grey takes the left end of the gradient and white takes the right end. The three cube faces are three greys, so they pick up three shades of one colour.

1. Click the `Vellum` group and open its effects drawer with the sparkle button on its row.
2. Click **Add Adjustment → Gradient Map**. It starts black to white.
3. Click the left stop and type `#3A2C1E` in the hex field, then click the right stop and type `#FFFDF6`.
4. Click the gradient bar at **33%**, **53%** and **73%** to add three stops. Colour them `#C9B08A`, `#E6D7B8` and `#FAF1DE`. Those positions match the cubes' greys: right faces, left faces, then tops. The drawer scrolls, so scroll up if the bar is out of sight.

## Map the other groups

![The whole emblem in colour on the navy background: cream vellum, a cobalt glass inkwell, a brass collar, a horn-coloured quill base and a coral feather with a cream spine](15-all-groups-mapped.webp)

Add a Gradient Map to each group in the same way, with stops at 0%, 33%, 53%, 73% and 100%:

- `Inkwell`: `#050824`, `#15277A`, `#2F5BD6`, `#6A98FF`, `#DCE8FF`
- `Brass`: `#1E1204`, `#8A5A12`, `#C98E26`, `#F2C14E`, `#FFF1C2`
- `Shaft`: `#2A1608`, `#A8743A`, `#D49E5A`, `#EBC48A`, `#FFF1D6`
- `Feather`: `#3A0E18`, `#C8463E`, `#F06A50`, `#FF9070`, then an extra stop at **85%** in `#FFE3CF` before `#FFF8F0` at 100%

The extra stop at 85% is what makes the pale rachis cream while the vanes stay coral.

The cubes are finished, so turn the grid off with **View → Show Grid**. From here on the arrow keys nudge 1 px at a time instead of a whole grid square.

## Spill some ink

![An L-shaped selection on the vellum along the front and left of the inkwell, traced with the Pen](16-ink-pool-selection.webp)

1. Click the `Inkwell` group (collapsed) and add a layer named `Ink Pool`.
2. With the **Pen**, trace an L-shaped spill on the top of the sheet: along the bottle's left side and across its front, with a step or two in the outline. Keep every edge parallel to one of the sheet's top edges. Click **Path to Selection**, then **Delete Path**.
3. Fill it with `#555555` and press [[Cmd+D]].
4. With the **Pencil** at **Size** `3`, draw a `#BBBBBB` line along the spill's front and left edges with Shift-clicks. Then add three short `#FFFFFF` glints on the pool.
5. Choose **Layer → Group Layers**, name the group `Ink` and give it a Gradient Map: `#07040F`, `#1B1233`, `#33256B`, `#4F63D9`, `#C9D6FF`. The pool turns a deep violet-black, with a blue rim where it catches the light.

## Put glints on the glass

![Close-up of the cobalt inkwell with thin pale vertical reflections on its left and right faces, and the dark ink spill in front](17-glass-glints.webp)

1. Expand the `Inkwell` group, click `Bottle` and add a layer named `Glints`.
2. With the **Pencil** at **Size** `4` and white, click and Shift-click a tall vertical line on the bottle's left face, a little in from its left edge, and a short one beside it. Draw one more on the right face.
3. White sits at the far end of the Inkwell's gradient, so the glints come out pale blue. Collapse the group.

## Scale an ink drop down

![A freshly pasted cube in the canvas corner being shrunk with the Move tool's bottom-right handle, and the first full-size drop already beside the inkwell](18-scale-ink-drop.webp)

1. Expand the `Ink` group, click `Ink Pool` and press [[Cmd+V]]. Name the new layer `Drops` and drag the cube to the left of the bottle, a little above the sheet.
2. Press [[Cmd+D]], then [[Cmd+V]] again. The new cube is selected with handles round it. Name it `Drop 1`.
3. Hold **Cmd** and drag the **bottom-right handle** 16 px up and left, so the cube is three quarters of its size (48 px). Cmd keeps the scale uniform, and the status bar shows where you are.
4. Drag the smaller cube up and left of the first one, press [[Cmd+D]] and choose **Layer → Merge Down**.

## Place the drops

![Three ink-drop cubes of decreasing size flying up and to the left of the inkwell](19-ink-drops.webp)

1. Press [[Cmd+D]], then [[Cmd+V]] for a third cube.
2. Cmd-drag its bottom-right handle 32 px up and left, to half size (32 px).
3. Drag it above the other two, nearer the quill. Press [[Cmd+D]] and choose **Layer → Merge Down**.

The three drops make an arc rising out of the spill.

## Cut the smallest drop and tumble it

![The smallest drop on its own layer, mid-rotation, its transform handles tilted about 30 degrees](20-rotate-tumbling-drop.webp)

1. With `Drops` selected, marquee the smallest drop. Press [[Cmd+X]], then [[Cmd+V]]. It's pasted back in place on its own layer; name it `Tumbling Drop`.
2. With the **Move** tool, hover just outside a corner handle until the cursor changes, and drag about **30°** clockwise.
3. Press [[Cmd+D]] to apply, and collapse the `Ink` group.

A rotated cube breaks the grid on purpose: it looks like it's still in the air.

## Add grain and a glow

![The navy background with a fine grain and a soft blue glow behind the emblem](21-grain-and-glow.webp)

1. Click **Background** and choose **Filter → Texture…**. Leave **Type** on Grain, set **Amount** to `10` and **Size** to `2`, and click **Apply**.
2. Add a layer named `Glow`. Pick the **Gradient** tool, set **Type** to **Radial** and click **Advanced…**. Make two stops, both `#3A4A8C`. Select the right-hand stop and drag the opacity bar under its colour picker all the way to 0%. Click **Done**.
3. Drag from the middle of the emblem about 560 px out to the right.

## Ground it with a contact shadow

![A soft dark shadow spreading under the vellum stack, set to Multiply](22-contact-shadow.webp)

1. Add a layer named `Shadow` above `Glow`.
2. With the **Pen**, trace a diamond around the sheet's footprint, about 16 px outside it on every side and 32 px lower. Click **Path to Selection**, then **Delete Path**, fill with `#03040C` and press [[Cmd+D]].
3. Choose **Filter → Gaussian Blur…** with **Radius** `22`.
4. Open the layer's effects drawer and set the blend mode to **Multiply**, then lower the layer's opacity to **85%**.

## Stroke a hexagon frame

![The Stroke Path dialog over a hexagon path drawn round the emblem, with Width set to 6](23-stroke-path-dialog.webp)

The frame is the outline of one giant cube, so it echoes the voxels.

1. Add a layer named `Frame` above `Shadow`, and set the colour to `#E3B04B`.
2. With the **Pen**, click the six corners of a hexagon centred on `800, 652`. Put the top and bottom points on the centre line at y `232` and `1072`, and the side corners at x `380` and `1220`, y `442` and `862`. Click the first point again to close it.
3. In the **Paths** panel, click **Stroke Path** (the pencil), set **Width** to `6` and click **Stroke**. Then click **Delete Path**.

## Add the inner keyline

![The gold double hexagon around the emblem, with the quill's tip breaking out through the top-right edge](24-hexagon-frame.webp)

1. Pen a second hexagon 22 px inside the first: top and bottom points at y `254` and `1050`, side corners at x `402` and `1198`, y `453` and `851`.
2. Stroke it at **Width** `3` and delete the path.

The quill's tip pokes out through the top-right edge, and only that edge. A single, clear break looks deliberate.

## Type the wordmark

![Quill & Vellum being typed in Young Serif across the canvas below the frame, with a vertical guide down the centre](25-wordmark-typing.webp)

1. Click the top ruler at **800** for a vertical centre guide, and the left ruler at **1142** for a horizontal guide 70 px below the frame.
2. Click the `Feather` group so the type goes on the top level. Pick the **Text** tool ([[T]]) and choose **Young Serif** at **120** px in `#F3E6C8`.
3. Click below the frame and type `Quill & Vellum`. Press **Tab** to finish and name the layer `Wordmark`.
4. Pick the **Move** tool and nudge it with the arrow keys (Shift moves 10 px) until it's centred on the guide with the tops of the capitals touching the horizontal guide. Arrow keys are easier than dragging here, because a drag that starts near the edge grabs a handle.

## Set the tagline and date

![The finished type block: Quill & Vellum, then STATIONERS · BOOKBINDERS in gold pixel type and EST. 1912 between two short gold rules](26-tagline-and-date.webp)

1. Click the `Frame` layer, so the Text tool doesn't restyle the wordmark. Pick the **Text** tool, choose **Silkscreen** at **42** px in `#E3B04B`, click below the wordmark and type `STATIONERS · BOOKBINDERS`. Press **Tab**, name the layer `Tagline`, and in the **Text** panel (the T button on the right-hand strip) set **Letter spacing** to `3`.
2. Click `Frame` again and type `EST. 1912` in Silkscreen at **32** px, letter spacing `3`. Name it `Est`.
3. With the **Move** tool, nudge `Tagline` so it's centred with its tops 50 px below the lowest point of the wordmark (the tail of the Q), and `Est` centred 36 px below the tagline.
4. On `Frame`, with the **Pencil** at **Size** `3` in `#E3B04B`, draw a short rule each side of the date: click 120 px out from the text, then Shift-click 28 px from it, level with the middle of the letters.

## Give the wordmark a coral shadow

![The Wordmark layer's effects drawer with Drop Shadow on: Offset X 0, Offset Y 8, Blur 0 and the coral colour, and the wordmark showing a solid coral edge under each letter](27-wordmark-drop-shadow.webp)

1. Click `Wordmark`, open its effects drawer and turn on **Drop Shadow**.
2. Set **Offset X** to `0`, **Offset Y** to `8`, **Blur** to `0` and **Opacity** to `100`, and set the colour to `#C8463E`.

A shadow with no blur reads as a solid edge, like a letter stamped into card. It also picks up the coral of the feather. Turn the guides off with **View → Show Guides**, then save with **File → Save Project** and export with **File → Quick Export PNG**.
