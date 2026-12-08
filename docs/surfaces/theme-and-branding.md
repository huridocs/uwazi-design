# Theme and branding

Part of the conventions in the root `CLAUDE.md` (vocabulary, layout, accessibility apply here too).

- Settings › Theme and branding (`ThemePage`, after huridocs/uwazi PR 10039) is a per-corpus
  singleton, `themeSettings` (`atoms/branding.ts`): `vars` is the theme as Uwazi stores it (flat,
  Uwazi's `--color-theme-*` keys, `light:` / `dark:` prefixes), so a "theme instance file" moves
  between the two. `atoms/theme.ts` is something else: the reader's light/dark preference.
- Logic is pure and lives in `utils/theme/`: `model.ts` (presets, `appliedTheme`,
  `resolvedChrome`), `derivation.ts` (simple mode, companion colours, the custom backup),
  `instanceFile.ts` (export, import), `color.ts` (contrast, palettes), `logoFrame.ts` (crop).
- `themeCss.ts` maps a theme onto `tokens.css`: one stylesheet for both modes, scoped
  `:root:not(.dark)` and `:root:root.dark`, inside `@media screen` (print stays paper).
  `BrandingEffect` (`main.tsx`) writes it into `<style id="uwazi-theme">`. The untouched default
  preset is `tokens.css` itself and writes nothing.
- Header bar and Settings sidebar colours are the same tokens scoped to
  `[data-component="Navbar"]` and `[data-component="SettingsNav"]`. A scoped block must declare
  the `--color-*` names again (`RESCOPE`): Tailwind's utilities read `--color-ink` and the rest,
  which resolve on `:root`, so a token changed below the root does not reach them otherwise.
- The live preview is `themeDraftAtom`: the page sets it on every change and clears it on
  unmount, and `activeThemeAtom` is the draft or the saved theme. Leaving, Discard changes and the
  dirty guard's discard all revert through that unmount.
- Colours are edited for the mode the app is in. Simple mode stores seven anchors and derives
  the other six; editing the page, the surface or the main text moves its companions in both
  editor modes; choosing a stock preset keeps the custom theme under `backup:` keys.
- "Primary action" paints the commit button through `--action-primary` (`COMMIT_FILL` is
  `bg-action text-on-action`). A hand-written `bg-ink text-paper` commit does not follow it.
- The logo and the favicon are "" (the built-in image), a `builtin:` id or an upload id.
  `Wordmark` draws the logo; a custom one sits in `LOGO_FRAME` (8rem × 1.75rem) and is not
  inverted. The built-in wordmark inverts through `--logo-filter`, where the text around it is
  light. The tab icon is the theme's favicon, else Collection's Custom Favicon, else the mark
  (`faviconSrcAtom`). Choosing a stock preset resets the logo, as in Uwazi.
- `ImagePickerModal` takes `builtins` and a rule with a policy: strict (favicon) lists only
  what fits and refuses the rest; soft (logo) lists everything and asks with "Use image".
- Header layout (not in Uwazi) is part of the theme: `vars.__headerLayout` is `menu-centred`,
  `menu-end` or `compact`, and no key is Standard (`utils/theme/headerLayout.ts`,
  `headerLayoutAtom`). Preset changes keep it. The theme file carries it as a top-level
  `"__headerLayout"` line, which Uwazi's import skips; a file without it loads as Standard, and
  so does the removed `two-rows`. A stored `centred` reads as `menu-centred`.
- Standard is the app bar: logo, Library (or the locator), Tools, then the utilities with their
  labels. It draws no menu links. A visitor, who has no Settings dropdown, keeps the collection
  picker beside Library.
- Menu centred, Menu at end and Compact (`hasMenuLinks`) draw the bar partners run as a public
  site: logo, the collection's menu (Settings › Menu, `menuSettings`), utilities. One row; Compact
  is 2.5rem with the menu after the logo at `text-xs`. In these three:
  - `NavMenu` (`layout/NavMenuLinks.tsx`) takes the room between the logo and the utilities
    and folds what does not fit into "More" at the end of the row. The measure is that room
    (a `ResizeObserver` on the nav and on a hidden copy of every item), never the viewport.
  - Menu centred centres the links on the bar, not on their room: the narrower side is padded
    to match the wider one and the links fold to that window. Where that would keep fewer than
    half of them (tablets), they keep every link the room holds and sit off the centre.
  - A `/library` link opens the Library; `/page/<id, slug or alias>` opens `PageViewModal` from
    the Navbar; an absolute URL opens a new tab; anything else is drawn and goes nowhere. The
    current link takes `--header-accent` on its text and a 2px rule, with `aria-current="page"`:
    the open page, or the plain Library link while the Library or an entity is open. A Library
    link with a query is never current.
  - A group and "More" are a button with a list under it: Enter, Space and ArrowDown open
    (ArrowDown lands on the first link), the arrows move, Escape closes and returns focus.
  - The utilities are Standard's in every layout: Beacon, Notebook, Ask Bert, Settings (or Log in
    for a visitor) and the theme toggle, with their labels. The menu layouts add only the links.
  - The Settings menu gains the Tools entries, which have no button in the bar.
  - The Beacon is `overlay`: its box keeps its collapsed size and the expanded rail opens over
    the links beside it, so they neither move nor fold.
