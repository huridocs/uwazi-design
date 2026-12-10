# Uwazi 2026 prototype

Conventions and decisions that the code does not make obvious. Read this once per session.
History, measurements and incident notes live in auto-memory (see "Where context lives").

## Stack and commands
- Vite + React 18 + TypeScript + Tailwind v4 + Jotai. Mock data only, no backend, no router:
  `views/` are pages switched by top-level state.
- Dev: `cd app && npm run dev`. Default port 5173; under Operator, use the port the session reserves.
- Gates before any push: `cd app && npx tsc --noEmit && npm run build`.
- Storybook 10 (react-vite, a11y, docs): `cd app && npm run storybook` → :6006. Stories are in
  `app/src/stories/`. `.storybook/preview.tsx` loads `src/index.css` and toggles `:root.dark`.
  The a11y addon checks every story; new primitives ship with no violations.
- A new shared primitive gets a story and a `CatalogEntry`. Story names are generic (Default,
  Minimal, AllStates, Empty). Domain strings may appear as demo data, not as story names.
- Branches: work lands on `playground`. `main` is reduced and takes only what Juan names.

## Working with Juan
- Terse and directive; infer scope. Feedback is usually a screenshot.
- Brand terms: ink (text), stamp/seal (red, danger only), parchment/vellum/paper/warm (neutrals),
  carbon (blue, data accent). Ink is primary. Semantic amber/green/red stay as they are.
- "Calm and editorial". He asks for changes, not design options: make the change and show it.
  Commit when asked.

## Vocabulary
One term per concept, in code, comments, docs and UI copy.

| Concept | Term |
|---|---|
| One stored edge, optionally anchored to text | reference |
| Aggregate of references by (target, relationship type) | relationship |
| The entity-view tab showing both | Relationships |
| Metadata property linking to entities | relationship field |
| An entity's schema | template |
| Docked, resizable right pane | drawer |
| Panel that slides over a pane | slide-over |
| Phone bottom panel | sheet |
| Entity shown beside other content | preview |
| The entity a view is about / shown in a drawer / checkbox set / jump target | focused / open / selected / active |
| Background job / log entry | task / notification |
| The assistant | Bert in the UI, `agent*` in code |
| Pinned records, notes and citations | notebook |
| A link's sources, note and quotes, as the card shows them | evidence |
| When a link's sources were published (beside the period it held) | reported |
| A link with something on the other side (opposite stance, conflicting figure, clock off its moment) | contested |

## Data model

### References and relationships
Production Uwazi stores v1 hubs: rows in `connections` with `entity`, `hub`, `template` (the
relationship type, on each member row, not on the link), `file` and `reference` (rectangles and
text). A relationship is the rows sharing a `hub`; there is no hub record and no stored direction.
By convention the source row has `template: null`. A relationship field's values are those same
rows: every row in the entity's hubs whose `template` is the field's type. Types are an id and a
name: no inverse label (huridocs/uwazi issue 4407), no properties; connections carry no metadata
(migration 200). `relationships.v2` (`{ from, to, type }`) is behind a flag and marked deprecated
in its own code. The V2 frontend's Relationships tab (List, Tree, Graph, groups closed) became
the default in PR 10119. Source: Research, `dev/results/uwazi-relationships-2026-12/README.md`.

The prototype keeps a simpler shape:

- `data/references.ts`: each row is a `Reference` with `sourceEntityId`, `targetEntityId`,
  `relationType`, `direction` (default `outgoing`), optional `sourceSelection` (the text anchor;
  absent means an entity-to-entity link), optional `targetSelection`, optional `hubId`.
- `utils/relationships.ts`: `deriveRelationships(refs)` groups by `(targetEntityId, relationType)`
  at runtime. Direction is not in the key; incoming and outgoing to the same target and type merge
  into one row with `directions[]` of length 2. A relationship exposes `refIds`, `evidenceCount`
  (`refIds.length`) and `firstPage` (undefined when no backing reference is anchored).
