# Photonamous: setup

How to run, test and ship the Photonamous proof of concept. The design is
in `photonamous-spec.md`; the app's rules are in
`apps/photonamous/CLAUDE.md`. Every command runs from the repository root
unless it says otherwise.

## 1. Run it locally, without a Google account

```bash
npm i -g pnpm@12.23.0         # once: the pnpm root package.json pins (packageManager)
pnpm install --frozen-lockfile
pnpm run wasm:build          # the engine's WebGL build; or wasm:build:noopt where wasm-opt cannot be downloaded
pnpm run wasm:build:wgpu     # its WebGPU build, which the app uses where the browser has WebGPU (optional: WebGL without it)
pnpm run dev:photonamous     # http://localhost:5174 (pnpm run dev starts Lopsy with it, section 2)
```

The engine build needs Rust and `wasm-pack` (root `CLAUDE.md`). It is
needed once, and again after engine changes.

A browser's first visit to the front page opens the playground instead
of the start screen (`FEATURES.md`, "Playground"); every later visit, and
any browser that has used the app before, gets the start screen. To see
the first visit again, use a private window or clear the site's data. The
e2e configs seed every browser as having visited (`e2e/visited.ts`), so
only the specs of the first visit start truly empty.

The dev server's start screen offers, under "Development builds only",
two kinds of storage on this computer. A production build offers neither:
it is Google Drive or nothing, unless it is built with
`VITE_LOCAL_LIBRARIES=true`, as `pnpm run test:e2e:site` builds it.

- **This browser**: the browser's private file system (OPFS). Nothing is
  visible on disk.
- **A folder on this computer**: a folder you pick (Chromium browsers
  only). It fills with real files laid out like the Drive library:
  `Photonamous/Originals/2026/2026-11-14/…`, plus a hidden
  `.lopsy-storage.json` index and a `.lopsy-trash/` folder.

`http://localhost:5174/?backend=fake` runs the UI on an in-memory library
of 240 generated photos (`&seed=N` for another count). Nothing is saved.
Development builds only: a production build ignores it and holds none of
the fake's code.

**Where the data lives** (all per origin, so `localhost:5174` is separate
from `photonamous.com`):

