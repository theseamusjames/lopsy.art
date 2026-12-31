---
title: Design an Infographic Flier for a Tortilla Bakery
description: Design a bold infographic flier for a tortilla bakery in Lopsy, with a four-step process diagram, flat icons, an isotype chart, a bar chart and tear-off tabs.
published: 2026-12-31 18:00
updated: 2026-12-31
level: Intermediate
duration: 120
tags: flier design, small business, infographic, data visualization, isotype, bar chart, icons, shape tool, spray, layer mask, sunburst, grid, groups, transforms, typography
related: swiss-style-tea-bar-flier, steampunk-gauge-data-visualization-poster, collage-spice-shop-grand-opening-flier
cover: cover.jpg
coverAlt: Lopsy with the finished Tres Brasas flier open at fit-to-screen zoom. A chile-red header with a tortilla stack and the words TRES BRASAS sits above four navy process icons, a big 2,400 with rows of gold circles, a bar chart, a navy footer and a strip of tear-off tabs, with the Layers panel open on the right
finished: finished-tres-brasas.webp
finishedAlt: The finished Tres Brasas flier. A chile-red header with soft radiating rays carries a small spaced-out line reading TORTILLERÍA, EST. 1987, BARRIO LOGAN, then TRES in cream and BRASAS in gold, both in a heavy grotesque with a hard dark-red shadow, and a two-line subtitle. On the right a stack of three golden tortillas with brown char speckles casts a soft shadow, and a gold scalloped sticker reading HOT OFF THE COMAL is tilted over the bottom edge. Below, on warm paper, the heading From kernel to comal sits over four navy discs joined by dashed red arrows, each with a red number badge and a flat gold-and-cream icon: a steaming pot, a grinding stone with its rolling pin and a mound of masa, an open tortilla press, and a tortilla puffing on a comal over flames. Each disc has a title, a red mono figure and two lines of description. A thin navy rule leads to a big red 2,400 over the words tortillas come off the comal, two rows of twelve gold circles and the key EACH CIRCLE = 100 TORTILLAS. Beside it a bar chart titled CORN WE GRIND EACH WEEK shows white, yellow, blue and red corn as outlined bars from 320 KG down to 90 KG. A navy footer gives the address, hours and an ORDER AHEAD phone number in gold, and under a dashed cut line eight tear-off tabs each read TRES BRASAS 555-0142 sideways
project: tutorials/infographic-tortilla-bakery-flier/6d6e8422fb1a/infographic-tortilla-bakery-flier.lopsy
---

An *infographic* turns facts into pictures you can take in at a glance: a
row of numbered icons for a process, one big number, a picture chart where
each symbol stands for a quantity. In the 1920s Otto Neurath's *Isotype*
team stacked rows of identical little figures, one for every thousand
people, so anyone could compare amounts without reading a table. The same
tricks work on a corkboard flier, where you have a few seconds to say what a
shop does and why it's worth a visit.

In this tutorial you'll design a letter-size flier for **Tres Brasas**, a
made-up tortilla bakery, at 1700 × 2200 px. It has five parts, top to bottom:
a red **header** with a stack of tortillas, a four-step **process diagram**
("from kernel to comal"), a **stats row** with a picture chart and a bar
chart, a navy **footer** with the address and phone number, and a strip of
**tear-off tabs**. Everything is drawn in Lopsy. No photos are needed.

Along the way you'll learn how to:

- paint soft rays with **Filter → Sunburst** inside a selection
- stack tortillas from **Shape** tool circles, then char them with the **Spray** tool on a layer masked to the tortilla
- recolour one line of a live text layer, and give type a hard **Drop Shadow**
- draw flat icons from shapes, **Lasso** fills and brush strokes
- group each step, then move the whole diagram as one **group**
- build an isotype row with [[Alt]]-drag copies, and a bar chart that **snaps to the grid**
- turn text sideways with **Rotate 90° CCW**, and repeat it with **Duplicate Layer**
- pair **Bricolage Grotesque**, **Chivo Mono** and **Instrument Sans** from the font browser

