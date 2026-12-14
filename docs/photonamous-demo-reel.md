# Photonamous: the start screen's film

The start screen (`apps/photonamous/src/components/StartScreen/`) plays a
silent trailer of about 24 seconds in its left two thirds. This is how it
is made, what every file is, and how to record or change it, so the next
cut does not start from nothing. Running the app and its tests is in
`photonamous-setup.md`.

## What it is

Nothing in the film is drawn by hand or edited in a video tool. A
Playwright script, `apps/photonamous/e2e/demo-reel.record.ts`, **directs
the real app**: it signs in, fills a library, moves the camera, lays the
titles over the page, replays an edit, and captures each shot as Chromium
draws it. ffmpeg then cuts the shots together and encodes them. To change
the film, change the script and record again: about two minutes.

The cut, as recorded on 2026-11-24 on the app's default renderer, WebGPU (24.1 s, 30 fps, 1440 × 1200). It is the cut of 2026-11-21 shot for shot, re-recorded on the interface of that date: the status bar along the foot of the library and the Edit view, the Edit view's grouped top bar and moved zoom field.

The film predates the right-hand column's rail (the Edit panel one group at a time, Starred, the histogram band). The script picks no group: recorded again, shot 3 shows the group the recording browser's storage has, Light for a new one, with Tone open as a group's first tool is, and the sliders of the other groups' steps are out of view. Choose the group to film with a `photonamous.edit-group` entry in the recording's storage if another reads better.

| # | Shot | Seconds | What happens |
|---|---|---|---|
| 1 | library | 2.3 | The grid of a 45-photo Drive library drifts in under **Your photos.** and settles with the status bar at the foot of the frame. Its first frame is the poster. |
| 2 | pick | 1.3 | Close on one tile: clicked, then given five stars. |
| 3 | timelapse | 5.6 | The Edit view on `DSCF8078.RAF`. **Professional editing.**, a cut to **In your web browser.**, and a real edit replayed step by step: 40 steps, the History list filling as the photo changes. The camera moves in and comes to rest on the whole photograph, and the pointer arrives at its left edge. |
| 4 | before-after | 2.7 | Split view, cut in on the framing shot 3 ended on, with the divider at the left edge: nothing moves at the cut. The pointer drags the divider across the photograph and back. |
| 5 | no-servers | 1.1 | **No servers.** over the darkened editor. |
| 6 | own-cloud | 1.2 | **Your own cloud storage.**, a cut from the last with the dark held between them. |
| 7 | drive | 4.3 | drive.google.com, clicked through: the pointer opens Originals in the library's folder, then 2026, then 2026-10-25, and the camera pulls back over that day's four RAW files. |
| 8 | free-end | 5.6 | **Completely free.** in the dark over a photograph edited in the app, held longer than the other titles (1.8 s); then a dissolve: the dark lifts as the title goes, and only when it has gone do the wordmark in colour (the start screen's, `photonamous-wordmark-color-1440.png`) and, close under it, **RAW editing. Your cloud storage. Completely free.** (the start screen's tagline) come up. |

## The files

Committed, in `apps/photonamous/`:

