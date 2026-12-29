---
title: Design a Kinetic Bike Shop Landing Page with Moiré Wheels
description: Design a kinetic-art landing page for a bicycle tune-up shop in Lopsy, with moiré rings, radial-symmetry spokes, strobe echoes, rotary type on a path and a halftone footer.
published: 2026-12-27 18:00
updated: 2026-12-27
level: Advanced
duration: 120
tags: website design, landing page, kinetic art, op art, moiré, radial symmetry, shape tool, text on path, copy merged, halftone, motion blur, layer effects, groups, transforms, typography, grid
related: kinetic-art-event-poster, neo-pop-sushi-bar-website-landing-page, risograph-bicycle-shop-logo
cover: cover.jpg
coverAlt: Lopsy with the finished Spoke Theory landing page open at fit-to-screen zoom. A chartreuse bicycle wheel with laced spokes and blurred echoes fills the dark hero next to the headline TUNED TO SPIN, above an orange ticker band, three service cards and a black footer, with the Layers panel open on the right
finished: finished-spoke-theory.webp
finishedAlt: The finished Spoke Theory landing page. A cream nav bar holds a small spoked-wheel logo, the wordmark SPOKE THEORY, four mono links and a black BOOK NOW pill. Below it, on a near-black hero with faint interfering rings, a big wheel with a chartreuse tyre, a cream rim and laced cream spokes rolls along a thin road line, trailing two blurred chartreuse echoes and speed dashes. On the left the headline TUNED TO SPIN is set in tall condensed cream capitals, with SPIN in chartreuse, and every line has orange and olive strobe copies stepped to the right. A small orange disc with the words SAME-WEEK TURNAROUND running round it sits beside TO. Under the headline are a short paragraph and two pill buttons. A tilted orange ticker reads TRUE, TENSION, TORQUE, TUNE-UP. Below, on cream, the heading Pick your pace. sits over three outlined cards with hard black shadows: Quick Tune at $65, Full Tune at $140 on a chartreuse card with a MOST POPULAR sticker, and Overhaul at $260. Each card has a black wheel icon, and the faster tiers trail one and two faded echoes. A black footer carries the wordmark, an address, hours and an email, and ROLL IN TRUE. in chartreuse over a field of chartreuse halftone dots
project: tutorials/kinetic-bicycle-tune-up-website-landing-page/d4e38a9cf135/kinetic-bicycle-tune-up-website-landing-page.lopsy
---

*Kinetic art* is art that moves, or looks like it does. Jesús Rafael Soto hung
fine lines in front of striped panels so they shimmered as you walked past.
Op artists found that two sets of regular lines laid slightly out of step
make a *moiré*, a pattern that seems to swim. A spinning bicycle wheel does
both. Its spokes blur, cross and flicker, which makes it a good subject for a
bike workshop's website.

In this tutorial you'll design the landing page for **Spoke Theory**, a
made-up bicycle tune-up shop, as a 1440 × 2400 px desktop comp. The page has
five parts, top to bottom: a cream **nav bar**, a dark **hero** with the wheel,
a tilted **ticker band**, a **services** section with three cards, and a
black **footer**. You'll draw everything yourself. No photos are needed.

Along the way you'll learn how to:

- make a shimmering moiré from two sets of rings drawn with the **Shape** tool, set to **Overlay** and nudged out of step
- lace a wheel's crossing spokes in two strokes with the **Brush** and **Radial Symmetry**
- fake motion with strobe echoes: **Edit → Copy Merged**, paste in place and **Motion Blur**
- give a headline the same strobe with tinted copies of live text, and recolour one word inside it
- wrap type round a circle by binding it to a path
- tilt a band of type and a sticker with the Move tool's rotation handles, and shrink a copy of the wheel into an icon
- build cards with hard **Drop Shadows**, share effects with **Copy effects** and **Paste effects**, and finish with **Halftone** dots and **Texture** grain
- pair **Anton**, **Syne**, **Space Grotesk** and **DM Mono** from the font browser

The palette:

- Hero night `#16191F`, ink `#121212`
- Paper `#EFEBE0`, card cream `#F8F5EE`
- Chartreuse `#C8F03C`
- Tangerine `#FF6B1A`, burnt orange `#D9480F` (small labels on cream)
- Grain grey `#808080` (Overlay only)

