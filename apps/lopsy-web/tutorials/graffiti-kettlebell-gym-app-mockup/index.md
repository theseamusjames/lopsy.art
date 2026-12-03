---
title: Design a Graffiti Kettlebell Gym App Mockup
description: Paint a brick wall, a graffiti wall piece and two app screens for a kettlebell gym in Lopsy, with pattern fills, halftone, text effects and group rotation.
published: 2026-12-03 15:30
updated: 2026-12-03
level: Advanced
duration: 150
tags: app mockup, graffiti, street art, ui design, typography, pattern fill, halftone, layer effects, group transform, selections, gradients
related: neo-pop-roller-disco-app-mockup, graffiti-hot-chicken-restaurant-menu, grunge-record-store-app-mockup
cover: cover.jpg
coverAlt: Lopsy at fit-to-screen zoom showing the finished Kettlebell Sessions board, with the lime KETTLE BELL wall piece and pink SESSIONS on a brick wall at the left, two tilted phone screens in front of a violet-to-magenta paint splash on the right, and the Adjustments list of the Project group open with Vignette at 35
finished: finished-kettlebell-sessions.webp
finishedAlt: The finished graffiti app mockup on a red-brown brick wall. At top left, KETTLE BELL is painted in fat lime brush capitals with a black outline, a hard violet 3D drop, a soft white spray halo and two white glints, tilted slightly upward, with lime paint dripping from BELL. Below it, SESSIONS is set in drippy hot-pink letters with a black outline, and a white hand-lettered line reads WAREHOUSE 4 · OPEN LATE · EST. 2026. A pale cyan halftone dot field fades out behind the lettering. A white slap sticker with a pink KB CREW band and a hand-tagged SWING HARD sits at bottom left beside a small lime star. On the right, a violet-to-magenta paint splash with a black outline sits behind two black phones tilted four degrees in opposite directions. The left phone shows a home screen with a lime KB logo, a pink SWING CLUB card with a black 16 kg kettlebell and short paint drips, a lime BOOK A SPOT button, two class rows and a tab bar with HOME highlighted. The right phone shows a workout timer with a lime-to-cyan progress ring around 00:45, rep dots, 142 BPM and 318 KCAL cards, PAUSE and NEXT buttons, and TIMER highlighted in the tab bar. A lime star sticker peeks over the right phone's corner, and GO HARD! is tagged in pink across the bottom of the splash.
project: tutorials/graffiti-kettlebell-gym-app-mockup/af5f337ef5c3/graffiti-kettlebell-gym-app-mockup.lopsy
---

Graffiti has its own vocabulary. A **piece** is the big, finished lettering. A **fill-in** is the blob of colour that sits behind it. A **halo** is the soft overspray glow around the letters, and the **drips** come from loading the can too heavily. Most app mockups sit on a neutral grey card. This one puts the app on the wall, so the brand and the product are presented in the same language.

The app is **Kettlebell Sessions**, an imaginary class-booking and workout-timer app for an underground warehouse gym. You'll build a 1600 × 1100 board in four parts:

- **The wall:** a brick pattern made with **Define Pattern** and **Fill with Pattern**, roughened with **Texture** and dirtied with **Clouds** on Multiply.
- **The fill-in and the piece:** a lassoed paint splash filled with a three-stop gradient, a **Halftone** dot field, and KETTLE / BELL lettering with an outline, a hard 3D drop, a spray halo, a shine and drips.
- **Two phone screens:** shells drawn with the **Shape** tool, grouped and duplicated. One shows a home screen with a class card. The other is a workout timer with a progress ring cut from intersecting selections.
- **The finishing tags:** a slap sticker, star stickers made with copy, paste and a scale transform, a sprayed tag, film grain and a vignette.

Along the way you'll rotate several layers at once, rotate whole groups, recolour part of a text layer, and use ruler guides to line up the UI.

The palette is acid paint on dark brick and near-black UI:

- Brick `#7A3A2C`, mortar `#34302D`, soot `#1A1210`
- Paint lime `#C6FF1A`, hot pink `#FF2E88`, cyan `#19D3FF`, orange `#FF7A1A`
- Fill-in `#5B2BFF` → `#B42BE0` → `#FF2E88`
- Dots `#0A8FC2` → `#FFFFFF`
- Ink `#111015`, screen `#16151B`, card `#24232B`, track `#2A2933`
- Grey text `#8B8A96`, light label `#B9B8C4`, off-white `#F7F5F0`