- The collection is chosen in the Settings dropdown in every layout: the Collection row goes
  deeper, and its list takes the dropdown's place, one collection per row, name over
  description, the current one `bg-parchment` with a check. Enter opens on the current
  collection; arrows, Home and End move; Escape returns to the row, and the next Escape closes
  the dropdown and returns focus to Settings. The dropdown panel is not `overflow-hidden`: a
  `Select` in a row opens over its edge.
- Phones and the catalog always draw Standard at the default height; under a menu layout the
  phone menu sheet lists the menu as its own section (`NavMenuSheetSection`), a group as a label
  over its links.
- `--header-accent` is "Header bar active link" in Theme and branding's Header bar group
  (`HEADER_ACCENT_KEY`, not in Uwazi). Unset, it is the header's text (`index.css` declares it
  on the Navbar). The theme file carries it as a top-level `"__headerAccent"` object, written
  only when set: inside `light` or `dark` Uwazi would refuse it as an unknown colour.
- Header height (not in Uwazi) sits under the layout cards and is part of the theme the same
  way: `vars.__headerHeight` is `tall` or `extra-tall`, no key is Default; presets keep it; the
  theme file carries a top-level `"__headerHeight"` line. Steps (`HEADER_HEIGHTS`): Default
  3.25rem, Tall 4.5rem, Extra tall 5.5rem. Compact keeps its 2.5rem: the control is disabled
  there with a note, and the stored step comes back with another layout.
- The logo keeps its box at every height (`LOGO_FRAME`, `utils/theme/logoFrame.ts`): 128 × 28 px,
  the built-in wordmark 0.919rem; Compact 112 × 24 (`Wordmark` `size="sm"`). A custom logo is
  never enlarged.
- Under a taller bar controls keep their size and sit on the centre line; menu links stay
  `text-sm` at every height (`text-xs` in Compact). The current link's 2px rule is on the
  bar's bottom edge at every height.
- The Navbar marks the root `data-header-layout` and `data-header-height`, and `index.css` sets
  `--spacing-navbar` from them (3.25rem; 2.5rem Compact; 4.5rem, 5.5rem). The Navbar never sets
  both. Anything measured from the bar reads that variable.
  `scripts/check-header-layouts.mjs <dir>` checks all four in light and dark at 1360 and 900,
  with a full-colour bar, signed in and as a visitor (overlap, centring, 32px menu links, link size, the utilities, the default logo box, height,
  tab order, the fold, a group by keyboard, RTL, the phone sheet, the file round trip, axe),
  then the three heights with an uploaded wide wordmark and a square badge. It takes about
  fifteen minutes. `SECTIONS=6,7` runs chosen sections; section 9 opens the Settings
  dropdown's Collection and language lists and fails on clipped text. A reload returns to CEJIL, whose menu has six links and no group; the Sample's seed has one.
