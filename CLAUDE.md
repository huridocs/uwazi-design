# Uwazi 2026 prototype — main

Conventions and decisions that the code does not make obvious. Read this once per session.
History, measurements and incident notes live in auto-memory (see "Where context lives").
This is `main`, the reduced branch. `playground` carries more (see "What main does not have").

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
- Branches: work lands on `playground` first. `main` takes only what Juan names, ported by hand;
  never merge one branch into the other.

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

## Data model

### References and relationships
Uwazi v2 stores one `Relationship { from, to, type }`; either end may carry a text anchor
`{file, selections[], text}`. The prototype keeps a simpler shape:

- `data/references.ts`: each row is a `Reference` with `sourceEntityId`, `targetEntityId`,
  `relationType`, `direction` (default `outgoing`), optional `sourceSelection` (the text anchor;
  absent means an entity-to-entity link), optional `targetSelection`, optional `hubId`.
- `utils/relationships.ts`: `deriveRelationships(refs)` groups by `(targetEntityId, relationType)`
  at runtime. Direction is not in the key; incoming and outgoing to the same target and type merge
  into one row with `directions[]` of length 2. A relationship exposes `refIds`, `evidenceCount`
  (`refIds.length`) and `firstPage` (undefined when no backing reference is anchored).
- The list view renders references; the tree and graph render relationships.
- Full write-up for the real repo: `handoff/DATA-SEAMS.md`.

Known gaps, kept on purpose:
- Target-side anchors exist only in `ref-tt-1..3`; there is no jump to the target passage and no
  grouping or filtering by target text.
- No inverse relationship-type labels (v2 stores one `type`).
- No `createdBy`, source kind or confidence on references. Filters on those need data first.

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
  they are the table's column headers. The line is left out (no space kept) when the relationship
  type reads as the field's title, compared trimmed and case- and accent-blind (`sameLabel`):
  CEJIL's País is title and value. `reduce` (`list|distinct|count|min|max|first`) is not drawn
  on the record: the rows already show the values. `reduceInherited` stays for a surface that
  shows a column without its rows; Bert's context names the mode.
- Record and edit form place relationship fields at their template position; there is no
  "Relationships" heading. A multi-column group renders once, at its first member. CEJIL profiles
  are put in template order by `orderByTemplate`; fields the template does not declare go last.
- Edit mode: inherited values are read-only. `RelationshipFieldEditor` edits the connection,
  with an entity picker filtered by `targetTypeId`. "Source" opens the entity in the slide-over
  (`EntityOverlay`).
- Simplification: connections are explicit `connectedEntityIds`, not derived from references.

### Documents
- Files are addressed by `_id`, not filename. CEJIL `files.json` has 5,245 records but only six
  filenames. `docPagesOf` reads `_id` first and falls back to the filename for unrecovered records;
  removing the fallback empties full-text search for those records.
- `scripts/recover-cejil-docs.cjs` calls a third party's production server. It is serial,
  entity-capped (`CEJIL_RECOVER_LIMIT`) and byte-capped (`CEJIL_RECOVER_BUDGET_MB`), and stops on
  429/5xx. Do not parallelise it or raise the caps.
- A CEJIL entity without a PDF reads a connected one's (`cejilRenderedDoc`). The snippet path
  carries that as `borrowedFrom`, printed as `↳ from <document>` by `BorrowedDocLine`, on a line
  that is already mounted. `↳ from` and `↳ copied from` render through `shared/ProvenanceLine.tsx`.
- Document tab renditions: `documentFormatAtom` = `pdf | text | html` switches the rendition of the
  default primary document. `DocumentViewer` keeps the PDF mounted and hidden, because remounting
  leaves the canvases blank. Rendition text is `data/velasquez-judgment-{en,es,fr,ar}.txt`, parsed
  by `data/documentRenditions.ts`. All four languages stay on the same judgment so references
  line up; FR/AR use the EN PDF. AR renders RTL.

### Templates
- A template (`TemplateDef`, `data/templates/types.ts`) uses Uwazi's property types and flags and
  is the one source for an entity's form, record, Library card, list columns, facets and sort.
  One store per collection (`atoms/templates.ts`) holds the seed plus edits from Settings ›
  Templates; code outside React reads it through `data/templates/mirror.ts`.