- A hub id with one member is a plain aggregate; hub rows have two or more members.
- A selection on page 0 is a quote from a source with no pages (the Nepal corpus's web
  articles): read pages through `selectionPage()`, which returns undefined for it, so no page
  tag or jump is drawn.
- `Reference.verification` (confirmed / single-source / disputed) and `Reference.period` (when a
  link held) are optional; only Nepal fills them. Rows show them through `RefStatus`; the panel's
  Verification facet and "As of" day self-hide where no reference carries them. Per-property
  evidence is `data/fieldEvidence.ts` (a provider per corpus; Nepal's `evidence.json` loads on
  first use, not with the collection) and shows as "Why we believe this" in the card head.
- `Reference.sources` (resolved Source records, `data/refSources.ts`), `sourceQuotes` and `note`
  are optional; Nepal and Vegas fill them. The evidence card, the "Reported by" filter and the
  Publisher / Publisher type facets self-hide where no reference carries them.
- `Reference.contest` (`data/refContest.ts`): the links on the other side of a contested link
  (opposite-stance sources on its claim, Research's pairing from the seed's `disputed-notes.json`),
  its own side, conflicting figures, Research's note, and for Vegas a captures anchor more than
  2 s off its moment's median (`contest.clock`, from `vegasSyncAnalysis()`).
  `Reference.succession` is `supersedes`, which is not a dispute. The Nepal build reads
  `disputed-notes.json` when present and runs without it.
- `Reference.hubId` for Nepal and Vegas comes from the seed's `data/hubs.json` (Research's
  `build_hubs.py`: Nepal one hub per claim stance and per event's `involved`, Vegas one per
  moment's `captures`), read by `scripts/seedHubs.mjs`, which stops the build on a malformed hub.
  Regenerate it after `merge.py` or `build_seed.py`.
- The plain List renders references, one row each; a grouped List renders one row per record in
  each group (`MemberCard` variant `row`), holding every reference the group has for it. The tree
  and graph render relationships.
- Full write-up for the real repo: `handoff/DATA-SEAMS.md`.

Known gaps, kept on purpose:
- Target-side anchors exist only in `ref-tt-1..3`; there is no jump to the target passage and no
  grouping or filtering by target text.
- A hub has one shared type (the first reference's); Uwazi types each member row.
- Sibling members of a hub are listed only in the Outline preview's last group, "Listed together
  with" (closed by default, filtered through their hub's reference, never a record linked
  directly). The other views do not list them. Uwazi's V2 tab lists them (from its code, not
  confirmed on an instance).
- Language: every reference shows in every language; Uwazi drops a text reference whose file is
  not a document in the reader's language.
- No `createdBy`, source kind or confidence on references. Filters on those need data first.

Prototype fields with no Uwazi backing (Uwazi has nowhere to store them):
- On `Reference`: `verification`, `period`, `mediaAnchor`, `sources`, `sourceQuotes` (quotes as
  evidence on an entity link), `note`, `contest`, `succession`. `direction` is derived in Uwazi
  (from which row holds the type, and from anchors), not stored.
- On a relationship type: `inverseLabel` and `generic`.
- Relationship fields keep `connectedEntityIds` apart from references; in Uwazi they are the same
  rows, so "a field value with no reference" cannot happen there.

### Relationship fields and inheritance
- `RelationshipMetadataField` (`type: "relationship"`) links to entities of `targetTypeId` via
  `relationType`, with `connectedEntityIds`. Code that reads `.value` must filter these out
  (`f.type !== "relationship"`).
- Inheritance has one resolver, `resolveInherited` in `utils/inheritance.ts`, returning
  `{ value, steps }`. `inheritProperty` reads a native property on the connected entity.
  `inheritPath` + `inheritLeaf` walk several hops through `chains()` (`utils/chainTraversal.ts`).
  The graph is injected with `registerInheritanceGraph`; `inheritance.ts` never imports CEJIL.
  Values resolve at render; nothing is stored.