The fonts are **Knewave** for the wall piece and logo, **Rubik Wet Paint** for SESSIONS, **Permanent Marker** for tags, **Archivo Black** for UI headings and buttons, **Space Grotesk** for UI text, **Space Mono** for the timer and **Sedgwick Ave Display** for the hand-tagged sticker.

> **Tip:** Positions are in document pixels, written `x, y`. The status bar at the bottom shows where the pointer is. When a step says to fill, that's **Edit → Fill**, which fills the selection with the foreground colour. [[Cmd+D]] deselects.

> **Tip:** When a step says "on a layer called `Name`", click **Add Layer** and double-click the new layer's name to rename it. New layers appear above the selected one, so click the layer you want to build on first.

> **Tip:** Outlines, drops and glows are all layer effects. They live in the drawer behind the sparkle icon on each layer's row, which also holds the **Blend** dropdown. To change a layer's opacity, click the `100%` readout on its row. Unless a step says otherwise, outlines are the **Stroke** effect in ink `#111015`.

## Draw one brick and define it as a pattern

![A dark grey canvas with one red-brown brick in the top-left area, surrounded by a slightly larger rectangular marquee that leaves a thin border of mortar around the brick](01-brick-tile.webp)

Create a **1600 × 1100** document. It opens with a `Project` group holding `Background` and an empty `Layer 1`. Select **Background**, set the foreground to mortar `#34302D` and fill it.

Click **Add Layer** and name the layer `Brick Tile`. With the **Rectangular Marquee**, draw a 120 × 56 rectangle near the top-left corner and fill it with brick `#7A3A2C`. Then draw a slightly bigger 128 × 64 marquee, centred on the brick, so 4 px of empty border surrounds it on every side. That border becomes the mortar between neighbouring bricks.

Choose **Edit → Define Pattern**, deselect, and click **Delete Layer**. The pattern stays defined.

> **Tip:** Patterns aren't saved in the project, so do the next step before you reload the page.

## Lay the brick wall

![The Pattern Fill dialog over the canvas, showing the brick tile selected and Row Stagger set to 50%, with a preview of staggered red bricks behind it](02-pattern-fill.webp)

Rename **Layer 1** to `Bricks` and choose **Edit → Fill with Pattern…**. Your brick is already selected. Set **Row Stagger** to **50%** so that each row shifts half a brick, like a real wall, and click **Apply**.

## Rough up the brick and add soot

![The brick wall now pitted and grainy, with a soft, cloudy dark staining across it](03-brick-texture.webp)

New bricks look printed. Weather them in three passes:

1. With `Bricks` selected, choose **Filter → Texture…**. Pick **Rough** and set **Amount 22**, **Size 5** and **Detail 70**. The brick faces get pits and ridges.
2. Select **Background** and run **Texture** again, this time **Grain** at **Amount 40**, **Size 2**, **Detail 60**. The bricks cover most of the background, so the grain only shows in the mortar gaps, which is the point.
3. Click `Bricks`, add a layer called `Grime`, set the foreground to black and run **Filter → Clouds…** at **Scale 6**. Set the layer's blend to **Multiply** and its opacity to **55%**. You'll lower it later, once the paint is on.

## Lasso the fill-in

![A lumpy rounded selection outline about 800 px wide on the right-hand side of the wall, with marching ants around it](04-blob-lasso.webp)

Graffiti fill-ins are rarely clean ovals. Above `Grime`, add a layer called `Mural Fill`. With the **Lasso**, trace a lumpy, wavy-edged blob about 820 px wide and 920 px tall, centred around `1140, 560`. Let the edge bulge in and out every 100 px or so. It doesn't need to be neat, because the phones will cover most of it.

## Fill it with a three-colour gradient

![The blob filled with a violet-to-purple-to-hot-pink gradient, with a black outline and a soft white glow around its edge](05-fill-in-gradient.webp)

Pick the **Gradient** tool, set it to **Linear** and click **Advanced…**. Set three stops: violet `#5B2BFF` at the start, purple `#B42BE0` at **55%** and hot pink `#FF2E88` at the end. Drag from above the blob's top-left edge to past its bottom-right edge, then deselect.

Give `Mural Fill` a **Stroke** of **8**, then an **Outer Glow** in off-white `#F7F5F0` at **Size 40** and **Opacity 75**. The glow is the halo a painter leaves when they cut in the outline.