- Readers go through `utils/templateProjection.ts` (`blankFieldsFor`, `recordFieldsFor`,
  `projectRecordFields`). A saved record is laid over the template as it is now: the template
  gives fields, order and labels, the record gives values by `name`.
- A rename changes the label and keeps `name`. A removed property keeps its values; re-adding the
  same label with another type gets a suffixed name. Both differ from Uwazi on purpose. Spec and
  divergences: `handoff/DATA-SEAMS.md` §9.

### Settings stores
- A settings domain's records live in a store built with `createSettingsCollection`
  (`atoms/settingsCollection.ts`): seed plus a created/patched/deleted overlay, ids from
  `newSettingsId`, overlay in sessionStorage. Settings and every other reader use the store,
  never the seed. Thesauri (`atoms/thesauri.ts`) predate it.
- Scope: what describes a collection's content (templates, thesauri, relationship types,
  filters, menu, pages, translations, languages, imports, extractors) is per corpus. What
  describes the people who sign in (users, groups, the account) is global.
- Membership is by group id on the user; a group's member count is derived.
- Every store registers with `registerSettingsReset`; Settings › Dashboard › "Reset demo data"
  clears them all.
- Every settings editor and form page edits through `useSettingsDraft`, which registers with
  the dirty guard. Dirty compares with the last save; call `markSaved` on a page that stays
  open.
- Usage: `atoms/settingsUsage.ts` answers what a template, property, thesaurus, value,
  relationship type, group, user or language is used by (pure logic in `utils/settingsUsage.ts`).
  Deletes go through `components/shared/SettingsDeletes.tsx` on `ConfirmDelete`, which lists the
  impact and, where Uwazi refuses, names the rule and offers only OK. A confirm message says only
  what the code does.
- A child row removed inside an open editor (property, value, filter group, sub-link) gets an Undo
  in the Beacon (`useSettingsUndo`), not a dialog.
- Every settings create, save and delete goes through `useSettingsNotify().record`: one Beacon
  notification plus an Activity log entry (`atoms/activityLog.ts`). A save to a list that lives
  only in a page's state passes `log: false`. Editor footers show `LastSavedLine`. Transient
  feedback that changes no record stays on `useNotify`.
- Collection, Global CSS & JS and Filters are per-corpus singletons (`createSettingsSingleton`,
  `atoms/settingsSingletons.ts`). The window title, the Library's default view and its Template
  facet read them.
- Relationship types are one registry per collection (`atoms/relationTypes.ts`); the Sample's is
  `relationTypesAtom`, shared by Settings, the Relationships panel and the template editor.
  Settings never lists `no_label`.
- Settings is gated by the signed-in role (`settingsAccessAtom`): collaborator sees Account only;
  editor sees Account and the two extraction pages; admin sees everything. The navbar's Tools
  menu and the Library footer filter through the same check. There is no login screen on `main`:
  the default user is an admin, and the Dev panel switches role.
- Every Settings page is one of three shells: `SettingsListPage` (intro, toolbar, table, lead
  create action), `SettingsEditor` (list → detail, Cancel then the commit) or `SettingsFormPage`
  (one form, Discard changes then Save). Bodies use `SettingsSection`, `SettingsFieldRow`,
  `SettingsCheckList`, `SettingsStat`; empty lists use `SettingsEmptyState`. A form keeps fields
  and prose at 40rem (`data-measure`); a `data-table` block is exempt. A table of per-corpus
  records passes `corpusScoped`. Row actions show on hover and focus; a row that opens its editor
  has no pencil.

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
- No thick left-border or inset accents. Use a dot, an icon colour or a tint.
- Active sidebar item: `bg-warm text-ink`, icon colour unchanged.
- Badges are `w-fit`.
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
One recipe per role; the full table is `handoff/TYPOGRAPHY.md` §3. On `main` it covers Settings
and the files ported with it; other surfaces have not had the pass yet.
- Title (page bar, dialog, drawer, sheet) and section heading: `text-sm font-semibold text-ink`.
- Caps label (section label, table header, stat label): `text-meta font-semibold uppercase
  tracking-wider text-ink-tertiary`. Use `SectionLabel`.