> **Tip:** Shortcuts are written for a Mac. On Windows or Linux use [[Ctrl]] wherever it says [[Cmd]]. Positions are given as `x, y` in document pixels. Keep the **Info** panel open to read the pointer's position. Name each layer as you make it (double-click its name), because later steps refer to layers by name.

> **Tip:** When a text layer is selected, changing the Text tool's font, size or colour restyles that layer. Before you set up a new piece of type, click a picture layer. Also, a click inside an existing text box edits that text. To start new type, click somewhere empty, even off the page, and then drag the finished text into place with the **Move** tool.

## Set up the page and the hero band

![A tall cream document with blue guides at both margins and the centre, and a marquee across the upper half for the hero](01-hero-marquee.webp)

1. Choose **File → New**, set **Width** `1440` and **Height** `2400`, and click **Create**.
2. Click **Background**, set the foreground colour to `#EFEBE0` and choose **Edit → Fill**.
3. Click the top ruler at x `96`, `720` and `1344` to drop guides for the two margins and the centre. Then click the left ruler at y `100`, the bottom of the nav bar, and at y `1240`, the bottom of the hero.
4. A new document comes with an empty `Layer 1` above the background. Rename it `Hero`. With the **Rectangular Marquee** (**M**), drag from just off the left edge on the `100` guide to just off the right edge on the `1240` guide. Fill it with `#16191F`, then press [[Cmd+D]].

## Draw a stack of concentric rings

![Dozens of thin cream rings, evenly spaced, spreading out from a point on the right of the hero and over the whole page](02-concentric-rings.webp)

The rings sit behind the wheel, so draw them from the point where the wheel will go, `950, 664`.

1. Add a layer called `Rings A`. Pick the **Shape** tool (**U**) and set **Shape** to **Ellipse** and **Output** to **Pixels**. Click the **Fill** swatch and choose **Remove fill**. Click the **Stroke** dash, set the colour to `#EFEBE0` and set **Width** to `6`.
2. Click once, without dragging, at `950, 664`. The **Shape Size** dialog opens. Type `120` × `120` and click **Create**. The circle is centred on your click.
3. Click the same spot again and make the next circle 64 px bigger, `184` × `184`. Keep going, adding 64 each time, until a circle is about `2200` across. That's 33 rings. It's slow, but even spacing is what makes the moiré work.

## Trim the rings to the hero

![The rings layer with a marquee around the hero, inverted so everything outside the dark band is selected](03-rings-inverse.webp)

1. Drag a **Rectangular Marquee** over the hero band again, from guide to guide.
2. Choose **Select → Inverse** ([[Cmd+Shift+I]]). Now the nav strip and everything below the hero are selected.
3. Press [[Delete]], then [[Cmd+D]]. The rings now stop at the hero's edges.

## Turn two ring sets into a moiré

![The hero with faint rings that pinch and swell where two slightly offset sets overlap](04-moire-rings.webp)

1. With `Rings A` selected, open the effects drawer from its row, set the blend mode to **Overlay** and close the drawer. Set the layer's opacity to `22 %`.
2. Click **Duplicate Layer** at the bottom of the Layers panel and rename the copy `Rings B`.
3. Switch to the **Move** tool (**V**) and press [[Shift+→]] once and [[→]] eight times to nudge the copy 18 px right.

The two sets still line up above and below the centre but drift apart to its left and right. Where they slide past each other, the rings seem to bend and pulse. That's the moiré.

## Build the tyre, rim and hub

![A chartreuse tyre ring, a thinner cream rim inside it and a cream hub with a black centre, over the rings](05-tyre-rim-hub.webp)

1. Add a layer called `Tyre`. With the **Shape** tool, keep **Fill** off and set the stroke to `#C8F03C` at **Width** `40`. Click the wheel centre, `950, 664`, and create a `760` × `760` circle.
2. Add a layer called `Rim`. Change the stroke to `#EFEBE0` at **Width** `12` and create a `676` × `676` circle at the same centre.
3. Add a layer called `Hub`. Set **Fill** to `#EFEBE0`, remove the stroke, and create a `110` × `110` circle at the centre. Change the fill to `#121212` and create a `40` × `40` circle on top of it for the axle.

## Lace the first set of spokes

![Sixteen thin cream spokes leaving the hub at an angle and meeting the rim, all leaning the same way](06-leading-spokes.webp)

Real spokes don't point straight out from the axle. They leave the edge of the hub at an angle and cross each other. Radial symmetry draws all of them from one line.