- Fields sharing a `connectionKey` are one connection with several inherited columns, edited
  together. `groupConnections` returns groups and singles.
- `steps` stay in the model and are not drawn on the record: an inherited field shows no
  provenance trail, hoisted or per row; each row is its entity pill and its values. A relationship
  field's head is its title, aligned as any field's (nothing before it), then one line,
  `RelationCaption`: the carbon link icon and the relationship type as plain text ("🔗 Firmantes"),
  for inherited and link-only fields alike. The inherited property names are not on that line:
  they are the table's column headers.
  The line is left out (no space kept) when the relationship type reads as the field's title,
  compared trimmed and case- and accent-blind (`sameLabel`): CEJIL's País is title and value.
  `reduce` (`list|distinct|count|min|max|first`) is not drawn on the record: the rows already show
  the values. `reduceInherited` and `utils/rollupNoun.ts` ("3 countries") stay for
  a surface that shows a column without its rows.
- Record and edit form place relationship fields at their template position; there is no
  "Relationships" heading. A multi-column group renders once, at its first member. CEJIL profiles
  are put in template order by `orderByTemplate`; fields the template does not declare go last.
- Edit mode: inherited values are read-only. `RelationshipFieldEditor` edits the connection,
  with an entity picker filtered by `targetTypeId`. "Source" opens the entity in the slide-over.
- Simplification: connections are explicit `connectedEntityIds`, not derived from references.

### Documents
- Files are addressed by `_id`, not filename. CEJIL `files.json` has 5,245 records but only six
  filenames. `docPagesOf` reads `_id` first and falls back to the filename for unrecovered records;
  removing the fallback empties full-text search for those records.
- `scripts/recover-cejil-docs.cjs` calls a third party's production server. It is serial,
  entity-capped (`CEJIL_RECOVER_LIMIT`) and byte-capped (`CEJIL_RECOVER_BUDGET_MB`), and stops on
  429/5xx. Do not parallelise it or raise the caps.
- A CEJIL record shows a document only when it owns the file. One with none whose connected
  records hold one (a Causa and its Sentencias) keeps a Document tab whose `NoDocumentPane` names
  those records (`EntityProfile.documentElsewhere`, `cejilDocumentHolders`), each opening its own
  Document tab; ToC and Search are left out. `↳ also under` and `↳ copied from` render
  through `shared/ProvenanceLine.tsx`.
- Document tab renditions: `documentFormatAtom` = `pdf | text | html` switches the rendition of the
  default primary document. `DocumentViewer` keeps the PDF mounted and hidden, because remounting
  leaves the canvases blank. Rendition text is `data/velasquez-judgment-{en,es,fr,ar}.txt`, parsed
  by `data/documentRenditions.ts`. All four languages stay on the same judgment so references
  line up; FR/AR use the EN PDF. `DocumentRendition` reads the focused profile's `renditions`
  first (CEJIL's judgment text, Nepal's OCR) and falls back to the sample. The text's script sets
  the direction, not the reading language.
- `DocumentViewer` renders pages on demand. Every page's size is read up front, so placeholders
  have the exact height and jumps land on known offsets; only pages within 1.5 viewport heights
  get a canvas and text layer, and up to 6 more stay cached. Browser find (Cmd+F) sees only
  rendered pages; the app's search uses extracted text. The match counter and stepper count
  from pdf.js text (`getTextContent` + `highlightRanges`), not from marks in the DOM. A jump
  further than 3 viewport heights lands at once instead of scrolling smoothly.
- `EntityProfile.documentProvenance` (issuer, source URL, licence basis, text note) prints under
  the Document tab's `DocMeta` (`DocProvenance`). Nepal's government PDFs use it to show the
  issuer and source and to mark the text "OCR, unreviewed".