- Status badge `text-meta font-semibold`; chip `text-meta font-medium`.
- Table primary cell `text-sm font-medium text-ink`; secondary or count cell
  `text-xs text-ink-tertiary tabular-nums`.
- Input `text-sm`, `h-9`, in pages and modals (`MODAL_INPUT`). Search fields stay `text-xs`.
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
- Every dialog is `components/shared/Modal.tsx`; the one exception is Bert's `AgentModal`.
  - Widths: `sm` 28rem, `md` 32, `lg` 40, `xl` 48 (full screen below md), `grid` up to 80rem for
    spreadsheet bodies.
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
  is the stricter case. Where a template is chosen (`TemplateSelect`, Change template, the bulk
  edit drawer's summary) the name is ink and the square dot carries the colour. A CEJIL template
  with no colour in the dump takes one from the adapter's palette, so every dot is filled.
- Live updates use `aria-live="polite"`, `role="status"` or `role="log"`.

## Surfaces

### Relationships panel
- `views/RelationshipsView.tsx` (main tab) and `RelationshipsDrawerSection.tsx` (drawer) render
  the same body, `RelationshipsPanelBody.tsx`, switched on `viewAtom` (`list | tree | graph`).
- Filtering happens only in `useFilteredReferences.ts` (cluster → facets → search → sort). No view
  body filters on its own.
- Toolbar (`RelationshipsToolbar.tsx`): `SearchBar` with `ActiveFilterChips` inline, then
  `ViewControls`, `DisplayMenu` (zoom, group-by, sort) and `FiltersButton`. Collapse and expand
  all live in `FiltersRow.tsx` (`CollapseControls`). Zoom applies to grouped and tree views.
- `RelationshipRow` is a union: `kind="reference"`, `"aggregate"`, `"hub"`. Highlight comes from
  `activeRefIdAtom` or `activeAggregateIdAtom`.
- Row targets: the entity pill opens the slide-over (`overlayEntityIdAtom`); the page tag jumps
  to the passage (`activeRefIdAtom`, `currentPageAtom`, `scrollToHighlightAtom`). At compact and
  detail zoom an aggregate's title is the button. A hub's member pills each open their member.
- Panel state (facets, search, view, group-by, sort) is global in `atoms/filters.ts`: the main
  tab, the drawer section and the slide-over share it. Only the Filters slide-over's open state
  is per scope (`scopedFiltersOpenAtom`). Sort defaults to appearance.
- The only number on this surface is the tab count (`references.length`). Toolbars and info rows
  show none.
- Graph (`RelationshipsGraphView.tsx`): wheel zoom needs a native `{ passive: false }` listener;
  tooltips are HTML positioned from `getBoundingClientRect`, never SVG inside the zoom transform.

### Entity preview
- One body, `components/entity/EntityDetailBody.tsx`, in two hosts: `EntityDrawerPreview` (Library
  drawer) and `EntityOverlay` (slide-over, mounted by RelationshipsView, MetadataView,
  ReferencePanel and the drawer preview while editing). The host owns only its chrome.
- The body wraps its content in `EntityScopeProvider` (references only). The drawer preview may
  change the focused entity; the slide-over may not, because the view beneath it must keep its
  entity.
- The slide-over shows Metadata and Relationships only. Document, Files and Edit read the focused
  entity's file atoms and would be wrong for another entity; "Open entity" leads to them.
- "Open entity" is hidden (`invisible`) while any edit form is open (`editSessionOpenAtom`).
- On phones the preview footer keeps the commit on one line: Edit folds to its icon with a Hint,
  Share and Permissions go to a "More actions" menu, Delete stays after the divider.
  Every target in that footer has a 44px hit box on phones (`touch-target` in `index.css`, an
  invisible ::after that changes neither the drawing nor the bar); Edit's leans to its inline
  start (`touch-target-lean`), because More actions sits closer than a centred box allows.
- Copy From: `CopyFromPicker` chooses the source, then the properties to copy. The form receives
  only the ticked `CopyUnit`s and does not save.

### Metadata view
- Drawer tabs: Relationships, Files.
- Click-to-fill: focusing an input arms it (`fillTargetAtom`), and the arm survives blur. The
  label row shows `ListeningChip`. A value is committed only by a click: "Fill <Field>" in
  `FloatingMenu`, or a value row in the record. Selecting text alone never writes.
- The signal is a value in `fillRequestAtom` (`{fieldId, value, nonce}`), like `scrollToPageAtom`,
  never a callback owned by the form. `MetadataEditBody` clears `fillTargetAtom` on unmount.
- Arming ends on fill, Escape (ignored inside a dialog), the chip's ×, or Save/Cancel. Date
  inputs do not arm. A filled field scrolls into view and flashes.
- Relationship fields and multiselects with two or more values draw through `ValueChips`
  (`components/metadata/ValueChips.tsx`): natural numeric order (131.2 before 131.47), quiet chips
  when every record shares a template (mixed templates keep the entity pill; a relationship field
  draws nothing before its title), and past three measured lines
  a fold to "Show all N"; expanded, a filter field and "Show fewer". Chips past the fold are not
  rendered. The list is named with its count.
- CEJIL's link-only relationship groups hold their first 15 records (`REL_CONN_CAP`,
  `data/cejil/profile.ts`) and carry the full count in `totalConnected`. The chips count every
  record once: the fold reads "Show 15 of 29", the open or unfolded list ends with "15 of 29
  listed", and there is no "+N more". The cap stays because the fold's measure lays out every
  chip once: uncapped, Corte IDH's record (1,459 Mecanismo) took 461 ms to paint against 77 ms
  (dev server, 2026-10-23).