## Print the mortar back over the paint

![The selection around every mortar line of the brick wall, shown as marching ants in the gaps between the bricks, over the violet fill-in](06-mortar-selection.webp)

Paint on a real wall sinks into the mortar lines. Above `Mural Fill`, add a layer called `Mortar Shade`.

1. Hold [[Cmd]] and click the `Bricks` thumbnail to select every brick, then choose **Select → Inverse**. Now only the mortar lines are selected.
2. Fill with soot `#1A1210`, deselect, set the blend to **Multiply** and lower the opacity to **30%**.
3. Drag the `Grime` row by its grip until it sits above `Mortar Shade`, so the soot stains the paint too. Lower `Grime` to **25%**.

## Add a halftone dot field

![Pale cyan dots in a regular grid fading out from the upper left of the wall, behind where the lettering will go](07-halftone-dots.webp)

Add a layer called `Dots`. Set the **Gradient** tool to **Radial** with two stops, deep cyan `#0A8FC2` to white. Drag from about `280, 400` straight right to `800, 400`.

Run **Filter → Halftone…** with **Dot Size 22**, **Angle 30** and **Softness 0.6**. White prints no dots, so the field fades out by itself about halfway across the wall. Drag `Dots` down so it sits just above `Bricks`, under the fill-in.

## Set the KETTLE BELL wall piece

![KETTLE and BELL typed in fat lime brush capitals on the upper left of the wall, BELL larger and slightly indented below KETTLE](08-wall-piece-type.webp)

Select `Mural Fill`, pick the **Text** tool and choose **Knewave** in lime `#C6FF1A`. Knewave's capitals stay readable when they're outlined and stacked, which matters for the headline.

Type the bottom word first. Set **Size** to **190**, click about a fifth of the way down the left side of the wall (around `96, 228`), type `BELL` and press [[Tab]] to commit. Then set **Size** to **128**, click above it and a little further left (around `46, 96`), and type `KETTLE`.

> **Tip:** Clicking inside an existing text box edits that text instead of starting a new layer. A text box reaches well below its letters, so if you typed KETTLE first, the click for BELL could land inside it. Typing from the bottom up avoids that.

## Outline, drop and tilt the piece