### Settings stores
- A settings domain's records live in a store built with `createSettingsCollection`
  (`atoms/settingsCollection.ts`): seed plus a created/patched/deleted overlay, ids from
  `newSettingsId`, overlay in sessionStorage. Settings and every other reader use the store,
  never the seed. Users and groups (`atoms/users.ts`) are the first; thesauri predate it.
- Scope: what describes a collection's content (templates, thesauri, relationship types,
  filters, menu, pages, translations, languages) is per corpus. What describes the people who
  sign in (users, groups, the account) is global, because login comes before a collection.
- Membership is by group id on the user; a group's member count is derived.
- Every store registers with `registerSettingsReset`; Settings › Dashboard › "Reset demo data"
  clears them all.
- Every settings editor and form page edits through `useSettingsDraft`, which registers with
  the dirty guard. Dirty compares with the last save; call `markSaved` on a page that stays
  open. The settings header guards back, breadcrumb and the mobile back chevron.
- Usage: `atoms/settingsUsage.ts` answers what a template, property, thesaurus, value, relationship
  type, group, user or language is used by (pure logic in `utils/settingsUsage.ts`). Deletes go
  through `components/shared/SettingsDeletes.tsx` on `ConfirmDelete`, which lists the impact and,
  where Uwazi refuses, names the rule and offers only OK. A confirm message says only what the code
  does.
- A child row removed inside an open editor (property, value, filter group, sub-link) gets an Undo
  in the Beacon (`useSettingsUndo`), not a dialog. The undo ends when the editor unmounts.
- Every settings create, save and delete goes through `useSettingsNotify().record`: one Beacon
  notification plus an Activity log entry (`atoms/activityLog.ts`), scoped to the corpus (users
  and groups: global). A save to a list that lives only in a page's state passes `log: false`:
  the log lists only changes that survive navigation. Editor footers show `LastSavedLine`.
  Transient feedback that changes no record stays on `useNotify`.
- Collection, Global CSS & JS and Filters are per-corpus singletons (`createSettingsSingleton`,
  `atoms/settingsSingletons.ts`). The window title, the Library's default view and its Template
  facet read them.
- Relationship types are one registry per collection (`atoms/relationTypes.ts`), by id: the
  Sample's is `relationTypesAtom`, which Settings, the Relationships panel and the template
  editor's relationship fields share. Settings never lists `no_label`.
- Settings is gated by the signed-in role (`settingsAccessAtom`): collaborator sees Account only;
  editor sees Account and the extraction pages; admin sees everything.
- Every Settings page is one of three shells: `SettingsListPage` (intro, toolbar with search and
  filters, table, lead create action), `SettingsEditor` (list → detail, Cancel then the commit)
  or `SettingsFormPage` (one form, Discard changes then Save). Bodies use `SettingsSection`,
  `SettingsFieldRow`, `SettingsCheckList`, `SettingsStat`; empty lists use `SettingsEmptyState`.
  A form keeps fields and prose at 40rem (`data-measure`); a block marked `data-table` is exempt.
  A table of per-corpus records passes `corpusScoped` (loading rows, and an error if the load fails).
  Row actions show on hover and focus; a row that opens its editor has no pencil.

## Layout and style

### Units, gutter and rhythm
- Layout in rem. Raw px only for borders, shadows and sub-pixel details.
- The pane sets the side gutter once; rows carry no `px-*`/`mx-*`.

  | Class | Width | Used by |
  |---|---|---|
  | `gutter-host` | 12px | drawers, side panels, Library main pane, all four entity-view panes |
  | `gutter-host-main` | 16px | Settings content, Import CSV, notifications drawer, `Modal` |
  | `gutter-host-rail` | 20px | `SettingsNav`, Bert |

  Each host also sets `data-gutter-host`. Views that share a tab strip use the same tier, or the
  strip moves when the tab changes.
- A box that must reach the pane edge uses `bleed` or `bleed-flush` (`index.css`). A `bleed`
  button widens only when a flex column stretches it. Inside `DocumentViewer` (itself
  `bleed-flush`) `bleed` reaches nothing, so its action bar takes the gutter as padding.