- While a field is armed, a multiselect drawn as chips shows "Fill <Field>" at the end of its
  card head (`FillChipsAction`, `MetadataCard`'s `action`): one click fills the whole set as one
  line, in the order the chips print. The chips keep their own buttons.
- `ThesaurusPicker`: a multiselect whose list folds gets an All / Selected (N) switch at the end
  of the search row (`FacetSection`'s `searchAside`, `showOnly`). Selected lists the ticked
  values; search applies within it; a row unticked there stays until the view changes.

### Live translate
- Uwazi's inline edit, admins only: Settings menu › Live translate (ON/OFF row, `liveTranslateAtom`).
  While on, `LiveTranslateStrip` sits under the navbar (amber, "Live translate is on.") with
  "Turn off live translate", and Escape ends it unless an overlay holds Escape; the way out in
  Uwazi was only the pressed button (huridocs/uwazi issue 9973). The strip marks the root
  `data-live-translate`, which underlines interface text dashed amber (`index.css`).
- A click on underlined text does not run the control: `LiveTranslateEditor` (capture-phase
  listener, targets `LIVE_TRANSLATE_TARGETS`, kept in step with the CSS) opens a dialog with the
  text's key and one field per installed language, the default language read-only as the key.
  Save writes Settings › Translations (`saveTranslationsAtom`). The innermost text that is a key
  wins; a label with no key yet joins the User Interface context (`extraUiKeysAtom`, starting from
  `uiStringDefaults`), because the prototype carries only the first 412 of Uwazi's System keys.

### Library
- A lock means restricted, nothing else (huridocs/uwazi issue 9974): a restricted record carries
  `RestrictedMark` (a padlock) on its Library card footer and List title cell, and the
  Permissions action draws people (`Users`), never a lock.
- There is no Share button: Permissions (people icon) is the one door into the sharing dialog,
  titled Permissions, with General access and People and groups. A member's level is two words,
  Can view | Can edit (`LevelSegment`), never an eye and a pencil: a pencil reads as editing a
  field. The fixed Administrators and Editors row says Can edit in words.
- View modes (`libraryViewModeAtom`): cards, list, map, results.
- Permissions facet (Uwazi's `AssigneeFilter`, huridocs/uwazi issue 10020): the last facet card, as
  in Uwazi's `FiltersForm`, for signed-in admins only (`libraryPermissionsAllowedAtom`, Uwazi's
  `NeedAuthorization` default). "Can view" lists the users and groups records are shared
  with at read, "Can edit" at write, with one AND/OR in the card title row for both (`libraryPermissionFiltersAtom`,
  keys `read:<id>` / `write:<id>`). A list with no option reads "No options found". A record's members are
  `entityMembersAtom` (`atoms/entityOverlay.ts`): the session's Share changes, else
  `seedMembersOf`, a stable seed (four in ten records shared with no one), less users and
  groups deleted in the session. Settings' "Shared with N entities" counts the open collection.
- Search evidence comes from one path, `buildSnippetsFor` / `matchCategories`
  (`utils/librarySnippets.ts`, tokens from `utils/queryTokens.ts`), used by:
  - `MatchOrigin`: a row mark in the List table's Match column, shown only when the match is in
    a field the row does not display.
  - Results (`"results"`): a search switches to it and remembers the previous view;
    `clearLibrarySearchAtom` restores it. Leaving Results during a query cancels both. Logic
    lives in `atoms/library.ts`. Layouts (`libraryResultsLayoutAtom`): grouped, tree, passages.
    None repeats the title snippet.
- Ending a search always goes through `clearLibrarySearchAtom`. The masthead readout beside the
  search box holds the only count and `ActiveSearchChip`.
- Recent searches: `librarySearchHistoryAtom`, recorded on settle (1.2s, Enter, blur), deduped,
  capped at 8, in sessionStorage.
- Selecting several starts from the footer, never from a card: the idle bar's "Select ▾"
  (`SelectionScopeMenu`, at the bar's end; on phones the Actions sheet) offers "Cherrypick" and
  "Select this page (N)" (this page is what "Show more" has loaded); there is no select-all of the whole
  filtered library. Each turns on
  select mode (`enterSelectModeAtom`, `librarySelectModeAtom`), where a plain click on a record,
  a snippet or a matched property toggles it, and a ground click does not end it. Cmd/Ctrl and
  Shift + click and the long press still start one from the view. No checkbox is drawn.
  - While selecting the bar holds the bulk actions at its start (Edit, Export and Delete as
    icons with a Hint; Change template and Permissions in Actions), and at its end the
    same `SelectionScopeMenu` in a fixed 9rem slot ("652 selected ▾", at most one caption
    below it, "3,746 hidden by filters") and Clear. Its menu opens with where the selection
    sits ("120 on this page", "4,278 not loaded", "N hidden by filters"), then the scopes: Cherrypick
    (when select mode is off), Select / Deselect this page, Drop N hidden by filters, Show the selected
    records, Clear selection. A selection still spans filters by cherrypicking.
  - The selection list opens in the drawer only when a selection starts from nothing or select
    mode starts; later ticks leave the drawer as it is (`showSelectionList`), and "Show the
    selected records" reopens it.
  - The selection is ids and a filter change drops none; clearing the filters brings the hidden
    ones back as selected. An action on a selection holding hidden records asks first
    (`HiddenScopeDialog`; "Only the N in view" is the commit, "All N" the ghost); Delete's
    confirm names them. The selection drawer lists every selected record, so its menu does not ask.
  - Phones: the count is a button that opens a sheet with where the selection sits, the scopes,
    every action and Clear selection last.
- Tabs: `count` is inventory and sits in the flow. `dot` marks user-set state behind an unselected
  tab and is absolutely positioned (filters, doc search, the Library drawer's tabs).
- Thumbnails: one treatment, set in `EntityCard`: a landscape band (`h-24`) with `auto` fit (an
  image whose orientation matches the frame covers it; anything else, squares included, is
  matted). `EntityThumbnail` keeps both frames and all fits as props for the stories. Every box
  has a definite size before load; the list chip is square; a document shows its whole first
  page. `PdfPageThumb` rasterises at the live box width (`data-thumb-w`). PDF thumbnails do not
  render in a background tab; use `scripts/check-thumbs.ts`.

### Theme and branding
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
- Standard is the app bar: logo, Library with its collection picker (or the locator), Tools, then
  the utilities with their labels. It draws no menu links.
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
  - The utilities are Standard's in every layout: Beacon, Ask Bert, Settings (or Log in
    for a visitor) and the theme toggle, with their labels. The menu layouts add only the links.
  - The Settings menu gains the Tools entries, which have no button in the bar, and a
    Collection row (below).
  - The Beacon is `overlay`: its box keeps its collapsed size and the expanded rail opens over
    the links beside it, so they neither move nor fold.
- In the menu layouts the collection is chosen in the Settings dropdown (a visitor, who has no
  Settings dropdown, has no picker there): the Collection row goes deeper, and its list takes the dropdown's place, one collection per row, name over
  description, the current one `bg-parchment` with a check. Enter opens on the current
  collection; arrows, Home and End move; Escape returns to the row, and the next Escape closes
  the dropdown and returns focus to Settings.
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
  the built-in wordmark 14.7px tall; Compact 112 × 24 (`Wordmark` `size="sm"`). A custom logo is
  never enlarged.
- Under a taller bar controls keep their size and sit on the centre line; menu links stay
  `text-sm` at every height (`text-xs` in Compact). The current link's 2px rule is on the
  bar's bottom edge at every height.
- The Navbar marks the root `data-header-layout` and `data-header-height`, and `index.css` sets
  `--spacing-navbar` from them (3.25rem; 2.5rem Compact; 4.5rem, 5.5rem). The Navbar never sets
  both. Anything measured from the bar reads that variable.
- `scripts/check-header-layouts.mjs <dir>` checks all four in light and dark at 1360 and 900,
  with a full-colour bar, signed in and as a visitor (overlap, centring, 32px menu links, link size, the utilities, the default logo box, height,
  tab order, the fold, a group by keyboard, RTL, the phone sheet, the file round trip, axe),
  then the three heights with an uploaded wide wordmark and a square badge. It takes about
  fifteen minutes. `SECTIONS=6,7` runs chosen sections; section 9 opens the Settings
  dropdown's Collection (menu layouts) and language lists and fails on clipped text. A reload
  returns to CEJIL, whose menu has six links and no group; the Sample's seed has one.

### Login and account
- Behaviour follows Research's inventory of Uwazi (`dev/results/uwazi-auth-flows.md` in the main
  checkout). Mock state is `atoms/auth.ts` (sessionStorage, cleared by Reset demo data): a password
  per user (seed accounts `uwazi`; an invited user without one has none), the failed-login count,
  recovery keys (24 h, spent on use; the key `expired` never works), unlock codes and the outbox.
  The one 2FA code is `MOCK_2FA_CODE` (246810), for setup and for the login's second step.
- `sessionStateAtom` (`atoms/users.ts`) is signed in or out. The prototype opens signed in as
  `signedInUserIdAtom`. Log out (`logOutAtom`, the navbar's Settings menu and Account's footer)
  goes to the Library: a public collection (Settings › Collection, Public instance) shows it to the
  anonymous visitor with Log in in the navbar and no Settings or Tools (`settingsAccessAtom` allows
  nothing); a private one (the default) shows only the login screen (`App`). `endSessionAtom` (Dev
  panel › End session) is an ended session: the login screen with a note, then back to the last
  work view (`returnToAtom`, a prototype addition).
- Screens without the navbar, on `AuthLayout` (`components/auth/AuthLayout.tsx`): `LoginView`
  (appView `login`: Log in, Two-step verification, Forgot password as modes of one page),
  `SetPasswordView` (`set-password`) and `UnlockAccountView` (`unlock-account`), opened from
  `authLinkAtom`. What a finished flow did shows in the login screen's message line
  (`loginNoticeAtom`); Uwazi uses toasts and these screens have no Beacon.
- Forgot password ends on its own screen (`LoginView` mode `sent`, huridocs/uwazi issue 9748):
  "Check your email", the address on a line of its own, Back to log in, Send it again and Use
  another email. It stays until the user leaves it and reads the same for any address.
- Kept from Uwazi: username only; one "Login failed" for an unknown user, a wrong password and a
  locked account, after a random 500–1000 ms; six failed passwords or codes lock the account and
  send Account locked; forgot password answers the same for any email; a saved password clears the
  lock and returns to log in without signing in; the unlock link does the same; the welcome email is
  always sent and an admin's password on a new user is optional; every user Save, Reset 2FA and
  Unlock asks for the admin's password (`PasswordConfirmModal` checks it); no self-service 2FA
  disable.
- Emails do not leave the prototype: `SentEmailsModal` lists them (Welcome, Password recovery,
  Account locked, Uwazi's subjects and bodies) and their link opens the page. It opens from the
  auth screens' `DemoAccounts` note, Users & Groups and the Dev panel.
- Password strength (huridocs/Internal-Issues#591): where a password is set (Account, the user
  form, `SetPasswordView`), `PasswordStrength` (`components/shared/`) sits under the field: three
  segments and one line, with guidance when empty ("At least N characters. A short phrase works
  well."); typed, the line is the level and advice, never the character count. It advises and
  blocks nothing; Save stays enabled. The estimate (`utils/passwordStrength.ts`) is length in
  code points against one number,
  `PASSWORD_POLICY.minLength` (unsettled: the issue proposes 15, OWASP L1 allows 8). Every boundary
  and line of copy derives from it: the minimum or more is Strong, the last third of the way to it
  (two thirds, rounded up) Fair, shorter Weak. A short list of common passwords and one repeated
  character read Weak at any minimum; no composition rules. Weak and Fair
  are amber, Strong green, never seal. Those fields have Show / Hide (`PasswordInput` in Settings,
  `AuthPasswordField` on the auth screens). Log in and `PasswordConfirmModal` show nothing.

### Notifications and Bert
- `Beacon` (navbar right cluster) is the indicator; `NotificationsDrawer` is the log.
  - Beacon: a `rounded-md bg-warm` button with no edge, showing the `UwaziLoader` mark coloured by
    the most urgent unread item (seal, amber, carbon, ink), animated only while a task runs. It
    expands for a new task, on hover and on a flash, and collapses on phones.
  - Drawer: Tasks (`activitiesAtom`) then notifications grouped New / Today / Earlier, cards
    tinted by kind, Retry on errors, Mark read, dismiss, Clear all. Opening does not mark read.
  - Toasts: the Beacon drains `toastsAtom` into notifications. `ToastContainer` renders only in
    the catalog.
- Bert (`components/agent/AgentModal.tsx`, `atoms/agent.ts`): "Ask Bert" or ⌘K / Ctrl K. The name
  shows in the UI; code keeps `agent*`. Identity is `BertMark` (two squares); `UwaziLoader` means
  working. Replies are mocked and streamed. Context is a narrowing chain (`agentScopeAtom`,
  `agentChainAtom`). Dropdowns portal because the modal clips.

### Other surfaces
- Files view: `focusedId` (the open file) is separate from `selectedIds` (checkboxes). The drawer
  has no tab strip; it shows the open file when nothing is ticked.
- The Files tab's bar: with the drawer drawn (`useDrawerDrawn`, set by `SplitView`), a selection's
  Download and Delete are the drawer's and the bar keeps Add file, the select controls and the
  count; without it (phones, a Split pane too narrow for a drawer) the bar carries them. Below
  30rem of its own width the bar folds to icons with a Hint, one select toggle and "2 of 2".
- An entity's files show outside the Files tab through `components/files/EntityFilesBlock.tsx`:
  at the record's end, after its metadata, as the masonry's last full-width item (so the Metadata
  tab, the Library preview and the entity view's drawer have it). The Document tab has no files
  menu: its strip and the preview's action bar carry none. The row is the View
  target (the file in a `Modal`, PDFs in `DocumentViewer`); Download (`<a download>`, named for its
  file) is its one drawn control, an icon with a Hint
  placed beside it (`placement="start"`), since above or below would cover Download all or the
  next row's icon. On phones every target in the block and its dialog is 44px; the
  row's icon grows into the row's padding, so rows keep their height. Download all, in the heading from two
  downloadable files, says it needs the server. Nothing in the block or its dialog is solid ink. The
  record folds past five files; no files, no block. A section label is one line on desktops; on
  phones it wraps to two and clamps (full text in `title`), bound by `noStrayWords`.
- A file's role is set at upload and never changed (Uwazi does not re-rank files).
  `DocumentGroup.isPrimary` is data written by `AddFileModal`; the rendered primary document is
  the first primary group by `order`. `AddFileModal`'s "Add as" is a radio group with a readback
  line (`roleReadback`).
- Import CSV: imports are a per-corpus store (`atoms/csvImports.ts`, seed in `data/imports.ts`,
  Sample only) with Uwazi's stages and copy. `useCsvImportRunner` (mounted by `App`) moves every
  unfinished import and keeps one Beacon task each, whatever view is open. The list is a
  `SettingsListPage`, the status page a `SettingsContent`; Cancel and "Download failed rows" are
  on its footer. Admins only, from Tools and the Library footer (`useRegisterCsvImport`).
- Metadata extraction: extractors and suggestion states are per-corpus stores
  (`atoms/extraction.ts`, seeds on the Sample only). Suggestion rows are derived from the
  entities; Accept writes the entity through the entity overlay (G12). Train and process runs are
  timers with one Beacon task each; the page restarts a run that a reload interrupted. No Reject,
  no "Accept all".
- Paragraph extraction: extractors and per-entity statuses are per-corpus stores
  (`atoms/paragraphExtraction.ts`); paragraphs are derived per entity. A target template needs a
  rich text and a numeric property. No collection on `main` has one, so every collection starts
  empty and the wizard says what a target needs; a Sample template given both properties in
  Settings › Templates becomes a target.
- Preserve: one extension token per user (`atoms/preserve.ts`), requested on the page and stored
  at once.
- Catalog: the logo toggles `ComponentCatalog`. Add shared components as a `CatalogEntry` with a
  live demo.
- Mobile: `<768` / `768–1023` / `≥1024` (`atoms/viewport.ts`). On phones every nested view is a
  bottom sheet, and sheets stack: `sheetStackAtom` (`atoms/sheetStack.ts`) holds the open layers
  and `useSheetLayer` registers one. `MobileBottomSheet` and `Modal` both register, so a dialog
  opened from a sheet is the next layer. Closed sheets are `inert`. Desktop never registers.

### What main does not have
Removed in the Playground Split (2026-09-08) and kept on `playground`; take them from there
rather than rebuilding:
- The Library's chronology: Timeline view, `TimeBrush`, `TimeSpine`, the Results spine layout.
- Thumbnail size / frame / fit controls.
- The Metadata drawer's Template tab (`TemplateStructure`) and Document tab.
- File re-ranking (promote, demote, active primary) and the file drawer's Translations tab.
- Also playground-only: the When view, per-scope Relationships panel state, the Anchoring and
  Direction facets, the "Most evidence" sort, and one-member hubs read as plain aggregates.
- Not ported with Settings (2026-10): the login screen, the Red Travesía and Nepal corpora, the
  Sample v4 seed, the research tools (F1–F7), the Content card. Settings on `main` reads main's
  own Sample templates.

## Performance traps
- `filterState` in `LibraryView` stays memoised and keyed on content (`activeTypeIds.join(",")`,
  …). Four full-corpus memos depend on it.
- `ResultsBody` is `memo`'d and its callbacks are `useCallback`'d at the call site; an inline
  arrow there undoes the memo.
- `EntityCard` receives the deferred query as a prop and does not subscribe to `libraryQueryAtom`.
- Per-keystroke cost is React re-rendering, not the text scan. Do not optimise the scan.

## Where context lives
- Auto-memory: `~/.claude/projects/-Users-juanmnl-Developer-huridocs-uwazi-app/memory/`.
  `MEMORY.md` is the index and marks the current handoff.
- `handoff/`: the migration kit for huridocs/uwazi (`production`); `PATTERNS.md` is the external
  copy of the accessibility and interaction rules above.
- Figma: [Uwazi v3 — Screens](https://www.figma.com/design/5VSISGr1dSEKi1dGG5Noft).
- Screenshots: `images/screens/prototype/`, `images/screens/import_csv/`.
- Do not create planning or decision docs unless asked.
