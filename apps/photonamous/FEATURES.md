# Photonamous feature catalog

What Photonamous does today, as the code and its e2e specs show it.
Current behaviour only; bugs live in GitHub issues. The design behind it
is `docs/photonamous-spec.md`; running and setup are in
`docs/photonamous-setup.md`.

## Storage and sign-in

- **Start screen.** The page a visitor lands on, in two columns. The left
  two thirds is a short film of the app; the right third, which stays in
  view, has the wordmark in colour as wide as the column, the line "RAW editing.
  Your cloud storage. Completely free.", **Try it now**, and links to
  Privacy and Terms, with GitHub's mark at the right linking to the
  source. On a window under 860 px wide
  the film sits above the rest, and the page scrolls when the two do not
  fit. When the window is taller than the two, nothing is left empty at
  its foot: the film grows first, up to a square, and any room left goes
  evenly above and below the wordmark and buttons, with the links at the
  foot of the window.
- **Try it now** opens **How it works**: three steps side by side, each
  with a drawing. Step 1, Connect with Google: Photonamous has access
  only to the one folder it creates in the visitor's Drive. Step 2,
  Upload your photos: RAW, DNG, JPG and other common types, stored in
  their Drive and nowhere else. Step 3, Edit and export. Under them is
  **Continue with Google**, which has focus, and a line saying what Google
  will ask. On a narrow window the steps stack. A failed sign-in is said
  under the button.
- **The film** on the left is a silent trailer of about 24 seconds, cut
  from the app itself and looping: the library under the title "Your
  photos."; a photo picked and given five stars; a timelapse of a real
  edit of a RAW file, all 41 of its steps, under "Professional editing."
  and "In your web browser."; before and after under the split divider;
  "No servers."; "Your own cloud storage."; the library in Google Drive,
  clicked through from its folder to a day's originals; "Completely
  free.", which dissolves into an end card, the wordmark in colour and the start screen's
  line, "RAW editing. Your cloud storage. Completely free.", over a
  photograph from the library.
  It starts by itself, muted,
  from a poster; a **Pause the film** button stops it. A visitor who asked
  for reduced motion or to save data gets the poster and **Play the
  film**, and the video is not downloaded until they press it. Until the
  page knows whether there is a library to reopen, and for a returning
  user (the reopen offer is shown), while a library connects and on a page
  Lopsy opened to save, the film shows its poster and is not downloaded.
  What it shows and says is also there as text for assistive technology. It is
  under two megabytes (AV1, with H.264 for browsers without it) and is not
  part of the offline shell.
- **Google Drive is the only storage a production build offers.** The
  library lives in the user's own Drive, so every computer that signs in
  sees the same library. It needs a Google client ID
  (`VITE_GOOGLE_CLIENT_ID`); a production build without one says sign-in
  is not set up.
- **Libraries on this computer are test libraries.** A development build
  (and a production build made with `VITE_LOCAL_LIBRARIES=true`, as the
  site tests are) also offers, under "Development builds only", each
  described as "A test library, for development" (they are not built
  for a real library's size):
  - **This browser**: private storage inside this browser on this computer
    (the origin private file system). Clearing the browser's data removes
    it.
  - **A folder on this computer**: the user picks a folder; photos and the
    library are kept there as ordinary files. Needs the File System Access
    API (Chromium).
- **Reopening.** The library from the last visit is offered first
  ("Open your Google Drive library", with **Use a different Google
  account** under it; in development also "Open your library in this browser" and "Reopen
  the folder …"). A Drive library this device has opened before opens
  from the device at once, before sign-in and offline too: Google's
  window opens from the same click, and sync goes on once it has signed
  in (the header offers Reconnect if it did not).
- **Sign-in.** Google sign-in asks for one thing, the `drive.file` scope,
  so the app sees just the files it made or the user picked. It does not
  ask for the name, email address or profile, and never learns them. To
  keep one Google account's library apart from another's in the same
  browser, and to refuse a reconnect with the wrong account, it reads
  Drive's own opaque ID for the account and nothing else about it. With
  no email to hint with, Google's window shows its account chooser.
  Tokens stay in memory. Google's token lasts an hour and can only be
  renewed through Google's own window, which a browser opens from a
  click; so once the token is 45 minutes old, the next ordinary click in
  the app renews it. Google's window opens and closes by itself. If that
  gives no token (several Google accounts are signed in and Google cannot
  tell which is meant, the window never answers and is given up after
  half a minute, or the browser keeps the answer from the page), clicks
  do not try again in this browser for a month: no window flashing on
  every click. The header then offers **Reconnect Google Drive** while the
  old token still works, its tooltip saying the sign-in ends soon. The app
  never opens Google's window except from a click.
- **Coming back after the hour.** The first time anything needs Drive
  without a usable token (the token ran out, or Drive refused it), the
  header offers **Reconnect Google Drive** and says once, to a screen
  reader too, that Google Drive needs you to sign in again. Nothing that
  reads from Drive fails meanwhile: it waits, says so where you are
  looking, and offers the same Reconnect there. The single view says
  "Reconnect Google Drive to load this photo at full size."; the Edit
  view, "Reconnect Google Drive to get the original and edit this
  photo." (before any bytes arrive it says "Asking Google Drive for the
  original…", then shows the bytes); an export, "Reconnect Google Drive to
  go on exporting."; Edit in Lopsy's message, "Reconnect Google Drive to
  send this photo to Lopsy."; an import or Add from Google Drive, in its
  strip (Import, below). Grid thumbnails wait with no message of their
  own. One press of any Reconnect serves everything waiting: the
  full-size picture loads, the original comes and Edit opens, the import
  goes on, with no reload and nothing to press again.
- **Add from Google Drive…** (the Import menu, Drive libraries only):
  picks photos already in Drive with Google's Picker and adds them to the
  library; Settings chooses whether they are moved into `Originals/` or
  left where they are. The Picker opens in the page. Some browsers keep
  it from seeing the user's Google account there (those that block
  cross-site cookies; Brave does), and it then shows Google's sign-in
  page instead of files. So a prompt under the Picker, "Google asking
  you to sign in?", offers **Open in a Google window**: the same Picker
  in a window of Google's own, where the user chooses their account and
  agrees each time. Taking it is remembered on the device, Brave starts
  with the window, and Settings > Cloud provider has the
  choice. Photos picked in another Google account than the library's are
  refused with a message.
- **Where the library lives** is named in the header, beside the
  wordmark: "Google Drive", or "This browser (test library)" or the
  folder's name with "(test library)". A Drive
  library is called "Google Drive" everywhere (Settings, the import
  dialog's free-space line): the app does not know whose it is.
- **Close this library** (header) goes back to the start screen. It
  lets go of everything opened for the library: an import pauses (it
  carries on at the next open), an export stops, background previews and
  the export engine stop, and Lopsy tabs opened from it can no longer
  save into it; files on their way to or from the trash, and previews
  waiting for storage, stay saved on the device for the next open.
- **Layout in storage.** A `Photonamous/` folder holds `Originals/`
  (filed by capture year and month), `Lopsy documents/`, `Exports/` and
  `Library data/` (the journal, snapshots, previews and device records).
  Originals are never modified or permanently deleted.

## Playground

- **`/playground`** opens a set of sample photos, chosen by the site's
  owner, straight into the Edit view, with no account, no sign-in and no
  Google script loaded. It opens on the set's first photo, or on the one
  `?photo=<id>` names; the filmstrip shows the set in the order it was
  chosen, and **Library** goes to the playground's own grid (ordered by
  "Date added", which is that order), where Single, Compare, filters,
  ratings and everything else work as in any library. The sidebar has no
  Recent imports and no Imports list: the visitor imported nothing. The
  path works on a reload and as a shared link; a reload opens the set's
  first photo again (the app keeps no open photo across a reload, in any
  library). A production build has a playground only
  when it is told where the set's manifest is
  (`VITE_PLAYGROUND_MANIFEST_URL`); without one the page says the
  playground is not set up. A development build serves a stand-in set from
  the git-ignored `playground-files/` (`pnpm run playground:photos`).
- **The photos** are read-only files on the site: a 512-pixel thumbnail
  and a 2048-pixel preview of each come with the set, and the original is
  downloaded only when the photo is opened, through the browser's HTTP
  cache (never into the browser's storage). While it downloads the Edit
  view shows the preview and "Getting the original: 12 MB of 51 MB" with
  its bar.
- **The visitor's changes** (edits, ratings, labels, keywords, titles,
  versions, history, albums, saved searches, presets, export presets) are
  kept in this browser, in a folder of its own in the browser's private
  file system and a database of its own (`photonamous:playground:sample`),
  so a reload keeps them; nothing is uploaded. A browser that cannot keep
  them (some private windows) keeps them for the tab, and the header says
  "Kept in this tab". A new set reaches a browser that holds the old one
  at its next visit, with no Start over: photos it adds come in, in their
  place in its order, photos it drops leave, and the visitor's changes to
  the photos still in it stay. The playground never reads, lists or changes another
  library in the same browser, and never changes which library the start
  screen offers to reopen.
- **The header** says "Playground: sample photos" beside the wordmark,
  with **Use your own photos**; in place of the saving state, **Kept in
  this browser** opens a panel saying what the playground is, with **Use
  your own photos** and **Start over**. There is no Close this library. On
  a phone the button says "Playground", and the menu has **Import
  photos…** and **Start over…** in place of the import choices and Close
  this library.
- **Import photos**, **Use your own photos** and photos dropped on the
  window open one dialog, **Use your own photos**: "To import your own
  photos, connect your Google Drive. Photonamous will create a folder to
  store your photos and edits on there, and that's the only folder it can
  access. That way they're available from anywhere." **Connect Google
  Drive** goes to the start screen with its steps and Continue with Google
  open (`/?connect`); **Not now** closes it.
- **The welcome.** The first time a browser opens the playground (from
  the front page, `/playground` or a link to one photo), **Welcome to the
  playground!** opens over the Edit view once it is on screen: "This is a
  set of raw photos you can use to try out the tool. Get started with
  some cropping, edits, color grading and more. All of these photos are
  served from Photonamous, but when you're ready, you can connect your
  Google Drive to edit your own photos." Its one button, **Let's go!**,
  has focus; it, the close control and Escape close it, and focus goes
  back to the Edit view. The photo and its original go on loading under
  it, and it is never shown over the opening or error screen. Once
  closed it is not shown again in this browser (`photonamous.playground.welcomed`
  in localStorage) until **Start over**, which shows it again. Use your
  own photos waits until it is closed: the two never open together. The
  playground's three dialogs (the welcome, Use your own photos and Start
  over) share one roomier layout: a reading width, a larger title and
  room on every side.
- **The first visit.** A browser's first visit to the site's front page
  (`/`, with no query and no fragment) opens the playground in its place,
  the address replaced so Back leaves the site; every later visit shows
  the start screen. A visit is the app's own flag (`photonamous.visited`,
  set on every page load), or any sign of earlier use: any of the app's
  settings in localStorage (the last library among them) or any of its
  databases, so everyone who used the app before this was built counts as
  having visited. A browser that cannot keep the flag, one asking to save
  data, and a build without a playground always get the start screen, as
  do `/?connect`, a Google or Lopsy return, and every other address.
- **Or try it in the playground**, a text link under the start screen's
  Google button (Try it now, or Open your Google Drive library and Use a
  different Google account) and under Continue with Google in the steps,
  goes to `/playground`. Not shown while Lopsy waits to save into the
  library, nor where the build has no playground; a development build
  without Google sign-in shows it under its buttons.
- **Start over** (the header's panel, the phone's menu, Settings > Data)
  asks first, then deletes the playground's folder and database from this
  browser, and nothing else, and opens the playground as new.
- **Export** downloads to this computer (the dialog offers no library
  folder) and does not change where a real library's exports go.
  **Delete** takes a photo out of the playground in this browser; Undo
  and Start over bring it back. **Edit in Lopsy** and XMP sidecars work as
  in any library. Settings > Data has Start over in place of Library
  health. A thumbnail whose photo is edited outside the Edit view (a
  paste, a preset) is brought up to date in the background only when its
  original is under 25 MB; a larger one's tile says to open the photo.
- **Usage statistics**: one event, `playground`, when it opens, at a
  photo's first edit in a page load, when the Use your own photos dialog
  opens (and from where) and when Connect Google Drive is pressed. Never a
  photo's name or id.

## The library

### Grid

- Photos in a virtualised grid, newest first by default. **Order**
  (in the row under the toolbar; the button says the order in short,
  "Order Date") opens a menu of Date taken, Date added, Last edited, File
  name and Rating, each taken in its natural direction (newest, most
  recently edited and best first; names A to Z); the arrow button beside
  it reverses the direction and is named for it ("Newest first (click to
  reverse)").
- **Group** (beside Order; "Group Month" when on) cuts the grid into
  groups by Day, Month, Year, Camera, Lens, Rating or Colour label, or
  **No groups**. Photos keep the grid's order inside each group. Dates
  are the capture date, else the import date, newest first (oldest first
  while the order is Date taken, reversed); cameras and lenses A to Z;
  ratings highest first; labels in the label order. Photos without the
  value (Unknown date, Unknown camera, No rating, No label) are a group
  of their own, last. A photo's versions, and a burst's or stack's photos
  shown open, stay in its group. The grouping is kept while the library
  is open; a new library starts with none.
  - **Sections** (the default): one grid, each group under a header
    with its title, its count and **Select all N**, which selects that
    group's photos alone. The header of the group at the top stays pinned
    there while its photos scroll under it. Each group starts on a new
    row, and the arrow keys run on across them: Down from a group's last
    row goes to the next group's first row, in the same column or the
    last photo of a shorter row; Left and Right go on from one group's
    last photo to the next one's first.
  - **Tabs**: a strip over the grid of **All** and a tab per group, each
    with its count; a group's tab shows its photos alone, one grid with no
    headers, with its count and Select all under the strip, and All shows
    every group in sections. The tabs that do not fit the strip are in an
    **N more** menu at its right end; a group picked from it takes the last
    tab's place while it is on show, and that tab goes into the menu. A new
    grouping, a new collection or switching back to Sections goes back to
    All.
- **The grid loads as you look.** Only the tiles in view and three rows
  above and below them are drawn, however large the library; the
  scrollbar, the count, the keys and the selection cover all of it. Each
  tile drawn asks for its thumbnail: the ones in view first, in reading
  order, then the nearest rows, the ones the scroll is heading for before
  the ones behind it; six are read at a time. A tile that scrolls away
  before its turn is not read at all, so after a fast scroll past
  hundreds of photos the ones it stops on are read next, not last. Until
  its picture arrives a tile shows a plain block in the picture's shape,
  and already has its name, marks and badges. The 900 thumbnails shown
  most recently stay ready, so scrolling back draws them at once, and a
  Drive library's previews are also kept on the device once read, so a
  library opened before draws without waiting for Drive. A photo opened
  large is read ahead of the grid's thumbnails.
- **Toolbar**: *Edits* (**Copy edits**, **Paste**, **Presets**,
  **Reset**), and at the right end Details and **More** (New version,
  Edit in Lopsy, Group bursts). Button titles give each shortcut, read
  from the shortcut list.
- **The bar under the gallery**: **Size** at the left sets the thumbnail
  size; at the right, the ways of looking, as icons of which the current
  one is on: **Grid**, **One photo** (Space), **Two up** (C), **Four up**
  and **Full screen** (F). While the grid is grouped, **Groups as**
  (Sections or Tabs) sits before them; the choice is kept for the next
  library opened in this tab. The same bar, without the size, sits under the photos
  side by side. The Presets, More, Group and Order
  menus and the filter panel open lined up with their button's left edge,
  or its right edge where they would otherwise run off the window or
  under the details panel (the toolbar wraps to the left when the details
  panel is open).
- **Reset** takes the selected photos back to the original: every edit
  off, crop and rotation included, as one History step for each photo.
  Photos with no edits are left alone.
- **Edits on many photos** (Paste edits, a preset, Reset) take up to
  5,000 photos at a time, fewer when the edits are large (each command
  writes at most 32 MB to the library): "Paste works on up to 5,000
  photos at a time (800 with these masks). 12,340 are selected." Above
  200 photos a message asks first, with a button to go on (⇧⌘V too).
  The work runs 250 photos at a time, so the page keeps answering.
- **Marks on many photos** (rating, label, Drop, keywords, albums) have
  no cap and are one ⌘Z step whatever their size; above 5,000 photos a
  message says how far they have got ("Rating 34,000 of 62,000…").
- Tiles show the photo's 512 px preview, its colour label and stars, and
  badges: a version count, **RAW+JPEG** (or **RAW+HEIF**) for a pair shot together (shown
  as one photo, the RAW in front, and counted once everywhere: All
  photos, Dates, Imports), a burst count, and a Lopsy-document count.
  Each of those opens or folds its stack. An edited photo has a mark
  that is not a button: a picture with a tick, in green. Under the
  pointer (and on the tile the keyboard is on, where Tab reaches it) a
  tile has an **Edit** button at its top right, which selects the photo
  and opens it in the Edit view. On a touch screen, where nothing
  hovers, the one selected photo shows it.