The palette:

- Chile red `#C23B22`, ray red `#D4512F`, shadow red `#962A15`
- Masa gold `#EDB43C`, light masa `#F7D47A`, toasted masa `#C98D22`
- Blue corn `#2D2A5A`
- Paper `#F4EAD5`, white corn `#FFF8EA`
- Char `#7A3E12`, blister `#8E4A16`, ink `#21160E`
- Grain grey `#808080` (Overlay only)

> **Tip:** Shortcuts are written for a Mac. On Windows or Linux use [[Ctrl]] wherever it says [[Cmd]]. Positions are given as `x, y` in document pixels. The status bar at the bottom of the window shows where the pointer is. Name each layer as you make it (double-click its name), because later steps refer to layers by name.

> **Tip:** When a text layer is selected, changing the Text tool's font, size or colour restyles that layer. Before you set up a new piece of type, click a picture layer. A click inside an existing text box edits that text, so start new type somewhere empty, even off the page, and drag it into place with the **Move** tool.

## Set up the page and the red header

![A tall cream document with guides at both margins and the centre, and a marquee across the top quarter ready to fill](01-header-marquee.webp)

1. Choose **File → New**, set **Width** `1700` and **Height** `2200`, and click **Create**.
2. Click **Background**, set the foreground colour to paper `#F4EAD5` and choose **Edit → Fill**.
3. Click the top ruler at x `100`, `850` and `1600` to drop guides for the margins and the centre. Then click the left ruler at y `660` (bottom of the header), `1384` (bottom of the process diagram) and `1856` (top of the footer).
4. Rename the empty `Layer 1` to `Header`. With the **Rectangular Marquee** (**M**), drag from just off the top-left corner down to the `660` guide, a little past the right edge. Fill it with chile red `#C23B22`, then press [[Cmd+D]].

## Paint heat rays with Sunburst

![The header selected with marching ants while Sunburst paints lighter red rays fanning out from a point on the right](02-sunburst.webp)

The rays come from where the tortillas will sit, so they read as heat.

1. Add a layer called `Rays` and drag the same marquee over the header again. The rays will stay inside it.
2. Set the foreground to ray red `#D4512F` and choose **Filter → Sunburst…**. Set **Rays** `36`, **Length** `100`, **Width** `50`, **Fade** `55`, **Center X** `81` and **Center Y** `14`, then click **Apply**.
3. Press [[Cmd+D]] and lower the layer's opacity to `55 %`. The rays should be felt more than seen.

## Stack three tortillas

![Three golden circles stacked on the right of the header, the lower two showing as thin rims below the top one, with a soft dark-red shadow](03-tortilla-stack.webp)

Each tortilla is the same size and sits a few pixels higher and to the left of the one below, so the lower ones show as rims.

1. Add a layer called `Tortilla Stack`. Pick the **Shape** tool (**U**), set **Shape** to **Ellipse** and **Output** to **Pixels**, set the fill to toasted masa `#C98D22` and remove the stroke.
2. Click once, without dragging, at `1392, 352`. In the **Shape Size** dialog type `540` × `540` and click **Create**. The circle is centred on your click.
3. Change the fill to masa gold `#EDB43C` and create another `540` circle 6 px left and 18 px up, at `1386, 334`.
4. Open the layer's effects and turn on **Drop Shadow**: colour `#5A1508`, **Offset X** `0`, **Offset Y** `22`, **Blur** `30`, **Opacity** `55`.
5. Add a layer called `Tortilla Top` and make the last circle, in light masa `#F7D47A`, another step up and left at `1380, 316`. Give it an **Inner Glow** in `#B9701A` with **Size** `70` and **Opacity** `85`. That darkens the rim like a tortilla that has just come off the heat.

## Mask a char layer to the tortilla