- `MainTabs`, `DocMeta`, `ListInfoRow`, `DrawerTabs` and `SearchBar` have no side padding and must
  sit directly inside a host.
- Every table spans its pane inside the gutter (no `max-w`, `w-fit` or fixed width); the name
  column takes the slack.
- A table whose columns need more than the pane does not squeeze: `DataTable overflow="host"`
  sizes the card to its track minimums and the `bleed` lane scrolls it sideways, header and first
  column sticky. The Library List uses it; widths by type are `LIST_TRACK` in `listColumns.tsx`.
- A view you switch to opens at its top. A scroller that outlives the switch (the Library lane
  across view modes, a sheet's body across sections) resets in a layout effect keyed on the view,
  before paint. Kept on purpose: Back from a record (page and scroll), a language switch, a new
  page size, the Document tab's PDF page, passage jumps, click-to-fill, and panels that are not the
  view switched (the drawer's Filters lane, the Settings nav rail).
- Vertical rhythm is `stack` (8px). Each host declares `--body-top`; the first block of every tab
  body takes it with `body-top`, so first blocks line up across tabs.
- A padded control declares its edge: `data-gutter-align="box"` or `"text"`.
- Check with `window.__gutter()` in the console. Do not judge gutters by eye.

### Tokens
Use Tailwind utilities. When raw `var()` is needed (SVG `fill`/`stroke`, `style`), use these names
with no fallback. `var(--ink, …)`, `var(--bg-paper, …)` and `var(--bg-vellum, …)` do not exist;
only the fallback paints, and dark mode breaks.

| Concept | Var | Tailwind |
|---|---|---|
| primary / secondary / tertiary / muted text | `--text-primary` / `-secondary` / `-tertiary` / `-muted` | `text-ink` / `text-ink-secondary` / `-tertiary` / `-muted` |
| paper bg | `--bg-surface` | `bg-paper` |
| warm bg | `--bg-warm` | `bg-warm` |
| vellum bg | `--bg-muted` | `bg-vellum` |
| parchment bg | `--bg-primary` | `bg-parchment` |
| selected bg | `--bg-selected` | `bg-selected` |
| border / soft border | `--border-primary` / `--border-soft` | `border-border` / `border-border-soft` |
| commit fill / its text | `--action-primary` / `--action-primary-fg` | `bg-action` / `text-on-action` |

`handoff/uwazi-semantic-tokens.css` and `handoff/TOKENS-MAPPING.md` mirror these for the real
repo; update them when tokens or style rules change.

### Visual rules
- Selected state is `bg-parchment`. No other selected colour.
- Selected, previewed and focus rings are drawn inside the box (`ring-inset`, the constants in
  `EntitySelectBox.tsx`), so a scroll lane never clips them; never draw an item's ring outside it.
- No thick left-border or inset accents. Use a dot, an icon colour or a tint.
- Active sidebar item: `bg-warm text-ink`, icon colour unchanged.
- Badges are `w-fit`.
- Every date prints in Settings › Collection's date format (`dateFormatAtom`): metadata values
  through `formatDateDisplay` / `formatDateText`, anything else (file dates, a record's created
  and edited dates, the phone List, an editor's last save) through `formatDate`, all in
  `utils/dateFormat.ts`. No `toLocaleDateString` for a date the reader compares.
- Layout does not shift on state change. A row that appears conditionally (a summary, a count, a
  chip row) stays mounted at a fixed height and only its contents change.
- Radii are overridden in `index.css` (`xs 2 … 4xl 16`). Entity dots are `rounded-[2px]`, track
  dots `rounded-full`, pills and badges `rounded-md`.
- Print (`print.css`): a view marks what a printed page holds with `data-print-root` (the Metadata
  tab's record, the published view's article). Its ancestors lose their screen layout, their
  other children are hidden (DocMeta stays, for the title), and the record prints one column on
  white, breaking between cards. Dark rules are `@media screen`, so dark prints light. A list
  that folds renders everything while `usePrinting()` is true (ValueChips, published
  relationship groups). Leaflet cannot fetch tiles between the print event and layout, so
  `PublishedMap` keeps a hidden paper copy at 19 × 8 cm, light, with no controls.

### Type roles
One recipe per role; the full table is `handoff/TYPOGRAPHY.md` §3.
- Title (page bar, dialog, drawer, sheet) and section heading: `text-sm font-semibold text-ink`.
- Caps label (section label, table header, stat label): `text-meta font-semibold uppercase
  tracking-wider text-ink-tertiary`. Use `SectionLabel`.
- Status badge `text-meta font-semibold`; chip `text-meta font-medium`.
- Table primary cell `text-sm font-medium text-ink`; secondary or count cell
  `text-xs text-ink-tertiary tabular-nums`.
- Input `text-sm`, `h-9`, in pages and modals (`MODAL_INPUT`). Search fields and the
  `BatchEntryModal` grid stay `text-xs`.
- Help and caption `text-xs text-ink-tertiary`. Empty message `text-sm font-medium
  text-ink-secondary`; one-line empty `text-xs text-ink-tertiary`.
- Stat figure `text-xl font-semibold tabular-nums`. Breadcrumb `text-sm`.
- UI text tops out at `font-semibold`. Text never uses `text-ink-muted`; it is for placeholders,
  disabled controls, icons and separators.

### Buttons and dialogs
- A warm button on paper outside bars and dialogs uses `WARM_BUTTON` from
  `components/shared/warmButton.ts` (fill plus `WARM_EDGE`). Buttons on warm, parchment or vellum
  grounds, in the navbar, and the Beacon take no edge.
- Action bars and modal footers have no borders, rings or edges. The ladder, in `warmButton.ts`:
  solid ink for the commit (Save, Open entity, New import); `BAR_LEAD` (no fill, ink, medium) for
  the lead action when there is no commit; `BAR_GHOST` for the rest; `BAR_DANGER` (seal text) for
  Delete. Groups are split by `BarDivider`. A selection shows its count in a fixed slot; the bar
  is not tinted.
- A toolbar that steers a view (Library masthead, Settings list toolbars, the Relationships
  toolbar) draws its controls with `components/shared/toolButton.ts`: paper, a `border-border`
  hairline, `h-8`, `rounded-md`, with rest, on (open or modified: ink border, small shadow) and
  idle states. `Select`'s default, `FiltersButton`, the Library's Display and Views and the
  Relationships Display and Connect use it; `SegmentedControl` is paper. These are paper controls
  and keep their border on warm or parchment; the no-edge rule is for warm-filled buttons and the
  bar ladder.
- Every dialog is `components/shared/Modal.tsx`; the one exception is Bert's `AgentModal`
  (a `MobileBottomSheet` on phones).
  - Widths: `sm` 28rem, `md` 32, `lg` 40, `xl` 48 (full screen below md), `grid` up to 80rem for
    spreadsheet bodies, `full` the viewport less the same 1rem inset on all four sides (full
    screen below md) for panes side by side: the Create entity modal, which draws no Beacon.
  - A `full` modal with layers (`components/shared/ModalLayers.tsx`: `LayerBreadcrumb`,
    `LayerRail`, `LayerBack`) passes `onEscape`: Escape closes the top layer, × the dialog.
  - 3rem header (`text-sm` title, inline subtitle), 3rem footer on the bar ladder (`MODAL_COMMIT`,
    `MODAL_DANGER`, `BAR_GHOST`).
  - The panel is a `gutter-host-main` host. List or step modals pass a fixed `height`.
  - `scope="pane"` covers one pane through `ModalHostProvider`. `portal={false}` when the host's
    outside-click check must see the modal as inside (drawers, the entity slide-over).
  - A control that handles Escape itself calls `preventDefault()`.
  - Bodies use `components/shared/ModalParts.tsx` (`ModalSearchRow`, `ModalList`, `ModalListRow`,
    `ModalSectionLabel`, `ModalField`, `ModalStatus`, `MODAL_INPUT`/`LABEL`/`TEXTAREA`).

## Accessibility
- A clickable row or card is never `role="button"`. It renders a stretched invisible button as
  its first child (focus ring, `aria-pressed`, accessible name); content sits above it in a
  `relative` wrapper so nested controls work. Used by `EntityCard`, `DataTable` and
  `ListCardRow` with `onClick`. Give `DataTable` a `rowAriaLabel`; the fallback is "Open row".
- A Library card is one tab stop (`components/library/cardKeys.ts`): its inner controls are
  `tabIndex -1` until focus is on one of them; the inline-end arrow enters them from the card.
  Skip links after the masthead (`LibrarySkipLinks`) reach the footer and the drawer.
- A row whose actions are all visible controls has no row target. Relationship rows
  (`rows/RowShell.tsx`) expose the entity pill ("Open Case 12.045") and the page tag ("Go to page
  14"); delete stays behind hover. `PageTag` and `RowEntityPill` stop propagation.
- Slide-overs that stay mounted get `inert` while closed. Without it, Tab reaches hidden controls
  and scrolls the pane.
- Overlays trap focus with `hooks/useFocusTrap.ts` on the panel and restore focus on close.
  `Modal` does this for every dialog.
- Hover-revealed actions add `group-focus-within:opacity-100`.
- Interactive SVG elements get `tabIndex`, `role`, `aria-label`, Enter/Space and a drawn focus
  ring.
- Type labels never use the raw type colour. `typeLabelColor` (`utils/typeColor.ts`, the only
  implementation) mixes saturated colours toward ink by `--label-mix` (55%, `tokens.css`). Check a
  new colour against the 22-colour palette in `data/cejil/typesAdapter.ts`, in dark mode, which
  is the stricter case.
- Live updates use `aria-live="polite"`, `role="status"` or `role="log"`.

## Surfaces
Per-surface rules live in `docs/surfaces/`. Before changing a surface, read its file; when
a decision about a surface changes, update that file, not this one.

| Surface | File |
|---|---|
| Relationships panel | `docs/surfaces/relationships-panel.md` |
| Creating entities | `docs/surfaces/creating-entities.md` |
| Entity preview | `docs/surfaces/entity-preview.md` |
| Metadata view | `docs/surfaces/metadata-view.md` |
| Library | `docs/surfaces/library.md` |
| Theme and branding | `docs/surfaces/theme-and-branding.md` |
| Login and account | `docs/surfaces/login-and-account.md` |
| Live translate | `docs/surfaces/live-translate.md` |
| Notifications and Bert | `docs/surfaces/notifications-and-bert.md` |
| Other surfaces | `docs/surfaces/other-surfaces.md` |

## Performance traps
- `filterState` in `LibraryView` stays memoised and keyed on content (`activeTypeIds.join(",")`,
  …). Four full-corpus memos depend on it.
- `ResultsBody` is `memo`'d and its callbacks are `useCallback`'d at the call site; an inline
  arrow there undoes the memo.
- `EntityCard` receives the deferred query as a prop and does not subscribe to `libraryQueryAtom`.
- Per-keystroke cost is React re-rendering, not the text scan. Do not optimise the scan.

## Where context lives
- Auto-memory: `~/.claude/projects/-Users-juanmnlcornejo-Developer-huridocs-uwazi-app/memory/`.
  `MEMORY.md` is the index and marks the current handoff.
- `handoff/`: the migration kit for huridocs/uwazi (`production`); `PATTERNS.md` is the external
  copy of the accessibility and interaction rules above.
- Figma: [Uwazi v3 — Screens](https://www.figma.com/design/5VSISGr1dSEKi1dGG5Noft).
- Screenshots: `images/screens/prototype/`, `images/screens/import_csv/`.
- Do not create planning or decision docs unless asked.