- **Previews follow edits.** A preset or pasted edits from the grid, a
  new version, or a change from another device gets new previews one
  photo at a time while the Edit view is closed: the photos on screen
  first and at once, the rest in the background, 50 at once and then one
  every 30 seconds, so an edit to thousands of photos renders them as
  they are scrolled to. A photo another device edited in the last ten
  minutes is left to that device in the background (shown here, it is
  rendered here). A photo just imported is kept in the originals cache,
  so an import with a preset renders without downloading it back. The
  **Saving and storage** panel shows "N previews to update", counting
  those rendering, waiting their turn and left to another device, and
  beside it how many are to be tried again, made and waiting to be
  stored, or could not be updated. A new
  version with the same edit as another shows that one's preview at once.
  From the moment the edit lands, a tile whose picture is behind its
  edits says so: a turning ring in the middle (named "Updating") while
  its photo is rendering or is next in line, and otherwise its old
  picture with a quiet clock-back mark among its badges (named "Preview
  out of date", its tooltip saying why it waits). A render that failed
  shows a "Not updated" mark, a button whose name and tooltip say why
  and which says it again in a message when pressed.
  Offline, or while the storage cannot be reached, rendered previews
  (the Edit view's and these) wait on the device and are stored when it
  answers again (when the browser is back online, when Google Drive is
  signed in again, and on a timer that backs off), at most 200 versions'
  worth; a render that could not read its original for now is tried
  again later (after 30 seconds, 2 minutes, then every 10 minutes), its
  tile marked "Not updated" meanwhile. Once Google's sign-in has run
  out, background renders and uploads do not wait for Reconnect: each
  one that needs Google Drive is set aside at once (its tile out of
  date), the rest go on (a photo whose original is on this device, one
  that can show another version's preview), the panel says first how
  many previews wait for Google Drive sign-in, and one Reconnect sets
  them all going again. What you open yourself (a photo in Edit, an
  export) still waits for Reconnect and then carries on.
- **Stacks.** With **Group bursts** on, shots taken in quick succession
  show as one tile; its badge shows or folds the rest. Lopsy documents
  made from a photo are stacked behind it the same way, behind a
  paintbrush badge with their count.
- **Selection.** Click selects one; ⌘/Ctrl-click adds or removes; Shift
  extends; ⌘A selects every photo shown and ⌘D selects none. Arrow keys
  move the focus; Shift+←/→ grows the selection.
- **Versions as tiles.** A photo's tile shows its *selected* version;
  its version badge opens the others as tiles of their own right after
  it, each with its own preview, and folds them back. **Make this the
  selected version** (a version tile's menu) makes that version the one
  the photo uses in the grid, albums and exports.
- **Photo actions** (a tile's right-click menu): Look at it large, Edit,
  New version, Make this the selected version (on a version's tile),
  Edit in Lopsy, Copy edits…, Paste edits, Export…, Move to the trash….
  On a Lopsy document, Edit edits its flattened render and Edit in Lopsy
  sends its `.lopsy`.
- **Drag** photos onto an album in the sidebar to add them; dragging a
  version's own tile adds just that version, which the album then shows
  as its own tile.

### Single, side by side and Full screen

- **Single view** (Space, or double-click): one photo large at 2048 px,
  with Previous/Next (← →). Above it, a header of two rows in the bars'
  colour: **Back** (a link at the left edge),
  the file name, centred, and its place in the list; then the colour
  labels at the left, the stars in the centre and **Edit in Lopsy** and
  **Edit** at the right, as icons named for screen readers and in their
  tooltips. On a Lopsy document the first is **Open in Lopsy**, which
  sends its `.lopsy`, and Edit edits its flattened render here. Below the
  photo, a bar with its versions and, at the right end, **Drop / Bring
  back**; then the Lopsy documents made from it.
  Space or Escape goes back to the grid. The grid comes back where it
  was, scrolled as it was with the photo's tile focused; moved on to
  another photo meanwhile, it shows that one's tile, focused, scrolling
  only if it was out of view (Two up and Four up, and the Edit view, come
  back the same way). In a narrow window the bars wrap
  rather than overlap: the edit buttons go under the labels and stars, and
  Drop under the versions.
- **Looking closer** (Single view, side by side and Full screen). A
  click on the photo shows the preview at its own size, at the place
  clicked, and a second click fits it again. It also zooms by degrees, as
  the editor's photo does: the wheel, and a pinch on a trackpad, about
  the pointer; two fingers on a touch screen, about the place between
  them; + and − from the keyboard. It goes from the fit to twice the
  preview's own pixels. Zoomed, moving a mouse over the photo looks
  around it, a finger drags it, and the arrow keys move it. Side by
  side, every photo shares the zoom; there a finger on a fitted photo
  scrolls the page, and the pinch and the drag are the zoomed photo's.
- **Versions in Single view**: the **Selected** box, drawn like the
  chips, holds the version the photo uses in the grid, albums and
  exports, with its Rename (or a double-click on its name; Enter saves and
  Escape keeps the old name) and Delete (never the last version; the next
  one becomes selected). Up to four versions, the others are chips beside
  it. A chip shows its version without selecting it (Edit then edits that
  version); while it is on screen it has a check, which makes it the
  selected version and puts the one it replaces back among the chips, and
  a bin. The version on screen, the box or a chip, has a green outline.
  With five or more, a dropdown of the others ("4 other versions") takes
  the chips' place, outlined while it shows one, with the check and the
  bin of the one it shows. When the
  bar has no room for them, the chips scroll sideways on their own and
  never run under Drop. **New version** is there either way.
- **Two up and Four up**: photos side by side, two or up to four (a 2 × 2
  grid). They show the selected photos; when fewer are selected than the
  view holds, the ones that come after the first of them in the gallery
  fill it (with nothing selected, from the focused photo), and those join
  the selection. C opens Two up for up to two selected photos and Four up
  for more. With more than two on show each has a tick box: tick
  two, and **Two up** shows just those. **Four up** from there widens
  again, and **Grid** goes back.
- **Full screen** (F): one photo at a time filling the screen, laid out as Single view,
  with the keys' hint beside Drop; rating (1–5) or dropping (X) moves on
  to the next. Escape leaves.

### Marks, details and keywords

- **Rating** 0–5 stars (keys 0–5), **colour label** red, yellow, green,
  blue, purple (R Y G B P; pressing the same key again removes it), and
  **Drop** (X), which hides a photo from the other collections without
  deleting it, until **Bring back**; dropped photos are in **Dropped**. When the photo leaves the grid, the next one is
  selected; the message that follows has **Undo**.
- **Undo / Redo in the library** (⌘Z, ⇧⌘Z): marks, keywords, albums and
  versions, one step at a time, with what was undone said in a message.
  A delete is undone by ⌘Z right after it (or the message's Undo), which
  brings back the photo and takes its files out of the trash together;
  once something else has changed, the delete is no longer in ⌘Z's reach.
- **Details panel** (I): rating, label, Drop, title, caption,
  keywords and the albums the photo is in, plus file and camera facts
  (camera, lens, exposure, size; Taken as the camera's clock read, Added
  in this computer's time zone). With several photos
  selected, changes apply to all of them. Beside the Single view it leaves
  out rating, label and Drop, which the bars around the photo have.

### Collections and finding

- Sidebar: **All photos**, **Recent imports**, **Dropped**, **Albums**
  (made by hand, renamed and deleted from the sidebar), **Saved
  searches**, **Dates** (years opening into months), **Imports** (one
  entry per import) and **Keywords**.
- **Long lists stay short.** Albums, Saved searches, Dates (its years),
  Imports and Keywords each show their first eight rows, and under
  them **Show all** with the number there are. The row the grid is
  showing stays in the list when it is further down. Opened out, a
  list keeps to about nine rows and scrolls in its own room, so one
  list of eighty albums does not push the others off the sidebar;
  **Show fewer** folds it again.
- **Find photos**, one row under the toolbar: a text search over file
  names, titles, captions and keywords, then **Filter**, **Group** and
  **Order** (above), and **Save search** at the right end, which keeps the
  filters (and a date) in the sidebar under a name.
- **Filter** is one button of one width whatever is set, so the row never
  moves. It reads *Filter* (muted) with nothing set; with one kind set,
  that kind's value (*4★+*, *Edited*, *Red*, *JPEG*, a camera or lens
  name), or *2 selected* for two values of it; with two kinds or more,
  *N filters*. It opens a panel of two parts: the six kinds as tabs down
  the left, each with its value when set (Rating, Colour label, Edits,
  File type, Camera, Lens), and the chosen kind's choices beside them,
  each a checkbox with a bar and its count. Rating is a minimum (*★★★★ or
  more*) and Edits *Edited* or *Not edited*, one choice each; Colour label
  (including *No label*), File type (RAW (Fujifilm), RAW (DNG), RAW
  (Sony), RAW (Canon), RAW (Nikon), JPEG, PNG, WebP, AVIF, HEIC/HEIF,
  JPEG XL, Lopsy document), Camera and Lens take several. A list of more
  than eight has a find field above it. Ticking filters the grid at once
  and keeps the panel open; it opens on the first kind set. Its foot says
  how many photos are left ("13 of 1,284 photos"), and **Clear all**
  clears every filter, keeping it open (off with nothing set). Escape, a
  press outside or Tab past its end close it.

### Versions, copying edits and presets

- **New version**: asks for a name ("Version 2" offered, selected), then
  makes another edit of the same photo starting from the current one, as
  the photo's selected version (one undo step); the original file is
  untouched. The photo's stack opens to show the other versions as their
  own tiles. Single view has the selected one in a box and the others as
  chips or, past four, a dropdown: show, select, rename, delete (the
  selected one too, when another is left).
- **Albums** hold whole photos or single versions: with a version's tile
  selected, the details panel adds that version.
- **Copy edits…** (⇧⌘C) asks which groups to copy; **Paste edits**
  (⇧⌘V) puts them on the selected photos, as one step, changing nothing
  else. Framing, Masks and Spot fixes are not ticked at first: they
  belong to one photo's picture.
- **Presets** (grid toolbar): apply one to the selected photos. A
  library starts with five (Cool, Monochrome, Punchy, Soft matte, Warm);
  they and the ones saved from the Edit view are one list, by name, and
  any of them can be deleted there. A deleted starter stays deleted, on
  every device.
  The import sheet can apply a preset to everything it imports.

### Deleting

- **Move to the trash** (Delete or Backspace) asks first, then moves the
  original, its previews and any Lopsy document files to the storage's
  trash (Google Drive's trash on Drive) and hides the photo. Nothing is
  deleted permanently. The next photo is selected, and **Undo** in the
  message (or ⌘Z right after) brings the photos and their files back.
  The dialog closes once the deletion is saved on the device; the files
  then move in the background, four at a time, kept on the device until
  each has moved, so closing the tab only pauses them until the library
  is next opened (leaving the page asks first, and a move of 50 files or
  more says so while it runs). Files that could not be moved are reported
  when the rest are done: a deleted photo's original left outside the
  trash (Check library lists it), or a photo brought back whose original
  stayed in the trash, which is marked *trashed* (or *missing*, when gone
  for good) at once. With no usable Google sign-in the moves wait for
  Reconnect.
- **Check library** (Settings) finds originals of deleted photos still
  outside the trash and moves them there.

## Import

- **Import photos** (header): *Choose photos…*, *Choose a folder…*
  (everything in it, including folders inside, where the browser can pick
  folders) or, in a Drive library, *Add from Google Drive…*; or drop files
  or folders on the window.
- Reads **RAF, DNG, ARW (Sony), CR2 (Canon), NEF (Nikon), JPEG, PNG,
  WebP, AVIF, HEIC/HEIF and JPEG XL**, each known by its bytes, not its name. The sheet counts what it
  found, says what it cannot read, and shows RAW+JPEG pairs as one photo
  (or imports the RAW only); a camera that saves its own picture as HEIF
  beside the RAW (Fujifilm's and Sony's RAW+HEIF) pairs the same way. An ARW (lossy, uncompressed or lossless), a
  CR2 or a NEF shows in the library with the camera's largest embedded
  JPEG as its preview and the picture's size (the camera's crop, not the
  sensor's). Sony's older SR2 and SRF files, Canon's CR3 and the NRW of
  Nikon's COOLPIX compacts are not read: the sheet leaves them out as
  files it cannot read. A CR2 or NEF the Edit view cannot open (below)
  is imported like any other, with its preview.
- **The formats phones save: AVIF, HEIC/HEIF and JPEG XL.** An AVIF is
  known by its `avif` or `avis` brand, a HEIC by `heic`, `heix` or
  another HEVC brand (a Canon `.HIF` too), a HEIF of brand `mif1` only by
  what its picture is, and a JPEG XL by its codestream or its container.
  Their EXIF is read (camera, lens, exposure, capture time, GPS), and the
  size and orientation from the file's own boxes: a HEIF's `ispe`, clean
  aperture and `irot`/`imir`, a JPEG XL's size header and orientation.
  These are what browsers apply; the EXIF orientation inside such a file
  is not (an iPhone writes both, the same). Every one is imported as its
  original, untouched, whatever the browser can decode. The preview is
  the browser's decode of the file itself: every current browser decodes
  AVIF; HEIC only Safari (HEVC carries patent licensing, so the app has
  no decoder of its own); JPEG XL Safari and the browsers that have
  turned it on. Where the browser cannot, a HEIC's preview is the JPEG it
  holds (a thumbnail item coded as JPEG, or the EXIF's thumbnail), and a
  photo with neither is imported without one: the tile shows its
  placeholder, and the import's outcome says so ("Imported 3 photos. 1
  has no preview: this browser cannot open HEIC photos"). Such a photo
  is reported to the usage statistics by its format and count.
- **Photos already in the library are skipped** (by SHA-256), and the
  picked files are never changed. Before importing, the sheet names the
  ones that look like photos already there (same name and size) and
  leaves them out of the count.
- **Add to album** (an existing one or a new one) and **Keywords** for
  everything the import brings in.
- **Edits to start from**: none ("as the camera took them") or a preset.
- **XMP sidecars.** A `.xmp` picked or dropped with its photo
  (`<name>.xmp` or `<name>.<ext>.xmp`) is not imported as a file: its
  rating, label, title, caption, keywords and develop settings
  (`crs:`, mapped approximately onto the recipe: tone, presence, detail,
  curves, colour by hue, black and white with its gray mixer, colour
  grading, crop and straighten, vignette and grain) are applied to the
  photo it belongs to, also when that photo is
  already in the library. White balance comes across for JPEG, PNG and
  TIFF photos; a RAW file keeps its as-shot white balance, because
  a sidecar's Kelvin values only map through the photo's own scale.
  A `crs:CameraProfile` that names a camera profile the library has
  (**Added profiles**, by its exact name) chooses it; another name (an
  editor's built-in profiles) is left alone and the photo keeps its
  camera's look. The library's profiles are listed once an import, and
  only when a sidecar names one; on Google Drive that list waits for
  Reconnect like the uploads do. Only the photo's own description is
  read: one nested in another editor's look or history is that look's.
  Keywords keep their case (two that differ only in case are two), and a
  title or caption its spaces. A sidecar Photonamous wrote brings back
  the whole edit, masks included, and a set-aside photo's stars.
- Each file is hashed, uploaded into `Originals/<year>/<month>/`, checked
  against its hash, and added with its metadata (capture time,
  orientation, camera, lens, exposure, GPS). Previews (512 and 2048 px)
  come from the camera's embedded JPEG or the browser's decode.
- Progress shows in a strip at the bottom of the window while the import
  runs, with Pause and Stop. An import that ends cleanly (nothing failed,
  nothing waiting to try again, not paused) says how it went in a message
  that goes after a few seconds (it stays while the pointer is on it or
  it has focus), and the strip goes. Any other end keeps the strip, with
  what failed (listed by file), **Retry** or **Resume**, until it is
  dismissed. The outcome counts photos as the grid does ("Imported 5
  photos (6 files: a RAW and its JPEG or HEIF count once)"). Imports in the same
  minute are told apart in the sidebar by their seconds. An import that
  is interrupted (the tab closes, the network drops) resumes; uploads
  resume where Drive allows.
- **Pause and Stop.** Pause keeps the photos not imported yet on this
  device, and Resume carries on, after a reload too. Stop leaves them out:
  the strip says "Stopping the import…" on the button pressed, which keeps
  focus, and a moment later "Import stopped: 12 of 40 photos imported, 28
  not. Choose the same photos again to import the rest." with Dismiss
  there. What was in flight is cancelled, not waited for: a file that had
  not reached the library is not added, what its upload left in Drive is
  moved to Drive's trash (when Drive cannot be reached, as soon as it can,
  after a reload too), and its copy on this device is deleted. Photos
  already imported stay, with their previews. A stopped import is never
  resumed and never shown as interrupted, nothing in it counts as failed,
  and a paused import can be stopped too. When Drive is full the import
  pauses itself, each photo not yet imported saying "Paused: Google Drive
  is full. Free some space, then resume the import.", instead of trying
  each file in turn.
- **A long import outlives Google's token.** An ordinary click renews it
  as everywhere else (Sign-in, above), and the uploads carry on with the
  new one. When the token has run out and a new one needs the person (no
  click came in time, or Google's window was closed), the import does not
  fail anything: it waits, and the strip says **Reconnect to Google Drive
  to continue · 412 of 700 photos left** with **Reconnect Google Drive**,
  which opens Google's window. Once signed in, the import carries on from
  where it was (a large file from the part Drive already has), with
  nothing to pick again; the header's Reconnect does the same. Add from
  Google Drive waits the same way.
  It waits as long as it takes, and Stop still stops it. A screen reader
  hears the pause once, and once that it continues.
- **After a reload.** Each file is copied onto this device before it is
  uploaded, as far as the browser's storage allows (staging), and those
  copies finish by themselves when the library is opened again. Files
  that were not copied yet (or did not fit: some browsers, Brave among
  them, allow far less room than a large import needs) exist only on the
  person's disk, so a reload leaves one line above the strip: **An import
  was interrupted: 288 of 700 photos imported, 412 not**, with **Choose
  photos again…** and **Choose the folder again…**. Choosing the same
  photos or folder again (or dropping them) imports only the ones not
  imported, and skips what the library already has without reading it
  (matched by name, size and modified time); the sheet says how many of
  the chosen files are the missing ones, and the outcome how many were
  skipped. A file whose upload had reached Drive after all is taken as it
  is, never stored twice. **List the 412 photos not imported** shows
  their names, to copy or download as a text file. The line goes once
  nothing is missing, or with its Dismiss button.
- **Usage statistics**: one event, `import_photos`, when an import of
  photos the person chose begins (Import on the sheet, or photos picked
  in Add from Google Drive), with nothing about the photos: no count,
  format, source, name or size. Not for Resume, an import a reload
  interrupted carrying on, or Check library adding files back.

## Edit view

Opened with Enter (in the grid, Single view or Full screen) or **Edit** in Single
view and the tile menu; double-clicking a tile opens Single view, not
Edit. One photo, a left column, the image and a panel of groups; edits
are saved to the version as they are made, and previews are rendered when
the edit settles (never during a slider drag), on leaving, and before the
filmstrip opens another photo.

The app's header stays on screen above the Edit view, in use: the saving
panel, Import photos, Export, the shortcut list, Settings and Close this
library all work from there, and their dialogs open over the Edit view.
Only the library under the header is out of reach while editing. Export
is the header's alone (the Edit view has no button of its own) and reads
"Export 1" here: it takes the photo and version being edited, whatever
is selected in the grid under it.

A Lopsy document opens here on its flattened render, the PNG Lopsy saves
beside the `.lopsy`: its edits, versions, presets, copy and paste and
exports work as a photo's do, on top of that render, and the `.lopsy`
itself is untouched (Edit in Lopsy still sends it as it is). When Lopsy
saves the document again, its edits here apply to the new render, and
its previews are rendered again with them. The render is read from
storage each time a document opens: it is not kept in the device's cache
of originals. A document without a render opens only in Lopsy: should the
Edit view be asked for one, it names the document, says it was saved
without a picture to edit here, and offers **Open in Lopsy** and **Back**.

A version edited with a newer version of Photonamous (a newer editing
engine, opened in an older copy of the app the browser still has) does
not open here either: the Edit view names the photo, says the app needs
updating to show or change its edits, and offers **Reload** and **Back**.
Nothing in the app changes such a version meanwhile: a preset, pasted
edits or Reset from the grid passes it by, and its previews stay the ones
the newer version made.

- **Loading, the working image and the full size.** RAF, DNG, Sony ARW, Canon CR2 and Nikon NEF decode on a pool of
  workers into the engine's RAW develop stage; an iPhone ProRAW's local
  tone map (its gain table map) is applied there. A Fujifilm X-Trans RAF
  is demosaiced with Markesteijn's method; a file with a Bayer filter (a
  DNG from a camera or Adobe's converter, ARW, CR2, NEF) with a
  directional one that keeps fine detail sharp and free of the zipper
  edges and false colour plain interpolation leaves (green estimated
  along rows and columns and blended by how smoothly each direction's
  colour runs, green from its own samples alone at an edge between
  saturated colours, red lettering on cyan, so such edges stay as clean
  as before; then red and blue fitted to that green). A DNG's data may be
  uncompressed (8 to 16 bits a sample), lossless JPEG, lossy JPEG
  (Adobe's lossy conversions, 8-bit linear tiles) or deflate; one in
  JPEG XL is not read. DNGs written by a camera open the same way
  (Leica's M, Q and SL bodies, phones, drones), with the lens corrections
  the file carries applied (see *Lens* in the Edit view): its
  rectilinear warp for each colour (distortion and colour fringes), its
  radial vignette correction, and its gain maps (a phone's or a drone's
  lens shading). A fisheye warp and the newer warp of DNG 1.6 are not
  applied, nor is the file's list of bad pixels. A Fujifilm RAF opens
  with the lens corrections its own tables give, too: distortion, colour
  fringes and light fall-off, each where the file has it: a lens without
  data has none, and the fixed-lens X100 bodies carry fringes and
  fall-off but no distortion (the camera's own picture corrects none
  either). The correction is scaled as the camera's own picture is, so
  the frame stays filled and keeps its size. A Sony ARW whose camera
  recorded its lens's tables (newer bodies do; the older NEX and A-mount
  files seen do not) offers its distortion and colour fringe corrections the
  same way, scaled as the camera's own picture is, and opens with the
  ones the camera itself had on: the file records whether the camera's
  distortion correction and its fringe correction were on, and each is
  in use when the photo opens only if it was, so the photo keeps the
  shape of the camera's own picture. *Use the photo's lens data* turns
  all of them on, or all off. Its light fall-off is already corrected in
  the sensor data when the camera's own vignetting correction was on;
  when it was off, it is not corrected. Canon CR2 opens full size, 12- and 14-bit (a dual-pixel
  RAW from its first frame); Nikon NEF opens 12- and 14-bit,
  uncompressed and compressed (lossless and lossy). Neither applies the lens corrections or picture styles the
  camera records. A file the
  RAW path cannot read, and DNG, ARW, CR2 and NEF on a GPU without float
  targets, open as the engine's finished picture and are edited as an
  ordinary photo; when that cannot be read either, the Edit view says
  why, in the engine's sentence ("This photo could not be opened", then
  for example "This Nikon RAW is a High Efficiency RAW, which uses a
  licensed third-party codec and is not supported"). That is what a
  Canon sRAW or mRAW, a High Efficiency NEF, a Medium or Small NEF and a
  NEF whose white balance is not in the clear (a D70's) show. 16-bit
  PNG at full depth; JPEG and WebP through the browser. AVIF, HEIC/HEIF
  and JPEG XL through the browser too, where it decodes them (above, in
  *Import*): a picture with more than 8 bits (a 10- or 12-bit AVIF) or a
  gamut wider than sRGB (an AVIF tagged Display P3 or BT.2020, a HEIC, a
  JPEG XL) is drawn on a canvas of half floats where the browser has one
  that keeps such colours (else a Display P3 canvas, which keeps P3's
  colours but not BT.2020's beyond them), so its precision and its colours outside
  sRGB reach the editor's working space (Display P3 red stays P3 red in a
  Display P3 export, BT.2020 red stays BT.2020 red in a Rec. 2020 one);
  an 8-bit sRGB AVIF takes the ordinary canvas. An
  HDR AVIF (PQ or HLG) is edited as the browser's SDR rendering of it,
  and a note under **Profile** says its highlights above white are not
  kept. In a browser that cannot decode the file (a HEIC outside Safari)
  the Edit view says why, and where it opens: "This photo could not be
  opened", then "This browser cannot open HEIC photos. The original is
  kept in your library as it is. Safari can open HEIC photos (their
  pictures are coded with HEVC, which other browsers do not decode)."
  The failure is reported to the usage statistics; the page does not
  download another photo of that format to try again (it says so at
  once), and its previews are not made in the background meanwhile. A photo opens on
  a *working image* sized to the view (at most 4096 px on its long edge;
  a RAW file binned by a whole factor, so one less than twice that size
  opens at full size), so a large photo is on screen and editable
  quickly. Four tenths of a second after it is ready its full resolution
  loads by itself ("Loading full resolution…", in the badge and aloud;
  under it a bar that slides while a RAW file is prepared and then fills
  as its bands arrive) and replaces the working image, with the photo where it was: fitted,
  or at the zoom and place chosen meanwhile. From then on it is shown
  and edited at its full size. A large photo at full size takes the GPU
  longer than a frame of the display to draw: while a slider is dragged
  on one, the slider and its value follow the pointer at the display's
  rate and the picture follows as fast as the GPU draws it, one picture
  at a time and always the newest value, so the value let go of is the
  one shown. A photo left before that moment, as when
  stepping along the filmstrip, loads nothing, and leaving a photo ends
  a load under way. The working image stays, until the photo is zoomed
  to 50 % or closer or a crop that will be shown so is drawn, in a
  phone-sized window and for a photo larger than the GPU's textures
  (below). In a phone-sized window the version's previews are made from
  the image held (the working image, unless a zoom or a crop has loaded
  the full size), never loading the full resolution for them: a photo
  whose Straighten or Perspective leaves less than 2048 px of the working
  image saves a screen preview of that smaller size. Edit in Lopsy and
  Done always render from the full resolution. While a photo's original
  loads, the version's stored preview shows
  with "Loading…", and nothing of the photo shown before it: not its
  picture, nor its histogram, pixel readout, before side, zoom or tools
  (an open Crop is closed unapplied, as are Level, Guides and the
  white-balance picker).
- **A photo larger than the GPU's textures** (the Leica Q2's 8368 pixels
  where SwiftShader and some integrated GPUs stop at 8192): its full
  resolution is the largest size the GPU can edit, the long edge two
  pixels under the GPU's largest texture (room for Straighten), aspect
  kept: a RAW file rendered reduced by area, band by band, in the decode
  workers; JPEG, WebP, PNG, AVIF, HEIC and JPEG XL reduced by the browser's decode (a 16-bit
  PNG then loses its depth); a RAW file opened as the finished picture
  (a GPU without float targets) reduced before its upload. A full-size
  load that fails for any other reason (memory) is tried again at three
  quarters and then half of that size; when none loads the working image
  stays. Either way it is not asked for again for that photo, and
  "Loading full resolution…" goes. A line under the view bar then says
  the photo's own size and the size it is shown at, and is read out once.
  The status bar keeps the photo's own size. Straighten keeps the turned
  picture inside the frame when its turned bounds would be larger than
  the GPU's textures, which shows the same.
- **Zoomed in on such a photo, the part on screen at its own size**
  (the detail): where the GPU renders in floating point, once the view
  magnifies the reduced image (more than one screen pixel to each of its
  pixels, as at 100 %) and has been still for a moment, the Edit view
  shows the part on screen, and a margin of a quarter of it on each side,
  from the photo's own pixels: the RAW file's frame or the browser's
  decode, with every edit, the clipping warning, a mask's red and the
  sharpening mask view as on the whole. It is what one render of the
  whole photo would show there (on this Mac's GPU pixel for pixel; a
  straightened photo within a few steps). The first such load says
  "Loading full resolution…" in the badge and aloud; later ones, after a
  pan past the margin, show the badge only, and the reduced image shows
  meanwhile. Pans and zooms within the margin, and edits that leave the
  framing, straighten and crop alone, keep it (a drag leaves out the
  costly stages, as it does on the whole); an edit whose effects reach
  further than it allows, a new framing or crop, editing the crop or a
  pan past the margin show the reduced image until a new part loads.
  The histogram, Auto tone, the white-balance picker, previews and the
  Edit view's own exports read the whole photo, as before, with the
  screen kept as it was; the pixel readout reads the photo's own pixel
  under the pointer. The line under the view bar says the part on screen
  is shown at its full size when zoomed in. A RAW file is prepared once
  for it and kept a minute after the last load.
- **Exporting such a photo at its own size, a part at a time** (tiles):
  where the GPU renders in floating point, an export from the Export
  dialog larger than the reduced image is made at the photo's own size
  in every format. The export renderer renders it in rectangles no
  larger than the GPU can edit, each with enough of its neighbours
  around it that sharpening, noise reduction, the details, haze and the
  areas' own effects come out as on one render of the whole, and puts
  their middles together (the 16-bit PNG, TIFF and HDR files in the
  engine, the JPEG and 8-bit PNG on a canvas the photo's size, resized
  once for any other size). A RAW file's rectangles come from its frame
  at its own size, a JPEG, WebP or PNG's (16-bit too, which the browser
  decodes in 8 bits at this size) from the browser's decode; Rotate,
  Flip, Straighten and the crop all apply. The line under the view bar
  says the photo "is exported at its full size, a part at a time".
  Exports are made at the reduced size as before, and the line says
  "shown and exported at", on a GPU without float targets, for a RAW
  file opened as the finished picture, a layer from Lopsy and a full
  size that failed for memory. An HDR file smaller than the photo's own
  size is made from the reduced image too. Such a photo does not go to
  Lopsy at all (see Lopsy round trips). An edit whose effects reach so far that
  the rectangles would be mostly overlap is exported at the reduced size
  and the line says "With these settings it cannot be exported a part at
  a time"; a rectangle that fails (memory, a canvas the browser refuses)
  makes the export at the reduced size, and a message says so once the
  Export dialog closes. Cancelling stops between rectangles and leaves
  the photo as it was. On this Mac's GPU the files are the ones a single
  render would make, byte for byte (but for Straighten, within a few
  8-bit steps); on a software GPU they differ by its rounding, far less
  than a step in 8 bits on average, with no seam.
- **Left column**: **Presets** (apply one, delete one, or **Save
  preset…** from this edit, choosing its groups: the ones it changed are
  ticked at first, but for Framing and Spot fixes), **Versions** (switch, rename, **New
  version**) and **History** (every step; clicking one goes back to it,
  or forward to an undone one). Nothing is deleted from History: after
  going back and editing again, the steps the new edits replaced stay
  listed, struck through and named "replaced by later edits", and are not
  steps to go to. The three dots at the right of History's heading
  (**History options**) offer two actions, each asked about first in a
  dialog that opens on Cancel and says it cannot be undone:
  **Revert to original** (every edit to the version comes off, masks,
  spot fixes and crop included, back to how the version was made, and
  History is emptied) and **Reset to current values** (the photo stays
  exactly as it is, previews included, and History keeps only the steps
  in effect: Contrast +10 then Contrast +14 leaves the +14 step; undone
  steps, and changes later put back, go; a preset partly changed since
  keeps its name; a mask or spot fix keeps its making, moves included,
  in one step, with its adjustments as their own steps). After a reset,
  undoing the steps one by one walks back to Original. Both apply on
  every device. An item with nothing to do says so and is disabled; the
  menu is off while the photo loads, and while Crop or Before is on.
  Other versions are not changed.
  The button at the top bar's left end folds the column into a strip of
  three icons, one for each; an icon opens the column again with its
  section unfolded.
  A **filmstrip** of the photos around this one
  moves between them, in the grid's order: a photo whose stack is open in
  the grid shows each version as a tile of its own (named "<file>
  (<version>)", with that version's preview), which opens that version.
  Lopsy documents are in it too. It loads as the grid does: only the
  tiles in view and those within half its width either side read their
  thumbnails, the ones in view first, six at a time with the grid's (the
  strip's reads are placed by its own view, not the grid's behind it);
  scrolling it brings the next ones in, and a tile scrolled past before
  its turn is not read. Until its picture arrives a tile shows the
  photo's name in its box. Thumbnails the grid has already read show at
  once.
- **Top bar.** At its left end, over the left column, the button that
  folds the column and beside it the way out: **Library** in the library
  (its tooltip "Back to the library (Esc)"; it returns to the grid, the
  Single view or Full screen it was opened from), **Cancel** on the Grade
  screen (back to Lopsy). The two stay together at the column's edge,
  folded or open. The photo's name starts where the photo does. Then the
  tools in four groups with a line between them: the two clipping warnings (a moon for shadows, a
  sun for highlights; see Histogram below) and **Preview a print** (below); Rotate left, Rotate right,
  Flip, Flip vertical and **Crop**; Undo / Redo (⌘Z, ⇧⌘Z or ⌘Y); and
  Copy edits / Paste edits (⇧⌘C, ⇧⌘V). The image pans by dragging and zooms with the wheel, with a pinch on a trackpad, and with two fingers on a touch screen (about the place between them).
- **Preview a print.** The printer beside the clipping warnings shows
  the photo on screen as a printer and paper would print it, from the
  ICC profile made for them, and its arrow opens the options: **Printer
  and paper** (the profiles kept in the library, by their own names;
  **Add a profile…** takes an `.icc` or `.icm` file, version 2 or 4, of
  an RGB or CMYK device, and **Remove** forgets one), **Colours the
  printer cannot make** (*Fit them in smoothly*, the profile's perceptual
  table, or *Clip them, keep the rest exact*, its colorimetric one),
  **Show the paper's white and the ink's black** (on by default: the
  paper's own colour and the deepest ink, rather than the screen's white
  and black), and **Mark colours the printer cannot make** (flat middle
  grey, as the export dialog's gamut warning; the profile's own gamut tag
  where it has one, else a colour that moves by more than a CIEDE2000 of
  3 on a round trip to the printer and back). Pressing the printer with
  no profile yet opens the options. The engine reads a file before it is
  kept and says in the options why it refuses one (not a profile, a
  device link, a grey-only or six-ink printer, a damaged table, larger
  than 16 MB). A profile is kept in the library: its file in `Library
  data/print profiles/` in Drive, so every device of the library has it.
  It is a view, not an edit: never in the recipe, the history, an export,
  a preview or the histogram, kept in memory for the page load and off
  when the Edit view closes (the profile and options chosen stay for the
  next photo). It needs the linear working space, so the 8-bit fallback
  shows it unavailable. Not on the Grade screen.
- **The right-hand column**: the histogram in a band across its whole
  width (the chart 104 px tall, its legend spread from one end of the
  chart to the other), and under it the panel shown beside the
  **rail**, icons down the right edge with no words (each named for
  screen readers, with a tooltip): **Starred** (a star); the six groups
  of the Edit panel, **Framing** (a square with a dashed line across
  it), **Light** (a sun), **Color** (a palette), **Detail** (a
  triangle), **Lens** (an aperture) and **Finish** (a strip of film),
  each tooltip listing its tools; then **Mask** (a dashed circle) and
  **Spot fixes** (a stamp); then **Edit in Lopsy** (the paintbrush),
  which sends this version to Lopsy; and at the foot **Hide the right
  column**. A press shows that view in the panel; the one shown is
  filled, and pressing it again changes nothing. A dot at a button's
  corner says something of it is in use, and its name gains "in use": a
  group while one of its tools is; Mask while a mask changes the photo
  (the rule each mask's own dot follows: a new mask with every
  adjustment at zero has none, and a mask hidden by its eye keeps it);
  Spot fixes while the photo has a spot fix. Starred has no dot. The
  histogram stays in every view, and never makes the column wider.
- **Hide the right column** (or **P**): the panel and the histogram go,
  the rail stays with its buttons where they were, and the photo takes
  the width. Where the histogram was, over the rail, a bar shows what
  the picture is made of, read from the rendered picture a moment after
  a change: by hue, a segment for each band of hue (red, orange,
  yellow, green, aqua, blue, purple, magenta) and one hatched for the
  neutral parts, each as tall as its share, in the order of the hue
  circle, so a small share of red or magenta still shows; or, for a
  picture without colour (a monochrome profile, or a picture almost
  wholly neutral), by lightness, eight steps of grey from the
  histogram's luminance, the light ones at the top. Its tooltip, and
  its description for screen readers, list the shares ("Red 42 %",
  "under 1 %"). A press on the bar, **Show the right column**, P, or a
  press on a group, Mask or Spot fixes brings the column back on that
  view (so do M, ⇧M, B and H). Hidden or shown is remembered on this
  device. Focus in what goes moves to the rail's button.
- **Edit panel.** One group of tools at a time, the one picked on the
  rail, under a band that names it with its icon and says how many of
  its tools are in use ("2 in use"); a new visit shows Light, and the
  group shown is remembered on this device. The groups: Framing
  (Straighten, Perspective; Crop, Rotate and Flip are in the top bar),
  Light (Tone, Curves), Color (the profile, then White balance,
  Vibrance & saturation, Color by hue, Color curves, Color Grading,
  Camera calibration), Detail (Local contrast, Sharpening, Denoise),
  Lens (Lens corrections, Edge Fringing) and Finish (Vignette, Grain).
  The first tool a group shows starts open and the rest are folded to
  their headings; any number can be open at once: opening one folds
  nothing. Once opened or folded, a tool stays as it was left, on the
  next photo and the next visit (kept on this device), a folded first
  tool too. A heading keeps its Reset (and Auto, Level or Guides) while
  folded, and has a dot after its name while its controls are not at
  their defaults. **Reset all** at the foot of a group puts every tool
  of that group back, as one step ("Reset Light"); there is no Reset of
  the whole edit in the panel.
- **Starred.** The last button of a tool's heading, a star, keeps a
  copy of the whole tool in the **Starred** view, in the panel's order
  whenever each was starred (filled while starred, in the panel's grey).
  A copy is the same controls on the same edit: a change in either is
  the other's. It folds by itself, apart from the tool in its group; the
  first copy starts open. With nothing starred the view says how to
  star. A copy unstarred inside Starred stays in its place, dimmed,
  until Starred is next opened, and a second press on its star keeps it.
  A starred tool this photo does not have (Camera calibration on a
  photo that is not RAW) keeps its place, dimmed, with the reason where
  its buttons were ("RAW photos only"), and its star still takes it off.
  The band counts the copies in use; Starred has no Reset all. The
  stars are kept on this device.
- **A tool's eye.** Every tool but Straighten and Perspective has an eye at the
  right of its heading. It shows the photo without that tool, as its
  Reset would leave it (Lens corrections: with the file's corrections
  off too; Sharpening and Denoise: with none at all), and
  changes nothing in the edit: the history,
  the previews, Export, Done and Edit in Lopsy keep the tool. While a
  tool is hidden its eye is blue, its controls wait, and the photo
  says which are left out ("Without Tone", "Without Tone and Grain",
  "Without 3 sections"). Any number can be hidden at once; they are
  shown again on another photo or version. A mask has the same eye (see
  Mask below).
- **The bar under the photo.** On the left, the zoom level, a field to
  type in: a percentage from 10 to 400, with or without its sign, taken
  on Enter or on leaving the field (a level outside the range is held to
  it, and what is not a number puts the level back). Beside it, **Fit**
  (⌘0; never past 100 %, so a small crop fits at the same size before and
  after its full resolution comes) and **Full** (⌘1: one pixel of the photo to one pixel of the
  screen). On the
  right, two icon buttons: **Before** (or
  hold `\`) and **Split** (before and after side by side, with a divider
  to drag; before on the left, labelled under the divider), each blue
  while it is on, as Crop is in the top bar. They are one or the other,
  never both: switching one on switches the other off, and pressing the
  one that is on again leaves neither. Holding `\` shows Before only while
  it is held, whichever is on: Split is not drawn meanwhile but stays on,
  its button pressed, and is back (with its divider's place, and focus
  if the divider had it) when `\` is let go. The tools drawn over the
  photo (Crop, Level, Guides, the white balance and fringe pickers, and
  Color by hue's and Curves' on-photo tools) are on one at a time: one
  that opens closes the one that was on. Before, opening Masks or Spot
  fixes, and perspective Auto close every one of them but Crop, which
  has its own Done and Cancel. Double-clicking the divider
  (or Enter on it) swaps the sides, before on the right, and again swaps
  them back; the divider stays where it is, and a double-click never
  moves it (the pointer must move more than 4 px sideways before a
  press drags). The labels, the divider's reading and description
  follow, and the swap is said aloud. Like the divider's place, the
  swap is the view's alone: no history step, not saved with the photo,
  kept while Split is off and from photo to photo in the filmstrip, and
  back to before on the left when the Edit view closes.
  The before side is rendered at the size it is shown; while zooming it
  keeps the render it has until the one at the new size is ready, so the
  edit never shows through it. On a photo with edits it is rendered
  ahead, a moment after the photo opens or its framing changes, while
  Split is off, so pressing Split shows it at once; a photo without edits
  renders it when Split is pressed.
- **Pixel readout**: the rendered colour under the pointer (R G B,
  0–255): the photo's, never the clipping warning's or a mask's red
  painted over it. It reads while the pointer hovers on the photo with no
  button down, and goes during a drag, a stroke, or over a tool or
  handle laid on the photo.
- **Histogram** of the rendered edit, updated as it changes. Its shadow
  and highlight markers light when the photo clips, and clicking them
  shows clipped pixels on the photo (blue at black, red at white; never
  in exports or previews); **J** toggles both. The moon and sun buttons
  in the top bar are the same two toggles: each lights when
  its end clips and is pressed while its warning shows. Holding Alt (Option)
  while dragging Blacks or Whites shows that side's clipping, and while
  dragging a Sharpen slider shows what is being sharpened.
  While the Edit view shows the HDR rendering (an HDR display on WebGPU,
  with the status bar's HDR switch on), the histogram draws that
  rendering instead, from black to the HDR peak, with a dashed line and
  the word "White" where ordinary white sits, so the part to its right is
  brighter than white; its highlight marker then counts what reaches the
  peak, as the clipping warning does on the photo. Its text alternative
  says how much is brighter than white. Auto and every other reading use
  the ordinary rendering whatever the view.
- **Straighten**: Angle (−45..45°), and **Level**: draw along something
  that should be level (or upright) to set it.
- **Profile**: for RAW, the camera's look first ("Camera (Velvia look)",
  not listed a second time), then the engine's film looks with Provia
  shown as "Standard (Provia look)" (or "Camera (Provia look, Standard)"
  when the camera shot Provia), Neutral and Monochrome; for an iPhone
  ProRAW (a DNG carrying Apple's local tone map), **Camera** first and
  chosen (the file's own tone curve and local tone map at the file's own
  exposure), then Standard (the app's curve, at an exposure matched to
  the photo's embedded preview), Neutral and Monochrome; for any other
  DNG, a Sony ARW, a Canon CR2 or a Nikon NEF, Standard, Neutral and Monochrome; for other photos,
  Standard and Monochrome. On a Fujifilm RAF, Velvia (film mode 0x200 or
  0x400), Classic Chrome (0x600) and film mode 0x120 (one of the codes
  filed under Astia; its file's Astia entry is the same look) render with
  a film look: their tone curve
  applied per colour channel as well as on brightness, then colour,
  saturation and lightness adjusted by hue and by lightness, so the render
  keeps the colour of the camera's preview it replaces. Every other
  simulation (Provia, the other Astia codes, Pro Neg) is a tone curve and
  one saturation, as before. A RAF the camera shot in one of its
  monochrome modes (the makernote's colour setting says so; with a filter
  or sepia too) opens with **Camera (monochrome)** first and chosen: no
  colour, on Provia's tone curve (film mode 0x120's for the red-filtered
  mode 0x501); sepia
  opens as neutral monochrome. The RAW still has colour, and every film
  look stays in the menu. Each profile brings its own exposure, to which
  the Exposure slider adds. Eleven Sony bodies have colour computed from measured
  sensor data (RX100 IV, A6400, A7C II, A7 III, A7 IV, A7R II, A7R III,
  A7R IV, A7S II, A7S III, A9), and three more have a colour matrix of
  the engine's own (A6000, A6700, RX100 III); so do the Canon EOS 5D
  Mark III and 5D Mark IV and the Nikon D850 and Z 9. For any other Sony body the
  colour is only approximate (the file carries part of the camera's colour, so it is
  less saturated than the camera's JPEG), and for any other Canon or
  Nikon body more so (the file carries no colour matrix, so only its
  white balance is applied): the decoder's sentence saying
  so sits in small text under the Profile menu, which a screen reader
  reads with the menu.
- **Amount** (RAW photos, under the Profile menu, 0..200, 100 to start):
  how strongly the chosen profile's look applies. 100 is the profile as
  it comes; 0 is its neutral rendering (the profile's colour matrix and
  exposure with none of its saturation, tone curve or film look: the
  scene's brightness passes straight through below white, and what is
  above it is eased into the headroom); 200 doubles what the look
  changes. It acts on each part of the look in linear light after the
  tone sliders: colour changes are blended, the tone curve is blended
  with a straight line and held so that a brighter part of the scene
  never comes out darker (above 100 the flat parts of the curve, such
  as its shoulder, stay flat rather than turning down), and a film
  look's colour by hue is scaled. It never moves the white balance. Copied with the Profile group; one history step a
  change ("Profile amount +80"). On the 8-bit fallback (a GPU without
  float targets) it does nothing.
- **Added profiles** (RAW photos): **Add profile…** under the Profile
  menu takes a DNG camera profile file (`.dcp`, as cameras' makers and
  profiling tools write them). The engine reads it and refuses, with a
  sentence in the Edit view's message line, a file that is not one, is
  damaged, or is larger than 16 MB, and a profile made for another camera
  ("“Studio” is a profile for the Canon EOS R5, and this photo was taken
  with the X-T3"; the maker's name in front of the model does not
  matter). A profile also says where it may be used (its embed policy,
  in the file), and that is honoured: only one that says "no
  restrictions" is accepted on a photo that is not a DNG, and any other,
  one that says nothing included, is accepted on DNG photos alone
  ("“Studio” may only be used on DNG photos: its embed policy does not
  allow other files."). A profile that fits is kept in the library (Library
  data/Camera profiles/, so every device has it; the same file added
  twice is one profile), listed under **Added profiles** in the Profile
  menu of every photo from that camera whose file its embed policy
  allows, and chosen at once (one history
  step, "Profile: Studio"). It develops the photo as the DNG
  specification describes: its colour matrices (and forward matrices)
  for its two illuminants, interpolated for the white balance's colour
  temperature, follow Temperature and Tint as a DNG's do; its
  hue/saturation map corrects colour before the tone sliders, its look
  table and tone curve are its look (under Amount). The photo stays as
  bright as it opened: where a photo opens as bright as the camera's own
  preview (a Sony, Nikon or Canon RAW, a DNG with a gain map), the
  profile's tone curve is given the exposure at which the middle of the
  picture lands where it did, so a curve that lifts the midtones more
  than the camera's look does not brighten the photo a second time;
  on any other photo its baseline exposure offset adds to the camera's
  exposure. Without a tone curve it keeps the camera's curve and
  exposure. A photo whose file does not record its white balance, the
  8-bit fallback, and a photo whose recipe names a profile that is gone,
  for another camera or not allowed on its file develop with the
  camera's own look. XMP sidecars
  write it as `crs:CameraProfile` with its name, and a sidecar imported
  with a photo chooses it by that name. On Google Drive with sign-in
  needed, adding, listing, reading and removing profiles wait for
  Reconnect instead of failing: **Add profile…** (and the Remove
  dialog) show the Reconnect prompt while they wait, and go on by
  themselves once it is done. While it is chosen,
  Temperature reads in Kelvin by the profile's own calibration (the
  colour temperature of each white, as a DNG's reads; a typed Kelvin goes
  back through it), on a Canon or Nikon body without Kelvin of its own
  too; the white balance presets stay the photo's own. While an
  added profile is chosen, **Remove profile…** asks first (a dialog that
  opens on Keep it) and then takes it out of the library on every device
  (its file goes to the storage's trash); the photo goes back to its
  camera's look in one history step, and other photos that used it
  develop with their camera's look.
- **Straighten**: Angle, and **Level** (draw along something that should
  be level). The crop shrinks to the largest rectangle inside. While the
  Angle slider is dragged, and for a moment (0.8 s) after an arrow-key
  step, a typed value or the drag let go, a grid of square cells lies
  over the photo, level with the screen, to judge lines in the picture
  by: about twelve cells along the photo's longer side, laid out from its
  centre, the pair of lines through the centre a little brighter, each
  line a light hairline on a darker edge so it reads on light and dark
  photos. A drag held still keeps it until it is let go. It is drawn
  over the photo, never in it: not in exports, previews, the histogram
  or the pixel readout, and a screen reader is not told of it. It does
  not show while Level is in use or for the angle Level sets, nor for
  undo, redo, Reset or a preset.
- **Perspective**: squares up a picture taken with the camera tilted, as
  a shift lens would have. **Vertical** (−100..100, in tenths) makes
  lines that lean together upward or downward upright: a positive value
  widens the top of the picture, a negative one the bottom. **Horizontal**
  does the same across: a positive value widens the right. Both read
  with a sign ("+12.0", "−3.5") and step by 0.1 with the arrow keys.
  **Focal length** (14–200 mm, as on a 35 mm camera; 28 mm to begin with)
  is the lens the photo was taken with: it sets how much the picture
  stretches as it is squared up, so a corrected building keeps its
  height. It is disabled, with a line under it saying so, while
  Vertical and Horizontal are both 0, where it would change nothing.
  The sliders show the picture as it is framed: after **Rotate** a
  correction made with Vertical shows on Horizontal (with its sign as
  the turned picture has it), and after **Flip** Horizontal changes sign,
  because Rotate and Flip turn the picture with its correction. Each
  change is a history step ("Vertical +12.0", "Horizontal −3.5", "Focal
  length 35 mm"); Reset on the heading puts the three back as one step
  and leaves the angle, the crop, Rotate and Flip alone. The crop shrinks
  to the largest rectangle of the frame's shape inside the squared-up
  picture, so no empty corners are kept. A mask stays where it was drawn
  on the frame when the perspective changes: the picture moves under it.
  Perspective has no eye and is not offered to masks; Copy edits and
  presets carry it with **Framing**, which Copy edits leaves out unless
  it is ticked. The straighten grid shows while Vertical or Horizontal
  changes, as it does for Angle, not for the focal length. The section is
  disabled while cropping and in Before.
  **Guides** (on the heading; Cancel while it is on) sets it by drawing:
  drag lines over the photo along things that should be upright or
  level, two of a kind or both kinds. Each line is classed by how it
  lies on the screen and drawn with small end marks, upright ones solid
  and tagged V, level ones dashed and tagged H, light on a darker edge
  so they read on light and dark photos; a third of a kind takes the
  older one's place, and a line under about 20 px is left out. A bar at
  the top of the stage (a fitted photo moves down clear of it, as it moves
  up for Crop's options) takes focus and says what to do and how many there are ("2
  upright, 1 level: draw another level line, or Apply without it"), with
  **Apply** (once a kind has two; Enter), **Clear** (Backspace or Delete
  removes the last line) and **Cancel** (Escape). Nothing changes until
  Apply, which sets Vertical, Horizontal, the focal length (when both
  kinds are drawn and they give one in range) and the angle as one
  history step, "Perspective guides", and says what it set, and when the
  lines asked for more than the sliders give. One pair sets what it can
  and keeps the other slider as it was. Lines that give no correction
  (two along one line, two that cross in the picture) leave the tool
  open and say why. When it closes itself (Apply, Cancel, Escape) focus
  goes back to Guides; when something else takes the photo, focus is left
  to that. It is for the pointer: the Vertical, Horizontal and
  Angle sliders do the same by keyboard, which it says when it opens.
  It takes the photo from Level, Crop and the white-balance picker and
  gives it up to them; Before, another photo and leaving end it; a
  Rotate, Flip, undo or other change of the framing while it is open
  clears the lines and says so. The grid does not show while it is on
  or for what it applies.
  **Auto** (on the heading, beside Guides) finds the lines by itself: a
  menu of **Upright** (uprights made vertical and parallel: Vertical and
  the angle), **Level** (level lines made horizontal and parallel:
  Horizontal and the angle) and **Upright and level** (both, from the
  lines the photo shows clearly). The menu opens from the keyboard too
  (Enter, Space or ArrowDown on the button). The engine reads the photo
  as it is now (turned and corrected, the lens correction included)
  at 1024 px, finds its straight edges and where each family of them
  meets, and the result goes through Guides' own solver, so the values
  land on the sliders as one history step, "Perspective: auto", to adjust
  by hand; the focal length is kept. The button reads "Finding…" while
  it looks. A line under the heading says what it did: the values it set;
  that a slight lean was corrected in part; that a family asked for was
  not clear and was left as it was; that the lines asked for more than
  the sliders give; or that nothing changed. It is careful rather than
  bold: it leaves a family whose lines lean less than 0.3° (or less than
  what the photo lets it measure, when that is coarser) at either edge,
  corrects a lean between that and twice that in part and anything past
  it in full, and refuses ("No clear upright lines found", with why when
  there is one) a photo with too few distinct lines, lines that disagree,
  or lines leaning more than 16°: Auto on a portrait or foliage changes
  nothing. Pressing it again on its own result changes nothing. The same
  on both engine paths (the 8-bit fallback reads the layer at 8 bits).
- **White balance**: under its heading, a **Mode** menu (As shot; Auto;
  the RAW file's presets — on a RAF, the camera's own,
  read from the file: Daylight, Shade, Tungsten and three fluorescents
  (daylight, day white, cool white), none on a RAF whose header does not
  hold them (one whose values are those of another is listed once); on a DNG or a Sony ARW with
  measured colour, the standard illuminants Daylight, Cloudy, Shade and
  Tungsten through the file's own calibration; none on an ARW without,
  a CR2 or a NEF);
  and Custom, which the sliders set) and a **picker** (the pipette):
  while it is armed, "Click something neutral · Esc to cancel" shows on
  the photo, and a click sets Temperature and Tint to neutralise that
  spot. Then Temperature and Tint. On RAW files with Kelvin (RAF, DNG,
  an ARW with measured colour) the Temperature readout shows Kelvin and
  takes typed Kelvin (clamped to 2000–50000 K, then to what the slider
  reaches, with the readout showing the Kelvin reached; text that is not
  a number puts the readout back): a RAF's from a scale fitted through
  the camera's illuminant A and D65 whites in the file (none without
  them), a DNG's or ARW's measured, the colour temperature of
  the white both sliders make, exactly the file's as-shot Kelvin at As
  shot. On an ARW without measured colour, a CR2 and a NEF Temperature
  is relative. On
  every RAW file the group waits,
  "Reading the camera's white balance…", until the photo is read. On
  other photos (JPEG, PNG, WebP, a Lopsy document's render) the sliders
  are relative. **Auto** is the camera file's own measurement on a RAW
  file; on any other photo the engine measures the photo before edits,
  a moment after it is ready (Auto joins the menu then): the colour of
  what can be neutral in it (pixels that are neither clipped nor very
  dark and that some light could have made grey, narrowed round by
  round to the near-neutral ones), turned into the Temperature and Tint
  that make it grey, which the sliders then show. It is conservative: an
  answer that rests on little of the photo is applied in proportion, a
  strong correction is softened past 60 so a candlelit room or a sunset
  keeps some of its colour, and a photo that is already balanced is left
  as shot. Because it measures the photo before edits, choosing Auto
  again gives the same values. Not on the 8-bit fallback (a GPU without
  float targets), whose menu has no Auto on these photos. Auto is stored
  as its slider values (the menu shows Auto while the sliders hold them,
  Custom once one moves). Each choice, pick or slider
  release is one history step ("White balance: Auto", "White balance:
  Daylight", "White balance: picked", "Temperature 6500 K" on RAW).
- **Tone**: Exposure, Contrast, Highlights, Shadows, Whites, Blacks, with
  **Auto**, which the engine sets conservatively, as one history step;
  pressing it again changes little. The tone sliders work on the photo's
  light before it is made into a picture, in stops: Exposure is in EV,
  and Shadows and Highlights lift or lower a range of stops rather than
  a range of screen values. Highlights pulled down brings back detail
  in highlights the default rendering shows as white, a RAW file's
  clipped highlights included (the decoder rebuilds those from the
  channels that did not clip). On a DNG, a Sony ARW, a CR2 or a NEF a highlight clipped
  in every channel at the sensor renders neutral white, and grey when
  Exposure is pulled down, not tinted by the white balance. Auto measures
  the photo's light the same way.
- **Vibrance & saturation**: Vibrance, Saturation. Colour (these, Color by hue and Color
  Grading) is adjusted in a perceptual colour space (OkLab), so a change
  of saturation or hue keeps a colour's brightness.
- **Curves**: a luminance curve and red, green and blue curves, edited by
  dragging points. They apply to the rendered picture, as they look on
  screen. Its heading has an **on-photo tool** (the crosshair, see
  *Adjusting on the photo* below) for the luminance curve.
- **Color curves**: four curves under tabs, for targeted colour fixes:
  **Hue by hue** (turns the colours of one hue toward another, up to 90°
  either way), **Saturation by hue** (from grey to twice as saturated),
  **Lightness by hue** (up to two stops darker or brighter, keeping the
  colour) and **Saturation by lightness** (saturation by how light a
  colour is, from black to white). The middle line changes nothing. The
  three keyed on hue lie over the hue spectrum and wrap round: the curve
  runs on past the right edge into the left, and a point dragged or
  moved past one edge comes back at the other. A flat hue curve shows a
  point on the middle line at red, yellow, green, cyan, blue and
  magenta, so a first drag bends the curve round one colour and holds
  the others; any point can be removed. Saturation by lightness has its
  two ends over a grey ramp. Up to 16 points a curve. Under the curve,
  **Add point** and a readout of the point in hand ("144° green ·
  −40"). A tab whose curve is bent has a dot. They work on
  hue and lightness in OkLab, on the picture after Curves (what is on
  screen is what they key on); the hue curves leave greys and
  near-neutral colours alone, fading in from a low chroma, so they never
  tint a grey or colour noise in a neutral area, and the curves are
  smoothed over about a degree of hue, so a steep one does not band.
  Copy edits and presets carry them with Curves; an XMP sidecar has no
  equivalent and leaves them out. On the 8-bit fallback they do nothing
  (see *Colour*).
- **Color by hue**: Hue, Saturation and Luminance for eight bands (red,
  orange, yellow, green, aqua, blue, purple, magenta). Its heading has an
  **on-photo tool** (the crosshair) that moves the bands of a colour
  dragged on the photo.
- **Black & white mix**: while the profile gives the photo no colour
  (Monochrome, or a RAF's Camera (monochrome)), this section takes Color
  by hue's place: a slider for each of the same eight bands, −100..100,
  making that colour's greys darker or lighter (up to two stops for a
  vivid colour, less for a muted one, none for a grey), each one history
  step ("Black & white blue −40"). Bands blend smoothly into each other as
  Color by hue's do, so a sky or any gradient stays smooth. All at 0 is
  the profile's own grey, exactly as before. **Auto** sets the mix from
  the photo's colours in one step ("Auto black & white mix"): a colour
  brighter than the photo is lightened and a darker one darkened, so
  colours that stood apart stay apart in grey, warm colours leaning
  lighter and cool ones darker; colours the photo hardly has stay at 0.
  Reset puts the bands to 0 and the eye shows the profile's grey. Color
  Grading and Curves still apply after it, so a toned black and white is
  a colour grade on top. The mix lives in the Color group (Copy edits,
  presets), keeps the values when the profile goes back to colour, and
  is written to an XMP sidecar as `crs:GrayMixer…` with
  `crs:ConvertToGrayscale` (and read from one: a sidecar that converts to
  grayscale chooses Monochrome). While a mix is set the photo is wholly
  grey, so Saturation, Vibrance, Color by hue and a mask's Saturation do
  nothing to it (as on a monochrome RAW already). Not offered as a mask's
  own adjustment: a mask's layer works on the photo once it is already
  grey. On a GPU without float rendering (the 8-bit fallback) the mix
  does not render, the photo shows the profile's grey, and Auto says it
  cannot set one.
- **Adjusting on the photo.** The crosshair in the heading of Color by
  hue or Curves turns that section's tool on (pressed, blue; it opens the
  section, and Curves shows its Luminance tab). Then a press on a part of
  the photo and a drag up or down changes what is there, live, and
  letting go is one history step; the tool stays on for the next drag
  until the crosshair is pressed again or Escape. Escape during a drag
  puts the photo back and makes no step. Shift while dragging moves a
  fifth as far. A bar at the top of the photo says what to do, and what
  the drag under way changes. The colour pressed is read from the engine
  (the mean of 5 × 5 pixels as the screen shows them), once, at the
  press.
  - *Color by hue*: the colour's hue is placed between the two band
    centres it lies between; the nearer band follows the drag (half a
    unit a pixel), the other by its weight over the nearer's, as the
    bands themselves blend. Which control it moves (Hue, Saturation or
    Luminance) is the section's open tab, and the bar over the photo has
    the same choice as radio buttons. A colour already turned by a
    band's Hue is traced back to the hue the bands saw, so a press on it
    moves the band that turned it. A press on a near-grey changes
    nothing, and the bar says why. "Color by hue: orange saturation +12".
  - *Curves*: the tone pressed (the colour's luminance, as a level) is
    traced back through the luminance curve as it is, and a point there
    is added to the curve, or the point already within two hundredths of
    it moved, up or down (half a level a pixel). A curve that already
    has 16 points takes no new one: the bar says so. "Curves: point at
    72".
  - The colour is traced back through the stage adjusted only: not
    through what else the screen shows over it (colour grading and the
    curves after Color by hue, the finish, a mask's own Color by hue or
    curves). Both paths (the working space and the 8-bit fallback) work
    the same way.
  - A tool hands the photo to and from Crop, Level, Guides, the
    white-balance picker and the masks as they do to each other: one that
    opens ends it, and opening it ends theirs; the Mask panel, Before,
    another photo or hiding the section ends it; it cannot be turned on
    while Crop is open. It is for the pointer: the section's sliders, and
    the curve's points and Add point, do the same by keyboard, which the
    bar and the button's description say.
- **Color Grading**: a tab each for shadows, midtones, highlights and
  global, then Blending and Balance. A tab has a **colour field**, a
  square as wide as the panel with hue running left to right and
  saturation fading to white at the bottom: a click or a drag sets both
  at once, as one step ("Shadows color"), and a marker shows the colour.
  Over the field the pointer is a ring filled with the colour under it,
  the one a press there would pick.
  The field keeps hue and saturation to a tenth, finer than the
  sliders' whole steps, so every pixel across it is a colour of its
  own. The arrow keys move the marker a step (ten with Shift, a tenth
  with Alt). Under it are Hue, Saturation and Luminance sliders; the
  Hue and Saturation boxes show the tenth and take a typed one. The
  button in the field's bottom left corner **enlarges** it to about
  500 px, out of the panel and over the photo, which makes it 500
  colours across in place of the panel's 268; any click (the one that
  picks included), a turn of the wheel, a scroll or Escape puts it back.
  An exported XMP sidecar has these values as whole numbers, as
  Lightroom keeps them.
- **Local contrast**: Large details, Small details, Haze. Large and small
  details work on brightness in linear light, without the bright or dark
  rims a strong setting used to leave along edges; Haze works on the
  photo's light before the tone sliders.
- **Sharpening** (Sharpen, Radius, Edges only) and **Denoise** (Denoise,
  Color denoise, Keep detail), the Detail group's two tools, each with
  its own Reset and eye. While a slider of another tool drags these
  passes (and Edge Fringing) are left out, and they come back when it
  settles; Local contrast stays on through a drag.
  - A RAW photo opens with some sharpening and colour noise reduction
    already set, more the higher its ISO: Sharpen 40 and Color denoise 25
    at ISO 400 and below, then step by step less Sharpen and more Edges
    only, Denoise and Color denoise, up to Sharpen 30, Edges only 60,
    Denoise 30 and Color denoise 60 at ISO 25600 and above. A RAW whose
    ISO is not known opens as at ISO 400. A photo that is not RAW (a JPEG, PNG,
    WebP or Lopsy document) opens with none. The sliders start at these
    values, and exports have them too.
  - On these four sliders the mark and a double-click are the photo's own
    starting value, and each tool's Reset puts its own back to it.
    The section has no dot while they are there. Set to exactly that
    value a slider follows the photo again; any other value, 0 included,
    is kept as set.
  - A slider left at the photo's starting value stays that way when edits
    are copied or a preset is applied: the photo it lands on gets its own
    starting value for its ISO. A value that was set is copied as it is.
  - The section's eye shows the photo with no sharpening and no noise
    reduction at all, not at its starting values.
  - An XMP sidecar has the sharpening and noise reduction the photo shows,
    starting values included, so another editor shows the same.
  - Noise reduction works on the photo's light before the tone sliders,
    on brightness and colour apart, at five sizes of grain from a pixel
    to blotches some thirty pixels across, and never across an edge. How
    much counts as noise comes from the photo: when a RAW file is opened
    its sensor's noise is measured from the file's own data, at every
    brightness, so a slider value means about the same on a clean photo
    and a noisy one, in the shadows and the highlights. A photo that is
    not RAW is treated as a little noisy throughout.
    - **Color denoise** sets how large a difference in colour still counts
      as noise. From about 10 up it takes the colour speckle and the
      colour blotches away, and higher values reach larger differences,
      at the cost of small patches of real colour. What grain is left
      keeps the colour of the surface it is on.
    - **Denoise** takes away brightness grain that is weaker than an edge:
      all of it at 100, and from 100 to 150 stronger grain too. **Keep
      detail** puts the finest grain and texture back (at 100 nearly all
      of the finest), while coarse mottling still goes.
    - A mask's own Denoise and Color denoise still use the earlier, simpler
      method on the edited photo, with fixed strengths.
  - Exports made a part at a time and the picture at 100 % of a photo
    larger than the device can draw have the same noise reduction as the
    whole, exactly.
- **Lens corrections**: **Use the photo's lens data**, and Distortion, Vignetting
  and Color fringes.
  - A RAW photo whose file carries its lens's corrections (a DNG's, a
    Fujifilm RAF's or a Sony ARW's, see *Loading, the working image and
    the full size*) opens with the switch on and them applied, and the
    line under the switch says which: distortion, colour fringes, light
    fall-off. Turning it off shows the photo as the sensor recorded it.
    A Sony ARW's are distortion and colour fringes only: its light
    fall-off table is not applied. Reset puts the switch back as the
    photo opened. A photo whose file carries none has the switch off and
    unavailable, with "This photo carries no lens data."
  - A Sony ARW opens with the corrections its camera had on. With all
    of them on it is as above. With only some (the camera's distortion
    correction off and its fringe correction on is common) the switch
    is mixed, and the line says so: "Corrects distortion and colour
    fringes. Only colour fringes are in use, as the camera had it." A
    press then turns all of the data on, and the next turns it off.
    With none on in the camera, the switch is off when the photo opens
    and the line ends "Not in use, as the camera had it."
  - The three sliders (−100..100) work on any photo, RAW or not, on top
    of the file's corrections when those are on. Distortion straightens
    lines that bow outwards (positive) or inwards (negative), and keeps
    the frame filled, so a strong setting loses a little at the edges.
    Vignetting lightens (positive) or darkens the corners. Color fringes
    moves red and blue apart from the centre outwards, one way or the
    other, to close the coloured edges a lens leaves near the corners.
  - The photo keeps its size. The corrections come before everything
    else: the crop, Straighten and Level, Rotate and Flip, the masks,
    the histogram, the pickers, previews and exports all see the
    corrected photo, and Straighten and the corrections are one
    resampling of the photo, not two. A crop and a mask stay where they
    were drawn on the frame when a correction changes, so the picture
    under them moves by as much as the correction does.
  - The section's eye shows the photo with no lens correction at all,
    the file's included.
  - Copy edits has a **Lens** group, copied by default.
- **Edge Fringing**: **Purple fringes** and **Green fringes** (0..100, off at
  0), each with its **hue** and **width** (degrees of hue: purple's from
  240 to 360, green's from 90 to 210; widths 10 to 120). They take out
  the purple (or blue) and green rims a lens leaves along bright,
  high-contrast edges anywhere in the frame, in front of and behind the
  plane of focus, which Color fringes in the Lens section cannot move.
  - Only colours within the hue range, and only within a few pixels of a
    strong edge (a step of about two stops or more), are touched: a
    fringe loses its colour toward the colour beside it that is not
    fringe (grey where there is none), its brightness kept. Everything
    else is left exactly as it was, so a purple flower keeps its colour,
    and so does the rim of a purple object large enough to fill the
    neighbourhood. A small object of a fringe's colour against a bright
    sky (a tiny purple flower, a few leaves) can lose some of its colour:
    narrow the hue range or lower the amount.
  - The hue ranges to start with are where fringes fall on real photos:
    purple 270..330, green 135..175, clear of blue skies and of
    foliage's yellow-greens. A blue fringe needs the purple hue moved
    down toward 255.
  - The reach is the same share of the photo at any size, so the working
    image, the picture at 100 %, previews and exports agree, and exports
    made a part at a time match the whole exactly.
  - The section's eye shows the photo without it (both amounts at 0);
    Reset puts the hue ranges back too. Masks have no Edge Fringing of their
    own. It is part of the **Lens** group for Copy edits and presets, and
    is read from and written to XMP sidecars (`crs:DefringePurple…`,
    `crs:DefringeGreen…`, approximately). On a device that cannot edit in
    the linear working space it does nothing.
- **Vignette** (Vignette, with its Midpoint, Roundness and Feather) and
  **Grain** (Grain, Grain size and Roughness), the Finish group's two
  tools, each with its own Reset and eye. Grain is the same on every render and
  export of a photo while its three sliders stay where they are; moving
  any of them, even by one, draws another pattern, which is the way to
  vary it. Grain size runs from the finest a pixel can hold to coarse
  grain that shows with the whole photo on screen (below about 30 the
  cells are smaller than a screen pixel there, and size shows as
  strength until you zoom in). Its size is a share of the frame, not a number of
  pixels: the same settings look the same across the picture on a small
  photo and a large one (a frame 8000 pixels wide is the measure, the
  photo's uncropped size counts, and a crop enlarges the grain with the
  picture). No cell is finer than a pixel, so on a small photo fine grain
  is fainter, as it would be in a large one made that small.
- **Local contrast** (Large details, Small details, Haze), **Sharpening**
  and **Denoise**.
- **Camera calibration** (RAW photos only, the last tool of Color): corrects
  the camera's own colour before any other edit. **Red hue**, **Red
  saturation**, **Green hue**, **Green saturation**, **Blue hue** and
  **Blue saturation** (each −100..100) move the red, green and blue
  primaries of the transform from the camera's colour to the working
  space: hue turns a primary up to 25° toward its neighbour (red toward
  yellow at +100, green toward cyan, blue toward magenta), saturation
  makes it up to twice or half as strong, and white stays white.
  **Shadows tint** (−100 green, +100 magenta) tints the deepest shadows,
  fading out by one stop below middle grey. Each slider is an ordinary
  Edit slider (keyboard, typed values, double-click to reset, one history
  step a change); the section has Reset and an eye like the others, and
  its own group in Copy edits and presets (copied by default). XMP
  sidecars carry it as `crs:RedHue` … `crs:BlueSaturation` and
  `crs:ShadowTint`, number for number (the same range and direction; the
  size of a shift at a given value is this app's own). Not on the 8-bit
  fallback.
- **Slider ranges.** Where a value past 100 means something the slider
  runs to 150, and 100 is no longer its end: Temperature and Tint run
  −200 to 200 (a camera's own presets reach that far); Contrast,
  Highlights, Shadows, Whites and Blacks run −150 to 150;
  Vibrance, Saturation, a band's Color by hue saturation, Large details
  and Small details −100 to 150 (−100 is grey, or the detail taken away
  exactly); Color by hue's hue and luminance and Color Grading's
  luminance and Balance −150 to 150; Haze −150 to 100 (100 takes away the
  whole haze it measures); Sharpen, Edges only, Denoise, Grain and Grain
  size 0 to 150. A mask's Temperature and Tint run −200 to 200, its
  Contrast, Highlights and Shadows −150 to 150, its Saturation and Large
  details −100 to 150, and
  its further adjustments as the photo's. The rest keep their ends, which
  are real ones: Exposure (±5 EV, a mask's ±4), Radius (pixels), Angle
  (degrees), Color denoise and Keep detail (0 to 100), Color Grading's hue
  (0 to 360), saturation (to the colour field's edge, 100) and Blending,
  the Vignette's amount (±100 takes the corners to black or white) and
  its Midpoint, Roundness and Feather, Roughness, and a mask's Amount and
  Feather. A typed value past the end is held to it. A camera's
  white-balance preset is its own Temperature and Tint wherever they are
  within ±200 (before, ±100 cut some off, most often Tungsten); past 200
  it is held there. On RAW files the Kelvin readout shows "—" where the
  body's fitted scale passes infinite Kelvin, which on most bodies is
  between about 100 and 150.
- Every group has a **Reset**. The sliders are Lopsy's: the name on the
  left, the track, then a value field that takes a typed number (↑ and ↓
  step it). A slider that runs both ways (Exposure, Contrast) or sets a
  place on a scale (a hue, the focal length, a mask's brightness or colour
  range, a spot's place) fills its track in blue from its default to the
  thumb, so a change shows at a glance; a change too small to clear the
  thumb shows none. A slider that adds an amount from its left end
  (Denoise, Sharpen, Radius, Grain, Feather) fills from that end to the
  thumb, so it never looks as if it could go below it; that a section's
  slider was changed shows in its value and the section's dot. Clicking the track moves the value to that
  point, and dragging follows the pointer; the arrow keys step it, Page
  Up and Page Down by a tenth of its range, Home and End go to its ends.
  Double-clicking the name resets it (on the track, the first click of
  the two also moves it there, a step of its own). Each change is one
  history step named after it ("Exposure +0.50"); a click or key that
  changes nothing makes none.
- **Crop** tool: drag the frame; **Aspect** Free, Original, 1 : 1,
  4 : 5, 8.5 : 11 (letter), 4 : 3, 5 : 7, 3 : 2, 16 : 9, 65 : 24
  (panorama) or **Custom**, made landscape or portrait; Reset, Done
  (Enter) or Cancel (Escape). Custom shows a width and a height box: a
  ratio typed there (whole numbers or decimals, a point or a comma; a
  whole ratio such as "16:9" or "65 x 24" typed in one box fills both)
  is taken as it is typed, each fitted into the crop as it was when the
  typing began. Each side must be above 0 and at most 10000, and the
  long side at most 10 times the short one; a ratio outside that is
  not taken, its box is marked and the reason shows under the options
  (and is read out). The width and height say which way up it is, and
  the landscape and portrait button swaps them. The ratios typed are
  remembered on this device (the last eight, newest first): Custom
  starts from the last one, or the first time from the crop's own shape
  in small numbers (4 : 3, not 640 : 480). It opens on Original, so a
  drag keeps the photo's shape until another is chosen (a crop already
  made in a fixed ratio opens on that one, one made at a Custom ratio
  remembered on this device opens on Custom with it, and one of any
  other shape on Free). The crop
  follows rotation and flips. These options
  sit at the bottom of the stage, and while Crop is open a fitted photo
  is fitted above them, so they do not hide its bottom edge (when a
  zoomed photo would put that edge under them, they go to the top). Their
  grip has a column of its own at their left: dragging it puts them
  anywhere on the photo, and clicking it sends them to the top or the
  bottom. The next crop on this device opens with them where they were
  put, in the same corner when the window is another size, and the photo
  at its usual size. The Left, Top, Width and Height fields are in the
  photo's own pixels, whatever size it is being edited at: what the crop
  is at full size (on a photo larger than the GPU, its own size, which a
  tiled export makes; the reduced image it is edited at is not counted).
  Where the photo is still on its working image (a phone-sized window,
  a photo larger than the GPU, the first moment after opening), a crop
  small enough to be shown, once applied, at 50 % of its own size
  or closer starts the full resolution loading while it is still being
  drawn ("Loading full resolution…"), so applying it usually shows it
  sharp at once; if it has not come yet, the crop shows at its final size
  from the working image until it does. Cancel leaves the photo as it
  was (a full resolution that has come stays).
- **Mask** (its own panel, from the rail): up to eight masks, each
  made of up to eight components of five kinds: **Linear** (a gradient
  across the photo), **Radial** (an ellipse), **Brush** (painted on the
  photo; at most three in a mask), **Brightness range** (everything as
  bright as what is clicked) and **Color range** (everything the colour
  of what is clicked). Each mask is a section, as the Edit panel's are:
  its name ("Mask 1" until it has its own) opens and folds it, a pencil
  beside the name renames it (Enter or leaving the field keeps the name,
  an empty one goes back to "Mask 1"; Escape keeps the old one), and at
  the right of the heading are Delete
  and its eye; a dot after the name says its adjustments are in use. One
  is open at a time, and the open one is the selected one. Inside, in
  order:
  - Its components' kinds in a line ("Radial, Brush", or "4
    components" when they would not fit) and **Invert** (a toggle: the
    adjustments go to the rest of the photo).
  - The list of its components, one row each: the kind's icon and name
    (a second of a kind is numbered, "Brush 2"), which selects it; for
    every row but the first, how it combines with those above it, a menu
    of **Add** (its part is added), **Subtract** (its part is taken
    away) and **Intersect** (only where both are is kept); and Remove.
    The selected row is filled. Under the list, **Add to mask**, a menu
    of the five kinds; it is held at eight components, and Brush in it
    at three brushes, each saying why. A new component combines by Add
    and is selected; opening a mask selects its last; removing the
    selected one selects the one after it (or before). Adding, changing
    how one combines and removing are each one history step ("Mask 1:
    add brush", "Mask 1: brush subtracts", "Mask 1: remove brush").
    Removing the first leaves the next one starting the mask; with none
    left the list says "Nothing yet: add a component" and the mask
    covers nothing (with Invert, the whole photo).
  - The selected component's controls. For a gradient or an ellipse,
    **Position**, closed at first, which opens to its shape sliders,
    and its handles on the photo. For a brush: **Size** (its width, in
    percent of the photo's long edge), **Feather**, **Flow** (how much
    one stroke lays down; going over a place again in another stroke
    builds it up), **Erase** (a toggle: strokes take the brush's part
    away), **Follow edges** (a toggle: each stroke keeps to what looks
    like the photo under the brush's centre, below) and **Clear strokes**
    (every stroke of that brush gone, as one step), with a line of help.
    The brush's settings are the tool's, kept on this device, not part
    of the edit; each stroke keeps what it was painted with, Follow
    edges included. For a brightness range, **Pick from photo** (a
    toggle), **From** and **To** (the brightness it covers, 0 black to
    100 white; From is never above To, so moving one past the other
    takes the other along), **Softness** (how far past them it fades
    out) and **Smoothness** (below); for a colour range, Pick from
    photo, a swatch of its colour (at one lightness), **Hue**,
    **Saturation**, **Range** (how near a colour must be), **Softness**
    and **Smoothness**.
  - **Amount** and its own Exposure, Contrast, Highlights, Shadows,
    Temperature, Tint and Saturation (worked out as the photo's own
    sliders are, so a mask's Temperature or Exposure moves as far as the
    photo's does), and at the bottom **Add adjustment**, as Lopsy's
    adjustments have. It gives the mask a further adjustment of its own,
    any of the Edit panel's other tools: **Whites & blacks**,
    **Curves**, **Local contrast**, **Vibrance**, **Color by hue**,
    **Color curves**, **Color grading**, **Sharpening**, **Denoise**,
    **Vignette** and **Grain**,
    each with the controls it has in the Edit panel (the curve editor,
    the tabs, the colour field), for that mask alone. They show in the
    Edit panel's order, each under its name. A further adjustment is
    drawn as the mask's own layer: the photo with all its other edits is
    run through the mask's settings and laid over the photo with the
    mask as its opacity, in previews and exports alike. So a mask's
    noise reduction and local contrast work on the edited photo, after
    tone and colour. The × beside an adjustment's name takes it off the
    mask again (back to its defaults, as one step), and a mask that is
    using one shows it when the panel opens. Sharpening and noise
    reduction of a mask wait while a slider is dragged, as the photo's
    own do; its local contrast stays on.

  The components are combined in order into one mask; Invert and Amount
  then apply to the whole of it, and its adjustments and further
  adjustments go through the whole. The **eye** shows the photo without
  that mask and changes nothing in the edit, as a section's does
  ("Without Mask 1"). With no mask yet, the middle of the panel has one
  button, **Add a mask**. A bar at the foot of the panel stays in place
  while the masks scroll: **New mask** (a menu: Linear, Radial, Brush,
  Brightness range, Color range: a mask of that one component) and
  **Duplicate mask** (a copy of the open one, in the same place, with
  its components, strokes, adjustments, Amount and Invert).

  Handles on the image move the selected gradient or ellipse, resize
  it, turn it and set its feather; each drag or slider release is one
  history step ("Mask: move"). A brush is painted on the photo with the
  pointer: a mouse's button, a pen (its pressure makes the stroke
  thinner and thicker) or one finger. A ring shows the brush at the
  size it paints, with a dashed ring where its feather starts, and at
  the photo's middle while Size or Feather is dragged. Holding Alt as a
  stroke starts erases with it (or paints, with Erase on), holding Space
  drags the photo instead, a second finger stops the stroke and
  pinches, and Escape drops the stroke being painted. Each stroke is one
  history step ("Mask 1: brush stroke", "Mask 1: erase stroke"). A brush
  holds 300 strokes; past that a note says so and the stroke does not
  start. **[** and **]** make the brush smaller and larger. A range is
  picked from the photo: adding one turns its picker on, as Pick from
  photo does ("Click what the mask should cover · Esc to cancel"), and a
  click on the photo then sets the range from a small patch there, as
  one history step ("Mask 1: pick brightness", "Mask 1: pick color"): a
  brightness range 8 either side of the brightness clicked, a colour
  range the hue and saturation clicked, keeping its Range and Softness.
  Escape, another component or mask, or closing the panel turns the
  picker off, and while it is on a click does not paint or drag the
  photo. Each release of a range slider is one history step ("Mask 1
  brightness: from 40"). A range is measured on the photo as it was
  shot, before any edit, so no slider, the photo's or the mask's own,
  moves what it covers; rotating, flipping, straightening and cropping
  take it with the photo. A colour range compares colour apart from
  brightness, so a surface matches itself in light and in shade; the
  deepest shadows count as grey, whatever their noise. A Brightness
  range that intersects is how a colour range is kept to the light or
  the dark. At Smoothness 0 (where a range starts) it is worked out
  pixel by pixel, as before Smoothness, so noise in the photo can take
  single pixels in and out of it. Smoothness evens the range out over
  the parts of the photo that look alike (an edge-preserving filter on
  the photo before any edit): the speckle becomes one even value, while
  across an edge, where the photo changes, nothing is averaged, so a
  hard edge stays hard and in place (within a pixel). Its reach is a
  share of the photo's long edge, so the mask looks the same on screen,
  at full size, in the detail view and in an export, tiles included;
  more Smoothness also evens out larger differences. Each release is
  one history step ("Mask 1 brightness: smoothness 40").

  A stroke painted with **Follow edges** on lays itself down only on
  what looks like the photo (as shot, before any edit) under the
  brush's centre as it passes: painting a sky with a wide brush stops
  at a roof's edge, whatever the brush's size, and an erase stroke with
  it takes the mask away only from its own side. Where the brush's
  centre crosses the edge, the stroke goes over with it. A stroke
  painted without it is unchanged, and so is every stroke painted
  before Follow edges existed. Both work the same on the 8-bit
  fallback.

  Painting and picking are for the pointer. From the keyboard, every
  control in the panel works (the lists, the menus, the sliders): a
  brush's strokes are taken away with Undo, Clear strokes or Remove, a
  range is set by its sliders, and a gradient or an ellipse is placed by
  its Position sliders. The selected mask shows in red on screen (never
  in exports, previews or the histogram) while its shape changes (a
  stroke being painted or a range slider dragged too) and for a second
  after, and for a second after it is added, chosen, inverted or
  picked, after a component is added, removed or combined another way,
  or when its eye is turned back on; it hides while its Amount or an
  adjustment slider is dragged. **O** (Show mask) keeps it shown the
  rest of the time too; the panel has no button for it. The recipe
  stores masks as `areas`, on the unrotated photo, so they follow
  rotation, flips, straightening and the crop.

- **Spot fixes** (its own panel, from the rail, or **H**, which again goes back to the Edit panel): dust,
  blemishes and small things removed, as part of the edit. A click on
  the photo fixes a circle there, at the tool's **Size**; a drag paints
  over a longer shape (a hair, a wire), drawn as it is painted. The
  engine then chooses where the patch comes from: of the places a few
  radii around it, the one whose surroundings best match the spot's,
  kept clear of the spot itself and inside the photo, measured on the
  photo before any edit. Each placement is one history step ("Spot fix:
  heal", "Spot fix: clone"). **Heal** takes the source's texture and
  blends it into the light and colour round the spot (the difference
  between the two surroundings is carried smoothly across it, so no
  edge shows); **Clone** copies the source as it is. Feather softens
  the edge, Opacity lets some of the spot show through.

  While the panel is open the selected spot shows on the photo: a solid
  outline where it fixes and a dashed one where its source is, joined
  by a line, in the accent colour. The other spots are not drawn, but a
  press inside one still selects it. Outlines are drawn on the stage
  only, never in a preview or an export. A drag on either outline of
  the selected spot moves that end: the spot with its source left where
  it was ("Spot fix: move"), or the source alone ("Spot fix: move
  source"). Moving a spot or its source is for the pointer: there is no
  field or key for it. **Delete** (or Backspace) on a focused row
  removes its spot ("Spot fix: delete") and Escape there selects none;
  **[** and **]** make the next spot smaller and larger (a quarter at a
  press), and the tool's ring shows the size it places.

  The panel fills the column under the histogram. Its heading, **Spot
  fixes**, does not fold: it has **Delete every spot fix** (one step)
  and the eye (the photo without its spot fixes, "Without Spot fixes",
  the edit unchanged), and a dot while the photo has a spot fix. With no
  spot it says, in the middle of the panel, "Click the photo to add a
  spot." ("Tap" on a touch screen). Then the spots, one row each in the
  order they were placed, built as a mask's row is: an arrow that
  unfolds it, its name with what it is after it in muted words ("Spot 1
  Heal", "Clone", "Heal, brushed"; read as "Spot 1, Heal"), and a trash
  at the right that deletes it. A new spot is the last row, selected;
  the selected row's heading is filled. Rows start folded, and any
  number can be unfolded; unfolding a row selects its spot, and folding
  the selected one selects none. An unfolded row holds its spot's
  **Heal** and **Clone**, **Size** (the diameter in percent of the
  photo's long edge), **Feather** and **Opacity** (one step each, "Spot
  2: size"); a change there is also the next spot's (kept on this
  device). A photo holds 200 spot fixes, and a line at the foot says so
  when it is full (a placement then says why it does not happen).
  Painting is for the pointer; a phone's finger places and paints too.

  Spot fixes are the first thing done to the photo, before noise
  reduction, tone and every other edit (with the working space, on the
  scene's linear light, right after the RAW step), so every later
  setting sees the fixed photo; spots overlap in the order they were
  placed, each taking its source from the photo before any spot. The
  recipe stores them as `spots`, on the unrotated photo, so they follow
  rotation, flips, straightening, perspective, lens corrections and the
  crop. A spot whose source lies outside the crop takes the crop's edge
  pixels there: move the source back in. Previews, exports, exports made
  in tiles (each tile's apron holds every spot's source and
  surroundings) and the zoomed-in detail of a photo larger than the GPU
  all carry them. On the 8-bit fallback (no float textures) they work
  the same on the encoded picture. Not in Lightroom's XMP sidecars.

## Export

- **Export…** (header, tile menu)## Export

- **Export…** (header, tile menu): the selected photos' versions, or in
  the Edit view the one being edited, rendered by the engine at full
  quality.
- **The dialog**: what the export will look like on the left, its choices
  on the right in six tabs under the presets, as Settings has its
  sections: **File** (the file type and its colours), **Size** (and
  sharpening for what the file is for), **Border**, **Watermark**,
  **Details** (the details kept in the file) and **Save to** (where it
  goes, its folder or zip name, and the file names). One tab
  shows at a time, and each keeps what was typed in it. On a phone the
  preview is a band above the tabs and the dialog scrolls as a whole; on
  a phone on its side the preview stands beside the choices, which
  scroll by themselves under the tabs. It opens on the choices of the
  last export made on this device (file type, size, sharpening, border,
  watermark, details, names, and where it went), and on the defaults the
  first time. When
  they are the last export's, a line under the presets says so ("These
  are your last export's choices.") until a preset or the defaults
  replace them. A preset replaces them all, and **Start from the
  defaults** beside that line (shown whenever the choices are not the
  defaults) goes back to them, keeping the Creator and Copyright typed,
  and a watermark's text (turned off).
  Keeping the location is never remembered: Remove location is on again
  each time the dialog opens.
- **Preview**: one photo drawn by the engine exactly as the export draws
  it (the same shader, from the working-size image), with its fixed size,
  border, film edge and watermark. It is drawn again a moment after a
  choice that changes the picture (size, border, watermark, sharpening);
  file type, quality, colours and names draw nothing. Until the first drawing comes the photo's stored
  preview stands in, dimmed. It shows the picture and its frame in sRGB,
  not the file type's compression, colour space or HDR. With several
  photos their thumbnails lie along the foot of the preview's stage and
  choose the one shown (one Tab stop; the arrow keys move through it; a
  ring round the one shown, and no tick, since all are exported). Only
  the thumbnails in or near the strip's view are read, and the strip
  holds the first 200: past them it says "and 1,800 more". A dark bar under
  the stage says how many files the export makes ("3 exports") and, on
  its right, the sizes they will be in pixels, each different size once
  with a bar between ("1080 × 1350", or "6000 × 4000 | 4000 × 6000";
  past three, how many more). The shown photo's size is the engine's
  own; the others' are worked out from each photo's size as edited. The
  shown file's size is said to screen readers once it has settled.
- **100 %** (a toggle at the end of the preview's bar, "Show at 100 %"):
  a part of the photo, from its middle, at the file's own pixels, one
  file pixel to one screen pixel, as large as the stage and never
  enlarged, without its border; sharpened and watermarked exactly as the
  file is. This is where output sharpening is judged: its strength is
  set in pixels of the file, so the fitted preview shows it only when
  the file is no larger than the preview. Off is the fitted view. For a
  file larger than the working image the photo's full size is loaded
  first, which takes as long as an export of it does. It is not
  remembered.
- **Colours the file cannot hold** (the other toggle in the bar, "Show
  colours outside sRGB", "outside Display P3" or "outside Adobe RGB
  (1998) compatible", following the Colours chosen): the preview shows in a flat grey every colour of the picture
  that the file's colour space cannot hold, as the clipping warnings
  mark what clips, and a screen reader is told that it is showing. A
  colour is marked when the export would have to bring it inside the
  space: more saturated than its primaries, or brighter than the space
  can make that colour (so a bright tinted highlight that clips is
  marked under either space, as the highlight warning marks it). It is a
  view only: never in a file, never part of a preset, off each time the
  dialog opens. It is not offered for a Rec. 2020 file, the HDR PNG
  included (the editor works in Rec. 2020, which holds every colour it
  shows), for a ProPhoto file (which holds all of Rec. 2020), or on a
  GPU without float targets, where the picture is
  already sRGB; the button says why. This is a first step toward soft
  proofing: it is not a proof against a printer's profile, and it is in
  the Export dialog only, not the Edit view.
- **File type**: JPEG with **Quality**, PNG 16-bit or 8-bit, WebP with
  **Quality**, or TIFF 16-bit (full size, no EXIF). **Colours**: sRGB or Display P3 for every
  file; **Adobe RGB (1998) compatible** for print, in JPEG, PNG (8 or
  16 bits) and TIFF but not WebP; and Rec. 2020 and **ProPhoto (ROMM
  RGB)** for a 16-bit one only (TIFF, or a 16-bit PNG at its original
  size; they are not offered for a PNG at another size or with a fixed
  size, and a choice of one falls back to sRGB when the size changes).
  A line under Colours says why: for an 8-bit file, that ProPhoto and
  Rec. 2020 spread their steps so wide that 8 bits band in smooth skies
  and skin; for a print space, what it is for. Each file's pixels are
  rendered straight into the space chosen, and every file says which
  space it is in: an ICC profile (and for a Display P3 or Rec. 2020 PNG
  a `cICP` chunk), or the `sRGB` chunk for an sRGB PNG. The print
  spaces' profiles are named "Adobe RGB (1998) compatible" (Adobe RGB
  (1998)'s primaries, D65 white and pure 563/256 curve) and "ROMM RGB
  (ProPhoto compatible)" (ROMM RGB's primaries, D50 white and 1.8 curve
  with its linear toe; the editor's D65 white is adapted to D50). An
  8-bit Adobe RGB file is drawn by the engine for that space on an
  sRGB-tagged canvas, and the browser's own sRGB tag (Chromium tags every
  JPEG) is replaced by the file's profile. On a GPU without float
  targets, where the picture is sRGB, a Display P3 or Rec. 2020 file
  holds the same sRGB colours converted to its space, so it looks the
  same as the sRGB file in other software; the print spaces need a GPU
  with float targets (the working space), and without one the export
  says so. Tiled exports of large photos make them as they make the
  others.
- **WebP**: an 8-bit file encoded by the browser, in sRGB or Display P3,
  tagged with the ICC profile of its space (sRGB included) and carrying
  EXIF as the other formats do. A WebP is at most 16,383 pixels on each
  side: a fixed size larger than that cannot be exported (said under
  Size), and a photo that would come out larger is refused with a
  sentence giving its size. Where the browser cannot write WebP files
  (Safari today), WebP is not offered and a line under the file types
  says why ("WebP is not offered: this browser cannot write WebP
  files."). Choices that ask for it there, from the last export or a
  preset, cannot be exported until another file type is chosen: the
  File tab says so. The app never writes another format in its place.
  The browser's WebP encoder is slow on large pictures: fifty full-size
  photos took about six times as long as JPEG (3.2 s a photo against
  0.5 s, measured on an M-series GPU), for a zip a fifth smaller.
- **HDR files**, offered whatever the display (a file can be HDR even if
  this screen is not), under their own heading in File type, each with a
  line saying what it is:
  - **HDR JPEG (gain map)**: an ordinary sRGB JPEG, the same picture as
    the JPEG export at the same size and quality (its base is that
    export), carrying a half-size gain map
    (ISO 21496-1, with the Ultra HDR metadata). The map has a gain for
    each colour channel, so the HDR rendition carries the HDR picture's
    colour as well as its brightness: a deep blue sky the ordinary
    picture pales comes back as the HDR view shows it, not as the pale
    blue made brighter. The map is encoded by the engine with its three
    channels at full resolution, so hard edges between colours (a red
    tower against blue sky) carry no colour fringe. It is designed to
    open as an ordinary photo everywhere and with its highlights and
    colour in HDR in Chrome, Edge, Safari 26 and on Android; macOS 15
    (ImageIO and Core Image) and Chromium rebuild the HDR picture from it
    within about 1.5 % per channel, measured. Firefox and SDR displays
    show the ordinary picture. **Quality** applies to both pictures.
  - **HDR PNG (16-bit, PQ)**: 16-bit Rec. 2020 with the BT.2100 PQ curve
    (`cICP`, with mastering and light-level chunks), SDR white at 203
    cd/m², made for HDR viewers such as Safari 26. No quality setting.
  Both hold highlights up to four times SDR white (two stops), the same
  peak the HDR view shows. They take the Size choices as JPEG does,
  smaller but never larger than the photo: at a smaller size the engine
  reduces the HDR picture before its output step, and the gain map is
  worked out against the engine's own sRGB picture at that size, which is
  within one 8-bit step of the base on average. Neither
  has a colour choice (the Colours field says what each is). A photo
  with nothing brighter than white still exports; its file simply has no
  headroom. They keep EXIF as the other formats do, and batch exports and
  ZIPs work with them. They need floating-point rendering: on the 8-bit
  fallback the dialog says they are not available, and why. A file that
  cannot be made (a very large photo can need more memory than the
  browser allows) fails with a message saying so, in the dialog and in a
  toast. A border with a film edge does not change the gain map's
  headroom: the frame's soft edge is the same in both pictures.
  **Unverified by a person on an HDR display**: whether Chrome, Edge,
  Safari and Android show the gain-map JPEG's colour in HDR on screen,
  and whether Safari and Lightroom show the PQ PNG in HDR; Apple's
  ImageIO and Core Image, and Chromium's canvas, read the map back
  (plan decisions 15 and 118 to 125).
- **Size**: original, or by long edge, short edge or megapixels, with
  **Don't enlarge** on by default. TIFF is always the full size. The HDR
  files are never enlarged: Don't enlarge is not offered for them, and a
  photo smaller than the size asked for is made at its own size. When a
  photo chosen is larger than this device's GPU can edit and the size
  asked for would need more, a line under Size says so: where the GPU
  renders in floating point, that it is exported a part at a time, at
  its full size when that is the size asked for (an HDR file smaller
  than its own size is made at most the largest size the device can
  edit, which the line gives); on a GPU without float targets, the
  largest size this device can export of it (several photos: how many,
  and the long edge they stop at), at which each is then made, a crop
  smaller in proportion, in every format (with enlarging allowed, a
  larger size is enlarged from it).
- **Sharpen for** (in Size, under the size choices): Off (the default),
  **Screen**, **Matte paper** or **Glossy paper**, and when it is on an
  **Amount**: Low, Standard or High (a kind chosen from Off starts at
  Standard). The engine sharpens the file at its exported size, after
  the resize, so the same choice suits a 1080-pixel file and a full-size
  one; paper takes more than a screen and matte more than glossy, with a
  wider radius (the paper settings suit a print at roughly 240 to 360
  pixels per inch). Only the photo is sharpened, never its border. Every
  file type takes it, the HDR ones too (an HDR file's highlights are
  sharpened as gently as its midtones). A photo exported a part at a
  time at its own size is sharpened exactly as a whole one. Where this
  device's graphics must hand the picture to the browser to resize (a
  photo exported a part at a time at another size than its own, or a
  file larger than the device can draw), sharpening is left out and a
  message says so afterwards.
- **Fixed size** (the last choice in Size): a width and height in pixels
  for the file, from 16 to 30,000 a side, with the photo fitted inside,
  never cropped, in the middle of a **Background** colour. Four shapes
  set a size in one go: Square 1080 × 1080, Portrait 4:5 1080 × 1350,
  Story 9:16 1080 × 1920, Landscape 16:9 1920 × 1080; typing a size makes
  it "Your own size". **Don't enlarge** (on by default) leaves a photo
  smaller than the size at its own size, with more background round it.
  The other Size choices do not apply while a fixed size is set. A TIFF
  is always the photo's full size, so choosing TIFF takes the fixed size
  away; an HDR file is never enlarged; a PNG at a fixed size (as at any
  size but the original) is written in 8 bits, and the dialog says so.
- **Border**: off, or a border round the photo of a **Width** measured
  as a percentage of the photo's shorter side (the default, 4 %, which
  keeps borders in proportion across photos of different sizes) or in
  pixels of the exported file, with a **Border colour**, and an **Outer
  corner radius** and **Inner corner radius** in the same unit. Without a fixed
  size the border adds to the photo's size; with one, the photo and its
  border together are fitted inside the fixed size, the background
  round them. Outside rounded outer corners the file shows the
  background colour (**Behind the rounded corners**, when there is no
  fixed size; with one, a line says it is the Background chosen in
  Size); files are never transparent. A colour is set with the
  browser's picker, as text (`#rrggbb`, or `#rgb`), or with a White,
  Black or Film black button.
- **Film edge** (in Border): the photo's edge drawn as the edge of a
  35 mm negative's frame, after scans of negatives and contact sheets:
  a little soft (more in some places than others), nearly but not quite
  straight, with small rounded corners that are not all alike, in dark
  film that is not perfectly even. It is subtle on purpose. The edge lies
  just inside the photo, so the photo gives up a sliver at each side
  (under one per cent of its shorter side), and no light of the picture
  shows in the border. Turning it on makes a white border film black
  (#0b0b0c), and off again white; a colour chosen by hand is kept. No
  perforations, edge printing or maker's name. Each photo has its own
  edge, the same in its preview and its export.
- **Watermark** (its own tab): **Add a watermark**, then one line of
  **Text** (a name or a copyright line, up to 200 characters), **Font**
  (Inter, or Monospace: this device's own monospace face, so its look
  can differ between devices), **Size** (1 to 20 % of the photo's short
  edge), **Opacity** (5 to 100 %), **Colour** (white or black),
  **Position** (nine places in a 3 × 3 grid: one Tab stop, the arrow
  keys move through them in reading order) and **Margin** (0 to 20 % of
  the short edge). Size and margin are shares of the photo, so photos of
  different sizes get the same mark. A line too long for the photo is
  set smaller to fit. The engine draws it on the photo, inside any
  border, in every file type, and the preview shows it. While the box
  is off the other controls keep their values; ticked with no text,
  nothing is added and a line says "Type the text to add." The text is
  kept with the last export's choices on this device and in a saved
  preset, as Creator and Copyright are. Text only: no image or logo.
- **What a border or fixed size costs**: the photo inside is the same
  render as an export without one at that size. The frame is drawn by the
  engine in the file's own colour space (a white border is exactly white
  in sRGB, Display P3, Rec. 2020 and in an HDR file, where it is SDR
  white), in every file type. A photo larger than this device's graphics
  can edit, with a border at more than the size they hold it at, is
  exported from that size, not a part at a time: the dialog says so
  under Size, and a message says so afterwards. A file larger than the
  device can draw at all is refused with a sentence.
- **Choices that cannot be exported** (a border too wide for a fixed
  size, a size outside what a file can be, a TIFF or an HDR file this
  device cannot make, a WebP this browser cannot write) are said in the tab whose controls fix them, which
  is marked with a dot after its name (and "cannot be exported yet" for
  a screen reader); the button is off, **Can't export yet: see Size**
  right beside it goes to that tab and puts focus on the sentence that
  says why, as does a press on the button itself; a screen reader is
  told whichever tab is open; and when it is the size or border that
  cannot be made, the preview shows no picture, with that same sentence
  in its place. A location that will
  be kept is said the same way (a dot on Details, **Location will be
  kept: see Details** by the button) without stopping the export.
- **Details in the file**: all (with **Remove location**, on by default;
  "Location will be kept" shows when it is off), copyright and contact
  only, or none; Creator and Copyright fields.
- **File names**: a template with `{name}` `{date}` `{seq}` `{seq:3}`
  `{title}` `{version}` `{camera}`, and under it the name the shown
  photo's file will have.
- **Where it goes** is the button that starts the export: it says
  **Save to Google Drive** (or "Save to your library"), and the arrow
  beside it opens a menu of the three ways: Save to Google Drive (the
  library's `Exports/` folder), **Save and download** (that folder, and
  this computer's downloads), **Download only**. Choosing one changes
  what the button says and does; pressing the button starts it. The
  dialog opens on the way chosen last on this device. The Save to tab
  says where the export will go, and holds its name (the folder's, the
  zip's, or both) and the file names.
- **Downloads**: one photo downloads as its file. Several download as
  **one zip** (stored, not compressed: photos do not compress), or with
  **Download as one zip** off, each as its own file, handed to the
  browser a fifth of a second apart once all are made (a browser asks
  once whether the site may download several files; the dialog says so
  beside the choice). The zip is built in
  the browser as each photo is made; Google Drive's API has no call that
  zips files, so nothing is asked of Drive for it. A download estimated
  at a gigabyte or more is written straight to a file the person chooses
  (the browser's own save dialog, from the click that starts the export,
  in browsers that offer it: Chrome and Edge), photo by photo, so it is
  never held in memory; the dialog says so beforehand, and closing the
  browser's dialog starts nothing. Elsewhere, and below that size, the
  zip is handed to the browser's downloads when it is whole. A download
  held in memory that way is capped at about 1 GB or 200 files: the
  photo that would pass the cap and the rest are not made, and say
  "This browser can download up to about 1 GB at once. Choose fewer
  photos, or save to the library." Archives past 4 GB or 65,535 files
  are written as ZIP64. A zip that cannot be written (a full disk, say)
  fails none of the photos already saved to the library; a download-only
  export stops there. A stopped export leaves no zip and downloads
  nothing. The next photo renders while the last is uploaded and
  zipped, and a large file's zip checksum is worked out off the page.
- **Export presets**: the three a library starts with and the user's
  own in one list, saved, renamed and deleted from the dialog; a saved
  preset keeps every choice above, fixed size, border, sharpening and
  watermark included (where it goes is not part of a preset).
- **After an export into the library** (Google Drive): **Show in Drive**
  opens the export's folder, and **Copy share link** shares that folder
  with anyone who has the link, only after a confirmation that says
  exactly that.
- Progress: a bar filled by the photos done, with a moving stripe while
  one renders (a full-size RAW can take a while), full when finished, and
  then a sentence saying what was done and where to look: "Exported 3
  photos to Photonamous › Exports › Trip in Google Drive, and downloaded
  as Trip.zip." Under it, for a library in Google Drive, **Show in
  Drive** and **Copy share link** (as in the sync panel). **New export**
  goes back to the choices as they were, for the same photos another
  way; **Done** closes.
- **Photos that fail** do not stop the rest: the sentence counts them
  ("Exported 49 photos … 1 failed."), and under it each different reason
  is listed with the photos it stopped, by file name (three names, then
  how many more).
- **Stop export**, while one runs, ends it after the photo being made:
  the photos already saved to the library stay in their folder, nothing
  is downloaded, the bar stays where it stopped, and the dialog says so
  ("Export stopped: 6 of 50 photos were saved to Exports › Trip in your
  library. Nothing was downloaded."). The photos not made are not counted
  as failures. The sync panel says "(stopped)".
- An export can **keep going in the background** while the user goes on;
  opening the dialog again shows it, with Stop, and says how it ended in
  the same words as if it had stayed open. While the dialog is closed the
  status bar says how far it has got ("Exporting 12 of 50…", "Exporting 1
  photo…" for one), with a small bar filled by the photos done, and then
  how it ended, short: "Exported 50 photos", "Exported 48 of 50, 2
  failed", "Export failed", "Export stopped, 6 of 50 saved" or "Export
  stopped, nothing downloaded". The note is a button that opens the
  dialog on that export (with Stop while it runs, with its result once
  it has ended), and a phone, which has no status bar, shows it in the
  header. An export that ended well puts its note away after ten seconds
  in view (not while the pointer or focus is on it); one that failed or
  was stopped keeps it until the dialog has shown the result or the note
  is put away with its cross. The dialog opens on that result until then,
  from the note or from Export, and starts clean once it has been seen.
  A screen reader hears the end once, from the note, when the dialog is
  closed; the dialog says the start. Closing or reloading the page while
  an export runs asks first, as it does during an import.
- Photos are exported one after another. Fifty are the size the tests
  hold: `e2e/export-batch.spec.ts` and `export-batch.drive.spec.ts`
  (every file there, once, at its size; one refused by Drive; stopped;
  in the background).
- **Save XMP sidecars** (the grid toolbar's More menu, or ⇧⌘X in the
  grid and the Single view) hands the selected photos' sidecars to the
  browser's downloads, for moving to other software: one `.xmp` per
  photo, named `<base name>.xmp` (`<file name>.xmp` when two photos
  share a base name, as a RAW+JPEG pair does), with the stars, label,
  keywords, title, caption and the shown version's edits as `crs:`
  settings. More than twenty go into one zip, `XMP sidecars.zip`, made
  as each is written. A message then says how many were saved and what
  other editors do not get ("Other editors read the stars, label,
  keywords, title, caption and the basic edits, approximately. Masks,
  and the edits they have no setting for, come back only in
  Photonamous."). A RAW photo opened in the Edit view on this page
  writes its white balance in Kelvin, through its camera's own scale;
  another RAW's says As Shot.

## Lopsy round trips

Photonamous and Lopsy talk over `window.postMessage` (`packages/handoff`); Lopsy
never talks to Google. Lopsy's side is in `apps/lopsy-web/FEATURES.md`
(Photonamous Round Trip).

- **Edit in Lopsy** (grid toolbar, tile menu, Single view, Edit view):
  opens Lopsy in its tab (`lopsy-editor`)
  from the click or key press. A photo goes as
  its developed full-size 16-bit PNG with its source (library, asset,
  version, recipe hash) and a camera summary; a Lopsy document goes as its
  `.lopsy` with the file's current revision (read until stable). In Single
  view a document's button is **Open in Lopsy**, beside Edit, which edits
  its flattened render here (see the Edit view).
- **A photo larger than Lopsy can open on this device** is not handed
  over. Lopsy keeps each layer as one image on the same GPU, so a photo
  whose long edge is larger than this device's graphics can edit (the
  limit the Edit view's line under the view bar names) would not open
  there. Edit in Lopsy is then shown as unavailable on every surface: in
  the grid toolbar's More menu and the tile menu the item is off with the
  reason as its hint, and in the Single view and the Edit view's rail
  the button is drawn off but stays focusable, with the reason as its
  tooltip and its description for screen readers; pressing it does
  nothing. The reason reads "This photo is 17504 × 3440 pixels, larger
  than Lopsy can open on this device (16382 on a side)." A photo whose
  size or GPU limit is unknown is offered as usual, and a Lopsy
  document's **Open in Lopsy** is unaffected.
- **Save to Photonamous** (in Lopsy): the `.lopsy` and a flattened 16-bit
  PNG come back and are stored in `Lopsy documents/` as a document
  asset, stacked behind the photo it was made from, with previews. Saving
  again updates the same document in place; if it changed elsewhere since
  Lopsy opened it, the save becomes a copy ("<name> 2"). A toast reports
  each save. A save lands whole or not at all: a new document whose
  render or library entry cannot be stored has its files trashed again
  and Lopsy is told the save failed. On an update the `.lopsy` is written
  first; a render that still cannot be written after two retries leaves
  the document saved, and the toast adds that its picture could not be
  updated, so editing and exports here show the save before until the
  next save.
- **Add to Photonamous** (Lopsy's File menu) and saves from a Lopsy tab
  whose Photonamous tab is gone open Photonamous at `?receive=<id>`, which stores
  the save and says so in a toast. A save that names no photo or document
  of this library (Add to Photonamous, or one from another library) is
  stored only when the user agrees: a toast that stays asks "Lopsy sent
  “<name>”. Add it to the library?" with **Add to library**; dismissing it
  declines, the toast says "Not added to the library: <name>" and Lopsy is
  told. A save's `.lopsy` and render may be at most 512 MB each.
- **Grade in Photonamous** (Lopsy's Layer menu and layer right-click
  menu): opens Photonamous at `?grade=<id>`, straight into the Edit view on
  that layer with no library or start screen. The layer arrives at
  16 bits with its transparency, and is edited with the non-RAW pipeline.
  Each grade has a tab of its own. **Done** sends the full-size 16-bit PNG
  and the recipe (its values by path, brush strokes encoded, as the library
  stores them) back, and the tab closes; **Cancel** sends nothing. The
  answer is checked with Lopsy's own parser before it is sent. A render
  Lopsy would refuse (the wrong size, over 1 GB) is reported to Lopsy as a
  failure and the tab stays open to say so; a recipe over 128 KB (a great
  many painted strokes) sends nothing and says so, and the Edit view stays
  for fewer strokes and Done again.

## Privacy Policy and Terms

- **Privacy Policy** (`/privacy`) and **Terms of Service** (`/terms`) are
  pages of their own, not screens of the app: plain HTML with no script,
  so they can be read with scripting off and by Google's review of the
  sign-in. Each has the way back to the app and a link to the other, a
  skip link, and the shared tokens and fonts; they reflow to a phone and
  print in black on white.
- The Privacy Policy says what the app does with Google data under four
  headings (what it can access, what it does with it, where it is stored,
  who it is shared with), names Google Analytics and Cloudflare, and says
  how to remove everything. The Terms are short: free, as is, no
  liability for lost data, the user's files are theirs.
- The service worker leaves both to the network. They are not in the
  offline shell, so a change to their words is not a new version of the
  app, and offline they fail as any page does.

## Errors

- If the app stops rendering, it shows **Something went wrong** with
  **Reload** instead of a blank page; the library is saved as it changes.

## Devices, offline, sync and settings

- **Setting up your library.** A device that opens a library for the
  first time reads it from storage after the window opens. Until that
  first sync has finished, a library with nothing to show says
  "Setting up your library", not that it is empty; if storage cannot
  be reached, or needs a sign-in, it says "Your library hasn't loaded
  yet" and why. "Your library is empty", with Import photos, is said
  only once the device has synced.
- **Sync.** Every change is an operation in this device's journal in
  storage; other devices' changes are merged in, in any order, with the
  same result. The header shows the state (saved, changes waiting,
  offline, needs attention); the **Saving and storage** panel shows
  changes waiting, whether every change is saved on this device, when it
  last saved, where the library is stored and how much space it uses,
  with **Save now** and **Try again**. A change that cannot be saved on
  the device (a write failing, or hanging for a minute) keeps the state
  at "Saving stopped" until one succeeds. When the Drive is full, saving
  stops with "Your Drive is full" and is not tried again on a timer;
  **Try again** goes on once space is freed. Under "Could not sync
  everything" the panel lists what sync could not read or do: another
  device's journal file that cannot be read (its changes are missing
  here; it is recorded once, kept on the device and moved past, so later
  changes still arrive), bad lines, a refused change feed, failed
  roll-ups.
- **One tab per library.** A second tab that opens the same library takes
  it over, and the first says so and stops writing: a change the first
  tab saves on the device after the second has claimed the library is
  refused, so it never overwrites the second tab's. A browser without
  Web Locks cannot open a library. A library that takes
  no changes (taken over, or made by a newer app) says why once when a
  change is tried, and nothing claims it was done; the Edit view
  disables every control that changes the edit and says why over the
  photo, and the details panel disables its text fields, keywords and
  albums. Viewing, zoom, Before and Copy edits still work.
- **Words have limits.** A title or caption takes up to 10,000
  characters, a keyword 256, an album name 10,000.
- **Photos from a newer app.** A photo whose kind or file format this
  version of the app does not know is left out until the app is updated,
  rather than opened as something it is not.
- **Offline.** In production builds a service worker keeps the app
  shell, so the app starts without a connection; of the editor's two
  engine builds (WebGPU and WebGL) it keeps the one the browser uses,
  once the editor or an import has started it online; changes wait in the
  device's queue and are saved when storage is reachable again, at once
  when the browser reports the network is back. Other devices' changes
  are read every 30 seconds while the tab is visible and every 5 minutes
  while it is hidden. Photonamous
  whose originals are kept on the device can be edited offline. A page
  load waits four seconds for the network, then opens from the kept shell.
  The Edit view, the Grade screen and the Import, Export, Delete and
  Settings dialogs load as parts of their own the first time they are
  needed (the Edit view's when the page is idle with a library open), and
  the shell keeps them all, so they open offline too.
- **Originals on the device.** An original is downloaded in 8 MB
  pieces into the device's cache and checked as it comes, so a dropped
  connection costs one piece and the next try, after a reload too,
  carries on from the pieces already there. On a full device the
  original still opens; it is only not kept.
- **A new version.** A new build installs in the background; the app
  says **New version ready** with **Reload**. Reload waits, and says so,
  while an import or an export runs. In another tab, Reload after one tab
  took the new version simply reloads; a tab left on the version before
  keeps working, its parts kept until the next version after that.
- **Colour.** Photos are edited in linear light with a wide gamut
  (Rec. 2020) and shown for the screen: on a display with the Display P3
  gamut the editor's canvas is Display P3, on both WebGPU and WebGL, and
  follows the window to another display. Previews in the library are
  sRGB on every display. On a graphics processor that cannot render to
  floating-point targets, photos are developed with the RAW decoder's
  finished look in 8 bits and shown as sRGB, and the status bar says
  "8-bit"; there the tone and colour sliders, curves and Auto work on the
  screen values after the RAW look, as they did before the linear working
  space, so the same edit looks somewhat different there, and a tone,
  white balance or colour slider past 100 (and a mask's) works as 100.
  Color curves are not drawn there at all.
- **HDR on screen.** On WebGPU, while the display reports high dynamic
  range, the Edit view's canvas is HDR (16-bit float, extended tone
  mapping) and highlights above white show brighter than the page's
  white, up to four times SDR white. Where the browser cannot make that
  canvas, on WebGL and on a display without HDR, the photo shows as on
  an ordinary screen, as before. Exports and previews never use it.
  Whether the brightness actually shows has not been checked by a person
  on an HDR display (plan decision 35).
- **Status bar** along the bottom of the window, in the library and the
  Edit view (not on the start screen or in Full screen, and not on a
  phone): at the left, the
  number of photos shown and, when any are, how many are selected; in the
  Edit view, the photo's size and the size it is being edited at (the
  working image's at first, "full size" once the full resolution is
  loaded). At the right, an export going on with its dialog closed, or
  how it ended (see *keep going in the background*); while photos
  are uploading, which one the upload is on ("Uploading 121 of 248…"),
  so it stays in sight in the Edit view and with one photo open, where
  the import's own strip is not shown; then the engine
  that draws (WebGPU or WebGL, once it has started) and the display's
  colour (sRGB or Display P3), then, while the canvas really is HDR,
  "HDR" and a sun button beside it: pressed, the Edit view shows the HDR
  rendering; not pressed, it shows the photo as an ordinary screen will,
  which is how most people who receive it will see it. Its name says
  what it does ("Show highlights in HDR"), it is a toggle (pressed or
  not) reached with Tab, and its choice lasts until the page is closed;
  it is not stored. Each item says what it is to a screen reader
  ("Renderer: WebGPU").
- **Graphics.** The editor draws with WebGPU where the browser offers
  it, and with WebGL otherwise, in the same visit and with nothing for
  the user to do. When WebGPU is offered but fails to start, the editor
  changes to WebGL at once, and the browser tab keeps using WebGL until
  it is closed. That holds after WebGPU has been in use too: when the
  browser can no longer make WebGPU canvases (as when Safari on iOS stops
  its graphics process), the editor and the exports change to WebGL once
  the engines that lost the GPU have been let go. When the graphics processor stops while a photo is open
  (a driver reset, a GPU crash), the Edit view starts the editor again
  and loads the photo again, and says "The graphics processor was
  reset"; if it cannot, it says so. The edit is never lost: it is in the
  library, not in the editor.
- **Settings** lists its sections on the left and the chosen one's
  settings on the right (below 600 px wide, the sections lie in a row
  above them). A check under way, or its report, is still there after a
  look at another section.
  - *General*: this device's name, as other devices see it, and
    *Keyboard* (single-key shortcuts).
  - *Data*: what is *kept on this device* (keep originals: only the
    photo being edited; up to 20 GB, oldest opened go first; or every
    original, for working offline, shown in the sync panel; and clear
    what is kept; whether the browser keeps this device's data for good
    or may clear it when space runs low, with **Ask the browser to keep
    it** when it may), and *Library health*: **Check library** verifies that
    every photo's original is still in storage and unchanged, and marks
    the ones that are not. When a delete left originals of deleted
    photos outside the trash, it offers to move them there.
  - *Cloud provider*: where the library is kept. Google Drive is the
    only provider so far; a Drive library also has *Adding from Google
    Drive* (move or leave) and where Google's file picker opens.

## On a phone

A window at most 760 px wide, or at most 500 px tall (a phone on its
side), has the mobile layout; so has a wider window zoomed in until it is
that narrow. It is a first pass: every view works, not every view is
tuned for a finger. A wider window is as it was.

- **Header.** One row: the wordmark, an export's note while there is one
  (below), the saving state (its panel opens across the window), **Reconnect** or **Reload** when the library needs
  one, and a **Menu** button. The menu holds Import photos' choices
  (Choose photos, Choose a folder where the browser can, Add from Google
  Drive), **Export…** with the number of photos it would take,
  **Settings** and **Close this library**, and says where the library is
  kept. There is no list of keyboard shortcuts: its button is not there
  and `?` opens nothing. Every other shortcut works when a keyboard is
  attached.
- **No status bar**, in the library or in the Edit view. An export going
  on with its dialog closed, and how it ended, is said in the header
  instead, before the saving state, as the status bar would say it.
- **Gallery.** The sidebar's lists (All photos, Recent imports, Dropped,
  albums, saved searches, dates, imports, keywords) are a drawer from the
  left, opened by the **Library** button before the search field;
  choosing a place closes it. That button's bar is one line: it and a
  short search field. **Save search** is not there: a saved search is
  made on a wider window, and those already saved are listed in the
  drawer. **Details** opens the photo's details as a
  drawer from the right, closed until it is asked for. Each covers the
  library, which is out of reach behind it, and closes with Escape, its
  Close button or a tap on the dimmed page. Three bars are pinned over the
  foot of the photos, which scroll under them and whose last row stops
  clear of them: **Copy edits**, **Paste**, **Presets** (its menu opens
  upwards) and **Reset**, which are not at the top here; then **Filter**,
  **Group** and **Order**, three equal buttons saying what is set (*3
  filters*, *By month*, *Date ↓*), which stay when a filter leaves no
  photo; and under them **Size** and the ways of looking. The top of the gallery is then its
  title, Details and More. On a touch screen the
  one selected photo shows its **Edit** button (with several selected,
  none does), and an album's and a saved search's Rename and Delete
  buttons are always beside its row.
- **Filter, group and order.** Each of the three buttons opens one drawer
  from the bottom, on its own tab; the tabs (each a caption over what is
  set) switch without closing it. Filter lists the six kinds, each with
  its value or *Any*, and a kind opens in place to its choices, as in the
  wider window's panel. Group and Order are lists of one choice, rows a
  finger can hit; the chosen order says its direction and has two arrow
  buttons beside it. The foot has **Clear all** (on Filter) and **Show N
  photos**, which closes it. A grouped grid is always in sections here,
  with a row of chips over it, one per group with its count, scrolling
  sideways: a chip scrolls the grid to its group, and the chip of the
  group at the top is filled (the one pressed, until the grid is
  scrolled, even when its group is too near the end to reach the top).
- **Edit view.** The tools along the top are one row that scrolls
  sideways. The left column, the rail at the right edge, Edit in
  Lopsy and the filmstrip along the bottom are not there; a menu along
  the foot of the screen has four buttons, each of which opens a drawer
  between the photo and the menu, and closes it again: **Presets,
  Versions and History** (the left column's sections, a card each),
  **Edit**, **Mask** and **Filmstrip**. No drawer is open when the view
  opens. The photo gives the drawer its room once and stays whole above
  it.
  - The Edit drawer has the panel's views as tabs along its top
    (Starred, Framing, Light, Color, Detail, Lens, Finish; the one shown
    is the one a wide window shows, Light on a new visit). Under them the
    view's tools are side by side in a row that scrolls sideways, each a
    card as wide as the panel is on a wide window: the histogram (and,
    in Color, the Profile), then the view's tools in the panel's order,
    then its **Reset all**. The Guides bar sits at the top of the photo,
    above the drawer, its words over its buttons. Every tool starts open,
    whatever was open last on a wide window; each folds to its heading
    and opens again by itself, for the visit. The Mask drawer has the histogram's
    card and the masks'; it opens with a mask open (the last one chosen,
    else the first), and a mask's Position starts open too.
  - Under a row of cards is a dot for each, so the cards out of view are
    known to be there: the dot of the card in view is longer, and a tap
    on a dot brings its card into view. Each dot is a button named for
    its card ("Tone").
  - Color Grading's colour field is half as tall as it is wide there, to
    leave the sliders under it in view; enlarged it is a square as ever.
  - Escape closes a drawer. A tap on the photo closes the sections' and
    the filmstrip's drawers; Edit and Mask stay open through it, since a
    mask is dragged on the photo, and Level, Guides, the white-balance picker
    and the on-photo tools of Color by hue and Curves are used there. The filmstrip stays open from one photo to the next.
  - A photo stays on its working image, and does not load its full
    resolution by itself: zooming to 50 % or closer, or a crop that
    will be shown so, loads it.
- **A phone on its side** (at most 500 px tall and at least 560 px wide).
  The Edit view's menu is a rail at the right edge and the drawer opens
  beside the photo, not under it: its sections are one column that
  scrolls (so there are no dots), as the panel is on a wide window, and
  the filmstrip's photos fill it in rows.
- **Export**: the preview is a band above the tabs, and the dialog
  scrolls as a whole with the button that starts the export always in
  reach at its foot. On a phone on its side the preview stands beside
  the tabs, whose choices scroll by themselves.
- **The rest** (Single view, side by side, the import sheet, Settings
  and the other dialogs, Crop) has no layout of its own: it fits the
  window, with nothing cut off.
- **Not there for a finger yet.** Selecting several photos (a tap
  selects one; ⌘A and Shift with the arrows need a keyboard), and
  dragging photos onto an album (tick the album in Details instead).
  Edit in Lopsy is still offered in the gallery's More menu, a photo's
  menu and Single view, though Lopsy is not made for a phone.

## Accessibility

The app aims at WCAG 2.2 level AA. `e2e/accessibility.spec.ts` walks every
view as a user reaches it and runs axe-core's WCAG 2.2 A and AA and
best-practice rules at each step; the `a11y-*.spec.ts` and
`character-keys.spec.ts` specs drive the same views by keyboard, and
`e2e/mobile-layout.spec.ts` runs the same rules on the phone's layout.

- **Colour and size.** Text meets 4.5:1 and control edges and focus rings
  3:1 on every surface: primary buttons are a darker blue (#1f6fd6) and
  danger buttons a darker red (#c62828) under white text, and secondary
  text is #adadad. Every control is at least 24 × 24 px, or 24 px from
  its neighbours. Every control shows a light-blue focus ring when it is
  reached by keyboard. Animations stop when the system asks for reduced
  motion.
- **Single-key shortcuts** (1–5, the label letters, X, R, J, ?…) can be
  turned off in Settings > General, for speech input or stray key
  presses. Shortcuts with Ctrl or ⌘, the arrow keys, Space, Enter and
  Escape keep working, and text fields get every key. The choice is kept
  on this device.
- **A held key runs its shortcut once.** Only undo and redo, the brush
  size (`[` and `]`) and the arrows in the library's views go on while a
  key is held; every other shortcut (a mask, Crop, a mark, a label, the
  next photo in the Edit view) acts once a press.
- **The library by keyboard.** The header, the Library navigation and the
  photos are landmarks with headings, which screen readers jump between,
  and the page title names the view ("All photos – Photonamous"). Enter,
  Space and the arrow keys act on the focused button, checkbox or slider;
  the library's shortcuts take them only on a photo.
  - The photo grid is one Tab stop. The arrow keys move and select; Shift
    extends the selection, Ctrl or ⌘ moves without selecting, and Ctrl or
    ⌘ with Space adds or removes a photo. Home and End go to the first
    and last photo, Page Up and Page Down a screen at a time, and Shift+F10
    or the Menu key opens the photo's menu. Escape clears the selection
    and keeps your place. Grouped in sections, the keys cross from group
    to group, and each header is a row of the grid with a level-2
    heading; the tab strip is a tab list that names the grid.
  - Focus returns to the photo you were on after Single view, Compare,
    Full screen, Edit, a dialog or the menu, and stays on a photo when photos are
    deleted, dropped or filtered out.
  - The large photo in Single view and Full screen zooms from the keyboard (Enter
    or Space; + and − by degrees; the arrow keys pan, Escape fits), and in Compare Left and
    Right choose the marked photo.
  - Screen readers hear the photo count as filters and selections change,
    the photo and its position in Single view and Full screen, import milestones
    (failures at once; a clean import's outcome once, as its message), and
    leaving full screen.
  - A window at most 760 px wide, as one zoomed to 200 % or more is,
    has the phone's layout (*On a phone*, above); down to 320 px wide
    nothing is cut off and the page does not scroll sideways.
- **Dialogs.** Tab and Shift+Tab stay inside the open dialog; Escape
  closes only the topmost dialog or popover, and focus goes back where it
  was. While a dialog is open no shortcut acts on what is behind it.
- **Escape** goes to what was opened last: a dialog, a popover, a drawer,
  or a tool over the photo in the Edit view (Crop, Level, a picker,
  targeted adjustment, the perspective guides), and goes back only when
  none is open. An Escape typed in a text field beside a tool (the Angle
  or Temperature box) is the field's: the tool stays on. Delete opens on Keep, Settings on its first section's tab (the
  arrow keys move between sections).
- **Drawers** (a phone's Library, Details and Filter, group and order, and the Edit view's four
  there): focus moves to the drawer when it opens and back to its button
  when it closes; Escape closes it. Library and Details keep Tab inside
  and close on a tap outside or their Close button, which like the
  buttons of the Edit view's menu is at least 44 px.
- **Popovers** (sync, keyboard shortcuts, the filter panel): focus moves in when
  one opens and back when it closes; they close when focus moves out. The
  shortcut list scrolls with the arrow keys.
- **Menus** (More, Photo actions, Presets, Import photos, Group, Order,
  a tab strip's N more): they open on
  the first item; the arrow keys move (wrapping), Home and End jump, a
  letter jumps to the next item starting with it, Enter or Space chooses,
  Escape closes with focus back on the button, and Tab closes and moves on.
- **Rating stars and colour labels** are one Tab stop each; the arrow
  keys choose, Space on the chosen star clears the rating, and every
  label is named in words ("Red label"). A star or label clicked (and
  the Groups as switch) does not keep focus: it goes back to the view
  (Single, full screen, the Compare photo) or off the control, so the
  arrow keys go on moving through photos.
- **Toasts.** They sit at the bottom right, clear of the panels that float
  over the photo. Errors are announced at once and other messages politely. A
  toast stays while it is hovered or focused, Escape dismisses it, and
  its Undo also dismisses it.
- **Announcements.** Saving state, originals downloads, Check library's
  findings, an export's start and end, and "Link copied." are announced
  politely and once.
- **Edit view.** The photo is the page's main content with its file name
  as the heading, and the page title is "<file> – Edit – Photonamous".
  Opening it focuses the heading and closing it gives focus back. Asked
  for a Lopsy document without a render, it shows the document's name as
  a focused heading instead, and Escape goes back as it does from the
  Edit view.
  Screen readers hear when the photo is ready, export progress, and what
  Undo or Redo did; errors also show on screen with Dismiss.
  - *The rail*: a toolbar named "Tools". Each view's button is a toggle
    named for it ("Light", or "Light, in use" while one of its tools is;
    "Mask, in use" and "Spot fixes, in use" too), pressed while its view
    is shown; the group shown is a region named for it, its band read
    with it. A tool's star is a toggle named "Star Tone"; a starred tool
    the photo does not have says why. While the column is hidden, the
    bar where the histogram was is a button named "Show the histogram",
    its description the shares it shows.
  - *Spot fixes*: the list is named "Spots"; each row's heading is a
    button named for the spot and what it is ("Spot 1, Heal"), saying
    whether it is unfolded and, when it is the selected one, "selected";
    its trash is "Delete Spot 1". Hide is named for what it does ("Hide
    the right column", "Show the right column", P); when the column goes
    with focus in it, focus moves to that button, which stays in place.
  - *Crop*: each edge is a slider. The arrow keys move the focused edge,
    Shift or Page Up/Down by 10 %, Home and End to the photo's side; Left,
    Top, Width and Height fields set the crop in pixels. Opening Crop
    focuses the top edge, and focus returns to Crop when it closes. The
    options' grip ("Move crop options", next after the edges) takes the
    arrow keys, 10 px a press or 50 px with Shift, and Enter or Space
    sends the options to the top or the bottom without applying the crop.
    Custom's boxes ("Ratio width", "Ratio height", a group named "Custom
    ratio") follow the Aspect menu; a refused one is marked invalid and
    described by the reason, which a live region also reads out.
  - *Mask*: a mask's components are a list ("Mask 1 components"): each
    row's name is a button that says whether it is the selected one, how
    it combines is a menu button named for it ("How Brush 2 combines:
    Subtract"), and Remove names what it removes ("Remove Brush 2 from
    Mask 1"); Add to mask, like New mask, is a menu the arrow keys move
    through, and a choice it holds back says why. Removing the selected
    component moves focus to the one selected next. Under **Position**, a
    button that opens and closes, the selected gradient's or ellipse's
    shape sliders set Start and End X and Y (linear), or Center X and Y,
    Width, Height, Turn and Feather (radial), in percent of the photo as
    shown. Each mask has Rename beside its name and Invert says whether it
    is on. A brush is painted with the pointer; its Size, Feather and Flow
    sliders, Erase and Follow edges work by keyboard, and its strokes are taken away
    with Undo, Clear strokes or Remove. A range is picked from the photo
    with the pointer; by keyboard its sliders set the same (From and To
    for a brightness range, Hue and Saturation for a colour range, and
    either's Smoothness), and
    Pick from photo says whether the picker is on.
  - *Curves*: points are sliders. Up and Down change the output, Left and
    Right the input (Shift for ten levels), Delete removes a point, and
    Add point adds one in the widest gap.
  - *Color curves*: the same, a point's value read as its hue (or
    lightness) and its change ("hue 144°, green: saturation −40"): Up
    and Down change it by one (a degree for Hue by hue), Left and Right
    move it a degree of hue round the circle (or a step of lightness),
    Shift for ten, Home and End to the bottom and top; Add point adds one
    in the widest gap, round the circle for a hue curve.
  - With the photo focused, the arrow keys move a zoomed photo and + and
    − zoom. The before/after divider takes the arrow, Page, Home and End
    keys, and Enter swaps its sides (its tooltip says so).
  - The zoom level under the photo is a text field named Zoom: Enter
    takes what was typed and keeps the field, Up and Down step to the
    next 10 %, and Escape drops what was typed without leaving the
    photo.
  - The histogram's clipping markers, and the moon and sun in the top
    bar, are outlined, or filled when that end clips; the histogram's
    channels are solid, dashed and dotted lines, named in
    a key. The current history step and version are marked by a bar as
    well as by colour.
  - Exposure and Angle tell screen readers their units ("+0.50 EV").

## Keyboard shortcuts

Shown in the app with `?`, listed from the same table the keys are read
from. The one-key shortcuts below (digits, letters, `?`) can be turned
off in Settings > General. Shift counts with a letter: Shift+X is not X.

| Keys | What |
|---|---|
| 0–5 | Rating (0 clears) |
| R Y G B P | Red, yellow, green, blue, purple label (again removes it) |
| X | Drop, or bring back |
| ⌘Z / ⇧⌘Z | Undo / redo in the library |
| ← → ↑ ↓ | Move between photos (↑ ↓ in the grid) |
| Shift+← → | Grow the selection |
| ⌘A / ⌘D | Select all shown / none |
| Enter | Edit the photo |
| Space | One photo large, and back |
| C | Compare the selected photos |
| F | Full screen (marking a photo moves on to the next) |
| I | Show or hide details |
| Delete, Backspace | Move to the trash |
| ⇧⌘C / ⇧⌘V | Copy edits / paste edits |
| ⇧⌘X | Save XMP sidecars (grid, Single) |
| Escape | Go back |
| ? | Show the shortcuts |

In the Edit view: ⌘Z undo, ⇧⌘Z or ⌘Y redo, ⌘0 fit, ⌘1 full size (100%), ⇧⌘C and
⇧⌘V copy and paste edits, hold `\` for before, J for clipping, R crop,
M a linear mask, ⇧M a radial mask, B a brush mask, H Spot fixes (and back), P hide or show
the right column, [ and ] a smaller or
larger brush (with a brush mask or Spot fixes open), Delete the selected spot fix
(with Spot fixes open), O Show mask (with the Mask panel open), ← →
the previous or next photo, Escape back to the library (or out of the
tool in use), ? the Edit view's shortcuts, grouped as the library's are,
in the keys of the computer (Ctrl on Windows and Linux). With the photo focused, the
arrow keys move a zoomed photo and + and − zoom.
