---
title: Make a Pixel Art Tattoo Flash Sheet
description: Draw a pixel art tattoo flash sheet in Lopsy with traditional swallows, a flaming sacred heart, skull, anchor and rose, arcade mottos on ribbons and hand-written prices.
published: 2026-12-03 20:30
updated: 2026-12-03
level: Advanced
duration: 180
tags: pixel art, tattoo flash, american traditional, 8-bit, retro games, pencil, grid, reference photo, transforms, layer masks, text, gradients, layer effects, groups, copy and paste
related: pixel-art-llama-iron-on-patch, 16-bit-pixel-art-volcano-zine-cover, blueprint-vacuum-tube-tattoo-flash-sheet
cover: cover.jpg
coverAlt: Lopsy with the finished Insert Soul flash sheet on the canvas and the 8 px grid showing. The Sacred Heart group is selected with the Move tool, and the Layers panel lists the Swallows, Try Again, Hold Fast, Skull & Bones, Extra Life, Insert Coin, Sacred Heart and Header groups
finished: finished-insert-soul-flash-sheet.webp
finishedAlt: The finished Insert Soul tattoo flash sheet on warm cream paper inside a black and red double frame. A blackletter pixel title reads Insert Soul in ink fading to oxblood, with a red offset shadow, over the line PIXEL FLASH * SHEET NO. 1 * 7 DESIGNS. Two navy pixel swallows fly towards a red flaming heart pierced by a gold-hilted dagger, which wears a cream ribbon reading 1 UP. Below are a gold star coin on an INSERT COIN ribbon and a green potion with a heart label on an EXTRA LIFE ribbon, with four gold sparkles between them. The bottom row holds a skull and crossbones over GAME OVER, a steel anchor wrapped in a red HOLD FAST ribbon, and a red rose with leaves and a stem over TRY AGAIN. Red pencil prices of $60, $30 ea., $35 and $25 are scrawled beside the designs, every sprite casts a hard oxblood shadow, and a footer reads HIGH SCORE TATTOO CO. * WALK-INS WELCOME * NO REFUNDS
project: tutorials/pixel-art-insert-soul-tattoo-flash-sheet/3e04d17a4872/pixel-art-insert-soul-tattoo-flash-sheet.lopsy
---

A sheet of tattoo flash hangs on the wall of every street shop: ready-made designs with heavy black outlines, a handful of flat colours, a motto on a ribbon and a price scribbled in the corner. The classic American traditional set is always the same few motifs: swallows, a flaming sacred heart, a dagger, a skull, an anchor and a rose. Pixel art has the same rules (outline everything, keep the palette small, make every shape read instantly), so the two styles fit together well.

In this tutorial you'll make **Insert Soul**, a flash sheet where those classic designs are drawn as chunky video-game sprites, and the mottos turn into arcade jokes: *1 UP* on the heart, *HOLD FAST* on the anchor (a real sailor's motto), *GAME OVER* under the skull, *TRY AGAIN* under the rose, plus a coin and a potion for *INSERT COIN* and *EXTRA LIFE*.

Everything is drawn on an **8 px grid**: one grid square is one "art pixel". The main tool is the **Pencil** at size 8, which fills exactly one square per click. The canvas is **1200 × 1600**, which is 150 × 200 squares.

You'll also use:

- **Show Grid** with **Snap**, and ruler **guides**
- the **Rectangular Marquee**, **Edit → Fill**, **Select → Shrink** and **Select → Inverse**
- a reference photo dropped onto the canvas, rotated and faded with the **Move** tool
- **Duplicate Layer**, **Image → Flip Horizontal**, **Group Layers** and dragging layer rows to reorder them
- a 90° rotation with the transform handles, and a **layer mask** made from a selection
- **Add Noise** and **Clouds**, a **Multiply** blend and layer opacity
- the **Text** tool with three Google fonts: **Jacquard 24** (a pixel blackletter), **Press Start 2P** and **Rock Salt**
- a **Gradient** clipped to the title by [[Cmd]]-clicking its thumbnail
- **Copy**, **Paste** and **Merge Down**
- a **Drop Shadow** shared with **Copy effects** / **Paste effects**
- **Photo Filter** and **Vignette** adjustments on the root group