![The top tortilla selected with marching ants after a Cmd-click on its thumbnail, ready to become the char layer's mask](04-tortilla-selected.webp)

The char goes on its own layer so you can tone it down later. A mask keeps every speck inside the tortilla.

1. Add a layer called `Char` above `Tortilla Top`.
2. [[Cmd]]-click the `Tortilla Top` **thumbnail** in the Layers panel. Its circle becomes the selection.
3. With `Char` still active, click **Add Mask** at the bottom of the Layers panel. The mask copies the selection, and Lopsy switches to editing the mask.
4. Click the `Char` layer's **name** to go back to painting its pixels. If you forget, the next spray paints holes in the mask instead.

## Char the tortilla and add a sheen

![The top tortilla covered in fine brown speckles and small scorched patches, with a faint lighter sheen across its upper left](05-char-and-sheen.webp)

1. Pick the **Spray** tool (**J**). Set **Size** `80`, **Density** `14`, **Opacity** `80`, **Softness** `60` and the colour to char `#7A3E12`.
2. Dab short strokes all over the tortilla, spacing them evenly. About thirty little dabs is enough. Don't worry about the edge: the mask trims anything that lands outside.
3. Change **Size** to `36`, **Density** to `30`, **Opacity** to `90` and the colour to blister `#8E4A16`. Make about a dozen small, dense patches. Those are the spots where the comal scorched the dough.
4. Set the layer's blend mode to **Multiply** and its opacity to `70 %`, so the char tints the gold instead of sitting on top.
5. Click `Tortilla Top`, pick the **Dodge** tool (**O**) with **Mode** **Dodge**, **Exposure** `8` and **Size** `200`, and make one slow curved sweep across the upper left. That's the glossy bit where a fresh tortilla puffs.

## Set the title and recolour one line

![TRES BRASAS typed in huge cream capitals with the second line selected inside the text box, about to be recoloured](06-brasas-selected.webp)

1. Click `Char`. With the **Text** tool (**T**), type `TORTILLERÍA  ·  EST. 1987  ·  BARRIO LOGAN` in **Chivo Mono** **Medium** `24`, paper `#F4EAD5`, and press [[Tab]] to finish. Set **Letter spacing** to `4` in the Text panel, name it `Kicker` and drag it to the left margin about 100 px from the top.
2. Click `Char` again. Type `TRES`, press [[Enter]], type `BRASAS`, in **Bricolage Grotesque** **ExtraBold** `240`, paper. Set **Line height** `0.86` and **Letter spacing** `-1`, and name it `Title`. Drag it so the letters line up with the left margin under the kicker.
3. With the **Text** tool, click into the title and drag across `BRASAS` to select it. Set the foreground to masa gold `#EDB43C`, then click the check mark beside the text box (or press [[Tab]]) to commit.
4. Give `Title` a **Drop Shadow** in shadow red `#962A15` with **Offset X** `9`, **Offset Y** `9`, **Blur** `0` and **Opacity** `100`. A hard shadow with no blur looks printed rather than glowing.

## Add the subtitle

![The header with TRES in cream and BRASAS in gold, both with a hard red shadow, and a two-line subtitle beneath them](07-header-type.webp)

Click `Char`, then type two lines in **Instrument Sans** **Medium** `36`, paper, **Line height** `1.3`: `Corn tortillas, stone-ground and` and `pressed by hand every morning.` Name it `Subtitle` and put it on the left margin about 40 px below `BRASAS`.

## Start the process diagram

![The heading From kernel to comal in navy above four evenly spaced navy discs on the paper](08-discs.webp)

1. Click a picture layer such as `Char` first, so your new font settings don't restyle `Subtitle`. Type `HOW WE MAKE IT` in **Chivo Mono** **SemiBold** `24`, chile red, **Letter spacing** `4`, and put it on the left margin just under the header, at about y `744`. Name it `Section Label`.
2. Type `From kernel to comal` in **Bricolage Grotesque** **ExtraBold** `96`, blue corn `#2D2A5A`, **Letter spacing** `-1`. Name it `Section Heading` and put it under the label.
3. Add a layer called `Discs`. With the **Shape** tool on **Ellipse**, fill blue corn and no stroke, create four `240` × `240` circles, all at y `1036`, at x `250`, `650`, `1050` and `1450`. That spaces them 400 px apart, centred on the page.

## Join the steps and number them

![Dashed red arrows between the four discs and a red number badge with a cream ring on the top-left of each one](09-connectors-badges.webp)

1. Add a layer called `Connectors`. Pick the **Pencil** (**N**), **Size** `6`, chile red. Make a dashed line between the first two discs: click, then [[Shift]]-click 13 px to the right to draw a dash, skip 13 px, and repeat. Start about 20 px from the first disc and stop about 30 px short of the next. That's about five dashes.
2. Draw the arrowhead with the **Lasso** (**L**). Hold the button down and drag straight through three corners, making a small triangle about 28 px long that points right at the end of the dashes. Let go back at the start and choose **Edit → Fill**. Press [[Cmd+D]].
3. Do the same between discs two and three, and three and four.
4. Add a layer called `Badges`. With the **Shape** tool, set the fill to chile red and the stroke to paper with **Width** `6`. Create a `74` × `74` circle 86 px up and to the left of each disc's centre, so it overlaps the rim.
5. Type the numbers `1` to `4` in **Bricolage Grotesque** **ExtraBold** `40`, paper, one text layer each, and centre each one in its badge. Name them `Badge 1` to `Badge 4`.

## Draw the soak and grind icons

![The first disc holds a gold pot with cream steam; the second a cream grinding stone on three legs with a rolling stone on top and a gold mound of masa](10-icons-soak-grind.webp)

Draw the icons in masa gold, light masa and paper, plus a touch of red for the flames. Flat shapes in one consistent style matter more than detail. Sizes below are in pixels, and positions are measured from the centre of the icon's disc.

1. Click `Connectors` and add a layer called `Icon 1`. **Soak** is a pot. With the **Shape** tool on **Rectangle**, create a gold `124` × `76` pot body with **Corner Radius** `18`, centred 26 px below the disc's centre. Add a paper `156` × `16` rim (radius `8`) 16 px above the centre, and two gold `26` × `12` handles (radius `6`) 76 px either side, 6 px below the centre.
2. Pick the **Brush** (**B**), **Size** `7`, **Hardness** `100`, paper. Draw three S-shaped wisps of steam, each about 48 px tall, rising from just above the rim at 30 px left of centre, the centre, and 30 px right.
3. Add a layer called `Icon 2`. **Grind** is a *metate*, the sloping grinding stone. With the **Lasso**, drag a slab about 168 px wide and 30 px thick whose top rises about 22 px from left to right, sitting just below the centre. Fill it with paper. Add three stubby legs under it, each about 26 px tall and a little narrower at the bottom, at 60 px left, the centre and 60 px right.
4. Lasso a rounded bar about 24 px thick, the *mano*, lying along the slab from just left of centre to about 56 px right, and fill it with light masa. Then lasso a small dome, about 40 px wide and 22 px tall, at the low left end of the slab and fill it with gold. That's the masa.

## Draw the press and cook icons

![All four discs with icons: the pot, the grinding stone, an open tortilla press with its lid raised, and a puffed tortilla on a comal over three flames](11-icons.webp)

1. Add a layer called `Icon 3`. **Press** is a tortilla press seen from the side. With the **Shape** tool, create a paper `164` × `20` base plate (radius `6`) 44 px below the centre, then a gold `104` × `10` round of masa (radius `5`) lying on it.
2. With the **Lasso**, draw the lid: a bar about 138 px long and 18 px thick, hinged at the left end of the base and raised about 30°. Fill it with paper. Add a **Brush** stroke, **Size** `12`, that carries on about 30 px from its free end for the handle, then a `26` px light masa knob on the end and a `22` px light masa hinge at the left.
3. Add a layer called `Icon 4`. **Cook** is a comal over a flame. Lasso three teardrop flames about 30 px wide, red `#D4512F`, gold and red, standing 84 px below the centre. The middle one is taller, about 52 px against 40.
4. Above the flames create a paper `176` × `14` bar for the comal (radius `7`), 30 px below the centre, and a gold `126` × `12` bar for the tortilla just above it. Lasso a light masa dome about 84 px wide and 34 px tall on the tortilla, where it puffs. Finish with two brush wisps of steam.

## Caption each step

![Each disc now has a navy title, a small red mono figure and two centred lines of description beneath it](12-captions.webp)

For each step, type three pieces of text and centre them under the disc. Before each one, click a picture layer such as `Icon 4`, so you don't restyle the text you just typed. Line up the **tops of the text boxes** across the four columns, not the tops of the letters. The `k` in `Soak` and the `d` in `Grind` stand taller than the `P` in `Press`, so lining up the ink would put the columns out of step.

1. **Title** in **Bricolage Grotesque** **ExtraBold** `50`, blue corn: `Soak`, `Grind`, `Press`, `Cook`. Name them `Title 1` to `Title 4` and put the top of each box at y `1180`.
2. **Figure** in **Chivo Mono** **SemiBold** `21`, chile red, **Letter spacing** `3`: `12 HOURS`, `2 VOLCANIC STONES`, `15 CM ROUNDS`, `260 °C COMAL`. Name them `Stat 1` to `Stat 4` and put each 64 px below the top of its title box.
3. **Description** in **Instrument Sans** **Medium** `25`, ink `#21160E`, **Line height** `1.35`, centred, two lines each. Set **Letter spacing** back to `0` first, because the Text panel keeps the last value you used. Name them `Desc 1` to `Desc 4` and put each 36 px below the top of its figure's box.
   - `Corn simmers in limewater,` / `then rests overnight.`
   - `The soaked corn is milled` / `into soft, fresh masa.`
   - `Each ball of masa is` / `pressed thin by hand.`
   - `Flipped three times,` / `until it puffs up.`

## Group the diagram and move it as one

![The Process group selected with the Move tool, its bounding box around all four discs and captions after being dragged down slightly](13-process-moved.webp)

1. Click `Icon 1`, then [[Cmd]]-click `Badge 1`, `Title 1`, `Stat 1` and `Desc 1`, and press [[Cmd+G]]. Name the group `Step 1`. Do the same for the other three steps.
2. Click `Discs`, [[Cmd]]-click `Connectors`, `Badges` and the four step groups, and press [[Cmd+G]]. Name it `Process`.
3. Click the `Process` group so it's the active layer. With the **Move** tool (**V**), drag anywhere on the diagram about 12 px down. Every disc, icon and caption moves together. That gives the heading a little more room.

## Lead with one big number

![A thin navy rule across the page under the diagram, the red label EVERY MORNING, a huge red 2,400 and the line tortillas come off the comal](14-big-number.webp)

1. Collapse the `Process` group. Add a layer called `Rule`. With the **Pencil**, **Size** `3`, blue corn, click on the left margin at y `1384` and [[Shift]]-click on the right margin.
2. Type `EVERY MORNING` in **Chivo Mono** **SemiBold** `22`, chile red, **Letter spacing** `4`, on the left margin about 40 px below the rule. Name it `Stat Label`.
3. Type `2,400` in **Bricolage Grotesque** **ExtraBold** `200`, chile red, **Letter spacing** `-3`, and put it under the label. Name it `Big Number`.
4. Click `Rule`, then type `tortillas come off the comal` under the number in **Instrument Sans** **Medium** `32`, blue corn. Name it `Number Caption`.

## Build an isotype row with Alt-drag

![One gold circle selected with a marquee and three Alt-dragged copies beside it, each 60 px apart](15-alt-drag-copies.webp)

The big number tells you how many. The picture chart lets you *see* it: 24 circles, each standing for 100 tortillas.

1. Click `Number Caption` and add a layer called `Isotype`. With the **Shape** tool on **Ellipse**, set the fill to masa gold and the stroke to toasted masa `#C98D22` at **Width** `4`. Create a `48` × `48` circle on the left margin, about 50 px below the caption.
2. Drag a **Rectangular Marquee** snugly around it.
3. Switch to the **Move** tool, hold [[Alt]] and drag the circle 60 px to the right. [[Alt]]-dragging a selection leaves the original where it is and moves a copy.
4. Keep going, [[Alt]]-dragging the newest copy 60 px each time, until there are twelve circles in the row.

## Double the row and add the key

![Two rows of twelve gold circles under the big number, with the key EACH CIRCLE = 100 TORTILLAS beneath them](16-isotype.webp)

1. Press [[Cmd+D]], then drag a marquee around the whole row.
2. With the **Move** tool, [[Alt]]-drag the row straight down by 62 px. Now you have two rows of twelve: 24 × 100 = 2,400.
3. Press [[Cmd+D]] and type `EACH CIRCLE = 100 TORTILLAS` under the rows in **Chivo Mono** **SemiBold** `18`, blue corn, **Letter spacing** `2`. Name it `Iso Legend`.

## Draw a bar chart on the grid

![The grid showing over the page and a marquee snapped to it for the first bar of the chart, beside the label CORN WE GRIND EACH WEEK](17-bar-marquee.webp)

1. Click `Isotype`, then type `CORN WE GRIND EACH WEEK` in **Chivo Mono** **SemiBold** `22`, chile red, **Letter spacing** `4`, at x `900`, level with `EVERY MORNING`. Name it `Chart Label`.
2. Click `Isotype` again, add a layer called `Bars` and press [[Cmd+']] to show the grid. At its default 16 px, with **Snap** on, marquee corners land on grid lines, so every bar starts at the same x and has a whole number of cells. The grid is centred on the page, so its lines fall at 850 ± multiples of 16 across and 1100 ± multiples of 16 down. That's why the numbers below aren't round.
3. Drag a marquee for each bar, filling it before you draw the next. Each is 3 cells (48 px) tall, and the bars are 96 px apart from y `1468`, all starting at x `1026`. Use 1.4 px per kilogram for the lengths, rounded to whole cells:
   - White, 320 kg: 28 cells (448 px), filled with white corn `#FFF8EA`
   - Yellow, 260 kg: 23 cells, masa gold
   - Blue, 180 kg: 16 cells, blue corn
   - Red, 90 kg: 8 cells, chile red
4. Press [[Cmd+D]] and [[Cmd+']] to hide the grid.

## Label the chart

![The finished bar chart: four outlined bars labelled WHITE, YELLOW, BLUE and RED with a navy axis line and kilogram values at the ends](18-bar-chart.webp)

1. Give `Bars` a **Stroke** effect in blue corn with **Width** `3`. The white bar needs an edge to show up on the paper, and the others match it.
2. Add a layer called `Axis`. With the **Pencil**, **Size** `3`, draw a vertical line 12 px left of the bars, running a little past the top and bottom bars.
3. Click `Axis` before each new piece of type. Type the corn names in **Chivo Mono** **SemiBold** `22`, blue corn, **Letter spacing** `2`, at x `900`, each centred on its bar. Name them `Bar Name 1` to `Bar Name 4`.
4. Type the values (`320 KG`, `260 KG`, `180 KG`, `90 KG`) in **Bricolage Grotesque** **ExtraBold** `30`, blue corn, 18 px past the end of each bar. Name them `Bar Value 1` to `Bar Value 4`.

## Add the footer and the cut lines

![A navy footer band with the address and hours in cream and ORDER AHEAD with the phone number in gold, above a dashed cut line and dashed dividers for eight tabs](19-footer-cut-lines.webp)

1. Add a layer called `Footer`. Drag a marquee from the `1856` guide 140 px down, past both edges, and fill it with blue corn.
2. Click `Footer`, then type `2214 LOGAN AVE  ·  OPEN DAILY 6 AM–2 PM  ·  BY THE DOZEN OR THE KILO` in **Chivo Mono** **SemiBold** `26`, paper, **Letter spacing** `2`, name it `Footer Info` and centre it in the top half of the band.
3. Click `Footer` again and type `ORDER AHEAD  ·  (619) 555-0142` in **Bricolage Grotesque** **ExtraBold** `40`, masa gold, **Letter spacing** `1`, and centre it under the first line. Name it `Footer CTA`. Every flier needs a clear next step.
4. Click `Footer CTA` and add a layer called `Cut Lines`. With the **Pencil**, **Size** `3`, ink, draw a dashed line across the page at y `2016`, with 12 px dashes and 12 px gaps made the same click-and-[[Shift]]-click way as the arrows. Then draw seven dashed vertical lines down to the bottom edge, one every 212.5 px, to split the strip into eight tabs.

## Make the tear-off tabs

![Eight tabs under the dashed line, each holding TRES BRASAS and 555-0142 in navy mono type turned to read upward](20-tear-off-tabs.webp)

1. Click `Cut Lines`, then type two lines, `TRES BRASAS` and `555-0142`, in **Chivo Mono** **Bold** `22`, blue corn, centred, **Line height** `1.4`. Name it `Tab 1`.
2. With the **Move** tool, click **Rotate 90° CCW** in the options bar. With nothing selected it turns the whole text layer, and the text stays editable. Tab text reads from bottom to top, like the spine of a book on a shelf.
3. Drag it into the middle of the first tab.
4. Press [[Cmd+J]] to duplicate it, name the copy `Tab 2` and drag it into the next tab. Repeat until all eight tabs are filled.
5. Select `Tab 1` to `Tab 8` and `Cut Lines`, press [[Cmd+G]] and name the group `Tear-off Tabs`.

## Stick on a "Hot off the comal" badge

![A gold scalloped sticker with a navy ring and the words HOT OFF THE COMAL, selected as a group and being turned with its rotation handle](21-sticker-rotating.webp)

1. Click `Subtitle` and add a layer called `Sticker`. With the **Lasso**, hold the button down and drag a zigzag all the way round `1086, 636`, going out to about 112 px from the centre and back in to about 100 px, 24 times. Fill it with masa gold. It doesn't need to be perfect: a slightly hand-cut scallop looks right on a sticker.
2. On the same `Sticker` layer, use the **Shape** tool on **Ellipse**, no fill, a blue corn stroke at **Width** `3`, to create a `172` × `172` ring at the same centre. Give the layer a hard **Drop Shadow** in shadow red with **Offset X** `7`, **Offset Y** `7`, **Blur** `0` and **Opacity** `100`.
3. Click `Sticker`, then type `HOT OFF` / `THE COMAL` in **Bricolage Grotesque** **ExtraBold** `27`, blue corn, centred, **Line height** `1`. Centre it in the ring and name it `Sticker Text`.
4. Click `Sticker`, [[Cmd]]-click `Sticker Text`, press [[Cmd+G]] and name the group `Sticker Group`. With the **Move** tool, drag the top-right rotation handle about 12° counter-clockwise. The sticker overlaps the header's bottom edge, which ties the two sections together.

## Finish with paper grain

![The finished flier in the editor with a fine grain over every section](22-grain.webp)

1. Click the top layer in the panel, `Footer Info`, and add a layer called `Grain`. Set the foreground to `#808080` and choose **Edit → Fill**.
2. Run **Filter → Texture…** with **Amount** `24` and **Size** `1.5`.
3. Set the blend mode to **Overlay** and the opacity to `45 %`. Mid grey disappears in Overlay, leaving only the grain, so the flat colour looks printed on paper.
4. Toggle the `Grain` layer's eye to compare the flier with and without it.
5. Choose **File → Save Project** to keep the layers, and **File → Quick Export PNG** for the finished flier.