| File | What it is |
|---|---|
| `src/components/DemoReel/demo-reel.av1.mp4` | The film, AV1 (1.4 MB). What most browsers play. |
| `src/components/DemoReel/demo-reel.h264.mp4` | The same, H.264 (1.7 MB), for browsers without AV1. |
| `src/components/DemoReel/demo-reel-poster.jpg` | The film's first frame (122 KB), shown before it plays and in place of it. |
| `src/components/DemoReel/DemoReel.tsx` | The player: autoplay, the Pause button, reduced motion and Save-Data, and the film's text alternative. **Its hidden paragraph repeats the titles: change it when they change.** |
| `e2e/demo-reel.record.ts` | The director: every shot, title, camera move and timing. |
| `e2e/demo-reel.config.ts` | Its Playwright config: the 1440 × 1200 frame captured at 2×, Chromium with the GPU, a dev server of its own on port 5194 (`REEL_PORT` moves it, when another checkout's recording holds 5194). |
| `e2e/demo-reel-edit.json` | The edit shot 3 replays: the 41 History steps of a real edit of `DSCF8078.RAF`, each as `[label, changes]`. Its crop is applied before the shot (gotcha 14). |
| `e2e/demo-reel-end.jpg` | The photograph behind the last shot: `DSCF8517`, edited and exported from the app, 2880 px wide. |
| `e2e/demo-reel-drive-1.png` to `-4.png` | Shot 7's pictures: captures of drive.google.com (2238 × 932 each), one for each folder from `Photonamous` down to `Originals/2026/2026-10-25`. |
| `scripts/demo-reel-library.mjs` | Builds the folder of JPEGs the library is filled with, from a folder of photos. |

Not committed (too large, and not the repository's):

| What | Where it was on 2026-11-24 |
|---|---|
| The master: the same cut at visually lossless quality (H.264, CRF 14, 19 MB), to encode from again without recording | `samples/photonamous-demo-reel/demo-reel-master.mp4` in the main checkout (`/samples` is git-ignored), with `contact-sheet.jpg` beside it, the white end card's master as `demo-reel-master-white.mp4`, and a still of each end card (`end-card-white.jpg`, `end-card-colour.jpg`). The contact sheet is 36 frames of the cut in order, at 0.05, 0.8, 1.6, 2.2, 2.6, 3.2, 3.8, 4.4, 5.2, 6, 7, 7.8, 8.6, 9.2, 9.8, 10.4, 11, 11.6, 12, 12.4, 13, 13.6, 14.2, 15, 16, 17, 18, 18.6, 19.2, 20, 21, 22, 22.6, 23.2, 23.7 and 24.05 s |
| The 45 sample photos (30 JPEG, 15 named `.RAF`) the library was built from | `apps/photonamous/public/samples/` in the main checkout. **They should not stay under `public/`**: a production build would ship and precache all 1.2 GB. `samples/photonamous-demo-reel/photos/` is the place for them. |
| `DSCF8078.RAF`, the photo the timelapse edits | https://github.com/theseamusjames/sample-raf-images |

## Recording it again

From the repository root, with the engine built (`pnpm run wasm:build`):

```bash
# 1. The library's photos: JPEGs only (step 3 of "Why it is built this way")
node apps/photonamous/scripts/demo-reel-library.mjs <your photos> /tmp/reel-library

# 2. Record. Writes the three files in src/components/DemoReel/.
cd apps/photonamous
REEL_PHOTOS=/tmp/reel-library \
REEL_HERO=<path to>/DSCF8078.RAF \
REEL_MASTER=<somewhere git-ignored>/demo-reel-master.mp4 \
  pnpm exec playwright test -c e2e/demo-reel.config.ts

# 3. Delete /tmp/reel-library.
```

It needs macOS (`sips` scales the end photograph), ffmpeg with `libsvtav1`
and `libx264`, and Playwright's full Chromium (`pnpm exec playwright install
chromium`). A run prints each shot's frame count and how much it was sped
up, then the three files' sizes. `REEL_END` names another photograph for
the end card (default `e2e/demo-reel-end.jpg`).

**Look at the result before keeping it.** Count the held frames, then pull frames and tile them:

```bash
ffmpeg -i src/components/DemoReel/demo-reel.av1.mp4 \
  -vf "scale=480:400,mpdecimate=hi=200:lo=100:frac=0.1,showinfo" -f null - 2>&1 | grep -c pts_time
# The good AV1 cuts of 2026-11-21 and 2026-11-24 (white end card) have 473 and 472 (the masters, 461 and 462),
# the colour end card's 479 (master 463); a take on a loaded machine had 434.
```

```bash
for t in 0.1 3 5 8 11 13 15 18; do
  ffmpeg -y -loglevel error -ss $t -i src/components/DemoReel/demo-reel.av1.mp4 \
    -frames:v 1 -vf scale=660:550 /tmp/reel-$t.jpg
done
```

## Changing it

| To change | Edit |
|---|---|
| A title's words | The `title(...)` calls in `demo-reel.record.ts`; then the hidden paragraph in `DemoReel.tsx` and the film's entry in `FEATURES.md`. |
| The end card's line | `TAGLINE` in `demo-reel.record.ts`; then the same two places. It is the start screen's tagline (`StartScreen.tsx`), word for word: change both together. It breaks only between its sentences (`taglineHtml`). |
| The titles' look | `#reel-title` in `stageScript` (Inter 900, 136 px, upper case, letters set just closer than normal: at -0.05em they touched). The last title is not on the app's page: it is `.title` in `END_CARD_CSS`, set the same way. |
| The last title, its hold and the dissolve | The last shot in the script: the words are passed to `endPage`, the hold is the wait before `end` is added, and the dissolve is the `.end` rules in `END_CARD_CSS`. The wordmark waits `END_TITLE_OUT_MS` for the title to go; the space between the wordmark and the line is `.card`'s `gap`. |
| The wordmark on the end card | `END_WORDMARK` in `demo-reel.record.ts`: the colour mark, as the start screen draws it. `photonamous-wordmark-1440.png` is the white one at the same size and shape. |
| The photograph behind the last shot | Replace `e2e/demo-reel-end.jpg`, or name another with `REEL_END`. |
| A shot's length | The number passed to `shot(page, id, seconds, ...)`. |
| The order, or a shot | The numbered blocks in the `test` at the foot of the script. Each `clips.push(await shot(...))` is one shot; cuts are hard, in that order. |
| The edit in the timelapse | `demo-reel-edit.json`. To take another photo's edit from a real library: open its IndexedDB database (`photonamous:google-drive:<account>` or `photonamous:browser:opfs`), read the row of the `state` store, and take `state.history`'s entry for the version: its `entries` are `[seq, { label }, changes]`. Then set `REEL_HERO` to that photo. |
| The folders in the Drive shot | Capture drive.google.com again (below) and replace the pictures; `DRIVE_LEVELS` in `demo-reel.record.ts` names them and says which row is opened in each, and `DRIVE_ROWS` says where the rows are. The pacing and the pull-back are in `realDrivePage`. |
| File size | `REEL_AV1_CRF` (default 44) and `REEL_H264_CRF` (default 30): higher is smaller. A photograph that moves (the end card's drift, the library's) costs the most. |

**The Drive pictures** were taken by hand from a signed-in browser, in
list view, with the pointer parked away from the list: the folders
`Photonamous`, `Originals`, `2026` and `2026-10-25`, each captured in two
halves at about 2.4× (the same region every time, from the breadcrumb to
under the fifth row, 471 × 392 CSS pixels a half) and joined side by side
with `ffmpeg -i left.png -i right.png -filter_complex hstack`. Because
the region is the same, a row is in the same place in all four. The
captures are unaltered; the grey under the pointer and the blue of the
click are drawn over them in Drive's own colours (`#ededed`, `#c2e7ff`).
A capture taken while hovering a row has the real pointer and a tooltip
in it, so don't. If a picture is missing, the script draws the fake
Drive's folder tree instead (`drivePage`).

## Why it is built this way

Things found the hard way. Each is the reason for something in the script
that looks odd.

1. **Camera moves are done in the page, not in ffmpeg.** `camera()` sets a
   transform on the app's root. The browser redraws type and controls at
   the new size, so a close-up is sharp; a crop in ffmpeg would only
   enlarge pixels. The titles and the pointer sit outside the root, so the
   camera does not move them.
2. **Headless Chromium draws no mouse pointer**, so the script draws one
   and moves it with the real mouse events. The page hears nothing of a
   mouse outside the window, so moving the mouse out does not take the
   drawn pointer away: `pointerAway()` does.
3. **The Drive library cannot hold RAW files in a recording.** The fake
   Drive answers through Playwright's request routing, and Chromium exits
   when a routed response is as large as an 85 MB RAF (the app reads each
   original back after importing it). So the library is JPEGs, and the
   timelapse's photo is opened in a second page with a library in this
   browser. The Edit view is the same in both.
4. **The GPU matters.** The config uses `channel: 'chromium'` with
   `--use-angle=metal`: the full browser's new headless mode draws on the
   machine's GPU. The headless shell the tests use draws on SwiftShader,
   where one render takes seconds.
5. **A shot whose actions run long is played faster, not cut.** `shot()`
   measures how long the actions took and scales the frames' durations to
   the shot's length. The log says "played at 1.53x" when it does.
6. **A control the camera has moved out of the window cannot be
   clicked.** Playwright waits for it to come into view, for ever.
   `press()` clicks such a control from the page instead.
7. **Focus on a field out of view scrolls the page**, which shifts every
   framing after it. Nothing in the film types into a field any more; if
   something does again, scroll back to the top after it.
8. **The grid only keeps the tiles in view in the page.** Counting tiles
   does not count photos, and clicking one out of view scrolls the grid.
   The script works out which tiles are in view by where they are, and
   touches only those.
9. **The timelapse sends its steps the way the Edit view does**
   (`LibrarySession.editRecipe`, reached through the dev server's own
   `/src/app/store.ts`), so the sliders, History and the photo all follow.
   Curves and the crop could not be replayed through the controls at that
   pace.
10. **The photograph's place on screen comes from the split view**, whose
    divider carries the image's box as CSS variables. The largest canvas
    is the whole stage, not the photo.
11. **A drag under the camera needs two sets of coordinates.** The split
    divider works its place out from lengths as laid out, and the camera
    has scaled the page. Shot 4 sends the mouse where the divider *reads*
    the fraction wanted and draws the pointer where that *shows*
    (`__reelPointerMap`). A mouse aimed at the layout's coordinates
    misses the divider and drags the photograph instead; the shot fails
    if the divider does not end where it was sent.
12. **The drawn pointer follows `pointermove`.** A control that cancels
    its `pointerdown`, as the divider does, gets no `mousemove` while it
    is held.
13. **Captured frames are large.** A run writes one to two gigabytes under
    `test-results/demo-reel` and deletes it when it finishes; a run that is
    stopped leaves it. `REEL_KEEP_FRAMES=1` keeps it on purpose.
14. **Nothing may change the photograph's size on screen while the camera
    moves.** A crop does: the Edit view fits the cropped photograph to the
    stage again, which in the middle of a camera move reads as a jump. So
    the edit's `framing.*` steps go on before shot 3 starts, and its other
    steps are the ones filmed.
15. **Shots 3 and 4 are one framing.** It is measured once, before shot 3,
    from the split view. The timelapse's camera eases in to it and is
    still before the shot ends; the split view is then switched on off
    camera with its divider already at the left edge, where the whole
    photograph is the edit. The cut adds the divider and the Before and
    After labels and moves nothing. A cut between two framings of the
    same photograph a few percent apart looks like a mistake.
16. **The grid ends at the status bar.** The tiles the script clicks to
    rate are the ones wholly above it; a click on one under the bar would
    land on the bar.
17. **The edit shots' library is one only development builds offer.** Its
    header names it ("This browser"), which the film's Drive library
    never does, so the script hides that label. It shows under the dark
    of shots 5 and 6.
18. **Record on a quiet machine.** Other test runs on the same machine
    take the GPU and the CPU from the capture: the camera moves then hold
    a frame here and there. Count the held frames
    (the `mpdecimate` count under Recording it again) and compare with the last good cut; the edit
    steps of shot 3 and the titles' holds always show as held, nothing
    else should.

## What the page does with it

- The film is imported by `DemoReel.tsx`, so the build gives each file a
  hashed name under `/assets/`, cached for a year.
- The service worker does not precache the two `.mp4` files (the poster,
  yes): `scripts/vite-plugin-service-worker.ts`.
- It starts by itself, muted. With reduced motion or Save-Data it shows
  the poster and a Play button, and downloads nothing until asked.
- Its shape is 6:5, two thirds of a 16:9 window, and it covers its box, so
  on other shapes its edges are cropped. Titles are set in the middle for
  that reason.

## The Reddit ad

A second film made the same way: `apps/photonamous/e2e/reddit-ad.record.ts`
(with `reddit-ad.config.ts`) records a timelapse of one real edit of
`DSCF9246.RAF`, oranges and persimmons at a market stall, for a Reddit
feed ad: 4:3, 1440 × 1080, 30 fps, about ten seconds, silent. The crop is
dragged, the sliders are swept, the colour grading fields are picked, the
tools are opened and folded, with a few values set past and brought back
later, as in a real session; it ends on Starred with its four tools in use.
`e2e/screen-recording.ts` holds what it shares with the start screen's film
(the drawn pointer, `glide`, `pointerAway`, the screencast, ffmpeg).

How it differs from the start screen's film:

- **It records production**, `https://photonamous.com/playground?photo=dscf9246-de987786`,
  in a fresh browser profile, so the photo opens unedited and the picture is
  the build people see. It never signs in; Zaraz and Cloudflare's beacon are
  blocked so a take is not counted as a visit. `REDDIT_AD_URL` points it at
  another origin.
- **The frame is part of the window**: from the right edge of the folded left
  column to the window's right edge, from the top of the Edit view's bar to
  the top of the filmstrip. The app's header, the filmstrip and the status
  bar are left out. `AD_VIEWPORT` (941 × 826) makes that part 904 × 678, 4:3,
  with the stage and the right column in the proportions of the screenshot
  the edit was taken from; the script measures it and stops if it is not 4:3.
- **The device scale is the browser's** (`--force-device-scale-factor=2`),
  not Playwright's `deviceScaleFactor`: Chromium's screencast sends an
  emulated page's frames at its CSS size, which an ad cannot use.
- **One take, sped up evenly.** Each step waits until the page has drawn
  nothing new for 450 ms (the render, the histogram), so no frame is half
  done. Gaps in which nothing changed are shortened to 0.05 s (nothing
  moves in them, so nothing jumps), the rest is played faster to fit
  `REDDIT_AD_SECONDS` (default 9; about 5.4x), and the last frame is held
  for a second. A recorded value that a drag missed is stepped with the
  arrow keys (Alt and an arrow on a colour field), so the edit ends on the
  stored values exactly; the script reads the recipe back from the
  playground's database and lists any that differ.
- **The panel scrolls with the wheel**, and stops with the column's bottom
  edge in the gap under a row, so no row shows cut in half at the frame's
  edge.

Record it (about two minutes; the 86 MB original is downloaded first):

```bash
cd apps/photonamous
REDDIT_AD_OUT=<somewhere git-ignored> pnpm exec playwright test -c e2e/reddit-ad.config.ts
```

It writes `oranges-edit-4x3.mp4`, ten stills in `frames/`, `timeline.txt`
(where each step falls in the film) and `recipe-readback.json`.
`REDDIT_AD_PROFILE=<folder>` keeps a profile between takes, so the original
comes from its HTTP cache (the site's own storage in it is cleared each
time). To change the session, edit the film's `STEPS` (and `expected`, if
the final values change); for the pace, `REDDIT_AD_SECONDS`, `LONGEST_STILL`
and the glide times in `Director`.

**The films.** Each is a module (`reddit-ad-film.ts` says what one holds):
`reddit-ad-oranges.ts`, the default, and `reddit-ad-cocktail.ts`, chosen with
`REDDIT_AD_FILM=cocktail`: the trailer's edit of `DSCF8078.RAF` in 22 moves
(its 41 History steps, nudges merged, tries kept), ending on that edit's
recipe exactly, which the cocktail module merges from `demo-reel-edit.json`.
**The endings**: `REDDIT_AD_ENDING=hold` (the oranges' own) holds the
finished edit a second; `split` (the cocktail's) plays at the session's own
pace after the edit: the split view opened with its divider at the photo's
left edge (set off camera, as the trailer does, so opening it changes
nothing in the picture), the divider swept to 96 % and to 4 % with a moment
at each, then to half and half, held a second, the split closed and the
edit held a second. The frames are read at a frame rate of 90000 in the
ffconcat list (at the reader's default, 25, a 30 fps film repeats every
sixth frame), and frames identical to the one before count as no time.

**The statue** (`REDDIT_AD_FILM=statue`, `reddit-ad-statue.ts`, split
ending) is different in kind: Seamus's own edit of `DSCF9222.RAF` in the
playground, his History replayed step for step. `reddit-ad-statue-edit.json`
holds its 48 entries as read from his browser profile ([index, label, the
paths each wrote]) and his Edit column's storage (stars, open tools, group),
which the film starts with (`Film.editColumn`). The module turns each entry
into one step by its own control and adds only what History does not
record (the rail's groups, Color by hue's tabs). What is new for it:

- **One drag, one History step.** A slider drag that lands a step off is
  corrected by moving the held pointer, not with the arrow keys (each key
  is a History step); a curve's point is released exactly on its stored
  place (Chromium's pointer events carry fractions of a pixel, so the four
  decimals are reached), pressed on the line to add one, on the point to
  move it, double-clicked to take it away. The recorder reads the History
  row (`history/<version id>`) back and compares it with the film's
  (`Film.history`), entry by entry, by label and values: the per-step table
  is in `recipe-readback.json`.
- **His two presets are set by sliders.** The Edit view offers presets only
  in the left column, which the frame leaves out, so by default Punchy is
  its eight sliders (Light, then Color, then Detail) and Warm its three, one
  History step each, and the left column stays folded: 57 steps, and each
  preset's steps are checked to add up to the preset's entry.
  `REDDIT_AD_STATUE_PRESETS=click` records them as he made them instead:
  the left column opened for Punchy (its icon in the folded strip, outside
  the frame) and folded after Warm, in the frame for those steps with the
  stage narrower; its files are named `-presets`
  (`statue-edit-4x3-presets.mp4`). A preset under the pointer previews on
  the photo, so the pointer reaches one along its own row.
- **No download notice.** The Edit view renders its previews, and the
  split's before, on a hidden engine that loads the original and lets it go
  after 20 s without a render; loading it again shows "Getting the
  original" over the filmstrip, whose top edge rises into the frame. The
  recorder lets the split's before render while it sets the divider, off
  camera, so the original is loaded before the first frame, and rests 2.6 s
  (long enough for the previews to render) whenever 10 s have passed since
  the last rest; nothing on screen changes in a rest, so the film does not
  show it. A download notice while recording is logged as a loading state.
- **The Profile menu is the browser's own `<select>`**, whose list headless
  Chromium does not draw in the screencast: the pointer goes onto it and the
  menu shows the new name.
- **The column folds for the ending** (`Film.foldColumn`, on for the
  statue; `REDDIT_AD_FOLD_COLUMN=1` or `0` for a take, named
  `-column-open` or `-column-folded` when it differs from the film's own).
  After the last edit, at the session's own pace, the pointer folds the Edit
  column with its button at the foot of the rail, the stage widens and the
  photo grows, the film holds the larger photo 0.4 s, and the split ending
  runs on it as before. The column stays folded to the end. Folding it
  writes nothing to the recipe or the History (it is the device's
  `photonamous.edit-column-hidden`).