The swallows are traced from a photo, as a sprite artist would trace a real bird: [Barn Swallow flying over a lake in Chicago](https://commons.wikimedia.org/wiki/File:Hirundo_rustica_-flying_-Chicago_-USA-8.jpg) by Steve Stearns (CC BY-SA 2.0). Any photo of a swallow seen from above with its wings spread will do.

The palette:

- Paper `#F2E6C9`, cream `#FFF4DC`, ribbon tan `#C9B99A`
- Ink `#1C1420`, oxblood `#8E1F22`
- Flash red `#D43A2F`, highlight `#F07A5A`, flame orange `#F28C28`, flame yellow `#FFD34A`
- Gold `#E8B23A` / `#B07A1E` / `#FFE08A`
- Navy `#2B3A78`, blue `#3F63B8`, glass blue `#8FB4E8`
- Steel `#B8C0C8` / `#6E7A88`
- Green `#2F8F5B` / `#1E5C3E` / `#7CC77E`
- Bone `#EDE3CF` / `#C9B99A`
- Pencil red `#C0392B` (the prices)

A few habits that make pixel work easier:

- **One square = 8 px.** Positions below are given in canvas pixels, which you can read in the status bar at the bottom left. Divide by 8 to count squares.
- **Click in the middle of a square** with the Pencil. Zoom in ([[Cmd+=]]) for the detail work. To fill a run of squares on one row, press in the first square and drag straight across to the last one.
- **Draw the outline first**, in ink, and then fill the colours inside it. It's how sprite artists work, and it makes the shapes easy to fix.
- **New layers appear above the active one.** Click the right row before you click **Add Layer**, and double-click a layer's name to rename it.
- **Click a plain layer before you set up new text.** While a text layer is selected, the Text options restyle *that* layer.

> **Note:** Shortcuts are written for a Mac. On Windows use [[Ctrl]] wherever it says [[Cmd]].

## Set up the canvas and the 8 px grid

![A tall 1200 by 1600 canvas filled with warm cream paper, covered by a fine grey grid of 8 px squares](01-paper-and-grid.webp)

Choose **File → New**, make a **1200 × 1600** px document with a **White** background and click **Create**. Lopsy adds an empty *Layer 1* above the *Background*; you'll use it in the next step.

Turn on **View → Show Grid**. A **Grid** slider appears at the right of the options bar: drag it down until it reads **8px**, and make sure **Snap** beside it is ticked.

Click the *Background* layer, set the foreground to `#F2E6C9`, pick the **Paint Bucket** ([[G]]) and click the canvas. Then choose **Filter → Add Noise…**, pick **Mono** and **Gaussian**, set **Amount** to **5** and click **Apply** to give the paper a fine tooth.

## Mottle the paper with Clouds

![The cream paper now has soft, faint darker patches like an old print](02-clouds-grain.webp)

Click *Layer 1* and rename it **Paper Grain**. Choose **Filter → Clouds…**, set **Scale** to **12** and click **Apply**. Clouds fills the whole layer with black-and-white cloud shapes, whatever your colours are.

The clouds are far too strong at first. Open the layer's effects (the ✦ button on its row), set the **Blend** to **Multiply** and close the drawer. Then click the layer's **100%** opacity readout and drag the slider down to **10%**. You only want a hint of age, not stains.

## Drop the guides

![Blue guides near all four edges of the canvas, one down the centre and one across the bottom of the title area](03-guides.webp)

Click the top ruler at **32**, **600** and **1168** to drop three vertical guides: the two outer edges of the frame and the centre line. Click the left ruler at **32** and **1568** for the top and bottom edges, and at **216** to mark the bottom of the title area.

## Draw the black frame

![A rectangular selection just inside the outer guides with its marching ants and transform handles, shrunk 8 px inside a black filled rectangle](04-frame-shrink.webp)

Click **Add Layer** and name the new layer **Frame**.

Pick the **Rectangular Marquee** ([[M]]) and drag from the top-left guide corner to the bottom-right one. The marquee snaps onto the guides. Set the foreground to ink `#1C1420` and choose **Edit → Fill**.

Now choose **Select → Shrink…**, enter **8** and click **Apply**. The selection moves one square inwards on every side.

## Add the red inner rule

![A black outer frame and a red inner frame two squares inside it](05-double-frame.webp)

Press [[Delete]] to clear the middle and leave an 8 px black frame, then press [[Cmd+D]] to deselect. Always deselect before you start a new marquee: a press *inside* an existing selection drags the selection instead of starting a new one.

Drag a second marquee two squares further in, from **48, 48** to **1152, 1552**. Snap to Grid makes it land exactly. Fill it with flash red `#D43A2F`, choose **Select → Shrink…** with **8** again, press [[Delete]] and deselect.

## Drop in the reference photo

![The swallow photo stretched across the middle of the canvas with transform handles around it](06-reference-photo.webp)

Click the *Frame* layer, then drag your swallow photo from your file manager straight onto the canvas. Lopsy adds it as a new layer, scales it down to fit the canvas and switches to the **Move** tool with handles around it.

## Rotate the photo

![The photo rotated 45 degrees clockwise into a diamond, with the swallow now flying to the left with one wing up](07-rotate-reference.webp)

In the photo the bird is diving towards the lower left. A flash swallow flies sideways with one wing raised, so turn the photo. Hover just outside the top-right corner handle until the cursor becomes a rotate arrow, hold [[Shift]] and drag clockwise until the photo has turned **45°**. [[Shift]] snaps the angle in 15° steps.

Now the swallow's head points left, one wing sweeps up, the other sweeps down to the left, and the forked tail points right.

## Place and fade the reference

![The rotated photo moved up so the swallow sits in the top right of the sheet, faded to half opacity](08-reference-placed.webp)

Drag the photo up and to the right until the bird sits in the top-right part of the sheet, with its head at about **x 925, y 445**. Press [[Enter]] to apply the transform and [[Cmd+D]] to deselect.

Rename the layer **Swallow Reference** and set its opacity to **50%** so your ink lines will stand out on top of it.

## Pencil the swallow's outline

![A pixel outline of a swallow traced in dark ink over the faded photo](09-swallow-outline.webp)

Click **Add Layer** and name the layer **Swallow**. Pick the **Pencil** ([[N]]) and set **Size** to **8**.

With ink `#1C1420`, trace the outline over the photo one square at a time. Simplify the bird the way a sprite would:

- a round head with a short beak pointing left, at about **x 925, y 445**
- the upper wing as a long, narrow blade rising to a point at about **x 1025, y 270**
- the lower wing reaching down and left to a point at about **x 840, y 595**
- a deep forked tail pointing right, the upper fork reaching **x 1120, y 355**

The whole bird fits in a box about **40 × 44 squares**. Keep the outline one square thick, and let diagonal edges step one square at a time.

## Fill in the swallow's colours

![The swallow filled in navy with blue leading edges, a cream belly, a red throat and white tail spots](10-swallow-colours.webp)

Fill the inside, working one colour at a time:

1. Navy `#2B3A78` for the body, wings and tail.
2. Blue `#3F63B8` along the leading (front) edge of each wing and on top of the head.
3. Three short ink lines across each wing, to separate the feathers.
4. Cream `#FFF4DC` for an oval belly under the body.
5. Flash red `#D43A2F` for the throat, a cream eye square, and dark gold `#B07A1E` for the beak.
6. Two cream squares on each tail fork, the white spots a barn swallow really has.

## Mirror a second swallow

![A copy of the swallow, flipped to face right, being dragged across to the left side of the sheet](11-mirror-swallow.webp)

Select the *Swallow Reference* layer and click **Delete Layer**, because you don't need the photo any more.

Rename *Swallow* to **Swallow Right** and click **Duplicate Layer**. Rename the copy **Swallow Left** and choose **Image → Flip Horizontal**. The bird flips in place to face right.

With the **Move** tool ([[V]]), drag the copy straight across to the left side of the sheet. Grid snapping keeps it on whole squares. Stop when its tail is two squares inside the red rule, mirroring the right-hand bird.

## Group the swallows

![Two swallows flying towards the centre of the sheet, one on each side](12-swallows-group.webp)

Click *Swallow Right*, [[Cmd]]-click the *Swallow Left* row's name, and choose **Layer → Group Layers**. Rename the group **Swallows**.

## Draw the heart

![A big red pixel heart in the centre of the sheet with a dark red rim on its lower right and a small pink shine at the top left](13-heart.webp)

Click the *Frame* layer, add a layer named **Heart**, and pencil a heart **44 squares wide and 40 tall**, centred on the centre guide, with its top at **y 472** and its point at about **y 790**.

Outline it in ink, fill it with flash red `#D43A2F`, then paint a rim two squares wide in oxblood `#8E1F22` down the right side and along the bottom curve. That's the shadow side. For the shine, put a block of **3 × 2** squares of highlight `#F07A5A` near the top of the left lobe, with two cream squares in it and one more highlight square below. A single shine reads as glossy. Two shines read as a pair of cheeks.

## Draw the flames

![Three-tone pixel flames sitting on top of the heart's notch, covering it](14-flames.webp)

Add a layer named **Flames** and draw a fire about **30 squares wide and 24 tall** rising out of the heart's notch, from about **x 480** to **x 720** and from **y 336** down to **y 528**.

Give it three or four tongues of different heights, outlined in ink. Fill the outer tongues in flash red, a smaller inner fire in flame orange `#F28C28`, and a core of flame yellow `#FFD34A`. Keep each colour a flat band, with no blending.

## Move the flames behind the heart

![The flames now tucked behind the heart, so the heart's outline cuts across their base](15-flames-behind.webp)

The flames should grow out from *behind* the heart. In the Layers panel, drag the *Flames* row by its grip and drop it below *Heart*. The heart's outline now trims the bottom of the fire.

## Draw the dagger flat

![A pixel dagger drawn horizontally in the empty lower half of the sheet, with a gold pommel and crossguard, a wrapped red grip and a steel blade pointing right](16-dagger-flat.webp)

Long straight shapes are easiest to draw lying down. Click *Heart*, add a layer named **Dagger**, and in the empty lower half of the sheet pencil a dagger **64 squares long and 15 tall**, pointing right:

- a gold pommel (`#E8B23A`, top edge `#FFE08A`, bottom edge `#B07A1E`)
- a grip **10 squares** long in oxblood, with a flash red top edge and three gold wraps
- a crossguard **3 squares** wide and **13** tall, gold with a light gold `#FFE08A` left edge and a dark gold `#B07A1E` right edge
- a blade **5 squares** tall and about **42** long: the top three rows cream, the bottom two rows dark steel `#6E7A88`, a dark steel line along the middle, and a steel `#B8C0C8` point that tapers over the last 8 squares

Outline the whole thing in ink.

## Rotate the dagger upright

![The dagger inside a selection being rotated 90 degrees about its centre, so it now hangs blade-down](17-rotate-dagger.webp)

With the **Rectangular Marquee**, drag a box around the dagger with a little room to spare. Switch to the **Move** tool, hover outside the top-right corner handle, hold [[Shift]] and drag clockwise until the dagger has turned **90°** and hangs point-down. A quarter turn keeps every square crisp.

Press [[Enter]] to apply, then [[Cmd+D]].

## Push the dagger through the heart

![The upright dagger standing over the right lobe of the heart, hilt above the flames and point below the heart's tip](18-dagger-in-place.webp)

Drag the dagger with the **Move** tool until its hilt stands above the right side of the flames and its blade runs down the heart's right lobe. Aim for the dagger's left edge at **x 624** and its top at **y 312**, so the blade runs down at about **x 670** and the point ends a little below the heart's tip. Snap to Grid also lines the dagger back up with the squares. It started half a square off the grid, because it was rotated about a centre that sat mid-square.

## Select the inside of the heart

![Marching ants around the inside of the heart and the edge of the canvas, with the Dagger layer active](19-heart-selection.webp)

Right now the dagger lies on top of the heart. To make it look as if it goes *through*, hide the part of the blade that's inside the heart.

[[Cmd]]-click the *Heart* layer's thumbnail to select the heart's shape. Choose **Select → Shrink…** with **16** so the edges of the blade stay visible where it goes in and out. Then choose **Select → Inverse** and click the *Dagger* layer.

## Mask the blade

![The dagger's hilt above the heart and its point emerging below, with the middle of the blade hidden inside the heart](20-dagger-mask.webp)

Click **Add Mask** at the bottom of the Layers panel. The mask keeps the selected area (everything except the inside of the heart) and hides the rest. Press [[Cmd+D]], then click the dagger's layer thumbnail to leave mask editing.

The blade now enters at the top of the right lobe and its point comes out under the heart.

## Wrap a 1 UP ribbon round the heart

![A cream ribbon with notched tan tails across the lower heart, lettered 1 UP in black pixel type](21-1up-ribbon.webp)

Add a layer named **Heart Ribbon** and draw a ribbon across the lower half of the heart:

- a cream face **42 squares wide and 7 tall**, from **x 432** to **x 768**, starting at **y 640**
- a tan `#C9B99A` row along its bottom edge
- a tail **5 squares wide** at each end, tucked two squares lower, in tan, with a notch cut into its outer end
- an ink outline around the lot

For the lettering, set the foreground to ink, pick the **Text** tool ([[T]]) and choose **Press Start 2P** in the font menu, **Size 32**, **Center** align. Click the middle of the ribbon, type **1 UP** and pick the **Move** tool to commit. The letters should sit with about 14 px above and below them inside the cream face. If they're low, press [[↑]] once with the Move tool.

## Draw the coin

![A gold pixel coin with a light star in the middle on the left of the sheet, above a small cream ribbon reading INSERT COIN](22-coin.webp)

Click the *1 UP* layer and add a layer named **Coin**. Draw a coin **26 squares across** whose left edge is at **x 112** and top is at **y 784**: a dark gold `#B07A1E` rim, a gold face, an inner ring of dark gold, a light gold `#FFE08A` five-pointed star in the centre and a light glint on the upper left.

Add a layer named **Coin Ribbon** and draw a smaller ribbon overlapping the bottom of the coin: a cream face **26 squares wide and 5 tall** from **x 112** to **x 320**, starting at **y 968**, with a tan bottom row and a notched tan tail **3 squares** wide at each end. Letter it **INSERT COIN** in Press Start 2P at **Size 16**, ink and centred.

## Draw the potion

![A round blue glass bottle with a cork, green liquid with bubbles and a heart label on the right of the sheet, above an EXTRA LIFE ribbon](23-potion.webp)

Mirror the coin on the right. Add a layer named **Potion** and draw a round-bottomed bottle about **26 × 34 squares**, centred at **x 990**, from the top of the cork at **y 720** down to a base level with the coin's at **y 992**. The cork is **6 × 4** squares, the neck **6** squares wide with a **10**-square lip, and the bottle a circle about **23** squares across. Use a gold cork, glass blue `#8FB4E8` for the neck and bottle with a white glint, and green `#2F8F5B` liquid filling the lower half. Give the liquid a lighter `#7CC77E` surface line and bubbles, a darker `#1E5C3E` right side, and a little cream label with a red pixel heart.

Add **Potion Ribbon**, the same size as the coin's ribbon, with its face from **x 888** to **x 1096** at the same height. Letter it **EXTRA LIFE** in Press Start 2P at **Size 16**.

## Draw the skull and crossbones

![A bone-white pixel skull with dark eye sockets and red pupils over two crossed bones, in the lower left of the sheet](24-skull.webp)

The three designs on the bottom row all start at about **y 1080** and end on ribbons at the same height. Add a layer named **Skull** and draw two bones first, crossing in an X from about **x 120** to **x 376**, centred at **x 248, y 1320**, each with two round knobs at both ends, in bone `#EDE3CF` with bone shade `#C9B99A` on their lower halves. Outline them in ink.

On top of the bones, draw a skull about **24 squares wide** with its left edge at about **x 155** and its top at **y 1104**: a round cranium with a bone shade right side, two big ink eye sockets with a red `#D43A2F` pupil in each, a triangle nose, and a jaw with four short teeth lines. Outline the skull separately from the bones, so it's clear which is in front.

## Letter GAME OVER

![A cream ribbon with tan tails across the bottom of the crossbones, lettered GAME OVER](25-game-over.webp)

Add a layer named **Skull Ribbon** with a cream face **30 squares wide and 7 tall**, from **x 128** to **x 368** starting at **y 1376**, across the bottom of the bones, with notched tan tails **4 squares** wide. Letter it **GAME OVER** in Press Start 2P at **Size 24**, ink, centred.

## Draw the anchor

![A steel pixel anchor with a ring, gold stock, curved arms and flukes, wrapped in a red ribbon reading HOLD FAST](26-anchor.webp)

Add a layer named **Anchor** and draw it in the middle of the bottom row, about **36 squares wide and 44 tall**, centred on the centre guide, from **y 1080** at the top of the ring down to about **y 1432**:

- a steel ring **9 squares** across with a **3**-square hole
- a gold stock (the crossbar) **21 squares wide** and **3** tall at **y 1168**
- a shank **5 squares** wide running down the middle, with a cream left edge and a dark steel right edge
- a curved pair of arms at the bottom spanning the full **36 squares**, ending in arrowhead **flukes** that point up and out

Add a layer named **Anchor Ribbon** and draw a flash red ribbon across the shank, with a face **32 squares wide and 9 tall** from **x 472** to **x 728** starting at **y 1200**, with oxblood tails and a highlight `#F07A5A` top edge. Letter it **HOLD FAST** in Press Start 2P, **Size 24**, in **cream** this time.

## Draw the rose

![A red pixel rose with curled petals, a spiral bud, two green leaves and a stem in the lower right of the sheet](27-rose.webp)

The rose is the trickiest sprite, so build it from overlapping petals rather than circles. Add a layer named **Rose**. It fills a box **46 × 40 squares** from **x 768, y 1104** to **x 1136, y 1424**:

1. Draw the leaves and stem first. Each leaf is a pointed shape about **18 × 10** squares, one on each side of the bloom at about **y 1210**, outlined in ink, filled with green `#2F8F5B`, with a light green `#7CC77E` top edge and a dark green `#1E5C3E` midrib. The stem is **2** squares wide and about **11** long, in dark green, running down from the middle of the bloom.
2. Draw the bloom on top, about **26 squares** wide and **20** tall: an oxblood back of the cup, a flash red petal curling up on each side (oxblood where they turn in towards the middle), and a wide flash red front petal across the bottom.
3. Outline the top lip of each petal in ink, with a row of highlight `#F07A5A` just under each lip, so the petals overlap.
4. Add a flash red bud in the middle, about **11 × 8** squares, with a spiral drawn in ink, and darken the bottom of the front petal in oxblood.

## Letter TRY AGAIN

![A cream ribbon across the rose's stem, lettered TRY AGAIN](28-try-again.webp)

Add **Rose Ribbon**, the same size and height as the skull's ribbon, across the stem. Letter it **TRY AGAIN** the same way as GAME OVER.

Check that the lettering sits in the middle of each ribbon. If a word is a few pixels off, untick **Snap**, nudge it with the arrow keys (one press moves 1 px with snapping off), then tick **Snap** again.

## Set the title

![Insert Soul set in a black pixel blackletter across the top of the sheet](29-title.webp)

Click the *Frame* layer so the new text doesn't restyle anything. Set the foreground to ink, pick the **Text** tool and choose **Jacquard 24**, **Size 192**, **Center**. At 192 px each pixel of this font is exactly 8 px, so it sits on the same grid as the sprites.

Click the centre guide near the top of the sheet, type **Insert Soul** and commit with the **Move** tool. Then use [[↑]] to nudge it until the tops of the tallest letters are about three squares below the red rule.

## Add a subtitle and a red shadow

![The title with a red copy offset one square down and to the right behind it, and a small red line of text underneath](30-title-shadow.webp)

Click *Frame* again, set the foreground to flash red, pick **Press Start 2P** at **Size 16** and click below the title on the centre guide at about **y 210**. Type `PIXEL FLASH * SHEET NO. 1 * 7 DESIGNS`, commit it, and rename the new layer **Subtitle**.

Select the *Insert Soul* layer and click **Duplicate Layer**. Rename the copy **Title Shadow**. With the Text tool active, click the **Text color** swatch in the options bar and enter `#D43A2F` to turn the whole copy red. Switch to the **Move** tool and press [[→]] and [[↓]] once each. Finally drag the *Title Shadow* row below *Insert Soul*.

## Select the title's letters

![Marching ants around every letter of Insert Soul](31-title-selection.webp)

Next, run a gradient through the letters without touching the text layer itself. Pick the **Gradient** tool, click **Advanced…**, and set the left stop to ink `#1C1420` and the right stop to oxblood `#8E1F22`. Click **Done**.

Select *Insert Soul*, add a layer named **Title Ink**, then [[Cmd]]-click the *Insert Soul* thumbnail. The selection now hugs every letter.

## Fill the title with a gradient

![The title's letters fading from ink at the top to oxblood at the bottom, over the red shadow](32-title-gradient.webp)

On *Title Ink*, drag the gradient straight down from just below the top of the letters to their bottom edge. Press [[Cmd+D]]. The tops of the letters stay dark ink and fade into oxblood towards the bottom, and the text layer underneath stays editable.

## Draw one sparkle

![A small gold four-point pixel sparkle to the left of the heart's ribbon, inside a rectangular selection](33-sparkle.webp)

Click *Frame* and add a layer named **Sparkles**. To the left of the 1 UP ribbon, centred at about **x 340, y 690**, pencil a four-point star **9 squares across**: an ink outline, flame yellow arms and a cream centre.

Drag a marquee around it and press [[Cmd+C]].

## Paste three more

![All four sparkles in place around the heart, the last pasted copy still selected with the Move tool](34-paste-sparkle.webp)

Press [[Cmd+V]]. The copy pastes in place on its own layer, selected, with the Move tool active. Drag it to the right of the ribbon so the two sparkles mirror each other, and press [[Enter]].

Paste two more and place them in the gap under the heart, between the coin and the potion, again one each side of the centre guide.

## Merge the sparkles

![Four gold sparkles placed symmetrically around the heart](35-sparkles.webp)

Press [[Cmd+D]]. Click the top *Pasted Layer* and press [[Cmd+E]] (**Merge Down**) until all four sparkles are on the *Sparkles* layer.

## Give the heart a hard drop shadow

![The Layer Effects drawer open on the Heart layer, with Drop Shadow on at offset 8, 8, blur 0, opacity 30 in oxblood](36-drop-shadow.webp)

Flash sheets often give each design a hard offset shadow so it pops off the paper. Open the *Heart* layer's effects, tick **Drop Shadow**, set **Offset X 8**, **Offset Y 8**, **Blur 0** and **Opacity 30**, and set its colour to oxblood `#8E1F22`.

## Copy the shadow to every sprite

![Every sprite and ribbon on the sheet now casting the same one-square oxblood shadow](37-paste-effects.webp)

Click **Copy effects** in the drawer's header. Then click each sprite and ribbon layer in turn (*Swallow Left* and *Swallow Right* inside the *Swallows* group, *Flames*, *Dagger*, every ribbon, the coin, potion, skull, anchor, rose and *Sparkles*) and click **Paste effects** for each. The drawer stays open and follows the layer you click.

Leave the text layers alone. The ribbons' shadows already sit under them.

## Write the prices

![A red hand-written $60 being rotated a few degrees anticlockwise beside the dagger's hilt](38-rotate-price.webp)

Flash prices are scrawled on by hand. Click *Sparkles*, set the foreground to pencil red `#C0392B` and pick **Rock Salt** at **Size 30**, **Left** align. Click to the right of the dagger's hilt and type **$60**.

Untick **Snap**: with the grid on, rotation snaps to 15° steps, which is too much here. Switch to the **Move** tool and drag the rotate handle anticlockwise by about **8°**.

## Add the other prices

![Four red pencil prices beside their designs: $60 by the heart, $30 ea. under the left swallow, $35 above the skull and $25 above the rose](39-prices.webp)

Add the rest the same way, each tilted a different way and a slightly different size:

- **$30 ea.** at size 26, just under the left swallow's tail, turned about 6° clockwise
- **$35** at size 32, above the skull's top-left corner, turned about 7° anticlockwise
- **$25** at size 28, above the rose's top-right corner, turned about 9° clockwise

Set all four prices to **85%** opacity and the **Multiply** blend so the paper shows through like pencil. Tick **Snap** again when you're done.

## Add the footer and warm it up

![The Project group's adjustments drawer with Photo Filter and Vignette added under the default adjustments](40-adjustments.webp)

Click *Frame*, set the foreground to oxblood and add the footer in Press Start 2P at **Size 16**, centred at about **y 1500**: `HIGH SCORE TATTOO CO. * WALK-INS WELCOME * NO REFUNDS`. Rename the layer **Footer**.

Choose **Layer → Adjustment Layer…** (click **Got it** if Lopsy explains group adjustments). The drawer opens on the *Project* group. Click **Add Adjustment → Photo Filter**, keep its default orange filter colour and set **Density** to **15** for a warm, aged cast. Then click **Add Adjustment → Vignette** and set its **Vignette** slider to **22** to darken the corners a touch.

## Group each design

![The Layers panel with the Swallows group open, holding $30 ea., Swallow Left and Swallow Right, above the collapsed Try Again, Hold Fast, Skull & Bones, Extra Life and Insert Coin groups](41-groups.webp)

Tidy the Layers panel so each design can be moved as one piece. For each design, click its first layer, [[Cmd]]-click the others, and choose **Layer → Group Layers**:

- **Sacred Heart**: Flames, Heart, Dagger, Heart Ribbon, 1 UP and $60
- **Insert Coin**, **Extra Life**, **Hold Fast**: each sprite with its ribbon and word
- **Skull & Bones**: Skull, Skull Ribbon, GAME OVER and $35
- **Try Again**: Rose, Rose Ribbon, TRY AGAIN and $25
- **Header**: Insert Soul, Title Ink, Title Shadow and Subtitle

Drag *$30 ea.* into the *Swallows* group. Now selecting a group and dragging with the Move tool moves the whole design at once, and [[Cmd+Z]] puts it back.

## Show the anchor's flukes

![The Hold Fast group open with the Anchor layer selected, and the anchor moved four squares lower so its arrowhead flukes show below the HOLD FAST ribbon](42-anchor-nudge.webp)

Step back and look at the whole sheet. The HOLD FAST ribbon hides the anchor's flukes, and without them the arms read as a plain horseshoe. Expand *Hold Fast*, click the *Anchor* layer and press [[↓]] four times with the Move tool. The gold stock slips behind the ribbon, so the ribbon now stands in for the crossbar, and the arrowhead flukes show below it. If you'd rather keep the stock visible, draw the anchor four squares lower from the start and the ribbon two squares higher.

Save the project with **File → Save Project**, and export it with **File → Quick Export PNG**.