| What | Where |
|---|---|
| Files, "This browser" | OPFS folder `photonamous/` |
| Library state and outbox | IndexedDB `photonamous:<kind>:<account or folder name>` |
| The picked folder's handle | IndexedDB `photonamous-folders` |
| Drive upload sessions | IndexedDB `photonamous-uploads:<account>` |
| Downloaded originals and previews (Drive) | OPFS `<Drive's ID for the account>/originals/`, `…/previews/` |
| Last storage used | localStorage `photonamous.last-connection` (for Drive: Drive's ID for the account, never an email) |

**To wipe it:** DevTools > Application > Storage > **Clear site data**,
with the page open at `http://localhost:5174`. Files in a picked folder
stay; delete the folder yourself. Lopsy is on another origin, so its data
is never touched.

## 2. Lopsy and Photonamous together (the handoff)

```bash
pnpm run dev    # Lopsy on http://localhost:5173, Photonamous on http://localhost:5174
```

`pnpm run dev` (`scripts/dev.mjs`) starts both dev servers and tells each
the other's URL. The ports are fixed, because each app trusts only the
other's origin: if one is taken, both stop and say which. Ctrl+C stops
both. `pnpm run dev:lopsy` and `pnpm run dev:photonamous` start one alone.

Lopsy talks to Photonamous only when its build names Photonamous' URL in
`VITE_PHOTONAMOUS_URL`. Without it (`pnpm run dev:lopsy`, `pnpm run build`, and
production while Photonamous is not deployed) Lopsy is exactly as before: File →
Add to Photonamous is hidden and `?photos-handoff=` is ignored. `pnpm run dev`
sets it to `http://localhost:5174/`, and the deploy workflow to
`https://photonamous.com/` when `DEPLOY_PHOTONAMOUS` is `true` (section 4).
A value in the shell or in `apps/lopsy-web/.env.local` wins over the one
`pnpm run dev` sets, and keeps the handoff on under `pnpm run dev:lopsy` too.

| Variable | In | Unset | `pnpm run dev` | Deployed |
|---|---|---|---|---|
| `VITE_LOPSY_URL` | `apps/photonamous/.env.local` | `http://localhost:5173/` in dev, `https://lopsy.art/` in a build | `http://localhost:5173/` | `https://lopsy.art/` |
| `VITE_PHOTONAMOUS_URL` | `apps/lopsy-web/.env.local` | no handoff | `http://localhost:5174/` | `https://photonamous.com/` |

Both directions run over this channel: Edit in Lopsy and Save to
Photonamous, and Lopsy's Grade in Photonamous, which opens Photonamous at
`?grade=<id>` straight into the Edit view on one layer (no library needed).

Only the configured URL's origin is trusted for handoff messages. The two
apps are on different origins in production (lopsy.art and
photonamous.com), as the two dev servers are on different ports. The
round-trip e2e (`apps/photonamous/e2e/roundtrip.config.ts`) starts both
dev servers with each other's URL set, on 5173 and 5174. Where those are
taken, move both and tell the Grade test where Lopsy is:

```bash
cd apps/photonamous
ROUNDTRIP_LOPSY_PORT=5186 ROUNDTRIP_PHOTOS_PORT=5187 ROUNDTRIP_LOPSY_URL=http://localhost:5186/ \
  pnpm exec playwright test -c e2e/roundtrip.config.ts      # Photonamous on WebGPU; PHOTONAMOUS_RENDERER=webgl for WebGL
```

## 3. Google Cloud setup

What the code asks for (`packages/photos-core/src/auth/google-token-source.ts`):
the Google Identity Services token model with one scope,
`https://www.googleapis.com/auth/drive.file`. It does not ask who the user
is. The one thing it reads about the account is Drive's opaque ID for it
(`about.get` with `fields=user(permissionId)`), which keeps one account's
data on a device apart from another's.

1. **Project.** In the Google Cloud console, create a project (for example
   "Photonamous").
2. **APIs.** APIs & Services > Library: enable **Google Drive API** and
   **Google Picker API**.
3. **Consent screen.** APIs & Services > OAuth consent screen (Google Auth
   Platform):
   - User type **External**; app name **Photonamous**, support email,
     developer contact.
   - Authorized domain `photonamous.com`.
   - App domain: home page `https://photonamous.com`, privacy policy
     `https://photonamous.com/privacy`, terms of service
     `https://photonamous.com/terms` (`apps/photonamous/privacy.html` and
     `terms.html`). Google's review wants the policy on the app's own
     domain, linked from the home page (the start screen links to it), at
     the same address as given here.
   - Data access (scopes): `.../auth/drive.file` and nothing else. Remove
     `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile`
     if the project has them from before 2026-11-21: the app no longer
     asks for them. `drive.file` is non-sensitive, so no verification is
     needed for Testing.
   - Publishing status **Testing**. Add every Google account that will
     sign in as a **test user** (at most 100). In Testing, a grant expires
     after seven days.
4. **OAuth client.** Credentials > Create credentials > OAuth client ID,
   type **Web application**. Authorized JavaScript origins:
   - `https://photonamous.com`
   - `http://localhost:5174` (the Photonamous dev server)

   Authorized redirect URIs, for **Add from Google Drive** in a Google
   window (sign-in itself needs none: the token model uses a popup):
   - `https://photonamous.com/drive-picked`
   - `http://localhost:5174/drive-picked`

   Copy the **client ID**. The client secret Google shows is never used:
   keep it out of the app and the repository.
5. **Picker API key.** Credentials > Create credentials > API key, then
   edit it:
   - Application restrictions: **Websites (HTTP referrers)**:
     `https://photonamous.com/*`, `http://localhost:5174/*` **and
     `https://docs.google.com/*`**. The Picker runs in
     an iframe on docs.google.com and uses the key from there; without
     that referrer it shows "The API developer key is invalid" (the app
     then reports a Picker error).
   - API restrictions: **Google Picker API** and **Google Drive API**.
6. **App ID.** The **project number** (Dashboard, or IAM & Admin >
   Settings). It is the Picker's app ID.
7. **Local settings.** Copy `apps/photonamous/env.example` to
   `apps/photonamous/.env.local` (git ignores it) and fill in:

   ```bash
   VITE_GOOGLE_CLIENT_ID=<client ID>.apps.googleusercontent.com
   VITE_GOOGLE_API_KEY=<API key>
   VITE_GOOGLE_APP_ID=<project number>
   ```

   Restart `pnpm run dev` or `pnpm run dev:photonamous`. The start screen now offers **Google
   Drive** too. The library is created as `Photonamous/` in your My Drive.

**The start screen's video** (`apps/photonamous/src/components/DemoReel/`)
is a trailer recorded from the app itself, not edited by hand.
`docs/photonamous-demo-reel.md` says how it is made, what each of its
files is, and how to record it again or change it.

**The link preview** (`apps/photonamous/public/og-image.jpg`, the page's
`og:image` and `twitter:image`) is a screen capture of the app too: the
Edit view in a 1200 × 630 window, with the trailer's hero photo
(`DSCF8078.RAF`) and the trailer's edit (`e2e/demo-reel-edit.json`) in the
split before and after, divider half way, the photo at 10 % so the glass
fills the stage. It is drawn on the machine's GPU in sRGB at twice the
size and scaled down. To make it again, from `apps/photonamous` (needs
Playwright's full Chromium, `pnpm exec playwright install chromium`):

```bash
OG_RAW=<path to DSCF8078.RAF> VITE_PORT=5189 pnpm exec playwright test -c e2e/og-image.config.ts
```

It writes `public/og-image.jpg`, and the same picture at 500 and 300 px
wide into `test-results/og-image/` to judge it at the sizes a card is
shown (delete `test-results/` after). `OG_COMPARE=1` adds the other
compositions tried (`e2e/og-image.record.ts`). The service worker does not
precache it: only link previews fetch it.

**Add from Google Drive** shows Google's Picker in one of two ways
(`apps/photonamous/src/import/drive-picker.ts` chooses):

- **In the page**, when both `VITE_GOOGLE_API_KEY` and
  `VITE_GOOGLE_APP_ID` are set (`picker.ts` in photos-core). The app ID
  is required with the `drive.file` scope: it is what grants the app the
  files the user picks. This is the quick way: it opens straight onto the
  user's Drive. But the Picker is a frame on docs.google.com that needs
  Google's cookies there, and a browser that blocks cross-site cookies
  gives it none: it shows "Sign in to your Google Account" and no files.
  Brave does this as it comes (seen 2026-11-22).
- **In a Google window** (`picker-window.ts`), always available: a pop-up
  on Google's authorization page with `trigger_onepick=true`, asking for
  `drive.file` alone. The user chooses an account, agrees, and picks;
  Google sends the pop-up to `/drive-picked` with the picked file IDs,
  and that page tells the app's window and closes. Picking is what grants
  the files, so the token the library already has reads them, and the
  authorization code Google also sends is never used. It works in every
  browser and costs the account chooser and consent screen each time.

The page is used first, except in Brave. While the Picker is open in the
page a prompt under it offers the window ("Google asking you to sign
in?"), and taking it is remembered on the device; Settings has the same
choice. **The window is not yet tried against Google** as of 2026-11-22:
it is tested against a stand-in for Google's page.

**What was checked, and how (2026-11-18).** Google's documentation sites
(developers.google.com, .cn) were not reachable from the build machine, so
these were checked against what was:

- *Drive API v3*, against its live discovery document
  (`https://www.googleapis.com/discovery/v1/apis/drive/v3/rest`): every
  parameter the adapter sends exists (`files.list` `q`, `pageSize`,
  `pageToken`, `spaces`; `files.update` `addParents`, `removeParents`;
  `files.generateIds` `count`, `space`, `type`; `changes.list`
  `pageToken`, `pageSize` (max 1000), `includeRemoved`, `spaces`;
  `changes.getStartPageToken`; `permissions.create`/`list`; the global
  `fields` and `alt`), and every field it reads exists (`sha256Checksum`
  and `headRevisionId` for binary files only, `version`, `webViewLink`,
  `appProperties`, `trashed` (also true from a trashed parent), `parents`
  (one per file), `ChangeList.nextPageToken`/`newStartPageToken`,
  `Change.removed`/`file`, `about.storageQuota.limit`/`usage`,
  `Permission` `type: anyone` with `allowFileDiscovery`).
- *CORS*, by live preflight requests from `https://lopsy.art` and
  `http://localhost:5174`: the resumable-upload initiation allows
  `authorization, content-type, x-upload-content-type,
  x-upload-content-length`; `alt=media` reads allow `range`; userinfo (no
  longer called) and `oauth2.googleapis.com/revoke` allow the app's origin. Repeated on
  2026-11-19 from `https://photonamous.com`, with the same answers. Whether a
  successful initiation exposes `Location`, and a 308 exposes `Range`,
  needs a signed-in request: an unauthenticated 401 exposes neither. The
  adapter now gives up with an error, instead of resending a chunk for
  ever, if Drive's progress cannot be read.
- *Google Identity Services*, against `@types/google.accounts` 0.0.18 and
  the live `accounts.google.com/gsi/client`: `initTokenClient` takes
  `client_id`, `scope`, `callback`, `error_callback`, `prompt` (`''`,
  `none`, `consent`, `select_account`) and `login_hint` (an email or the
  account's `sub`; `hint` is deprecated; the app passes none, having
  neither); `hasGrantedAllScopes(response, scope)` exists. The token client opens `accounts.google.com/o/oauth2/v2/auth`
  in a popup and may frame `accounts.google.com/o/oauth2/iframe`; the
  CSP allows both.
- *The Picker*, against `@types/google.picker` 0.0.52 and Google
  Workspace's `@googleworkspace/drive-picker-element` README: `setAppId`
  (the project number, required for `drive.file`), `setOAuthToken`,
  `setDeveloperKey`, `DocsView` with `setIncludeFolders`,
  `setSelectFolderEnabled` and `setMimeTypes`, `Feature.MULTISELECT_ENABLED`,
  and the callback's `picked`, `cancel` and `error` actions. Its example CSP
  adds `frame-src https://drive.google.com` and `font-src
  https://fonts.gstatic.com`, which `public/_headers` now has.
- *The Picker in a window*, on 2026-11-22, against Google's guide
  "Integrate the Google Picker into desktop and mobile apps"
  (developers.google.com/workspace/drive/picker/guides/desktop-mobile-picker):
  the authorization URL takes `prompt=consent` and `trigger_onepick=true`
  (both required), `allow_multiple`, `mimetypes`, `file_ids` and
  `allow_folder_selection`; only `drive.file` is permitted, combined with
  no other scope; the answer at the redirect URI carries
  `picked_file_ids`, `code`, `scope`, or `error` when the user cancels.

Still to check with a real account (section 6): `permissions.create` with
`type: anyone` on an app-created folder under `drive.file`, and that files
in a link-shared folder are visible through the link.

## 4. Deploying on Cloudflare

Production deploys run from `.github/workflows/deploy.yml` on every push to
`main`. Lopsy goes to the Pages project `lopsy-art` (lopsy.art), as before.
Photonamous goes to a Pages project of its own at photonamous.com, but only
once you switch it on. Until then nothing in production changes. Set it up
once, in this order:

1. **Create the Pages project.** It is published by the workflow (Direct
   Upload), not by Cloudflare's Git integration. With wrangler, logged in
   to the account that has `lopsy-art`:

   ```bash
   pnpm exec wrangler pages project create photonamous --production-branch main
   ```

   Or in the dashboard: Workers & Pages > Create > Pages > **Upload
   assets**, named `photonamous`. The upload can be any placeholder folder,
   since the first workflow run replaces it. Another name works too: set
   the repository variable `PHOTONAMOUS_PAGES_PROJECT` to it.
2. **Add the domain.** The project > **Custom domains** > Set up a custom
   domain > `photonamous.com`. With the domain's DNS on Cloudflare, Pages
   adds the record itself; a bare domain like this one needs its zone on
   Cloudflare. Then send `www.photonamous.com` to it: a proxied DNS record
   for `www`, and a redirect rule (Rules > Redirect Rules > the "Redirect
   from WWW to root" template).

   Use the app only at `https://photonamous.com`. Google sign-in and Lopsy
   trust that origin alone. The `photonamous.pages.dev` address and preview
   deployments load, but cannot sign in to Google or hand off to Lopsy.
3. **The API token.** The workflow deploys with the repository secrets
   Lopsy's deploy already uses, `CLOUDFLARE_API_TOKEN` and
   `CLOUDFLARE_ACCOUNT_ID`. The token's **Account > Cloudflare Pages >
   Edit** permission is for every Pages project in the account, so it
   covers the new one.
4. **Google.** Section 3, with `https://photonamous.com` as the JavaScript
   origin and the API key's referrer, and
   `https://photonamous.com/drive-picked` as a redirect URI.
5. **GitHub variables.** GitHub > the repository > Settings > Secrets and
   variables > Actions > **Variables** > New repository variable:
   - `DEPLOY_PHOTONAMOUS` = `true`
   - `PHOTONAMOUS_GOOGLE_CLIENT_ID` = the client ID
   - `PHOTONAMOUS_GOOGLE_API_KEY` = the Picker API key
   - `PHOTONAMOUS_GOOGLE_APP_ID` = the project number

   The Google ones are optional. Without the client ID, Photonamous offers
   local storage only. They are public identifiers, so they are variables,
   not secrets.

   **Usage statistics are not in this deploy.** As on lopsy.art,
   Cloudflare adds them: Zaraz runs the Google tag at the edge
   and Web Analytics adds its beacon, both set up in the Cloudflare
   dashboard for the photonamous.com zone. The page's
   Content-Security-Policy (`apps/photonamous/public/_headers`) allows the
   beacon's two hosts; Zaraz needs nothing there. Keep the Google tag to
   what the Privacy Policy describes (`apps/photonamous/privacy.html`,
   "Usage statistics"): in its settings, **Allow user-provided data
   capabilities** off (it scans the page for emails, phone numbers, names
   and addresses, and a photo library's page has file names and captions
   on it); Google signals and ads personalisation off; no Google Ads
   account linked.

   Photonamous' only analytics call is `zaraz.track('file_error', …)`
   when a file is refused or cannot be opened (`packages/tracking/README.md`
   lists its parameters: `app`, `kind`, `reason`, `format`, `count`,
   `limit`). Lopsy sends the same event, and its guestbook `guestbook`. A
   custom event reaches Google Analytics only through a Zaraz trigger on
   its event name and a Google Analytics action that sends it with its
   parameters; to report on a parameter, register it in Google Analytics
   as a custom dimension (`count` and `limit` as metrics).

   Three more variables are optional, each with a default:

   | Variable | Default | What it sets |
   |---|---|---|
   | `PHOTONAMOUS_PAGES_PROJECT` | `photonamous` | The Pages project the workflow deploys to |
   | `PHOTONAMOUS_URL` | `https://photonamous.com/` | Where Lopsy hands off |
   | `LOPSY_URL` | `https://lopsy.art/` | Where Photonamous hands off |
6. **Deploy.** Run the **Deploy to Cloudflare Pages** workflow (Actions >
   Run workflow), or push to `main`. It first builds and publishes Lopsy,
   with File > Add to Photonamous and Grade in Photonamous pointing at
   photonamous.com. Then it builds and publishes Photonamous. A failing
   Photonamous step never holds Lopsy's deploy back.
7. **Check.**
   - `https://photonamous.com/` shows the start screen, and the DevTools
     console has no CSP errors.
   - A photo's **Edit in Lopsy** opens lopsy.art with the photo.
   - Lopsy's **Save to Photonamous** brings it back.

**Rollback.** Set `DEPLOY_PHOTONAMOUS` to `false` (or delete it) and run
the workflow again. Lopsy is then built without the handoff, exactly as
before. Photonamous keeps its last deployment until you remove its custom
domain or delete the project. Either project can also be rolled back to
an earlier deployment at once (Pages > the project > Deployments).

To see the production build before pushing:

```bash
pnpm run build:photos        # apps/photonamous/dist; the engine must be built (section 1)
pnpm run serve:photos        # http://127.0.0.1:4180 (SITE_HOST=0.0.0.0 to share it), served the way Pages serves it
```

### The playground's photos

`/playground` opens a set of sample photos in the Edit view with no
account (`FEATURES.md`, "Playground"). The photos are not in the Pages
build (Pages refuses a file over 25 MiB, and a RAW is 20 to 85 MB): they
sit in R2 behind a public domain, as Lopsy's tutorial projects do, and the
build is told where their manifest is.

| What | Value |
|---|---|
| Bucket | `photonamous-playground` |
| Its public address | `https://files.photonamous.com` |
| Prefix | `playground/` |
| Manifest | `https://files.photonamous.com/playground/manifest.json` |

1. **Make the set.** Put the originals in a folder. Their order is the
   order of `order.txt` in the folder (one file name a line), else their
   names'; the first opens first, so make it a JPEG or a small RAW. Then:

   ```bash
   pnpm run playground:photos -- ~/Pictures/playground --bucket photonamous-playground --prefix playground
   ```

   It writes `apps/photonamous/playground-files/` (git-ignored): the
   `manifest.json`, two previews per photo, the originals, and `upload.sh`.
   The dev server serves that folder at `/playground-files/`, so
   `http://localhost:5174/playground` shows the set before anything is
   uploaded. It also prints every GPS position, serial number, owner or
   author name, comment and XMP or IPTC block it found. The previews never
   carry any; a JPEG original is written without them; **a RAW original is
   never rewritten**, so a RAW it lists still carries them: take it out, or
   strip it with a tool you trust, and run the command again.
2. **The bucket** (once). `photonamous-playground`, with the custom
   domain `files.photonamous.com`, and a CORS policy that lets the page
   read it:

   ```json
   [{ "AllowedOrigins": ["https://photonamous.com"], "AllowedMethods": ["GET", "HEAD"],
      "AllowedHeaders": ["Range"], "ExposeHeaders": ["Content-Length", "Content-Range"], "MaxAgeSeconds": 86400 }]
   ```
3. **Upload.** Read `upload.sh`, then run it (`sh apps/photonamous/playground-files/upload.sh`,
   with your own wrangler login). Each file's name holds its checksum, so
   it is uploaded with `Cache-Control: public, max-age=31536000, immutable`
   and the browser keeps it; the manifest goes last, with five minutes.
4. **Point the build at it** (once). The repository variable
   `PHOTONAMOUS_PLAYGROUND_MANIFEST_URL` =
   `https://files.photonamous.com/playground/manifest.json`, and, in the
   same change, `https://files.photonamous.com` added to `connect-src` in
   `apps/photonamous/public/_headers` and to the Privacy Policy (a new
   host is a new party the page talks to). The page reads every file of
   the set with `fetch` (the previews become `blob:` URLs, which `img-src`
   allows already), so `connect-src` is the only directive that needs it.
   Without the variable a production build's `/playground` says it is not
   set up; without the CSP entry the browser refuses the fetch and the
   page says the photos could not be reached.

A new set is steps 1 and 3: the manifest's URL stays, and visitors get
the new set within five minutes, with no Start over. Photos it adds take
their place in its order in a browser that held the old set; photos that
left it leave that browser's playground; a visitor's changes to a photo
that stays are kept. Files of the old set can be deleted from the bucket
once the new manifest is up (a visitor's open page may still ask for one
for a few minutes).

`e2e/playground.spec.ts` covers the playground in the browser on a set of
its own, served through `page.route` (`e2e/playground.ts`): never the set
in `playground-files/`.

## 5. Tests

```bash
pnpm run typecheck:photos
pnpm run lint:photos
pnpm run test:photos                          # Vitest: photos-core, then the app
pnpm --filter @lopsy/handoff run test               # the handoff protocol
pnpm --filter @lopsy/photos-core run test:e2e       # photos-core's browser-only classes in Chromium (Vite harness)
pnpm run test:e2e:gate:photos [spec ...]      # while you work: the specs a change can affect (root CLAUDE.md, "Checks")
pnpm run test:e2e:photos                      # the full suite, the nightly's: the app in Chromium; *.drive.spec.ts run against the fake Drive
pnpm run test:e2e:site                        # the production build as Pages serves it: headers, deep links, offline start, Edit in Lopsy
cd apps/photonamous && A11Y_REPORT=/tmp/a11y.json pnpm exec playwright test e2e/accessibility.spec.ts   # axe-core (WCAG 2.2 AA) on every view; the JSON lists any violation
cd apps/lopsy-web && pnpm exec playwright test e2e/photos-handoff.spec.ts --project=chromium   # Lopsy's side of the handoff
```

No test talks to Google: the Drive tests use photos-core's fake Drive.

**Against production.** To tell whether a failing spec was failing
before a change, run it against photonamous.com instead of building the
base branch: `pnpm run test:e2e:prod:photos site.spec.ts`
(`apps/photonamous/playwright.prod.config.ts`; Lopsy's is
`pnpm run test:e2e:prod <spec>`, against lopsy.art). Few specs can run
there. Production offers no library on this computer, no Edit harness
and no fake Drive, so only `site.spec.ts` and `offline.spec.ts` run, and
their tests that open "This browser" are left out (the script says
which). Any other spec is refused before anything starts, with the
reason; `scripts/e2e-prod.mjs` holds the list. Production runs main: for
a PR stacked on an unmerged branch it is not the baseline.
A spec that needs a large library does not import it through the page:
`apps/photonamous/e2e/seeded-drive.ts` writes one into the fake Drive with
photos-core's own library session, a thousand photos in about two
seconds, and can watch, slow and hold the page's thumbnail reads
(`e2e/library-lazy.drive.spec.ts`).

**Renderers.** The app runs the engine's wgpu build (WebGPU) where the
browser offers WebGPU and its WebGL build otherwise
(`apps/photonamous/src/engine/renderer-choice.ts`). The e2e suite runs on
WebGPU, the app's default; `PHOTONAMOUS_RENDERER=webgl` runs it on WebGL.
The variable sets the dev server's (or a build's) default and the
browser's flags together (`apps/photonamous/e2e/gpu-args.ts`), and
`e2e/renderer.spec.ts` checks the page really runs that build. Both run
headless on SwiftShader. Both engine builds must be current:
`pnpm run wasm:build` and `pnpm run wasm:build:wgpu` (Lopsy's `pnpm run build`
makes both, as the deploy does). Without the wgpu build the app runs WebGL
only, and the suite should then be run with `PHOTONAMOUS_RENDERER=webgl`.

```bash
pnpm run test:e2e:photos                                  # on WebGPU
PHOTONAMOUS_RENDERER=webgl pnpm run test:e2e:photos       # on WebGL
PHOTONAMOUS_RENDERER=webgl pnpm run test:e2e:site         # the production build, made and tested on WebGL
cd apps/photonamous && PHOTONAMOUS_RENDERER=webgl pnpm exec playwright test e2e/edit-view.spec.ts   # one spec on WebGL
```

The gate (`pnpm run test:e2e:gate:photos`) runs every spec on WebGPU and
the specs whose result depends on the renderer on WebGL too; the rest
behave the same on both.

In a browser, `?renderer=webgl` or `?renderer=wgpu` on any page chooses
the build for that page load, for support and for trying one out; a
browser without WebGPU runs WebGL either way. A tab where WebGPU failed to
start keeps to WebGL until it is closed (the `photonamous:renderer-failed`
flag in sessionStorage); open a new tab to try WebGPU again.

**Browser engines.** The suite runs in Chromium unless
`PHOTONAMOUS_BROWSER` says `firefox` or `webkit`, which runs the same
specs in Playwright's own Firefox or WebKit (`pnpm exec playwright install
firefox webkit` once; `apps/photonamous/e2e/gpu-args.ts`). Neither gets
Chromium's flags:

- **Firefox** draws on the machine's GPU even headless. Its WebGPU
  answers "WebGPU is disabled by blocklist" on macOS (its blocklist
  preferences do not change that), so the page falls back to WebGL, as for
  a person whose Firefox has none, and the suite expects WebGL there.
- **WebKit** has no WebGPU in Playwright's build (Safari 26 has it), so it
  runs WebGL. Playwright's WebKit contexts are ephemeral, like Private
  Browsing, and there the browser's private file system will not open, so
  every test there runs in a persistent context of its own instead
  (`apps/photonamous/e2e/test.ts`, which every spec imports `test` from).
  WebKit keeps the private file system of all its persistent contexts in
  one place (`~/Library/WebKit/org.webkit.Playwright` on macOS), so each
  test empties it for its origins first and the WebKit suite runs on one
  worker (the test refuses more).

The dev server keeps the production default (WebGPU) on both, so the page
probes for an adapter and falls back as it would for those browsers'
users. Specs that need Chromium (its colour-profile flags, CDP) skip
themselves with the reason.

```bash
cd apps/photonamous && PHOTONAMOUS_BROWSER=firefox pnpm exec playwright test --workers=3
cd apps/photonamous && PHOTONAMOUS_BROWSER=webkit pnpm exec playwright test     # one worker only
```

**Measuring on the real GPU.** `e2e/edit-speed.spec.ts` times a RAF's
load, its full size arriving by itself, a step to the next photo, one
edit frame for four recipes at the working size, at 100 % and fitted at
full size, one long drag and what the control does during it (`drag`,
below), and full-size exports, on the new linear chain and on the old
one. On WebGPU each series also says how much the page's textures hold. It
runs only with `PHOTONAMOUS_GPU=hardware`, which starts the full Chromium
binary on the machine's GPU (`hardwareGpuArgs` in `e2e/gpu-args.ts`;
the spec fails on a software adapter), and with `LOPSY_RAF_SAMPLES`
holding `DSCF8005.RAF` and `DSCF7795.RAF`. One renderer per run;
`SPEED_OUT=<file>` appends each series as JSON, and the spec's header
lists the variables that narrow a run. Sharpening, noise reduction and
Edge Fringing are left out of a drag's frames (local contrast stays on,
D1 of the 2 December review), so the edit frames do not see them: `SPEED_PARTS=settle` times the render after a drag is let go
(the settle), from the pointer-up to the GPU done, for the detail settings
of `SPEED_SETTLE_RECIPES`, and `SPEED_EXPORT_DETAIL` exports with them.

```bash
cd apps/photonamous && PHOTONAMOUS_GPU=hardware LOPSY_RAF_SAMPLES=<dir> pnpm exec playwright test e2e/edit-speed.spec.ts
cd apps/photonamous && PHOTONAMOUS_GPU=hardware PHOTONAMOUS_RENDERER=webgl LOPSY_RAF_SAMPLES=<dir> pnpm exec playwright test e2e/edit-speed.spec.ts
```

`e2e/edit-lens-cost.spec.ts` measures the lens resample the same way
("what a lens resample costs"; only with `PHOTONAMOUS_GPU=hardware`):
one step and one long drag of Exposure,
Distortion and Angle at the working size and at full size, with the
frames the page presented, the pictures drawn and the lens resamples
and plain turns counted, Straighten alone with no trace taken,
Perspective's sliders, and a
full-size export with the lens on and off, on the Leica Q2
of `LOPSY_DNG_CAMERA_SAMPLES` and on the files of
`LOPSY_DNG_LENS_SAMPLES`.

The old chain is `?develop=legacy` on a page of a development build
(`apps/photonamous/src/engine/develop-override.ts`; production builds
ignore it): every engine keeps the working space off and the app sends
the legacy calls, as on a GPU without float render targets, while the
texture pool and the RAW decode stay float as the GPU has them. HDR files
are not offered then, and the status bar reads 8-bit. `?develop=no-float`
goes further: the app also takes the GPU for one without float targets, so
a RAF decodes to its finished look and is edited as an ordinary photo, as
on such a GPU (the texture pool is still the GPU's). Every GPU the browser
tests run on, WebGL included, has float targets: this is how they reach
that path.

**A drag at full size.** A 40 MP photo at full size takes the GPU 40 to
100 ms a picture, several frames of the display. The render call itself
is under a millisecond on the main thread and a drag has no long task,
but two things made the slider as slow as the picture. A render went out
every animation frame, so five or six pictures queued on the GPU and the
one on screen was 180 to 410 ms behind the pointer. And Chromium shows a
canvas frame only once the GPU has taken all that was drawn for it: its
GPU process waited 70 to 100 ms in the swap of each frame that carried a
new picture (`IOSurfaceImageBacking::WaitForCommandsToBeScheduled` in a
trace, on WebGPU and on WebGL), and every other frame of the page, the
slider's thumb included, waited behind it. The page's animation frames
came at the picture's rate, 10 to 22 a second.

So the Edit view's screen draws one picture at a time, and a slow
picture apart from the screen (`apps/photonamous/src/engine/gpu-work.ts`;
the engine's `renderPicture` and `showPicture`): a frame that comes while
the GPU is still drawing renders nothing, the picture is composited
without touching the canvas, and a later frame shows it with one small
pass once the GPU has finished. The frames in between carry only the
controls. The newest value is what the next picture draws, so nothing
queues and the value let go of is always drawn.

The `drag` part of `e2e/edit-speed.spec.ts` measures it: 360 pointer
moves 8 ms apart on Exposure and on Large details, with the heavy
recipe, on the working image and at full size. For each drag it gives
the gaps between the page's animation frames, between the frames in
which the slider's value changed, and between the frames Chromium
presented (each `PipelineReporter` that ended presented, from a trace
taken through the browser), long tasks, the renders, how many were on
the GPU at once and how long each stayed there. `SPEED_TRACE_DIR=<dir>`
keeps the traces. On an M4 Max, with headless Chromium's display at 120
frames a second, at full size:

| A 2.9 s drag, heavy recipe | Frames presented | Gap between them, median (90th) | Pictures a second | On the GPU at once | A picture's time there |
|---|---|---|---|---|---|
| WebGPU, Exposure, before | 61 | 42 ms (50) | 23 | 5 | 178 ms |
| WebGPU, Exposure, now | 280 | 8.3 ms (16.7) | 13 | 1 | 52 ms |
| WebGPU, Large details, before | 39 | 75 ms (75) | 15 | 5 | 288 ms |
| WebGPU, Large details, now | 293 | 8.3 ms (16.7) | 10 | 1 | 77 ms |
| WebGL, Exposure, before | 49 | 58 ms (58) | 19 | 6 | 227 ms |
| WebGL, Exposure, now | 265 | 8.3 ms (16.7) | 12 | 1 | 66 ms |
| WebGL, Large details, before | 27 | 100 ms (108) | 11 | 5 | 411 ms |
| WebGL, Large details, now | 270 | 8.3 ms (16.7) | 8 | 1 | 116 ms |

(On WebGL the spec's own count of pictures on the GPU reads 2 now: its
fence is read from timers, a little after the app's.) Every drag,
before and now and on the working image too, has one gap of 100 to
150 ms among its frames.

On the working image the page presented 280 to 300 frames before and
does now. Its pictures also go one at a time now: on WebGPU that is 45
to 49 a second where 97 went out before (the GPU takes 10 ms over one,
longer than a frame at 120 a second; at 60 a second nothing changes),
and on WebGL, where the heavy recipe's Large details had nine pictures
queued and the page at 200 frames, the page is back at 280 to 290. A picture counts as
slow above 34 ms on the GPU, two frames at 60 a second, and as fast
again below 24.

The resample of the photo's layer waits its turn the same way, the
lens pass and Straighten's plain turn alike: a recipe change from the
screen leaves it to the next picture, so a drag makes one resample a
picture. Before the plain turn waited, it ran on every pointer move.
An 8368 × 5584 photo at full size, a 2.9 s drag of Straighten's Angle
with no lens correction, on the same machine:

| Straighten alone, full size | Frames presented a second | Pictures a second | Turns in the drag |
|---|---|---|---|
| WebGPU, before | 80 | 1 | one a pointer move |
| WebGPU, now | 106 to 108 | 6 to 12 (13 to 16 with no trace taken) | 18 to 34 (37 to 45) |
| WebGL, before | 6 | 0.4 | one a pointer move |
| WebGL, now | 101 to 107 | 4 to 5 (7 with no trace taken) | 12 to 15 (19 to 21) |

(Two runs each; the lower figures are from a run made while other work
shared the GPU.) On the working image, with no trace taken, the page
keeps 104 to 106 animation frames a second and draws 52 to 74 pictures a
second on WebGPU and 53 to 63 on WebGL, a turn for each. (Only the first Angle drag on a photo measures
the working size: once it is let go the preview is made, and a
straightened crop that leaves the working image smaller than the preview
loads the full size, which the series that follow run on. Each series
prints the document it ended on.)

Perspective's Vertical and Horizontal go through the lens pass, which
reads a pixel at up to nine places where the correction reduces the
picture. The same photo and machine, a 2.9 s drag, two runs:

| Perspective, full size | Frames presented a second | Pictures a second (no trace taken) |
|---|---|---|
| WebGPU, Vertical | 103 to 104 | 12 to 15 (20) |
| WebGPU, Horizontal with Vertical set | | (9 to 10) |
| WebGPU, Vertical with the file's lens data on | | (9 to 11) |
| WebGL, Vertical | 93 to 99 | 7 (10 to 12) |
| WebGL, Horizontal with Vertical set | | (4 to 6) |
| WebGL, Vertical with the file's lens data on | | (6 to 7) |

The page's own animation frames stay at 102 to 110 a second in every
one of these but the last, where WebGL gives 63 to 103: a pixel is then
read at nine places for each of three colour planes. On the working
image the first Vertical drag draws 82 to 90 pictures a second on both
renderers. An Exposure drag with a perspective set costs what it does
without one (50 pictures a second on WebGPU, 47 on WebGL): the resample
is made only when the perspective changes.

Those figures were taken while the engine's texture pool still kept two
free textures of every size it had seen. Straighten and perspective
change the document's size at every step, so a drag left two more
document-sized textures behind with each picture (11 GB after thirty
steps of a 24 MP picture; a phone's browser ended the page within
seconds). The pool now keeps no more free than it has in use
(`engine/src/gpu/pool_policy.rs`; `e2e/edit-texture-memory.spec.ts`
counts the textures alive). One run of the same drags since, no trace
taken: Straighten 15 pictures a second on WebGPU and 8 on WebGL;
Vertical 18 and 10; Horizontal with Vertical set 18 and 10; Vertical
with the file's lens data on 18 and 11, with the page at 104 to 110
animation frames a second throughout. An Exposure drag makes no texture
at all, with or without a perspective set.

### A phone-sized window in WebKit

A phone's browser ends a page that uses too much memory, and no desktop
browser does, so what a phone can take is measured here as memory: the
`footprint` of the browser's processes (macOS, `footprint -p <pid>`)
while Playwright's WebKit (`PHOTONAMOUS_BROWSER=webkit`, the WebGL build)
edits a real 40 MP camera file in a 390 × 844 window at three device
pixels a point. One Mac, a few runs of each:

- The working image is 2576 × 1717, and the engine holds seven textures
  of that size at rest (236 MB of RGBA16F). The full size is twenty
  textures, 2.5 GB, which is why a phone-sized window never loads it by
  itself.
- Opening the file takes the page's process to about 1.07 GB for a
  moment (each decode worker holds its own copy of the file), and it
  settles at 0.25 to 0.55 GB.
- The previews made 1.2 s after an edit rests loaded the full size
  whenever Straighten or Perspective had left less than 2048 px of the
  working image: Straighten let go, and the GPU process went from 0.6 GB
  to 2.9 GB, and to 4.8 GB in the next drag. A phone-sized window now
  makes its previews from the image held (`use-previews.ts`), and the
  same let-go leaves 305 MB of textures and 0.6 GB.
- The WebGL texture pool allocated with `texImage2D(..., null)`; with
  `texStorage2D` the GPU process is 0.76 GB rather than 1.02 GB once the
  photo is ready, and 1.1 GB rather than 1.3 GB during a Vertical drag.
- A Vertical drag still makes about four new document-sized textures a
  picture and destroys as many (the document's size changes with every
  step); nine to twelve are alive at any moment, about 300 MB.
- The page's own process grows during any slider drag by what React
  allocates re-rendering the Edit view at every pointer move (Chromium's
  sampling heap profiler, development build: 680 MB over 120 moves of
  Vertical, 381 MB of Exposure, no single large source). WebKit on a Mac
  collects it late: the page ends a four-second drag anywhere between
  0.7 and 1.9 GB.

Not measured: WebKit's WebGPU. Neither Playwright's WebKit nor the iOS
simulator hands out an adapter on macOS 15, so a phone that runs the
WebGPU build is running what could not be run here.

A test cannot set how long a GPU takes, so the development build's
handle holds it: `window.__photonamousScreenEngine.holdPictures(true)`
makes every picture slow and never finished until it is let go, and
`isScreenCurrent()` says whether anything is left to draw or show
(`e2e/edit-slow-picture.spec.ts`).

**The working image, held.** The Edit view loads an opened photo's full
size by itself, 0.4 s after it is ready. `?full-size-delay=never` on a
page of a development build keeps the photo on its working image until
it is zoomed to 50 %, or a crop or an export asks, as a phone-sized
window does; `?full-size-delay=N` waits N milliseconds
(`apps/photonamous/src/engine/develop-override.ts`). Specs that test the
working image or the swap, and those that edit camera files, hold it
(`openHarness(page, { fullSize: 'held' })`, or `HOLD_WORKING_IMAGE` in a
page's query; `e2e/harness.ts`). `e2e/edit-full-size.spec.ts` covers the
load that starts by itself.

**Colour.** Headless Chromium's display is sRGB. `e2e/display-p3.spec.ts`
starts its browser with `--force-color-profile=display-p3-d65`, which gives
it a Display P3 display (`(color-gamut: p3)` matches), and checks that the
canvas becomes Display P3 on either build and that previews and sRGB
exports stay sRGB. It cannot show what a person sees on a real wide-gamut
screen: look at one by eye after a change to colour. `e2e/export-color.spec.ts`
checks each export's tag and that a Rec. 2020 file holds Rec. 2020 numbers.

**HDR.** `e2e/hdr-display.spec.ts` starts its browser with
`--force-color-profile=hdr10`: `(dynamic-range: high)` then matches, and
on WebGPU the engine configures the canvas as `rgba16float` with extended
tone mapping, so the status bar's HDR, its switch and the HDR histogram
can be tested; on WebGL it checks that none of them shows. It cannot show
whether highlights look brighter than white: that needs a person at an
HDR display. `e2e/export-hdr.spec.ts` checks the HDR PNG's and the
gain-map JPEG's structure and numbers on both builds; its RAW test reads
`DSCF8005.RAF` from `LOPSY_RAF_SAMPLES` and exports it at full size.

`test:e2e:site` builds Photonamous without the settings in `.env.local`,
runs `site.spec.ts` and `offline.spec.ts` against the build
(`apps/photonamous/playwright.site.config.ts`), then deletes it. To run one
of them, run its build step yourself, then for example
`pnpm --filter photonamous exec playwright test -c playwright.site.config.ts offline.spec.ts`.

**Browsers.** Playwright uses its own Chromium when `pnpm exec playwright
install chromium` has installed it. Where a different revision is
preinstalled (some sandboxes and CI images):

- photos-core's browser tests: `PW_CHROMIUM_PATH=<path to chrome or chrome-headless-shell>`.
- The Photonamous app and site tests: `PLAYWRIGHT_CHROMIUM_EXECUTABLE=<path>`,
  or `PLAYWRIGHT_BROWSERS_PATH=<dir>` when that directory has a
  `chromium_headless_shell` link.
- Lopsy's tests have no fallback: point `PLAYWRIGHT_BROWSERS_PATH` at a
  directory where `chromium_headless_shell-<the revision Playwright
  asks for>` is a link to the installed one.

**Ports and workers.** The Photonamous e2e suite starts its own dev
servers on a port picked from the checkout's path (43000–44998, the Drive
specs' server on the next one), as Lopsy's suite does (41000–42999), so a
run never takes the dev server's 5174 or another worktree's run's port;
`VITE_PORT=<port>` sets it (the second is `VITE_PORT + 1`). The site test
uses 4180; `SITE_PORT` moves it. The suite runs four workers by default;
`--workers` overrides it.

The RAF tests (editing, white balance, the HDR exports) read real camera files from `LOPSY_RAF_SAMPLES` and
are skipped without it (samples:
https://github.com/theseamusjames/sample-raf-images). The ARW tests
(photos-core's `import/arw.test.ts`, `e2e/import-arw.spec.ts` and
`e2e/edit-arw.spec.ts`) read the Sony samples from raw.pixls.us (CC0) in
the directory `LOPSY_ARW_SAMPLES` names: the A7 IV in three encodings
(`ILCE-7M4_DSC06677_FullFrame-Raw-Compressed.ARW` and its uncompressed
and lossless siblings), the A7 III, A6000 and RX100 III ARWs, and an SR2
and an SRF that must be refused; and
`arw.test.ts` checks that every `.dng` in `LOPSY_DNG_SAMPLES` is still
taken for a DNG. The DNG tests (`e2e/edit-dng.spec.ts`,
`e2e/white-balance-dng.spec.ts`) read the iPhone ProRAW files
`sample_dng_00.dng` and `sample_dng_01.dng` from `LOPSY_DNG_SAMPLES`, and
the Canon 5D Mark III DNGs from raw.pixls.us (`5D3-adobe-lossless.dng`,
`5D3-adobe-lossless-rgb.dng`, `5D3-adobe-lossy.dng`,
`5D3-adobe-lossy-rgb.dng`) from `LOPSY_DNG_ADOBE_SAMPLES`. Each is skipped without its variable.
`LOPSY_DNG_CAMERA_SAMPLES` names a folder of DNGs a camera wrote: the
engine's real-file tests (`engine/core/tests/raw_formats.rs`,
`raw_white_balance.rs`) take every `.dng` in it, and the parity spec and
the review recorder take the Leica files from raw.pixls.us (CC0) by
these names: `Leica-Q2.dng`, `Leica-M10-R-compressed.dng`,
`Leica-M-Typ240-compressed.dng` and `Leica-M9-8bit-compressed.dng`.
`LOPSY_DNG_LENS_SAMPLES` names a folder of DNGs whose opcode lists carry
lens corrections beyond a warp (a radial vignette fix, gain maps): CC0
files from raw.pixls.us, a drone's and a phone's. The engine's
`core/tests/dng_lens.rs` (`--release`) and `e2e/edit-lens.spec.ts` take
every `.dng` in it and know each by what its description says, not by
name; the Leica Q2 in `LOPSY_DNG_CAMERA_SAMPLES` is their sample with a
warp for each colour. `dng_lens.rs` also measures the corrected render
against the picture the camera embedded in the file.
A RAF's lens corrections are checked the same way by
`core/tests/raf_lens.rs` (`--release`) on every `.raf` in
`LOPSY_RAF_SAMPLES`, and on every one in `LOPSY_RAF_LENS_SAMPLES` when
that names a folder of more bodies and lenses (uncompressed files,
which this decoder opens for most bodies); it knows a file by what its
description says, and prints for each how far the corrected render is
from the camera's own picture.
The Canon and Nikon tests (photos-core's `import/cr2-nef.test.ts`,
`e2e/import-cr2.spec.ts`, `e2e/import-nef.spec.ts`, the engine's
`cr2_*`, `cr3_*` and `nef_*` tests) read the raw.pixls.us files (CC0) in
`LOPSY_CR2_SAMPLES` (CR2s by body name, `EOS-5D-Mark-III_RAW.CR2` and
so on, with an sRAW, an mRAW and the CR3s that must be refused;
`LOPSY_CR3_SAMPLES` may name the same folder) and `LOPSY_NEF_SAMPLES`
(NEFs by body, depth and compression, `D850_14bit_uncompressed.NEF` and
so on, compressed ones included, with a High Efficiency one, a Small
one, the D70's and a COOLPIX NRW that must be refused).
The phone formats need no samples: photos-core's
`import/modern-formats.test.ts` reads small real AVIF and JPEG XL files
kept as text (`import/test-support/modern-fixtures.ts`) and HEIF and JPEG
XL structures it builds, and `e2e/import-modern-formats.spec.ts` imports
`e2e/fixtures/phone-p3.avif` and `phone.jxl` (2 and 3 KB) and HEICs it
builds. They were made with Pillow 13 (its libavif) and ffmpeg's libjxl,
test-only tools that are not in the repository; no HEIC with a real HEVC
picture is kept (HEVC carries patent licensing), so the HEIC tests are
of the browsers that cannot decode one, and skip in WebKit.

**RAW parity.** `e2e/raw-parity.spec.ts` renders each RAF in
`LOPSY_RAF_SAMPLES` in the Edit view at its working size under four
recipes, on the page's own develop path (linear), with `?develop=legacy`
and with `?develop=no-float`, and compares a fingerprint of the exact
render (a 64-bit hash, with a 12 × 8 grid of cell means to say where a
change is) with the one stored in `e2e/raw-parity/<name>.txt`, keyed by
browser, renderer and way. Four Sony ARWs (`LOPSY_ARW_SAMPLES`), four
Canon DNGs, lossless and lossy JPEG (`LOPSY_DNG_ADOBE_SAMPLES`), and the
two ProRAW files (`LOPSY_DNG_SAMPLES`) and the Leica M10-R
(`LOPSY_DNG_CAMERA_SAMPLES`), two Canon CR2s (`LOPSY_CR2_SAMPLES`) and
three Nikon NEFs (`LOPSY_NEF_SAMPLES`) are fingerprinted the same way on
the linear and no-float ways. The first recipe is the photo as it opens,
with the sharpening and noise reduction a RAW opens with; the second sets
those four sliders to 0, which is the render every RAW opened with before
it had them, so its fingerprints show that nothing else at open has
moved. It runs in Chromium only, in about twenty-five minutes with four
workers. A change that
is meant to move the RAW develop records new fingerprints for the
renderer a run is on with `LOPSY_RAW_PARITY_UPDATE=1` (run it once per
renderer, with `-g` to record only the samples meant to change); one
that is not must leave them as they are. A RAF opens with its lens
corrections on, so where the page offers the Lens switch (not on the
no-float way, whose baked decode has no lens data) each RAF recipe is
also fingerprinted with the switch turned off, under
`<key> <recipe>:lens-off`. Those records are the fingerprints stored
before RAFs had lens corrections, moved to the new key unchanged: they
prove the switch off renders exactly as before. A Sony ARW opens with
the corrections its camera had on, which may be part of its lens data
or none: such a sample is also fingerprinted with the switch pressed
on (all of its data), under `<key> <recipe>:lens-on`, and Reset Lens
must then give the render it opened with back. (Two were recorded later,
when noise reduction changed: `raw-defaults` and the linear way's
`tone-colour-detail`, each equal to that change's own record from before
lens corrections.) Update mode compares
them and never rewrites them; only `LOPSY_RAW_PARITY_UPDATE_LENS_OFF=1`
does, which throws that proof away. Another sample gets the lens-off
pass only where such a record is stored (none is). With it the eight
RAFs take about twenty minutes with four workers, on each renderer.

**Renders for review.** `e2e/raw-review.config.ts` (not part of the
suite) opens every DNG and ARW sample, and one RAF, in the Edit view at
its defaults and saves the picture at Fit, the whole Edit view and the
picture at 100 % to `samples/linear-pipeline-review/app-renders/raw-path/`:
`LOPSY_ARW_SAMPLES=… LOPSY_DNG_SAMPLES=… LOPSY_DNG_ADOBE_SAMPLES=…
LOPSY_DNG_CAMERA_SAMPLES=… LOPSY_RAF_SAMPLES=… VITE_PORT=5186 pnpm exec playwright test -c
e2e/raw-review.config.ts` from `apps/photonamous`.

**Noise.** `cargo test --release -p lopsy-core --test noise_profile --
--nocapture` measures the sensor noise of every file in the RAW sample
folders that are set, from the file's own samples, and prints one line a
file. `LOPSY_NOISE_SAMPLES` names one more folder for it, of RAW files of
any maker, high-ISO ones for choice; with it set, the test also checks
that the measurement predicts the noise of the first Bayer and the first
X-Trans file's smoothest areas after the demosaic.
`engine/tests/noise_review.rs` renders 100 %
crops of real files at any detail settings and measures the noise left on
flat areas and the detail kept on texture, for judging a change to the
noise reduction by eye and by number. It reads a plan file (its header
gives the format) and is skipped without one:
`LOPSY_NOISE_REVIEW=<plan> cargo test --release -p lopsy-engine --features
native --test noise_review -- --nocapture` from `engine/`.
`e2e/edit-raw-defaults.spec.ts` (the defaults a RAW opens with) reads the
first RAF in `LOPSY_RAF_SAMPLES`.

## 6. What needs a real Google account to verify

The code is tested against a fake Drive and a stub of Google sign-in.

**Checked with a real account (2026-11-21, Brave, `http://localhost:5174`,
consent screen in Testing):**

- Sign-in with the four scopes, and the library created as `Photonamous/`
  in My Drive.
- `files.get` on `root` answers 404 ("File not found: <My Drive's ID>")
  under `drive.file`: My Drive is not a file the app may read. The adapter
  no longer asks for it. It creates in My Drive by naming no parent, and
  the fake Drive now answers the same 404.
- The storage quota, a 203 KB import (multipart upload) and a 9.0 MB one.
  The second goes up resumably in two chunks, so the upload's `Location`
  and the 308's `Range` are readable under CORS (part of S1).
- After a reload, **Continue as …** reopened the library with both photos
  and no consent screen.

Not exercised that day: an upload resuming after a reload, the token
refresh near expiry, the Picker, sharing, a RAW file, and the production
CSP.

These still need a real account, in a real browser, before Phase 1
(spec 12, spikes S1 to S3; Appendix A):

- **S1, uploads and CSP.** That the browser can read the resumable upload's
  `Location` header under CORS, and that chunks resume after a reload.
  That the CSP in `apps/photonamous/public/_headers` lets sign-in, the
  Picker and the Drive API through on photonamous.com: watch the console for
  CSP errors. Its `style-src 'unsafe-inline'` is there on the assumption
  that the Picker and the sign-in UI insert inline styles; drop it if
  they work without.
- **S2, the token.** Whether refreshing the token near expiry flashes a
  popup, and how often an unattended import stops for **Reconnect**.
  `getToken` tries a silent refresh (`prompt: 'none'`) in the last five
  minutes, which is untested against Google.
- **S3, `drive.file` and the Picker.** What picking a file or a folder
  grants, and whether a picked file can be moved into the library. Also
  that the Picker in a window (section 3) comes back to `/drive-picked`
  as Google's guide says, for a web client with no code exchange, and
  what Google's own "Sign in" button in the page's Picker does in a
  browser that blocks cross-site cookies.
- **Appendix A facts:** `sha256Checksum` on Drive files (the app compares
  it with its own checksum); the `appProperties` limits (30 per file,
  124 bytes per key plus value; the adapters enforce them); the
  per-user request limits (the Drive adapter paces itself at 10 requests
  a second); the seven-day expiry of Testing grants; `hasGrantedAllScopes`
  catching an unticked Drive box.
- **Real Drive behaviour the fake approximates:** `files.generateIds` with
  a later create (idempotent creates), the 409 on a reused ID, and the
  change feed's tokens.