1. Click `Rim` and add a layer above it called `Spokes`.
2. Pick the **Brush** (**B**) and set **Size** `4`, **Hardness** `100` and the colour to `#EFEBE0`.
3. In the options bar, click **Radial Symmetry** and set **Segments** to `16`. [[Cmd]]-click the wheel centre to move the symmetry centre there.
4. Click just inside the hub, straight above the axle, at about `950, 620`. The hub covers the inner ends of the spokes. Then [[Shift]]-click on the rim up and to the right, at about `1165, 408`. That's 40° further round. Sixteen spokes appear at once, all leaning the same way.

## Lace the second set

![Thirty-two spokes, two sets leaning in opposite directions and crossing between hub and rim](07-laced-spokes.webp)

1. Click just inside the hub a little to the right of where you started, at about `959, 621`. That's half a segment over, so the new spokes fall between the old ones.
2. [[Shift]]-click on the rim up and to the **left** this time, at about `789, 371`. Sixteen more spokes cross the first set.
3. Click **Radial Symmetry** again to turn it off.

## Add a ghost of the spokes

![A copy of the spokes selected by its outline, being turned a few degrees by the Move tool's corner rotation handle](08-spoke-ghost-rotating.webp)

1. Duplicate `Spokes` and rename the copy `Spoke Ghost`.
2. [[Cmd]]-click the `Spoke Ghost` thumbnail to select its pixels.
3. With the **Move** tool, hover just outside the top-right corner of the box until the cursor becomes the rotate cursor. Drag clockwise about 5°. Press [[Enter]] to apply the turn, then [[Cmd+D]] to drop the selection.
4. Set the ghost's blend mode to **Difference**. Where a spoke crosses its own ghost, the two cancel to black. That gives a flickering star round the hub, like spokes caught by a strobe.

## Group the wheel

![The Layers panel with Tyre, Rim, Spokes, Spoke Ghost and Hub inside a group called Wheel](09-wheel-group.webp)

Click `Tyre`, then [[Shift]]-click `Hub` to select all five wheel layers. Press [[Cmd+G]] and name the group `Wheel`. Collapse the group with its arrow so new layers land outside it.

## Copy the whole wheel in one go

![The background layers hidden on a transparent canvas, with a circular marquee around the wheel](10-copy-merged-marquee.webp)

The motion echoes are copies of the finished wheel. **Copy Merged** copies everything you can see inside a selection, so first hide what you don't want.

1. Click the eye icons on `Background`, `Hero`, `Rings A` and `Rings B` to hide them.
2. With the **Elliptical Marquee**, drag a circle around the wheel with a little room outside the tyre.
3. Choose **Edit → Copy Merged** ([[Cmd+Shift+C]]). Then turn the four layers back on and press [[Cmd+D]].

## Paste the strobe echoes

![The wheel with two faded, horizontally blurred copies trailing to its right](11-strobe-echoes.webp)

1. Click `Rings B` so the pastes land above it and below the wheel. Press [[Cmd+V]]. The copy pastes in place, exactly over the wheel. Rename it `Strobe 2` and press [[Cmd+D]].
2. With the **Move** tool, nudge it 150 px right ([[Shift+→]] fifteen times). Set its opacity to `18 %` and run **Filter → Motion Blur…** with **Angle** `0` and **Distance** `30`.
3. Paste again. The new layer lands above `Strobe 2`. Rename it `Strobe 1`, deselect, and nudge it 75 px right. Set it to `40 %` and blur it with **Distance** `20`.

The near echo is stronger and sharper than the far one, the way a strobe photo fades. The wheel now looks like it's rolling to the left.

## Move the wheel on the grid

![The wheel group and both echoes selected together and moved slightly right with the grid showing](12-wheel-moved-grid.webp)

1. Click `Wheel`, then [[Shift]]-click `Strobe 2` to select the group and both echoes.
2. Press [[Cmd+']] to show the grid (16 px cells by default). With the **Move** tool, drag anything in the wheel about two cells to the right. The move snaps to the grid, and all three layers move together by the same amount. The wheel now sits a little further from the headline.
3. Hide the grid with [[Cmd+']].

## Draw the road

![A thin cream line across the hero under the tyre, with three short chartreuse speed dashes behind the wheel](13-road.webp)

1. Click `Strobe 1` and add a layer above it called `Road`.
2. Pick the **Pencil** (**N**), set **Size** `3` and the colour to `#EFEBE0`. Click on the left margin at y `1124`, then [[Shift]]-click past the right edge of the page.
3. Switch the colour to `#C8F03C` and draw three dashes the same way, each ending past the right edge: one from x `1080` at y `1110`, one from x `1170` at y `1098` and one from x `1290` at y `1086`. Each starts further right and sits a little higher than the last, so they fan out behind the tyre.
4. Run **Filter → Motion Blur…** with **Angle** `0` and **Distance** `10` to soften them into streaks. The road line is on the same layer and gets a little softer too, which is fine.

## Set the headline

![The headline TUNED TO SPIN in tall condensed cream capitals on three lines, with a small chartreuse kicker line above it](14-headline.webp)

1. Click `Road`. Pick the **Text** tool (**T**) and choose **DM Mono** **Medium**, **Size** `22`, colour `#C8F03C`. Click at the left margin near the top of the hero, at about y `150`, and type `BICYCLE TUNE-UPS  /  EST. 2014`. Press [[Tab]] to commit it, and set **Letter spacing** to `4` in the Text panel. Rename the layer `Kicker`.
2. Click `Road` again. Choose **Anton**, **Size** `236`, colour `#EFEBE0`. Click at the left margin just under the kicker and type `TUNED`, [[Enter]], `TO`, [[Enter]], `SPIN.`. Press [[Tab]]. Set **Line height** to `0.9` and **Letter spacing** to `0`. Rename it `Headline`.

## Strobe the headline

![The headline with orange and olive copies stepped out to the right of every letter](15-strobe-type.webp)

1. With `Headline` selected, click **Duplicate Layer** twice. You now have three identical layers.
2. Click the bottom one, the original, and rename it `Echo Lime`. Open the effects drawer, tick **Color Overlay**, set it to `#C8F03C` and close the drawer. With the **Move** tool, nudge it 26 px right, then set its opacity to `45 %`.
3. Click the middle one and rename it `Echo Orange`. Give it a **Color Overlay** in `#FF6B1A` and nudge it 13 px right.
4. Rename the top copy back to `Headline`. Because the echoes are still live text, you can fix a typo in all three later.

## Colour one word

![The headline in edit mode with the word SPIN. highlighted](16-range-selected.webp)

1. With the **Text** tool, click inside the word **SPIN.** to edit the headline.
2. Press [[Cmd+→]] or [[End]] to put the cursor at the very end. Then hold [[Shift]] and press [[←]] five times to select `SPIN.`.
3. Type `C8F03C` into the hex field in the Color panel and press [[Enter]]. Only the selected letters turn chartreuse. Click the green tick next to the text to commit. [[Tab]] would also work, but your focus is in the hex field now.

## Make a rotary badge

![A small orange disc with six black strokes beside the word TO, with a selected circular path around it](17-badge-path.webp)

There's an empty pocket to the right of `TO`. A small spinning badge fills it.

1. Click `Kicker` (it's below the headline layers, so the badge lands where no type covers it) and add a layer called `Badge Disc`. With the **Shape** tool, set the fill to `#FF6B1A`, remove the stroke, and create a `112` × `112` circle at `474, 506`.
2. Still on `Badge Disc`, take the **Brush** at **Size** `5` in `#121212`, turn **Radial Symmetry** on with **Segments** `6`, [[Cmd]]-click the disc's centre, then click near the centre and [[Shift]]-click about 40 px out and a little round. Turn symmetry off. You get a six-armed pinwheel.
3. Pick the **Shape** tool again and set **Output** to **Path**. Press on the disc's centre and drag 84 px right and 84 px down. A shape grows from its centre, so this draws a circle of radius 84. Hold [[Cmd]] while you drag if you want to be sure it stays a true circle. It's saved as a path, not pixels. Set **Output** back to **Pixels**.

## Wrap the badge text round the circle

![The words SAME-WEEK and TURNAROUND, in small chartreuse capitals, running round the orange disc](18-badge-text.webp)

1. Click `Badge Disc`. Pick the **Text** tool with **DM Mono** **Medium**, **Size** `21` and `#C8F03C`.
2. Click somewhere empty below the road, so you don't edit the headline, and type `SAME-WEEK ● TURNAROUND ● `.
3. While you're still typing, pick your circle, **Path 1**, from the **Path** dropdown in the options bar. The letters jump onto the circle and follow its curve. Press [[Tab]], then set **Letter spacing** to `4` in the Text panel so the words go nearly all the way round. Rename the layer `Badge Text`.

## Add the subhead and buttons

![A three-line paragraph under the headline and two pill buttons, a solid chartreuse Book a tune-up and an outlined See prices](19-subhead-buttons.webp)

1. Click `Badge Disc` first so you don't restyle the badge text. Type the subhead in **Space Grotesk** **Regular**, **Size** `30`, `#EFEBE0`, **Line height** `1.35`, on three lines: `Tune-ups, wheel truing and`, `full overhauls, back on the`, `road the same week.` Place it at the left margin about 40 px under the headline and rename it `Subhead`.
2. Add a layer called `Buttons`. With the **Shape** tool on **Rectangle**, set **Corner Radius** `32`, fill `#C8F03C` and no stroke. Create a `320` × `64` pill centred at `256, 1036`. A full corner radius turns a rectangle into a pill.
3. Remove the fill, set a `#EFEBE0` stroke at **Width** `2`, and create a `220` × `64` pill centred at `550, 1036`. That leaves a 24 px gap between the two.
4. Click `Buttons`. Type `Book a tune-up  →` in **Space Grotesk** **SemiBold** `24`, `#121212`, and name it `Btn Book`. Click `Buttons` again and type `See prices` in the same style in `#EFEBE0`, named `Btn Prices`. Drag each label into its pill with the **Move** tool so it sits in the middle. The `p` in "tune-up" hangs below the line, so lift that label a couple of pixels above the exact centre.

## Build the nav bar

![The cream nav bar with a small spoked logo, the SPOKE THEORY wordmark, four mono links and a black BOOK NOW pill](20-nav.webp)

1. Add a layer called `Logo Mark`. With the **Shape** tool, create a `46` × `46` circle with a `#121212` stroke at **Width** `5` and no fill, centred at `118, 50`. Then set the fill to `#FF6B1A`, remove the stroke, and add a `12` × `12` dot at the same centre.
2. Give it spokes with the **Brush** at **Size** `3` in black, with **Radial Symmetry** on **8** segments centred on the mark: click near the dot and [[Shift]]-click out to the ring at an angle. Turn symmetry off.
3. Click `Logo Mark`, then type `SPOKE THEORY` in **Syne** **ExtraBold** `26`, `#121212`, **Letter spacing** `1`, and line it up just right of the mark. Rename it `Logo`.
4. Click `Logo Mark` again and type `SERVICES     WHEELS     FIT     VISIT` in **DM Mono** **Medium** `17` with **Letter spacing** `2`. Centre it vertically in the bar, a little right of the page's centre (its middle at about x `880`). Name it `Nav Links`.
5. Add a layer called `Nav Pill` and create a `190` × `48` black pill with **Corner Radius** `24`, centred at `1249, 50` so it ends on the right margin. Put `BOOK NOW` in **DM Mono** **Medium** `17`, `#EFEBE0`, in the middle of it, and name it `Nav Book`.

## Set the ticker text

![A flat tangerine band across the bottom of the hero with black condensed words separated by dots](21-ticker-flat.webp)

1. Add a layer called `Ticker Band`. Drag a **Rectangular Marquee** right across the page, past both edges, from y `1200` to `1284`, so it straddles the bottom of the hero. Fill it with `#FF6B1A` and deselect.
2. Type `TRUE  ●  TENSION  ●  TORQUE  ●  TUNE-UP  ●` twice in a row, then once more `TRUE`, in **Anton** `46`, `#121212`, **Letter spacing** `3`. Start it just off the left edge and centre it in the band from top to bottom. It's longer than the page, and that's fine. Rename it `Ticker Text`.

## Tilt the ticker

![The ticker band and its text grouped and being rotated together a few degrees by the group's top-left rotation handle](22-ticker-rotating.webp)

1. Click `Ticker Band`, [[Shift]]-click `Ticker Text`, press [[Cmd+G]] and name the group `Ticker`.
2. Make sure no marquee is active (a group with a marquee can't be transformed). With the **Move** tool, the group gets one box around the band and all the text, most of it off the right of the page. Use the **top-left** rotation handle, just outside the box's corner, and drag it down about 3° anticlockwise. The band and the live text turn together, and the text stays editable.

A tilted band breaks the strict grid of the page and reads as motion.

## Lay out the services section

![The cream services section with a small orange label, the heading Pick your pace., a note on the right, and three empty outlined cards with hard black shadows](23-cards.webp)

1. Collapse the `Ticker` group and click it. Type `01  /  SERVICES` in **DM Mono** **Medium** `19`, `#D9480F`, **Letter spacing** `4`, at the left margin at about y `1394`. The darker orange reads better than tangerine on cream. Name it `Section Label`.
2. Type `Pick your pace.` in **Anton** `120`, `#121212`, below it, and name it `Services Heading`.
3. Type the note, named `Services Note`, `Every tune-up starts with a free` / `ten-minute check on the stand.` in **Space Grotesk** `24`, **Line height** `1.4`. Put it at x `900` with its top level with the top of the heading's capitals.
4. Add a layer called `Cards`. With the **Shape** tool on **Rectangle**, set **Corner Radius** `24`, a `#121212` stroke at **Width** `3`, and fill `#F8F5EE`. Create three `389` × `480` cards, centred at `290, 1806`, `720, 1806` and `1149, 1806`. That puts their tops at y `1566`, the left card on the margin and 40 px between cards. Before the middle card, switch the fill to `#C8F03C`. That's the one you want people to pick. Switch it back to `#F8F5EE` for the third.
5. Open the effects drawer and tick **Drop Shadow** with **Offset X** `10`, **Offset Y** `10`, **Blur** `0` and **Opacity** `100` in `#121212`. With no blur, the shadow becomes a solid offset slab.

## Shrink the wheel into an icon

![The pasted copy of the wheel being scaled down to a small icon with the Move tool's corner handle](24-wheel-scaled.webp)

The Copy Merged wheel is still on the clipboard.

1. Press [[Cmd+V]]. It pastes in place over the hero wheel, selected and with the Move tool active. Rename it `Icon 1`.
2. Hold [[Cmd]] and drag the bottom-right corner handle up and to the left until the wheel is about 132 px across. In Lopsy, [[Cmd]] keeps the proportions while you scale. Press [[Cmd+D]] to deselect, which also applies the scale.
3. Drag the icon onto the first card, 32 px in from its left edge and 34 px down from its top.
4. Cream spokes disappear on a cream card, so give `Icon 1` a **Color Overlay** in `#121212`. The wheel becomes a clean black pictogram.

## Duplicate the icons and add speed

![Three black wheel icons, one per card; the middle one trails one faded echo and the right one trails two](25-icons.webp)

1. With `Icon 1` selected, click **Duplicate Layer**, rename the copy `Icon 2` and drag it to the same spot on the middle card. Do it again for `Icon 3` on the right card. The Color Overlay comes along with each copy.
2. The tiers get faster from left to right, so their icons get more echoes. Select `Icon 2`, drag a **Rectangular Marquee** around it and press [[Cmd+C]]. Click `Cards` and press [[Cmd+V]]. The copy pastes in place, under the icons. Rename it `Icon 2 Echo 1`, deselect, and nudge it 34 px right.
3. The pasted copy is plain pixels, so it has no overlay. Click `Icon 1`, open the effects drawer and click **Copy effects** in its header. Click `Icon 2 Echo 1` and click **Paste effects**. Set its opacity to `40 %`.
4. Now `Icon 3`. Select it, marquee it and copy it, so the clipboard holds the right icon. Paste it twice under the icons, as `Icon 3 Echo 1` (34 px right, `40 %`) and `Icon 3 Echo 2` (68 px right, `18 %`), and paste the effects onto each.

## Write the card copy

![The three cards filled in with tier labels, condensed titles, three-line lists, big prices and BOOK links](26-card-copy.webp)

Build the first card completely, then repeat it for the other two. All the type is `#121212` unless noted. Inside each card, keep 32 px of space on the left and right. Start each piece of type off the page, so the click can't land in another text box, then drag it into place with the **Move** tool. Name each layer as you go (`Tier 1`, `Title 1`, `List 1`, `Price 1`, `Book 1`, and so on).

1. **Tier label** in **DM Mono** **Medium** `17`, **Letter spacing** `3`, in `#D9480F`, just under the icon: `TUNE-UP 01`, `TUNE-UP 02`, `TUNE-UP 03`. On the chartreuse card, make it black.
2. **Title** in **Anton** `58`, just under the label: `Quick Tune`, `Full Tune`, `Overhaul`.
3. **List** in **Space Grotesk** `20`, **Line height** `1.45`, with about 18 px of space under the title's descenders. Three lines each, with [[Enter]] between them:
   - Quick Tune: `Gears and brakes dialled`, `Chain cleaned and lubed`, `Safety check, tyres pumped`
   - Full Tune: `Everything in Quick Tune`, `Wheels trued, hubs adjusted`, `New cables and housing`
   - Overhaul: `Stripped to the frame`, `Bearings cleaned, repacked`, `Drivetrain deep clean`
4. **Price** in **Anton** `64`: `$65`, `$140`, `$260`. Put the bottom of the figures about 40 px up from the bottom of the card. That's a little more than the 34 px above the icon, because the shadow makes the bottom edge look heavier.
5. **BOOK →** in **DM Mono** **Medium** `18`, **Letter spacing** `3`. Drag it so its right end is 32 px in from the card's right edge. Sit its letters on the price's baseline, not on the bottom of the dollar sign's tail, which hangs a few pixels lower.

## Stick on a "Most popular" label

![An orange pill reading MOST POPULAR centred on the top edge of the middle card, being turned slightly with its rotation handle](27-sticker-rotating.webp)

1. Click `Book 3` and add a layer called `Sticker`. Create a `224` × `52` pill in `#FF6B1A` with a `#121212` stroke at **Width** `3` and **Corner Radius** `22`, centred on the top edge of the middle card at `720, 1566`.
2. Click `Sticker` and type `MOST POPULAR` in **DM Mono** **Medium** `20`, `#121212`. Centre it in the pill and name it `Sticker Text`.
3. Click `Sticker`, [[Shift]]-click `Sticker Text`, press [[Cmd+G]] and name the group `Popular Sticker`. With the **Move** tool, drag the group's top-right rotation handle up about 4°. A small tilt makes it look stuck on by hand.

## Paint the halftone footer

![A black footer band with chartreuse halftone dots that are large in the bottom-right corner and shrink away from it](28-halftone.webp)

1. Collapse the sticker group. Add a layer called `Footer`, drag a **Rectangular Marquee** from y `2100` to past the bottom of the page, full width, and fill it with `#121212`.
2. Keep the selection and add a layer called `Dot Field`. With the **Gradient** tool, set **Type** to **Radial**, open **Advanced…** and make two stops, black on the left and white on the right. Drag from the bottom-right corner of the page about 980 px to the left.
3. Run **Filter → Halftone…** with **Dot Size** `22`, **Angle** `45` and **Softness** `0.4`. Dark areas become big dots and white prints nothing, so the dots shrink away from the corner. Press [[Cmd+D]].
4. Give the layer a **Color Overlay** in `#C8F03C` and set its opacity to `50 %`.

## Set the footer type

![The footer with the SPOKE THEORY wordmark, three lines of contact details, and ROLL IN TRUE. in chartreuse on a solid black plate over the dots](29-footer.webp)

1. Click `Dot Field`. Type `SPOKE THEORY` in **Syne** **ExtraBold** `44`, `#EFEBE0`, at the left margin about 96 px below the top of the footer. Name it `Footer Logo`.
2. Click `Dot Field` again. Under the wordmark, type three lines in **DM Mono** `18`, `#EFEBE0`, **Line height** `1.7`, **Letter spacing** `2`: `418 ALDER ST, EASTSIDE`, `TUE–SAT  8:00–18:00`, `HELLO@SPOKETHEORY.BIKE`. Name it `Footer Info`. Leave at least 64 px below the last line.
3. Click `Dot Field` and add a layer called `Tag Plate`. With the **Shape** tool on **Rectangle**, set the fill to `#121212`, no stroke and **Corner Radius** `0`, and create a `420` × `112` plate centred at `1154, 2196`. That ends it on the right margin, level with the wordmark. Then type `ROLL IN TRUE.` in **Anton** `64`, `#C8F03C`, and centre it on the plate. Without the plate, the dots break up the letters.

## Finish with grain

![The finished landing page in the editor, with a fine grain over every section](30-grain.webp)

1. Click the top layer in the panel and add a layer called `Grain`. Set the foreground to `#808080` and choose **Edit → Fill**.
2. Run **Filter → Texture…** with **Type** **Grain**, **Amount** `30` and **Size** `1.5`.
3. Set the blend mode to **Overlay** and the opacity to `40 %`. Mid grey disappears in Overlay, so only the grain is left. It ties the flat cream sections to the textured hero.
4. Choose **File → Save Project** to keep the layers, and **File → Quick Export PNG** for the finished comp.
