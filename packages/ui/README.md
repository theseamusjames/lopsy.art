# @lopsy/ui

The UI that Lopsy (`apps/lopsy-web`) and Photonamous (`apps/photonamous`)
share, so both speak one visual language. TypeScript and CSS Modules
source, consumed directly by each app's Vite build (no build step of its
own). React is a peer dependency.

New UI that more than one app uses goes here: a component in its own
directory with its CSS Module, a `.stories.tsx` (both apps' Storybooks
load this package's stories) and tests, following
`apps/lopsy-web/CLAUDE.md`. App-specific components stay in their app.

## What is in it

| Import | What |
|---|---|
| `@lopsy/ui/styles/tokens.css` | The design tokens: colours (among them the filled buttons', `--color-primary-*` and `--color-danger-*`, under which white text is at least 4.5:1 in every state, and `--color-slider-fill`, the primary blue), spacing, radii, fonts, sizes, z-index, shadows |
| `@lopsy/ui/styles/reset.css` | The reset and base element styles, including the default focus ring, and `sr-only`, the one class for text a screen reader reads and the eye does not see (`className="sr-only"`; no app or component defines its own) |
| `@lopsy/ui/styles/fonts.css` | The `@font-face` rules for Inter and Jersey 10 |
| `@lopsy/ui/Button` | A button: `variant` (`primary`, `secondary`, `ghost`, `danger`, `link`), `size` (`sm`, `md`, `lg`); `aria-disabled` turns it off but keeps it focusable. `keepPressKeys` stops Enter and Space on a focused button reaching a page's single-key shortcuts |
| `@lopsy/ui/IconButton` | A square icon button named by its `label` (also its tooltip): `size` 24, 28 or 32 px, `pressed` for a toggle, `active` for a look only, `unavailable` with its reason for one that cannot be used here and stays focusable |
| `@lopsy/ui/Slider` | The slider: label, range, value box with an optional suffix, double-click reset, and a fill along the track from its origin to the thumb (0 when the range runs both sides of it, else the left end, or `fillFrom`); `format`, `parse`, `unit`, `disabled`, `fillFrom` |
| `@lopsy/ui/ZoomReadout` | The zoom level, as a button: drag left or right on it to zoom (1 % a pixel, 10 % to 400 %), double-click it or press Enter for 100 %, and the arrow keys step to the next 10 % |
| `@lopsy/ui/StatusBar` | The 24 px bar along the bottom of a window: `StatusBar` (a labelled footer, a polite live region unless `isLive` is false), `StatusItem` (a reading; `name` is said before it and not shown, `isEmphasized` for a state worth noticing), `StatusNumber`, `StatusDivider`, `StatusSpacer`, and `STATUS_ITEM_CLASS` for a control that sits in the bar as an item |
| `@lopsy/ui/ProgressBar` | A thin bar for a long task: `fraction` 0 to 1 grows its fill from the left, `null` slides a short fill across (an opacity pulse under reduced motion). It moves by transform and opacity alone, so the compositor keeps it moving while the main thread is busy; `label` names it for a screen reader, `className` sizes it |
| `@lopsy/ui/Menu` | A dropdown or context menu: `Menu` (`placement`: below or above its button at its `start` or `end` edge, or `at` a point in the window for a context menu), `MenuItem` (accent icon, title, detail line; `checked` for a toggle, `kind="radio"` for one of several choices, `onDisabledPress` to report a refusal), `MenuSeparator`, `MenuGroup` |
| `@lopsy/ui/menu-side` | `useMenuSide(button, isOpen, width)`: the edge of its button a dropdown lines up with, the left unless it would run off the window |
| `@lopsy/ui/PointCurveEditor` | A curve of points in an SVG box: press to add, drag to move, double-click or Delete to remove, each point a slider for the keyboard, an Add point button; one gesture is one `onCommit`, and a drag the browser took away calls `onCancel`. A `PointCurveModel` says what the curve allows (adding, moving, removing, the keys, its line and its words); `background` draws under it (a histogram, a spectrum), `reference` is the diagonal or the middle line, `readout` names the point in hand. Lopsy's Curves and Photonamous' tone and colour curves |
| `@lopsy/ui/InlineNameField` | A text field that renames something in place, with one set of rules: it takes focus; Enter or leaving it keeps the new name (trimmed; the same name or an empty one changes nothing unless `isEmptyAllowed`); Escape keeps the old one and stops there. It ends exactly once, telling the caller whether a key ended it |
| `@lopsy/ui/use-tabs` | `useTabs(ids, selected, onSelect, orientation)`: the tabs pattern for a tab list and its one panel: one Tab stop, the arrows (Up and Down too when `vertical`), Home and End, each tab naming the panel |
| `@lopsy/ui/SegmentedTabs` | A small tab list of equal segments on a sunken strip, given `useTabs`' `tabProps`; `columns` lays long names out in rows |
| `@lopsy/ui/Drawer` | A panel that slides in from the left, the right or the bottom: modal by default (a dimmed page behind it, Tab kept inside, a heading with a 44 px Close button), or laid out beside the page, which stays in use (`isModal={false}`, sized by `className`). Focus moves to it when it opens and back when it closes; Escape and a press outside close it (`closesOnEscape`, `closesOnOutsidePress`, and `anchor` for the button that opens it) |
| `@lopsy/ui/hooks/use-pointer-drag` | `usePointerDrag`: one pointer drag that ends exactly once, let go (`onEnd`) or taken away (`onCancel`: `pointercancel`, a lost capture, the window losing focus, unmounting), with moves coalesced to a frame on request |
| `@lopsy/ui/hooks/use-media-query` | `useMediaQuery(query)`: whether a CSS media query matches now, following the window; for a layout that renders different elements, given the same query the stylesheets use |
| `@lopsy/ui/a11y/arrow-keys` | `HANDLES_ARROW_KEYS_ATTR`, which marks a control that handles the arrow keys itself, for a shortcut handler that listens in the capture phase (Lopsy's) |
| `@lopsy/ui/a11y/focus-trap` | Tab stops inside a dialog, wrapping Tab, handing focus back when it closes |
| `@lopsy/ui/a11y/layers` | The stack of what is open over the page (dialogs, popovers, drawers, tools over a photo), with one document listener: Escape to the newest layer that takes it (not one typed in a field outside it), Tab kept in the newest modal; `hasOpenModal()` for a page's shortcuts |
| `@lopsy/ui/a11y/use-layer` | `useLayer`: a component as a layer of that stack, moving focus in as it opens and back as it closes; `useHasOpenModal` |
| `@lopsy/ui/a11y/control-keys` | `isTypingTarget` and `isControlKey`: the keys that belong to a text field or the focused control, not to a page's shortcuts, and the contract a page's shortcut handler keeps with the components |
| `@lopsy/ui/a11y/use-menu-keys` | A menu's keyboard: arrows, Home and End, letters, Escape and Tab |
| `@lopsy/ui/a11y/radio-keys` | A group of `role="radio"` buttons as one Tab stop, moved with the arrows |
| `@lopsy/ui/a11y/use-announcement` | The text for a polite live region, said once a state has settled |
| `@lopsy/ui/a11y/use-select-on-focus` | A text field whose whole text is selected when it takes focus, also after a click in Safari (whose mouseup would otherwise drop the selection) |

Import the three stylesheets once, from the app's entry point: fonts,
tokens, then reset. Both apps import them after their components, so the
reset's `:focus-visible` ring outranks a CSS Module's plain
`outline: none`; a component that draws its own ring does it in a
`:focus-visible` rule, as the Slider does (`MEMORY.md`).

## Fonts

`fonts.css` points at `/fonts/…` on the page's own origin. The package
does not ship the woff2 files: each app serves them from its own
`public/fonts/`, so an app that imports `fonts.css` needs those files
there too.

## Sizing the Slider

The slider's label and value box take their widths from
`--slider-label-width` and `--slider-value-width` (40 px each by
default). Set them on a panel so its sliders' tracks line up; the
slider's look is otherwise the same everywhere.

## Commands

From the repository root:

```bash
pnpm run test:ui        # Vitest
pnpm run typecheck:ui   # tsc --noEmit
pnpm run lint:ui        # ESLint
```