![KETTLE and BELL with thick black outlines and a hard violet 3D drop, both selected and being rotated together by the Move tool's corner rotation handle](09-rotate-wall-piece.webp)

On each text layer, add a **Stroke** of **9**, then a **Drop Shadow** in violet `#5B2BFF` with **Offset X 10**, **Offset Y 12**, **Blur 0**, **Spread 9** and **Opacity 100**. Zero blur and a wide spread turn the shadow into a solid 3D extrusion.

Click `KETTLE`, then [[Shift]]-click `BELL` so both are selected. Pick the **Move** tool, then drag the round rotation handle just outside the top-right corner of the frame anticlockwise by about **8°**. Press [[Enter]] to commit. Press [[Cmd+Z]] and [[Cmd+Shift+Z]] once each to check that the turn undoes and comes back exactly as it was.

## Spray a halo around the letters

![The outlines of both words loaded as a selection, grown and feathered into a soft cloud-shaped selection around the lettering](10-halo-selection.webp)

Click `Mural Fill` and add a layer called `Halo` above it. [[Cmd]]-click the `KETTLE` thumbnail, then [[Cmd+Shift]]-click the `BELL` thumbnail to add it to the selection.

Choose **Select → Grow…** by **26**, then **Select → Feather…** by **10**. Fill with off-white `#F7F5F0`, deselect, and set the layer to **80%**. The soft white cloud behind the letters looks like overspray.

## Add a shine and two glints

![The lime letters with a lighter band across the top half of each word, and two sharp four-point white glints, one on the K of KETTLE and one at the end of BELL](11-shine-sparkles.webp)

- **Shine.** Click `KETTLE` and add a layer called `Shine`. It sits between the two words, so it brightens KETTLE and BELL stays solid, which keeps the bigger word punchy. Set the gradient back to **Linear**, white to black. [[Cmd]]-click the `KETTLE` thumbnail, choose **Select → Shrink…** by **4**, and drag the gradient from the top of the word straight down to about halfway. Deselect, set the layer's blend to **Screen** and the opacity to **85%**. Screen drops the black and keeps only the highlight.
- **Glints.** Add a layer called `Sparkles`. Lasso a four-point star with deeply pinched sides about 90 px across on the top-left of the K, and another about 80 px across near the end of BELL, and fill both with off-white. Give the layer an **Outer Glow** in white, **Size 16** and **Opacity 90**, and drag it to the top of the stack so the soot doesn't dull it.

Two glints are plenty. More than that starts to look like clip art.

## Add SESSIONS and tilt it

![SESSIONS in drippy hot-pink letters with a black outline and black drop, being rotated a few degrees with the Move tool's rotation handle](12-sessions-tilt.webp)

Select `Mural Fill` and pick **Rubik Wet Paint**, **Size 92**, in hot pink `#FF2E88`. Click about 40 px below BELL at the left edge and type `SESSIONS`. The font's drips come built in.

Add a **Stroke** of **6** and a **Drop Shadow** in ink with **Offset X 6**, **Offset Y 7**, **Blur 0**, **Spread 6** and **Opacity 100**. With the **Move** tool, turn it about **4°** anticlockwise, a little less than the piece above, and press [[Enter]].

## Add drips and the tagline

![Four short lime drips with round ends hanging from the bottom of BELL, and a white hand-lettered tagline under SESSIONS](13-drips-tagline.webp)

- **Tagline.** Select `Mural Fill` again, pick **Permanent Marker** at **Size 24** in off-white, and set **Letter spacing** to **1.5** in the **Text** panel. Click about 35 px below SESSIONS and type `WAREHOUSE 4  ·  OPEN LATE  ·  EST. 2026`. Use two spaces either side of each dot so the separators breathe.
- **Drips.** Click `Halo` and add a layer called `Drips`. For each drip, draw a thin 10 px-wide **Rectangular Marquee** from just inside the bottom edge of a BELL letter down 20 to 45 px, and fill it with lime. Then draw a 16 px **Elliptical Marquee** circle at its end and fill that too. Make four drips of different lengths, keeping them clear of SESSIONS. Give the layer an ink **Stroke** of **4** so the drips match the letters.

## Draw the phone shell

![A tall black rounded-rectangle phone with a thin grey edge, a soft drop shadow, a dark screen, a pill-shaped notch at the top and a home bar at the bottom, lined up on four blue ruler guides](14-phone-shell.webp)

Click the top ruler at 650 and 1010 and the left ruler at 150 and 910. That drops four guides around a 360 × 760 box for the phone. Select `Sparkles`, the top layer, so the phone layers stack above everything.

The **Shape** tool draws from the centre outwards, so press where you want the middle and drag to a corner. Set **Shape** to **Rectangle**, **Output** to **Pixels**, and remove the stroke. With **Snap to Guides** on, the corners land exactly on the guides.

1. **A Frame.** On a layer called `A Frame`, set **Corner Radius 56** and fill ink. Drag from the centre of the guide box to its bottom-right corner. Add a **Stroke** of **3** in `#4A4858` and a **Drop Shadow** in black with **Offset X 18**, **Offset Y 24**, **Blur 34**, **Spread 0** and **Opacity 70**.
2. **A Screen.** On `A Screen`, set **Corner Radius 44** and fill screen `#16151B`, and draw a box 12 px inside the frame on every side.
3. **A Home Bar.** On `A Home Bar`, draw a 112 × 5 pill in `#5A5966`, centred, 23 px above the bottom of the frame.
4. **A Notch.** On `A Notch`, draw a 92 × 26 ink pill centred 24 px below the top of the frame.

## Group the phone and duplicate it

![Two identical empty phones side by side in front of the paint splash, the right one selected with transform handles after being dragged across](15-duplicate-phone.webp)

Click `A Frame`, [[Shift]]-click `A Notch`, and choose **Layer → Group Layers**. Name the group `Phone A`. With the **Move** tool, press [[Shift+→]] four times to slide the whole group 40 px right.

Choose **Layer → Duplicate Layer** and name the copy `Phone B`. Hold [[Shift]] and drag it 460 px to the right, so it stays perfectly level with Phone A. The layers inside the copy are called `A Frame copy` and so on. You'll rename them when you start on the second screen.

> **Tip:** Undo three times and redo three times. The duplicate, the rename and the move all come back exactly as they were.

## Build the home screen's header and hero card

![The left phone's screen with 9:41 and a battery at the top, a lime KB logo with SESSIONS beside it, a cyan avatar circle, and a hot-pink rounded card with three short paint drips below it](16-header-hero-card.webp)

The screen content sits in a column with 30 px margins. Choose **Edit → Clear Guides**, then drop new vertical guides 30 px inside each phone's outer edge, at `720` and `1020` for Phone A and `1180` and `1480` for Phone B.

> **Tip:** Before typing any UI text, click a shape layer such as `A Notch`, not a text layer. With a text layer selected, the Text tool's options restyle that layer instead of setting up the next one.

> **Tip:** Name every new layer after its phone and its job, so the panel stays readable: `A Time`, `A Battery`, `A Wordmark`, `A Logo`, `A Avatar`, `A Hero Card`, and later `A Button`, `A Tabs` and so on. Phone B's layers start with `B`.

- **Status bar.** Type `9:41` in **Space Grotesk Bold**, **15**, off-white, near the top-left corner of the screen. Draw a 22 × 11 off-white pill near the top right for the battery.
- **Logo.** Type `SESSIONS` in **Space Grotesk Bold 15** with **Letter spacing 2**, about 110 px in from the screen's left edge. Then type `KB` in **Knewave 54** lime to its left. Give the KB layer a **Stroke** of **4** and a hot-pink **Drop Shadow** with **Offset X 4**, **Offset Y 5**, **Blur 0** and **Spread 4**. Select `A Wordmark` and nudge it with the arrow keys until its bottom lines up with the bottom of KB. Both are capitals, so that's their shared baseline.
- **Avatar.** On `A Avatar`, use the **Shape** tool's **Ellipse** to draw a 40 px cyan circle at the right margin.
- **Hero card.** On `A Hero Card`, draw a 300 × 250 hot-pink rectangle with **Corner Radius 26** that spans the column, with its top about 45 px under the logo. Press at the middle of where the card goes and drag out to the right-hand guide.
- **Card drips.** Still on `A Hero Card`, make three short drips off its bottom edge the same way as the BELL drips: 10 px bars with 14 px round ends. Keep them short enough to end well above the button that goes under the card.

## Draw the kettlebell and the card copy

![A ring-shaped selection on the pink card, made of an ellipse with a smaller ellipse subtracted from its middle, which becomes the kettlebell's handle](17-kettlebell-ring.webp)

On a layer called `A Kettlebell`, set the foreground to ink.

1. **Handle.** With the **Elliptical Marquee**, draw an 88 × 80 oval near the card's top-right corner. Hold [[Alt]] and drag a 50 × 46 oval out of its middle to subtract it, leaving a ring. Fill it.
2. **Bell.** Draw a 116 × 108 oval overlapping the bottom of the ring and fill it. Add an 18 × 30 off-white oval on its upper left for a highlight.
3. Give the layer a **Stroke** of **5** in off-white so the black bell stands out from the pink.

Type `16KG` in **Archivo Black 17** lime, centred on the bell, and drag its layer above `A Kettlebell`. Then type the card copy at the card's left margin:

- `SWING`, [[Enter]], `CLUB` in **Archivo Black 42**, ink, with **Line height 0.95** so the two lines lock together.
- `TONIGHT · 7PM` in **Space Grotesk Bold 16** directly under the title, and `14 spots left` in **Space Grotesk Medium 14** below that.

## Add the button, class rows and tab bar

![The finished home screen: a lime BOOK A SPOT pill with a violet drop, an UP NEXT label, two dark class rows with cyan and orange icons and chevrons, and a tab bar with HOME, CLASSES, TIMER and CREW](18-home-screen.webp)

- **Button.** On `A Button`, draw a 300 × 56 lime pill (**Corner Radius 28**) about 34 px below the card. Add a violet **Drop Shadow** at **0**, **5**, **Blur 0**. Type `BOOK A SPOT` in **Archivo Black 20** ink with **Align** set to **Center**, clicking at the middle of the pill.
- **Label.** Type `UP NEXT` in **Space Grotesk Bold 13**, grey `#8B8A96`, with **Letter spacing 3**.
- **Class rows.** For each row, draw a 300 × 64 card `#24232B` with **Corner Radius 18**, and a 44 × 44 icon square with radius **12** inside its left end, cyan for the first and orange for the second. Type the class name in **Space Grotesk Bold 17** off-white (`Turkish Get-Up`, then `Snatch Ladder`), and the time under it in **Space Grotesk Medium 13** grey (`Thu 6:00 PM · 12 spots`, then `Fri 8:15 PM · 4 spots`). Type `›` in grey at **28** at the right end of the row, then nudge it until it's centred vertically on the row.
- **Tab bar.** Type `HOME     CLASSES     TIMER     CREW` (five spaces between words) in **Space Grotesk Bold 11**, grey, centred, with **Letter spacing 1.5**, just above the home bar.

## Highlight the active tab

![The tab bar text in edit mode with the word HOME highlighted as a text selection, ready to be recoloured](19-active-tab.webp)

With the **Text** tool, click into the tab bar, press [[Home]], and press [[Shift+→]] four times to select `HOME`. Click the **Text color** swatch in the options bar and enter lime `#C6FF1A`. Only the selected word changes colour. Press [[Tab]] to commit.

Then draw a 34 × 4 lime pill (**Corner Radius 2**) under HOME on a layer called `A Tab Indicator`.

## Cut a progress ring with intersecting selections

![The right phone with SWING CLUB and ROUND 3 OF 5 at the top and a dark ring track, with a selection covering three quarters of the ring from twelve o'clock round to nine o'clock](20-progress-arc.webp)

Expand `Phone B` and rename its layers `B Frame`, `B Screen`, `B Home Bar` and `B Notch`. Click `B Notch`, then type the back arrow `‹`, `SWING CLUB` in **Archivo Black 20** centred, and `ROUND 3 OF 5` in **Space Grotesk Bold 13** grey, centred, below it. Retype `9:41` and draw the battery the same way as on Phone A.

The ring is 256 px across and 24 px thick, centred about 290 px below the top of the screen.

1. **Ring Track.** On `B Ring Track`, draw a 256 px circle with the **Elliptical Marquee**, then [[Alt]]-drag a 208 px circle out of its centre. Fill with `#2A2933`.
2. **Ring Progress.** On `B Ring Progress`, make the same ring selection again. Pick the **Lasso**, hold [[Shift+Alt]] to intersect, and trace a wedge from the centre of the ring, straight up past twelve o'clock, round clockwise to nine o'clock and back to the centre. Only three quarters of the ring stays selected.
3. Fill the selection with a **Linear** gradient from lime to cyan `#19D3FF`, dragged from the top of the ring to its lower left. Add round caps: a 24 px lime circle at twelve o'clock and a 24 px cyan circle at nine o'clock. Deselect and add a lime **Outer Glow** at **Size 18**, **Opacity 55**.

## Fill in the timer screen

![The timer screen with 00:45 in large white monospace digits inside the ring, SWINGS LEFT · 20 under it, three lime and two grey rep dots, 142 BPM and 318 KCAL stat cards, and PAUSE and NEXT buttons](21-timer-screen.webp)

- **Clock.** Type `00:45` in **Space Mono Bold 54**, off-white, centred in the ring, and `SWINGS LEFT · 20` in **Space Grotesk Bold 13** grey under it.
- **Rep dots.** On `B Reps`, fill five 18 px circles in a row 30 px apart under the ring: three lime and two `#3A3946`.
- **Stat cards.** Draw two 142 × 90 cards in `#24232B` (**Corner Radius 18**) side by side. In each, type the label first (`BPM`, `KCAL`) in **Space Grotesk Bold 12**, light grey `#B9B8C4`, centred near the bottom. Then type the number (`142`, `318`) in **Space Grotesk Bold 36** off-white, centred above it.
- **Buttons.** Draw two 142 × 56 pills. `PAUSE` gets a screen-coloured fill with an off-white **Stroke** of **3**. `NEXT ›` is solid hot pink. Type their labels in **Archivo Black 17**, centred.

## Reuse the tab bar on the second phone

![The timer phone's tab bar with TIMER highlighted in lime and a lime indicator pill under it, the pasted pill still selected](22-timer-tabs.webp)

Select `A Tabs`, choose **Layer → Duplicate Layer** and name the copy `B Tabs`. Drag its row into the Phone B group, then hold [[Shift]] and drag it 460 px to the right on the canvas, as you did with the phone.

The copy still has HOME in lime. Select just `HOME` in edit mode and set it to grey `#8B8A96`, then select `TIMER` and set it to lime.

For the indicator, click `A Tab Indicator`, [[Cmd]]-click its thumbnail and choose **Edit → Copy**. Click a layer inside Phone B and choose **Edit → Paste**. Name the new layer `B Tab Indicator` and nudge it under TIMER with the arrow keys.

## Tilt the phones as groups

![Both phones tilted, the left one about four degrees anticlockwise and the right one being turned four degrees clockwise with the Move tool's rotation handle, with everything inside the group rotating together](23-rotate-phones.webp)

Choose **Edit → Clear Guides**. Select the `Phone A` group, pick the **Move** tool, and drag the top-right rotation handle about **4°** anticlockwise. Press [[Enter]]. Then select `Phone B` and turn it about **4°** clockwise.

Equal and opposite tilts make the pair look tossed onto the wall on purpose. Two different angles would look accidental. Every shape, effect and text layer inside each group turns together. Undo and redo once after each turn to check that it comes back exactly.

## Make a slap sticker

![A white rounded sticker at the bottom left of the wall, with a selection covering only its top band, made by intersecting the sticker's outline with a rectangular marquee](24-sticker-band.webp)

1. Click the `Phone B` group's row and add a layer called `Sticker`. It lands inside the group for now, and you'll pull the finished sticker out in step 5. On `Sticker`, draw a 260 × 120 off-white rounded rectangle (**Corner Radius 14**) in the bottom-left corner of the wall.
2. On `Sticker Band`, [[Cmd]]-click the `Sticker` thumbnail. With the **Rectangular Marquee**, hold [[Shift+Alt]] and drag a box over the top 62 px of the sticker, starting outside it. The selection shrinks to just the rounded top band. Fill it with hot pink.
3. Type `KB CREW` in **Archivo Black 20** off-white, centred on the band, and `swing hard` in **Sedgwick Ave Display 44** ink, centred below it.
4. On `Sticker`, use the **Eraser** at **Size 16** to scuff two corners, the way a real sticker peels. Give it a black **Drop Shadow** at **4**, **6**, **Blur 6**, **Opacity 55**.
5. Select the sticker's four layers and choose **Layer → Group Layers**. Name the group `Slap Sticker` and drag its row above `Phone B`, so it's no longer part of the phone. Then turn it about **7°** with the rotation handle.

## Copy, paste and scale a star sticker

![A lime star with a black outline in the top-right corner of the wall, and a smaller pasted copy near the bottom being rotated inside its transform handles](25-star-stickers.webp)

On a layer called `Star`, lasso a five-point star about 110 px across in the top-right corner of the wall, fill it with lime, and add a **Stroke** of **5**.

[[Cmd]]-click its thumbnail, then choose **Edit → Copy** and **Edit → Paste**. Name the new layer `Star Small` and nudge it down to the bottom of the wall, beside the sticker. Give it the same stroke.

[[Cmd]]-click `Star Small`'s thumbnail to put transform handles around it. With the **Move** tool, hold [[Shift]] and drag the bottom-right corner handle inwards to shrink it by about a third. Then drag the rotation handle about **18°** and press [[Enter]].

## Tag GO HARD! with overspray

![GO HARD! tagged in hot pink with a black outline across the bottom of the paint splash between the phones, with a faint pink mist of spray paint around it](26-go-hard-tag.webp)

Type `go hard!` in **Permanent Marker 54**, hot pink, across the bottom of the paint splash between the two phones, and add a **Stroke** of **4**. Turn it about **6°** anticlockwise with the **Move** tool.

On a layer called `Overspray` under the tag, pick the **Spray** tool with **Size 110**, **Density 40** and **Opacity 35** in hot pink. Make one sweep along the tag from its lower-left to its upper-right. The faint mist makes the tag look sprayed rather than typed.

## Add grain and a vignette

![The Project group's adjustment drawer open over the finished board, with a Vignette node added under the group's default adjustments and set to 35, and a fine film grain over the whole image](27-vignette.webp)

- **Grain.** Above everything, add a layer called `Grain`, fill it with mid grey `#808080`, and run **Filter → Texture…** with **Grain**, **Amount 60**, **Size 1.5** and **Detail 50**. Set its blend to **Overlay** and the opacity to **45%**. Overlay makes mid grey invisible, so only the texture shows.
- **Vignette.** Click the `Project` group at the top of the Layers panel and open its drawer from the sparkle icon. For a group, the drawer shows the adjustment stack, which already lists the group's default adjustments (Levels, Curves and so on, all neutral). Click **Add Adjustment → Vignette** and set it to **35** to pull the eye towards the middle.

Close the drawer, then choose **File → Quick Export PNG** for the finished board and **File → Save Project** to keep the layers.
