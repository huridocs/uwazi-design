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
  is the stricter case.
- Live updates use `aria-live="polite"`, `role="status"` or `role="log"`.

## Surfaces

### Relationships panel
- `views/RelationshipsView.tsx` (main tab) and `RelationshipsDrawerSection.tsx` (drawer) render
  the same body, `RelationshipsPanelBody.tsx`, switched on `relViewAtom` (`list | tree | graph`).
- Filtering happens only in `useFilteredReferences.ts` (cluster → facets → search → sort). No view
  body filters on its own.
- Toolbar: `SearchBar` with `ActiveFilterChips` inline, then `ViewControls`,
  `RelationshipsDisplayMenu` (zoom, group-by, sort) and `FiltersButton`. Zoom applies to grouped
  and tree views. In the Relationships tab the toolbar is the first block of the warm lane, under
  DocMeta's rule, so the header has the same shape as on every other tab; it sits outside the
  scroller and stays at the lane's top. The search field and every control (the view switcher,
  Display, Connect, Filters) are paper with their border, the toolbar control in `toolButton.ts`,
  6px apart, as in the Library masthead. The drawer section, slide-over and Library preview have no warm lane and draw it
  on paper.
- Filters are a drawer tab where the entity view has a drawer (Metadata, Relationships and
  Document views: `RelationshipsFiltersTab`, registered with `useRelFiltersDock`). While that
  drawer is drawn the tab is the only way in and carries the dot; the toolbar's Filters button is
  drawn only where no drawer holds them (a Split pane too narrow for a drawer, the slide-over,
  the Library preview, phones), and opens the slide-over or, on phones, the sheet. With Filters
  active the drawer takes the warm ground (`filtersGround`), strip included, as the Library's
  Filters drawer does.
- `RelationshipRow` is a union: `kind="reference"` (prop `reference`), `"aggregate"` (prop
  `rel`), `"hub"`. Highlight comes from `activeRefIdAtom` or `activeAggregateIdAtom`.
- Row targets: the entity pill opens the slide-over (`previewEntityIdAtom`); the page tag jumps to
  the passage (`activeRefIdAtom`, `currentPageAtom`, `scrollToHighlightAtom`). At compact and
  detail zoom an aggregate's title is the button. A hub's member pills each open their member.
- Panel state is per scope: read through `useRelAtom*` / `relAtomFor` (`hooks/useEntityScope.tsx`).
  Without an `EntityScopeProvider` these are the global atoms. The slide-over and the Library
  preview get their own, and the slide-over resets its state on open. Add new panel state through
  `relAtomFor`. Clear with `useClearRelFilters()`.
- A grouped row shows template, card properties, status and evidence, page or time tags (up to
  three), direction and link types; at Detail its passages, each with its own tag, and "Also
  linked to" naming up to three records the panel does not show. A row leaves out what its group
  and sub-group key on (`hideFor` in `RelationshipsPanelBody.tsx`).
- Hubs (refs sharing a `hubId`, 2+ members in the filtered set) draw as one `HubRow` in the Tree
  and in both Lists (at the first member's position) and open, at every zoom, to one
  `HubMemberCard` per member (`MemberCard` variant `card`): template, title and card properties,
  the member's own link (its type only where it is not the hub's), the quote at Detail, and up to
  three records it links to outside what is shown, with no count. Past six members the pills fold
  to five and "+N". The card and the row open the preview by their stretched button; pin,
  checkbox, status, tags and delete keep their own targets.
- Default sort: list by appearance, tree and graph by most evidence.
- The only number on this surface is the tab count (`references.length`). Toolbars and info rows
  show none. Group headers give their unit in a tooltip and sr-only text. Exception: the
  evidence card (`RefEvidenceCard`, opened from a row's status chip) prints source and
  independent-publisher counts, because they are the evidence.
- The evidence card reads one section per reference when an aggregate's references differ in
  status or note (a shared head with the counts over all of them); references that agree read
  as one. A quote found in a bundled PDF carries `doc` (title, page) whatever record is focused:
  the card names the document and page as a static tag, and the tag jumps only where the focused
  record shows that PDF. Rows keep their rule. In a Split pane the card is `scope="pane"`.
  A disputed link's rule says its sources conflict only where its contest has an other side; a
  recording's clock offset is stated once, in the contest section.
- Group headers (list view, any group-by) carry the group's shape (`GroupSummary.tsx`): members as
  type dot and name, the span (period, else reported) on one axis shared by the panel's groups,
  the first page or a recording mark, the evidence mix as a bar and the direction glyph. Each part
  self-hides without data. Counts stay in the tooltips and in the header button's accessible name,
  which states the summary in words. The header is two lines at a fixed height, open or closed.
- The Contested filter (`relContestedAtom`) keeps disputed links and the links something contests
  (`isContested`) and hides where neither exists. The evidence card heads the contest "Contested
  by" (disputed link), "Disputed by" (link not disputed, something against it) or "Claim
  contested" (the dispute is the claim's, not this link's). A contested Vegas anchor carries a
  `ContestedClock` mark on its row.
- Anchoring and Direction facets hide when every reference has the same value.
- Graph (`RelationshipsGraphView.tsx`) draws on the Library's `NetworkCanvas`: the panel's entity
  fixed at the centre, the records its filtered references reach (one edge per record, its types
  and direction as arrowheads), and the links among them that the collection holds.
  `data/network/neighbourhood.ts` builds it; Focus's worker lays it out with the centre fixed
  (`fixed`), seeded from `network.json` or, with Group by, one sector per group with a caption.
  Cached by entity and reference set. A "Connect to…" path draws in carbon (`path`). A dot opens
  the preview slide-over; the open preview, active reference or aggregate is the selection; the
  panel search drives the find stepper. A new neighbourhood remounts the canvas. No cap: CEJIL's
  Corte IDH (2,739) pans at 60 fps headless.

### Creating entities
Phases 1 to 4 of the entity creation proposal (2026-11-30, six decisions approved by Juan), with
the fixes from Review's Phase 3 review. Every route in ends in the single form or in Batch
entry's grid; only a background import writes without the grid, after the same checks. For the
real repo: `handoff/DATA-SEAMS.md` §10 (what the server needs) and `handoff/PATTERNS.md` Part 5
(the Create menu and the grid).
- One rule set, `utils/createRules.ts`, for the single form (`MetadataView`), Batch entry's grid,
  Upload and the relationship picker's New entity. Required = the template's Required flag plus
  Title; Description is not required. Values are checked by property type (numeric, date, link),
  and a select value must be one its thesaurus holds (`thesaurusValueFor`, case- and
  accent-blind). Required labels carry `*` (`requiredLabel`).
- One template rule, `templateChoiceAtom` (`atoms/templateChoice.ts`): the Library's one filtered
  template, else the last used in this collection (`recentTemplatesAtom`; uploads count), else a
  collection's only template, else null. Null means ask: Create entity, Batch entry and Upload
  (button and drop) open `CreateEntityDialog` titled for the path; Import spreadsheet starts on
  "Select template…" and Continue waits. The template flagged default is never taken in silence.
- Incomplete is derived, never stored: `missingRequired(entity)` (cached per entity, record and
  template list) lists the required properties without a value in any language. `IncompleteMark`
  draws it on the card footer and the List title cell (icon) and at the record's head (line,
  naming the fields); the Status facet's Incomplete value (`wantIncomplete`) is ANDed with
  Published / Restricted. The single form and typed grid rows block on it; Upload creates
  incomplete entities, and so does Batch entry for rows from files or an import and when a
  required property has no grid column (the grid's note says so). Seed records of every collection are complete today.
- Intake facts: `Entity.intake` (`createdBy`, an ISO `createdAt`, `batch` {id, size} for a run of
  several, `source`: form, batch row, upload filename, reference) is written at creation by
  `intakeNow`. Uploaded files get a SHA-256 in the browser (`utils/fileHash.ts`, files up to
  512 MB; `crypto.subtle` has no streaming form) on `FileEntry.sha256` and the upload item, so a
  record rebuilt after a reload keeps it. `RecordFooter` prints "Created … by …", the source on a
  `ProvenanceLine` and the hash on a line of its own.
- Guards name what is lost: a dirty form may register a `prompt` and a `message`
  (`useRegisterDirtyForm`'s fourth and fifth arguments), which `UnsavedChangesGuard` uses as its
  title and text when it is the one dirty form, with Keep editing and Discard. A draft asks
  "Discard the new Diligencia?" and says "“Declaración testigo 15” has not been saved. Its 3
  filled values and 2 files (a.pdf, b.m4a) will be lost." (two files named, the rest counted;
  `discardNewEntityPrompt`, `discardNewEntityMessage`). Its Cancel asks in a `ConfirmDialog` with
  `scope="pane"`, so the drawer is covered and the Library is not. An untouched draft closes
  without asking. Batch entry does not ask: it closes at once and keeps its draft (below).
- The Create menu (`components/library/CreateMenu.tsx`) is the Library footer's one way in. Its
  main half names the template `templateChoiceAtom` gives ("New Diligencia") and opens the draft;
  with none it reads "New entity…" and opens the template list. The chevron, "More ways to
  create", opens two groups: New entity (the button's template, the other recents, three rows at
  most, then "All templates…") and Many at once (Batch entry, Upload files, Import spreadsheet
  for admins). While a batch draft waits, "Resume batch entry" ("14 rows, 3 files") is the last
  row, and Batch entry opens that draft too. There is no Upload or
  Import CSV button on the bar and no single-key shortcut. Phones: the Actions sheet has a
  "Create" group (New <template>, Another template…, Upload files, and "Resume upload" for a
  list-sheet draft) and one line saying Batch entry
  and spreadsheet import need a wider screen; the sheet is a layer on the sheet stack, so the
  template list opens on it with Back.
- The single form (`MetadataView`'s `EntityEditBody` with `draft`): Template, Title, Files, then
  the properties.
  - Files (`DraftFilesSection`): one list and one drop row; a drop anywhere on the form lands in
    it. A PDF is a document, the first the primary one; its second line reads "Reading the
    file…", then "Primary document · 34 pages · Spanish" (`utils/pdfFacts.ts`, pdf.js on the
    local file; the language is guessed from the first two pages and left out when unclear).
    Another PDF offers "Make primary"; any other file is a supporting file.
  - The first file proposes the title (`proposedTitle`: no extension, hyphens and underscores as
    spaces, first letter capitalised) and the Title label row shows "from filename" until the
    title is edited (`draftFilesAtom.titleFrom`). A typed title is never replaced.
  - The bar: Copy from, a fixed `w-[6.25rem]` slot reading "3 required left" (a button that moves
    to the next empty required field; empty at zero; seal after a blocked Save), Cancel, and
    `SplitCommit` ("Save ▾": Save, Save and create another). Save is ink (`COMMIT_FILL`), also on
    an existing entity's edit, and is not dimmed while values are missing. Inside the form
    Cmd/Ctrl+Enter saves and Cmd/Ctrl+Shift+Enter saves and creates another.
  - A missing required value reads "Fecha is required by the Diligencia template."; the line
    above the bar counts only values that are not valid. A failed save's commit reads "Retry".
  - A single save sends "Created <title>" to the Beacon with Open and Undo (`Notification.actions`,
    action kind `open`). The Undo is `recordCreatedUndoAtom`, taken after the files are attached so
    the `preview` patch attaching writes is its baseline; undoing cancels the entity's uploads
    (`cancelUploadsOfAtom`) and closes a surface showing it.
- "Open beside the document" (under the file rows while a PDF is listed; not on phones, not in a
  Split pane) moves the draft to `views/DraftBesideView.tsx`, which `App` draws in place of the
  Library while `draftBesideAtom` names the draft: the PDF from the local file in the main pane
  (`DocumentViewer` with `fileOverride`), the same form in the drawer pane, breadcrumb "Library /
  New Diligencia" with a "Not saved" chip. The form writes what it holds into the draft before it
  moves (`retypeDraftAtom`, same template; `draftPlaceRequestAtom` asks it to from outside), and
  `draftTouchedAtom` keeps a moved draft dirty. On arrival click-to-fill arms the first empty
  required field that takes a passage (not dates or thesaurus values), and after a fill the next
  one. Over a draft the floating menu offers Fill and Copy only. After Save the entity view opens
  on the saved entity.
- Batch entry (`components/library/BatchEntryModal.tsx`, rules in `utils/batchGrid.ts`, state in
  `atoms/batchEntry.ts`): `Modal` size `grid` at a fixed height. From the top: template tabs, the
  grid (with the optional row preview), the focused cell's line (`h-10`), the counts strip
  (`CountStrip`, `h-12`), the footer. The last three are always mounted.
  - One tab per template in the batch (dot, name, count of rows that hold anything; an amber dot
    on a closed tab with rows to fix) and "+ Template". Rows move between templates from a row
    selection (click a row number, Shift for a range): the line becomes "3 rows selected", Move
    to ▾, Remove, Clear. A move that would drop values names the columns first.
  - Columns: row number, Status, Title*, Document, the template's properties in template order
    (* on Required), Supporting files. Row number, Status and Title are pinned. A relationship
    field has a column where the form can edit connections (the Sample); properties that share a
    `connectionKey` are one column. A cell names existing entities by title, several with ";". A
    title that matches none is marked `NewChip` and counted; a title that is part of other titles
    is "to fix" until the reader picks one or chooses "Create … as a new …". A title several
    entities share exactly is "to fix" with one "Use the Person created 2026-11-30" per entity
    (`BatchRow.picks`, by folded title); nothing is chosen in silence. A title that is another
    row of the batch (`GridLookups.rowTargets`) links to the entity that row becomes, and the
    line says which row; a row whose named row is not created in the run stays in the grid.
    New related entities are created only by Create, through `createEntityAtom` with a title
    only and `batch`, so they set no Undo of their own: the run's Undo owns them.
  - A thesaurus value its thesaurus lacks is "to fix" with near matches and "Add … to
    <thesaurus>". Add marks the cell new and counts it; the value is written by Create and taken
    back by the batch's Undo.
  - Status (`RowStatusChip`): Ready, Incomplete, "N to fix", Not created. A value that is not
    valid, a failed or missing file and a missing Title block any row. A missing Required value
    blocks a typed row and leaves a row from a file or an import Incomplete. Tints:
    `bg-warning-light` blocks the row, `bg-seal-tint` failed.
  - Files are staged uploads (`UploadItem.staged`, `stageUploadsAtom`): their bytes go up while
    the rows are reviewed, in the same queue and Beacon task, and no entity exists yet. A cell
    shows `FileCell` (percent and a 2px carbon bar; Retry; Add again). Dropped on the grid, files
    add a row each, titled with `proposedTitle`; dropped on a row they attach (a PDF as its
    Document when it has none, anything else a supporting file); a Document cell's file dragged
    onto another row becomes that row's supporting file and its own row goes. Same name and size
    is left out; the batch holds 1,000 rows (`BATCH_MAX_ROWS`). A tab of more than 50 rows
    (`VIRTUAL_FROM`) draws only the rows in view, twelve each side and the focused row (rows are
    one height; `focusCell` scrolls to a row outside them first): with every row mounted a
    keystroke took about 150 ms at 300 rows and 160 ms at 1,000 (dev server, 2026-11-30). Create binds each file to its row's entity
    (`bindStagedAtom`); one still on its way keeps uploading as that entity's file.
  - Preview (toolbar toggle, remembered in the draft): a 20rem panel at the grid's end for the
    focused row: page 1, "Page 1 of 34 · Spanish · 2.1 MB" and the first lines
    (`utils/pdfFacts.ts`, read from the file's bytes).
  - The counts strip is the review; there is no review step. Ready, incomplete, to fix, new
    related entities, new thesaurus values, files. "To fix" and "incomplete" go to the first; the
    two "new" counts open the list of what Create will also create. The footer's "Also create the
    N incomplete rows" is ticked by default and shown only for rows from files or an import.
  - Create makes what can be made and removes those rows; rows to fix stay and the line reads "13
    entities created as Diligencia and Documento. 3 rows are left to fix." with Show them. With
    none left the dialog closes. A run that fails creates nothing and the commit reads "Try
    again"; a row the server refuses stays as Not created (`window.__batch` in dev sets
    `batchFailAtom` and `batchRefuseAtom`; there is no server to refuse anything).
  - Close, Escape and × close at once and keep the draft (sessionStorage; the upload manifest in
    IndexedDB keeps the files' handles). There is one draft per collection (`batchDraftsAtom`;
    `batchDraftAtom` is the shown collection's, which the grid edits): Batch entry in another
    collection opens that collection's draft and leaves this one as it is. The Beacon gets
    "Batch entry kept as a draft" per collection (`n-batch-draft:<corpus>`) with Resume and
    Discard; their `ref` is the collection, and Resume switches the Library to it. After a
    reload Resume reads the files back through their handles; the ones the browser cannot give
    back read "File missing" with Add again.
  - Staged uploads carry their tab's id (sessionStorage): another tab's staged files are set
    aside on load, never listed as interrupted and never pruned, and are written back into the
    shared manifest on every save. Pruning keeps every collection's draft files. Reset demo data
    discards every staged item and file.
  - A run is one batch record (`batchRecordsAtom`): every entity's `intake.batch.id`, one
    notification ("13 entities created", what else was created, rows left; Show them and Undo;
    `Notification.note` states Undo's scope) and one Activity log entry whose detail lists
    Source, Entities, Also created, Files, Undo's state and a "Rows not created" table. A later
    run of the same draft joins the record while its Undo is the current one. Show them
    (`showBatchAtom`) clears the Library's filters and ticks the batch's value in the Status
    facet ("Batch · 30 Nov, 14:32", key `batch:<id>` in `libraryStatusFiltersAtom`,
    `LibraryFilterState.batchIds`). Undo (the `uncreate` op with `batch`) also removes the
    thesaurus values the run added, except one an entity outside the batch now holds (the card
    says it was kept and why); returns the rows to their own collection's draft, before what it
    holds and up to `BATCH_MAX_ROWS` (the note says how many came back); turns the card into
    "Batch undone"; and writes a DELETE entry (`batchUndoneAtom`). A background import keeps no
    rows: its Undo says to import the file again. A saved view filtered to a batch that was
    undone since shows the chip "Batch (undone)", which removes it.
  - `openBatchAtom({ typeId, rows, source, list })` accepts a prefilled row set (`BatchSeedRow`,
    with staged `doc` and `files`, an imported row's `src` and `asNew`): the way in for Upload
    (2+ files), Import and an import's failed rows. With a draft already waiting the rows are
    added after its own, on their template's tab, and that draft opens: nothing typed is
    replaced. `batchRoomAtom` says how many more rows fit. "Fix N rows in the grid" switches to
    the import's collection first.
  - One write, `commitRowsAtom`, is behind Create and behind every chunk of a background import:
    thesaurus values and related entities first, then the entities, then their files. It
    records no undo and says nothing; the caller does. Create passes the draft's rows, so
    row-to-row links resolve; an import's chunks do not.
  - Typed text a display string cannot hold is checked and written by its property type
    (`utils/batchGrid.ts`): a link as `label|url` or the address alone (`linkParts`), a
    geolocation as `lat|lon` or `lat, lon` (`geoParts`), a date range as `from:to`
    (`rangeParts`). A thesaurus label matches in any of the collection's languages
    (`GridLookups.option`), so a Spanish value is found in an English session.
  - A row whose `__id` cell (`UPDATE_ID`, an import's `id` column) names an entity of its
    template updates it: its values are replaced by the row's, its files stay. Its chip reads
    "Updates"; an id of another template is "to fix" with "Clear the id: create a new entity";
    an id nothing has creates a new entity. Undo removes what a run created and leaves updated
    entities with their new values; the notification says so.
  - Paste and Import place their columns with the same list, `ColumnMapping`
    (`components/shared/`): one row per source column (name and first values, the property it
    goes to, what its values would do there). A pasted block is read as an import reads a
    file (`importRows`, `analyseImport`), so its cells take the same forms and report the same
    problems before they are placed.
  - Phones have no grid. A list draft (`list: true`) opens `BatchListSheet`: one template for
    all files, a card per file (upload, status, Title), the count line and the commit. Upload
    of two or more files opens it; an import never does (on a phone it runs in the background).
    Its template change moves only the rows it lists, keeping the values the new template has a
    column for. A grid draft resumed on a phone opens a sheet saying "Batch entry needs a wider
    screen. Your draft is kept." with Close and Discard draft. A list draft that a desktop
    Upload or import joins becomes a grid draft.
- Every path creates through the entity store: the relationship picker's New entity uses
  `createEntityAtom` (template record, intake, recents, Undo). An `uncreate` Undo is refused once
  an entity it created is edited, published (a patch) or linked (a reference at either end).

### Entity preview
- One body, `components/entity/EntityDetailBody.tsx`, in two hosts: `EntityDrawerPreview` (Library
  drawer) and `EntityPreviewSlideOver` (slide-over, mounted by RelationshipsView, MetadataView,
  EntityDrawer and the drawer preview while editing). The host owns only its chrome.
- The body wraps its content in `EntityScopeProvider`. The drawer preview may change the focused
  entity; the slide-over may not, because the view beneath it must keep its entity.
- The slide-over shows Metadata and Relationships only. Document, Files and Edit read the focused
  entity's file atoms and would be wrong for another entity; "Open entity" leads to them.
- "Open entity" is hidden (`invisible`) while any edit form is open (`editSessionOpenAtom`).
- On phones the preview footer keeps the commit on one line: Edit folds to its icon with a Hint,
  Permissions (and Duplicate) go to a "More actions" menu, Delete stays after the divider.
  Every target in that footer has a 44px hit box on phones (`touch-target` in `index.css`, an
  invisible ::after that changes neither the drawing nor the bar); Edit's leans to its inline
  start (`touch-target-lean`), because More actions sits closer than a centred box allows.
- Copy From: `CopyFromPicker` chooses the source, then the properties to copy. The form receives
  only the ticked `CopyUnit`s and does not save.

### Metadata view
- Drawer tabs: Relationships, Files, Template, Filters.
- Click-to-fill: focusing an input arms it (`fillTargetAtom`), and the arm survives blur. The
  label row shows `ListeningChip`. A value is committed only by a click: "Fill <Field>" in
  `FloatingMenu`, or a value row in the record. Selecting text alone never writes.
- The signal is a value in `fillRequestAtom` (`{fieldId, value, nonce}`), like `scrollToPageAtom`,
  never a callback owned by the form. `MetadataEditBody` clears `fillTargetAtom` on unmount.
- Arming ends on fill, Escape (ignored inside a dialog), the chip's ×, or Save/Cancel. Date
  inputs do not arm. A filled field scrolls into view and flashes.

### Library
- Search evidence comes from one path, `buildSnippetsFor` / `matchCategories`
  (`utils/librarySnippets.ts`, tokens from `utils/queryTokens.ts`), used by:
  - `MatchOrigin`: a row mark in the List table and the timeline spine, shown only when the match
    is in a field the row does not display.
  - Adv. Search (`libraryViewModeAtom = "results"`; code says "results", the UI says "Adv.
    Search" for the last View option and the main-pane view, "Results" for the drawer tab and the
    phone sheet) opens only when the reader picks it and stays until they pick another view. A
    search never changes the view: the view in front marks the matches and the drawer's Results
    tab lists them (on phones the Results sheet opens on submit). `clearLibrarySearchAtom` ends
    the search and leaves the view. Logic lives in `atoms/library.ts`. Layouts
    (`libraryResultsLayoutAtom`): grouped, tree, passages, spine. None repeats the title snippet.
  - Adv. Search toolbar (`ResultsSnippets/AdvancedSearchBar.tsx`, on phones in the Results
    sheet): "Search in" (`librarySearchScopeAtom`: all, title, metadata, full text, quotes) and
    "Match" (`librarySearchMatchAtom`: partial, whole) are part of the search, not filters: they
    apply in every view while a query runs, the masthead `ActiveSearchChip` names them when not
    default, its × resets them, and no filter count includes them. The match mode is an argument
    (`termIn`/`termHit`/`highlightRanges`, `parseSearchQuery(q, { match })`, `buildSnippetsFor`
    options), passed only by Library calls; marks in the Library's panes read it, with the scope,
    from `SearchMarkProvider` (`HighlightedText`'s `fieldKey` skips out-of-scope fields). The
    entity preview, PDF marks, relationships and Settings always match partially. The controls
    write `…InputAtom`s, which show at once and commit in a transition. The chips are the
    committed query parsed by `utils/queryClauses.ts`; a chip's × cuts only its clause's text.
    Quotes is offered only where entities carry `quote:` fields (`libraryHasQuotesAtom`) and
    falls back to All elsewhere (collection switch, snapshot).
    Whole words costs more per keystroke than partial, but the per-keystroke cost is still
    the re-render.
  - Every results surface (the drawer's Results tab, the rail panel, the phone sheet, Adv.
    Search's Grouped, Tree and Passages) draws a record with `ResultRecord`
    (`ResultsSnippets/ResultRecord.tsx`), the `MemberCard` shape: a stretched button opens the
    record; head (dot, h2 title, a `CountBadge` that never wraps, `headSlot`, facts) and snippets
    keep their own targets. `ResultEvidence` (Grouped, drawer), `RankedEvidence` (Passages: one
    row per record, its passages ranked, folding past three) and `SnippetLine` (one excerpt with
    its trailing tag; `PageSpine` rows too) are the only copies. Blank states come from the same
    file.
  - A passage shows once per drawn list (`passageOwners`): keyed by `docKey` and page, and by
    reference for a quote (`MetadataSnippet.refId`). Later records read "↳ Same passage as …"
    with their page tags; Spine names the earliest record on the axis.
  - What a record leaves out: the title's snippet; section labels unless it mixes properties and
    pages; a field label after the first line of its run; identical quote text (printed once with
    "N references"); template · country · year unless the set mixes templates.
  - A record's head carries a `WhereBadge` (where it matched: Title, field names, the best pages
    "p.2, p.13 +6"; under 28rem on a line of its own), `UploadStateMark`, `headSlot` and
    `PinToggle`.
  - A quote or annotation line (`MetadataSnippet.refId`, from `quote:<id>` and `anchor:<id>`
    fields) carries its reference's evidence on a line under it: `EvidenceStatus` (opens
    `RefEvidenceCard`), `ContestedClock`, `TimeTag`, publisher and reported date.
    `utils/snippetRefs.ts` resolves the reference on the record the line was found on. Las Vegas
    recordings have one Annotation search field per anchored reference.
  - Every snippet line has "Pin passage" (hover, focus, always on touch). Notebook `passages` hold
    the words with their page or reference; `passageCitation` cites a quote or annotation through
    its reference, anything else to its record. A passage joins its record's entry, or gets one of
    its own.
  - No result: `ZeroResults` offers the `zeroResultSuggestions` switches, each with its count and
    applied in one click; the empty Filters lane says why its cards are gone.
  - In Adv. Search the readout is the count alone; the query is the field and the bar's term
    chips, and the drawer's Active filters leave it out. With no result, facets at 0 hide
    (`data-results="empty"`, ticked rows stay), the chart's button names what it clears, and
    `utils/zeroResultSuggestions.ts` gives the switches that would bring results back. The
    masthead's sr-only status announces the count once the search settles.
  - `TimeSpine`: the one chronology for the timeline and the Adv. Search spine. Callers pass rows,
    `rowHeight` and `renderRow`; never recompute its geometry. Marks sit on the axis; touching
    marks share one capsule and brace with no count; the "N later" label sits at the row
    columns' start.
- Network view (`libraryViewModeAtom = "network"`, `LibraryNetworkView` → `NetworkCanvas`): the
  whole collection on a canvas, no cap. Graph from `data/network/graph.ts` (one edge per record
  pair, `networkGraphAtom`, built only in this view). Positions and Louvain communities are
  precomputed by `scripts/build-network-layout.mjs` into `public/<corpus>-data/network.json`
  (the Sample's in `public/sample-data/`); rerun it when a corpus's records or references change.
  Records the file lacks sit at their neighbours' centre. Filters, facets, brush and search
  (Adv. Search's modifiers included) read the same `filtered` list, and a search does not switch
  this view to Adv. Search. Every record is a dot at every zoom; there are no community marks.
  From 500 records (`OVERVIEW_FROM`) zooming out lowers the detail continuously (`lodAt`,
  relative zoom 1 → 2.8): dots shrink to a 2px floor (hubs most), edges thin and fade to
  hairlines, and the largest communities (2–5 by pane area) get a faint tertiary caption at
  their centre that fades out by 1.6×; zoomed in, the drawing is the node view. While
  filtering, the camera fits the matches (Fit too); matches draw full, neighbours small, the
  rest as faint points, edges only with a matching end. Up to
  `FOCUS_MAX` (1,000) matches, Focus is on by default: `data/network/focus.ts` sends the
  matches, their non-hub neighbours and the hubs they touch to `focusLayout.worker.ts`
  (ForceAtlas2 seeded from the global positions, hubs fixed on a ring outside), cached by match
  set and drawn edges. "Whole collection" keeps global positions until the filters are cleared.
  Double-click or double-tap centres the community under the pointer (its matches while
  filtering), zoomed to full detail with the breadcrumb; the first tap keeps its own action
  (a node's preview).
  The keyboard list's groups do the same on Enter.
  Display: hub edges (`HUB_DEGREE`), relationship types
  (CEJIL's Mecanismo, País, Paises, "Relacionado a" off by default, `NETWORK_TYPES_OFF`), and
  Nepal's Evidence layer. CEJIL pans at 60 fps zoomed out with no edge cache. Headless Chromium
  needs `--use-angle=metal --enable-gpu-rasterization` to measure fps; SwiftShader raster runs
  zoomed-in pans at ~7 fps.
  Interaction: hover lifts a node's one-hop neighbourhood (the rest recede); a selection keeps
  it until Escape or a click on empty canvas (`onClear`). While a selection or the find cursor
  anchors the lift, or Focus is arranging, hover is locked: a node outside the neighbourhood
  draws nothing and gets a title-only tooltip after 450 ms; a neighbour gets its ring, label and
  link to the anchor; edges answer clicks only. Neighbours are labelled by link weight, and the
  anchor's edges draw over the receded nodes. On phones the sheet's entity
  (`previewEntityIdAtom`) is the canvas's selection. Like the map, the canvas fills its pane
  (a `bleed-flush` lane with `data-gutter-bleed`, no frame); its controls sit on the 12px gutter
  and Fit keeps the top and bottom bars clear. The tooltip is anchored to its target
  (above, else below, right, left), never to the pointer. Edges answer hover and click with their
  types and, for Nepal, quotes and status (`pairEvidence`). With a search, the camera flies to the
  best match by relevance; Enter / Shift+Enter in the masthead search (`networkFindStepAtom`)
  and the "N of M" stepper move the find cursor. Labels try four spots and never overlap each
  other, the always-labelled dots or the controls marked `data-overlay`. The legend hides
  templates without relayout. Trackpad swipe pans; pinch, ⌘ + wheel and mouse notches zoom.
  The canvas region is a tab stop (arrows, + / −, 0, Escape) and its keyboard list is the
  records in view. Settings › Collection can make Network the default view. `window.__network`
  (dev builds) gives node screen positions for scripted checks.
- Library layout (`libraryLayoutAtom`, session; navbar Settings › Library layout): Drawer
  (default), Full width, Split. Full width and Split apply to the collection view at ≥1024
  only. The drawer goes; `LibraryRail` floats at the view lane's top end with Filters,
  Results, Notebook and Views and history (`libraryRailPanelAtom`, focus-trapped, Escape
  closes), each the drawer's or menu's own body. The preview, the selection list and a map
  cluster open in the same panel (`RailPane`), one panel at a time, all 29rem; a rail item
  closes them through the dirty guard. The navbar's Notebook button is hidden there; the
  rail's Notebook item carries the pin count. Scrolling views pad their end by
  `RAIL_RESERVE`; Map and Network run under the rail and read `--rail-reserve` for their
  top-end controls.
- Overview (`libraryViewModeAtom = "overview"`, `components/library/LibraryOverview.tsx`): the
  collection's landing page, first in the View menu in Drawer and Full width (never in Split's
  panes, `libraryOverviewOfferedAtom`). The Library opens on it, and a collection switch returns
  to it, until the reader picks a view. It always takes the pane's whole width: no drawer, no
  rail. It is a landing page on one paper sheet and a 12-column grid: a hero (name, description,
  the key facts as one generated sentence, Browse / Search / one more view), a hero visual from the
  collection's data (the Sync strip, the map from 20% located, else the time lanes), then bands
  divided by thin ink rules, each a heading, a large figure, a sentence and its Open link beside one
  visual, and featured records as Library cards (most connected, two per template at most,
  thumbnails by the Auto rule over the set). It reads the whole collection and has nothing applied: a search, a filter or an open
  record leaves it for Cards, and choosing it clears all three. Each chart is an entry point
  that applies its filter and opens a view; `libraryOverviewOriginAtom` then brings the reader
  back when what it applied is cleared (a view picked by hand drops it). The Network teaser
  opens the canvas centred on a community through `networkCentreCommunityAtom`. A community is
  named by its best-connected member that `canNameCommunity` allows: never a Source record
  (`NETWORK_UNNAMING_TEMPLATES`). Where the time
  section draws a concentrated window (`focusWindow`), the header's Dates names it and keeps the
  full span in its tooltip. Sections the
  collection has nothing for are left out; the header and the first two rows keep fixed
  heights while a corpus loads. The description is Settings › Collection's `description`.
  What it shows is Settings › Collection's `overview` (`OverviewConfig`, `atoms/settingsSingletons.ts`):
  landing, intro, hero visual, section order and on/off, value facets, featured mode, actions;
  `defaultOverviewConfig(corpus)` draws it as it was before it could be configured.
- Sync view (`libraryViewModeAtom = "sync"`, `components/library/LibrarySyncView.tsx`): every
  recording as a lane on one wall clock, offered only where `libraryHasSyncAtom` holds (Las Vegas).
  Model in `data/vegas/syncLanes.ts`, built once from the corpus. A lane runs from `clock_start`
  to `clock_end`, else its last anchor, then a fixed-width faded tail: the data has no durations,
  so none is drawn. Recordings without a clock to the second or minute (every 911 call) are rows
  with no bar; their group starts folded. Volley bands span the anchors within 2 s of the
  consensus; an anchor further off is an outlier tied to it. Lanes are DOM rows (the accessible
  list, virtualised) over one sticky canvas that draws the visible rows only. Window, playhead
  and folds are per pane (`atoms/syncView.ts`, in `libraryPaneScopedAtoms`). Links open in a new
  tab behind a content notice asked once per session. The playhead readout docks beside the
  lanes from a 1040px view (a key to the marks until a playhead is set); narrower, it is a
  one-line strip whose list lies over the foot of the plot. The Library's date brush is not
  drawn under Sync; a date filter set elsewhere shows as a chip in its toolbar. A plain wheel scrolls the lanes; ⌘/Ctrl +
  wheel, a pinch, or a wheel on the clock zooms. The map area reaches it only through Split's
  Sync filters, as every non-map view.
- Canvas overlays (Network and Map controls, captions, chips, tooltips) have no border and no
  shadow: `CANVAS_OVERLAY*` in `components/shared/canvasOverlay.ts`, mirrored for Leaflet's zoom
  in `map.css`. One height (2rem) and radius; buttons on `BAR_GHOST`.
- Split (`views/LibrarySplitView.tsx`): two Full width `LibraryView`s, each a `section` landmark
  ("Library, left pane" / "right pane"), with a divider (`role="separator"`, arrows, Home/End to
  a pane's 28rem minimum, double-click resets). The share is the view's own state: every mount
  and every collection switch starts at 50/50. RTL mirrors the row.
  - The left pane is the root store, so `#view=` links, Reset demo data and anything else
    written from outside a pane land there. The right pane is a jotai-scope scope over
    `libraryPaneScopedAtoms`, the Network find cursor, `atoms/rightPane.ts`'s bases and the
    entity view's own state (`ENTITY_VIEW_ATOMS` in `atoms/librarySplit.ts`: focus and history,
    files, Relationships panel, viewer page, rendition, passage and jumps, drawer tab, fill),
    built once per session so leaving the Library and coming back finds it as it was. It runs
    the collection-switch and Reset resets through its scope. A new per-pane atom goes in
    `libraryPaneScopedAtoms`, a new per-record entity-view atom in `ENTITY_VIEW_ATOMS`.
    Language, collection, Notebook and entity data are shared. Dirty forms register with their
    pane (`libraryPaneSideAtom`, `atoms/paneSide.ts`); a navigation inside a pane
    (`guardPaneNavigationAtom`, and `useDirtyGuard` under a pane) asks only about that pane's
    forms, a navigation outside the panes about all of them.
  - A pane's keys and long presses act only where the focus is, or the pointer when the focus
    is in neither pane (`paneHoldsEvent`, `components/library/libraryPane.tsx`). Each pane has
    its own Shift-range order (`SelectionOrderHost`). A rail panel's focus trap holds Tab only
    while the focus is in its pane (`data-trap-scope`).
  - Every open-entity path (card or row, the preview's "View entity", a passage hit, Network,
    Map, Adv. Search) goes through `openEntityAtom`, which in Split opens the entity view in
    the pane it was called from (`libraryPaneEntityOpenAtom`, per pane) instead of the
    full-window view. The other pane, the rail, the strip and the divider stay as they are;
    both panes may show records. The pane's Library stays mounted under it, `invisible` and
    `inert`, so Back (the tab strip's arrow; history first, then the Library) finds its
    scroll, view and preview. A collection switch and Reset demo data close it. The pane's entity view has no
    published view, and its keys are gated with `paneOwnsEvent`; `paneHoldsEvent` is false
    for a pane showing a record. In a pane the entity view's drawer may take all but 28rem
    (`SPLIT_PANE_MIN_REM`) and opens at no more than half; a pane narrower than 28rem plus
    the drawer's minimum has no drawer: the view then mounts the connected-entity slide-over
    itself (`paneOverlay` on `SplitView`), and Relationships Filters open the slide-over
    because the dock (`RelFiltersDock`) lives inside the drawer. Escape in a rail panel
    belongs to the panel that holds the focus, even when the other pane's is the top layer.
    Synced, it clears the rail by `SPLIT_RAIL_RESERVE`.
  - A pane's preview never moves the pane's focus: it shows Metadata and Relationships, and
    "View entity" for the rest; a draft is the exception. A passage hit opens the pane's
    entity view at its page. `libraryEntitiesAtom` and `networkGraphAtom` are cached by input,
    so both panes share one array and one graph.
  - Sync filters on: one time strip under both panes and one rail centred on the divider
    (`SplitSharedValue` in `libraryPane.tsx`). The left pane portals the rail and its panels
    (Filters, Results, Notebook, Views and history) into Split's layer, centred under the rail,
    so their bodies read its store. A pane's preview, selection list or map cluster opens in
    that pane, at its end, as in unsynced Split. One panel at a time across the three slots
    (`rail`, `left`, `right`): the slot that opens claims it and the others close theirs; a rail
    item first asks the open slot to close (`handOverPanel`), so a dirty edit is guarded before
    it opens. The strip is the left pane's when it wants one, else the right's. The layer is its
    own `data-trap-scope`; the portalled rail carries `data-library-pane-owner` for
    `paneHoldsEvent`. The panes clear their
    facing edges by `SPLIT_RAIL_RESERVE` (`--rail-reserve-start` for the right pane's
    canvases). An open panel covers the divider's middle; it stays draggable above and below
    the panel and by keyboard.
- Ending a search always goes through `clearLibrarySearchAtom`. The masthead readout beside the
  search box holds the result count and `ActiveSearchChip`. The only other place the total
  appears is the pagination range, which says which part of that same filtered total is shown.
- Pagination (Cards, List, Adv. Search and the drawer/rail/sheet Results tab; Overview, Map,
  Timeline, Network, Sync and Evidence draw the whole set): `LibraryPagination` sits at the end of the Library footer, where
  `ActionBar` keeps the PDF's page stepper; both draw `Folio` ("‹ 3 / 147 ›", caption type,
  ghost chevrons; the page is a field: Enter or blur goes, Escape reverts, ArrowUp/Down step;
  Home/End or Shift-click reach the first and last page). The viewer's search-match stepper is a
  second Folio in cycle mode (`onStep`, `noun="match"`): it wraps and announces each step. On
  phones, while it shows, the zoom group drops its percent and Fit. The Library's range ("31–60 of
  4,398") and page size (`LIBRARY_PAGE_SIZES` 30/60/120, default 30) are its lead.
  `LibraryPageEnd` repeats the Folio and range, centred, under the last card or row (sticky
  start, so a List wider than the pane does not carry it sideways), on the same page state; it
  is left out with one page. On phones only the chevron stepper, and the size moves to
  Display › Per page.
  - The footer folds on its own width (`components/library/footerFold.tsx`, measured on the
    `footer-row`, not the viewport): actions to icons with a `Hint`, then the size to its
    number, the range to the total, then the stepper alone. A part pushed with `ms-auto` marks
    `data-fold-push`. A new footer part reads `useFooterFold()`, never an `@[…]` query.
  - `libraryPageSizeAtom` is per collection; `libraryPageStateAtom` holds `{key, page, scroll}`.
    Both are in `libraryPaneScopedAtoms`, so Split pages each pane on its own, and the shared
    footer shows the active pane's pager ("Pages, left pane").
  - The key is `passKey` (without the chain templates' identity, new on every mount) plus the
    map area and the sort, minus the language. A different key reads as page 1: a new query,
    filter, sort, map area or collection starts over; a language switch keeps the page and its
    scroll. Back from a record rebuilds the same key, so the page holds; the
    lane's scroll is saved on unmount and restored in the lane's ref callback. A new page size
    keeps the page's first result in view.
  - Shift-range runs over the whole result order (`useSelectionOrder(filteredIds)`), so a range
    can span pages; Shift+Arrow stops at the page edge.
  - Selecting several starts from the footer, never from a card: the idle bar's "Select ▾"
    (`SelectionScopeMenu`, before the page group; on phones the Actions sheet) offers "Cherrypick" and
    "Select this page (30)" ("Select all shown" where the view does not page); there is no
    select-all of the whole filtered library. Each turns on `librarySelectModeAtom`, where a plain click on a
    record, a snippet or a matched property toggles it, and a ground click does not end it.
    Cmd/Ctrl and Shift + click and the long press still start one from the view. No checkbox
    is drawn on cards or in the bar.
  - While selecting the bar holds three things: the bulk actions at its start (Edit, Export
    and Delete as icons with a Hint; Change template and Permissions in Actions), and
    at its end the selection control and Clear. The control is the same `SelectionScopeMenu`
    in a fixed 9rem slot, "652 selected ▾" centred, with at most one short caption below the
    middle, only when something needs saying ("3,746 hidden by filters"), so neither moves
    the other. Its menu
    opens with where the selection sits, as text ("30 on this page", "622 on other pages",
    "3,746 hidden by filters"), then the scopes: Cherrypick (when select mode is off),
    Select / Deselect this page, Drop N hidden by filters, Show the selected records,
    Clear selection. A selection still spans pages and filters by cherrypicking. The pager after the group shares a grid cell
    with an unseen copy of the unfiltered collection's pager (`FooterHold`), so a filter
    turned on or off never moves the group. The selection list opens in the drawer only
    when a selection starts from nothing (a modifier click or long press) or select mode
    starts (`enterSelectModeAtom`); later ticks leave the drawer on its tab or preview,
    which the list would replace, and "Show the selected records" reopens it
    (`showSelectionList`). The drawer's Results records draw the selected look.
  - The selection is ids and a filter change drops none; clearing the filters brings the
    hidden ones back as selected. An action on a selection holding hidden records asks first
    (`HiddenScopeDialog`; "Only the N in view" is the commit, "All N" the ghost); Delete's
    confirm names them. The selection drawer lists every selected record, so its Actions
    menu does not ask.
  - Phones: the count and its one line are a button that opens a sheet with where the
    selection sits, the scopes, every action and Clear selection last; Clear is also an
    icon on the bar, and there is no Filters
    button while selecting (the end menu holds it).
  - Adv. Search and the Results tab read the same page state as Cards and List, so page N holds
    the same records in every view; Adv. Search's scroller registers as the lane for the scroll
    restore. Spine pages its rows and draws its axis from every dated result (`TimeSpine`
    `domain`). Passage folding is per page: the first record on the page owns a shared passage.
  - Snapshots carry `pageSize` as an optional key; a view saved without it opens at 30.
- Upload (`atoms/fileUploads.ts`, run by `useFileUploadRunner` in `App`): any file type, any
  number, in the background. Upload creates no entity by itself (`uploadPicked` in
  `LibraryView`, for the menu's picker, a drop on the pane and a dropped folder; the same name
  and size twice in one pick is one file). One file opens the single form with the file in its
  Files block and the title proposed from its name (`draftFilesAtom`, `draftTitlesAtom`). Two or
  more are staged (`stageUploadsAtom`) and open Batch entry with a row per file, on phones its
  list sheet (`openBatchAtom` with `list`); files past the batch's room are left out and a
  notification says how many. The template is the one `templateChoiceAtom` gives (asked first
  when it gives none; see "Creating entities"). A PDF is the entity's primary
  document, any other file its first supporting file with no preview (Uwazi creates entities
  from PDFs only; the task card says it needs a server change). `uploadFilesAtom` (an entity per
  file at once) has no caller left in the app. Cards and List rows carry
  `UploadStateMark`, never a number. Three files at a time in 5 MB chunks; a failed request
  retries after 0, 1, 3 and 5 s, then fails with Retry. States: queued, uploading, uploaded,
  processing, ready, failed (with reason), cancelled. Same name and size within a batch is left
  out; 2 GB per file.
  - The Beacon is the only indicator: one task ("Uploading 214 of 1,200 files, 3 failed"), amber
    while waiting or paused, seal when only failures are left. The drawer draws it with
    `UploadTaskCard`: actions, the files virtualised (failed first, ready folded). A batch that
    ends with failures sends one notification with Show failed (`NotificationAction` kind
    `uploads`).
  - Offline (or Dev panel › Uploads › Drop connection) pauses without errors and resumes from each
    file's last chunk. The manifest is in IndexedDB (`utils/uploadManifest.ts`, with Chromium's
    file handles, never the bytes); after a reload the task reads "Interrupted: N files to
    continue" and Continue reads them back or re-selects them by name, size and last modified.
    Offset resume is the prototype's own: Uwazi takes one request per file.
  - A draft's form has a Files block under Title (`DraftFilesSection`, see "Creating entities"):
    PDFs are documents (the first is the primary document, "Make primary" moves one up), any
    other file is a supporting file. The form holds them in `draftFilesAtom`
    (a retyped draft keeps them; the dirty guard counts them) and uploads nothing. On Save the
    entity is created, then `attachUploadsAtom` queues them as that entity's files
    (`UploadItem.attach`): they join its record, its card carries `UploadStateMark`, and a cancelled
    or dismissed file leaves only the record. They are not restored after a reload, since the
    created entity is not either. Cancel discards them with the draft.
  - The Library pane is a drop target (`useLibraryDrop`): every file, folders walked. A box marked
    `data-drop-owner` takes its own drops and the pane's overlay steps aside over it.
    `beforeunload` warns only while bytes are being sent. `window.__uploads` (dev) drops the
    connection, fails requests and reads the queue.
- Date filter: bounds are a day or a day and "HH:MM", read as UTC (`dateBoundMs`). A record with
  `Entity.span` (a Nepal event's start and end at its precision) matches when the span overlaps;
  others are a point at `createdAt`. The filter, its presets, the brush and the timeline view all
  use `entityInRange`. Time fields show only where a record is timed to the hour.
- Map area filter: in the Map view, a pan or zoom by the reader writes the visible bounds to
  `libraryMapBoundsAtom` (150 ms after the map settles); a cluster click zooms, so it counts.
  The map's own fits, a pane resize and a pin click do not, so opening the view narrows nothing. The bounds compile to one `map` node
  (`entityInMapBounds`; records without geo fail it), so the brush, facet counts and masthead
  follow. The map draws `unbounded` (the results without the area) and keeps the reader's view
  while an area is set; `filtered` narrows that list. The "In map area" chip clears it without
  a refit. The atom reads null outside the Map view, and leaving the view, a collection switch,
  Clear all and Reset demo data drop it. Snapshots carry it as the optional `mapBounds` key,
  which also sets where the map opens.
- Permissions facet (Uwazi's `AssigneeFilter`, huridocs/uwazi issue 10020): the last facet card,
  as in Uwazi's `FiltersForm`, for signed-in admins only (`libraryPermissionsAllowedAtom`, Uwazi's
  `NeedAuthorization` default; for anyone else a pick does not filter). `PermissionsFacetCard`
  lists the users and groups records are shared with, under "Can view" (read) and
  "Can edit" (write), keys `read:<id>` / `write:<id>`, one Match mode for both; `missing`
  keeps records shared with no one. A list with no option reads "No options found", Uwazi's
  MultiSelect empty state. A record's members are
  `entityMembersAtom` (`atoms/entityChanges.ts`): the session's Permissions changes, else
  `seedMembersOf`, a stable seed (four in ten records shared with no one), less users and groups
  deleted in the session. Settings' "Shared with N entities" counts the open collection.
- A lock means restricted, nothing else (huridocs/uwazi issue 9974): a restricted record carries
  `RestrictedMark` (a padlock) on its Library card footer and List title cell, and the
  Permissions action draws people (`Users`), never a lock.
- There is no Share button: Permissions (people icon) is the one door into the sharing dialog,
  titled Permissions, with General access and People and groups. A member's level is two words,
  Can view | Can edit (`LevelSegment`), never an eye and a pencil: a pencil reads as editing a
  field. The fixed Administrators and Editors row says Can edit in words.
- Facets compile to an AND of nodes (`compile` in `utils/libraryFilter.ts`); a group (OR of two
  facets, NOT of one) is one node. A facet's counts skip the whole node it sits in, so inside a
  group they show what a tick would add or remove. Value facets and ranges have a Match mode
  (any / all / none / missing, `libraryFacetMatchAtom`); `none` and `missing` keep only records
  whose template carries the property. Several facets are counted in one pass with
  `forEachFacetBase`, not one `matchesAll` pass each.
- Search history: `atoms/savedViews.ts`, recorded on settle (1.2s, Enter, blur) with the filter
  state it ran under (`LibrarySnapshot`), per collection, last 20, in sessionStorage. The search
  box's recent list shows the first 8 distinct queries and re-runs the words only; the Views
  menu's history restores the filters too.
- Saved views: the masthead's Views menu (`SavedViewsMenu`). A `LibrarySnapshot` lists every
  atom that decides what the Library lists and how it draws it (`captureLibrarySnapshot`,
  `applyLibrarySnapshotAtom`); a new filter atom joins both and `snapshotFilterCount`. Views are
  per collection in localStorage; "Copy link" puts the snapshot in `#view=…`, which `useViewLink`
  applies on load and then removes. Match modes, range bounds and groups are optional snapshot
  keys (`match`, `ranges`, `groups`): a view or link saved before them opens with the defaults, and
  an old Country/Descriptor "AND" opens as `all`.
- Notebook: one per collection (`atoms/notebook.ts`, localStorage `uwazi:notebooks`; the old
  `uwazi:cases` key is moved over once on load): pinned records and markdown notes. `PinToggle`
  pins from a card footer, the entity header (`DocMeta`) and a relationship pill. `NotebookPanel`
  (navbar Notebook button; a sheet on phones) lists the pins, the notes and the citation list
  built by `utils/notebookCitations.ts` (Nepal: the quoting source's URL, publisher and date, the
  link's status, the PDF page; CEJIL: the summa.cejil.org record and its anchored quotes).
  Exports: copy as text, Markdown, CSV, named `notebook-<collection>-<date>`. Reset demo data and
  the Dev panel clear saved views, notebooks and history.
- Tabs: `count` is inventory and sits in the flow. `dot` marks user-set state behind an unselected
  tab and is absolutely positioned (filters, doc search, the Library drawer's tabs).
- Thumbnails:
  - Display › Thumbnail is Auto / On / Off / Per row (stored under `preview`). Auto is on when at least
    half of the filtered results have a preview: an image, a document's first page (CEJIL file
    records, Sample documents, Nepal PDFs) or a recording (CEJIL Audiencias, Nepal videos). A
    YouTube recording draws its still (`YouTubeStill`, `Entity.youtubeId`) under the play mark;
    a warned item, a non-YouTube host or YouTube's 120px placeholder draws the plain tile. CEJIL therefore opens with thumbnails. The menu note gives
    the answer and the count (`libraryThumbAutoAtom`, `previewCount`). Auto counts what the
    Content card's Contains counts (`carriesContent` in `utils/entityContent.ts`); `entityContent`
    always puts the record's `preview` kind in Contains, so the two never disagree. CEJIL media
    values are Video or Audio by URL kind, linked or stored by host. Read the resolved answer
    from `libraryCardInfoAtom.preview`, never the stored value. Whenever thumbnails are drawn,
    by Auto or On (Per row: every card in the row), every card keeps the slot, with a `QuietMark` where there is no preview; a
    grid row never mixes shapes. Off drops the slot from every card.
  - Per row: each grid row keeps the slot (QuietMark where a card has none) when any of its cards
    has a preview by `carriesContent`; a row with none draws text cards. The rule is
    `thumbSlotsPerRow` (`atoms/library.ts`), read by the Library with the column count the grid
    drew, so rows reform with the pane, Size, Frame, the drawer, Split and the page, and the first
    card in view keeps its place. `libraryCardInfoAtom.preview` counts Per row as drawn while any
    result has a preview; List draws it as On (one chip column).
  - An empty slot (QuietMark) sits on `bg-placeholder` (#FCFBF7; dark #282826) with an inset
    hairline edge `inset-ring-border-placeholder` (#FCFCFC; dark #2C2C2B), drawn inside the box so
    the slot keeps its size; not vellum or parchment. Its plaque is 16 / 22 / 24px for Small /
    Medium / Large in either frame: 15% of the landscape band's height or 8% of the portrait slot's,
    capped at 1.5rem; the list chip keeps the 16px floor.
  - Card text clips at three lines: the title and a text property value (`CardValue lines={3}`).
    The subgrid tracks grow with them, so a row's cards keep one height. One line stays for
    labels, dates and periods, coordinates, chip rows, filenames, the footer and the List row; a
    relationship row's `CardValue` keeps one line.
  - Frame (`libraryThumbFrameAtom`) is one choice per grid. Portrait is `aspect-[3/4]`; in it Size
    sets the column width (`cardGridCols`: 11 / 14 / 18rem, always narrower than landscape's
    21.5rem, never fewer than two columns), and Columns defaults to Auto in every layout.
    Landscape defaults to 3 columns in the Drawer layout (`cardColumnsDefault(layout, frame)`).
  - Fit (`libraryThumbFitAtom`): `auto` covers when the image's orientation matches the frame
    and mats otherwise; `cover` fills; `contain` mats.
  - Every box has a definite size before load. The list chip is always square.
  - A document shows its whole first page, filling the portrait slot from the top. In the
    landscape band and the list chip (`fromText`) the sheet starts just above the page's first
    line, measured per bitmap (`pdfThumbInk`), because the band otherwise showed blank margin.
  - `PdfPageThumb` rasterises at the live box width and records it in `data-thumb-w`. Its
    IntersectionObserver uses the nearest scroller as root; with the viewport as root the
    600px margin never applied inside the Library pane. A failed render is not cached.
  - PDF thumbnails do not render in a background tab; use `scripts/check-thumbs.ts`.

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

### Login and account
- Behaviour follows Research's inventory of Uwazi (`dev/results/uwazi-auth-flows.md` in the main
  checkout). Mock state is `atoms/auth.ts` (sessionStorage, cleared by Reset demo data): a password
  per user (seed accounts `uwazi`; an invited user without one has none), the failed-login count,
  recovery keys (24 h, spent on use; the key `expired` never works), unlock codes and the outbox.
  The one 2FA code is `MOCK_2FA_CODE` (246810), for setup and for the login's second step.
- `sessionStateAtom` (`atoms/users.ts`) is signed in or out. The prototype opens signed in as
  `signedInUserIdAtom`. Log out (`logOutAtom`) goes to the Library: a public collection (Settings ›
  Collection, Public instance) shows it to the anonymous visitor with Log in in the navbar and no
  Settings or Tools (`settingsAccessAtom` allows nothing); a private one (the default) shows only the
  login screen (`App`). `endSessionAtom` (Dev panel › End session) is an ended session: the login
  screen with a note, then back to the last work view (`returnToAtom`, a prototype addition).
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

### Notifications and Bert
- `Beacon` (navbar right cluster) is the indicator; `NotificationsSlideOver` is the log.
  - Beacon: a `rounded-md bg-warm` button with no edge, showing the `UwaziLoader` mark coloured by
    the most urgent unread item (seal, amber, carbon, ink), animated only while a task runs. It
    expands for a new task, on hover and on a flash, and collapses on phones.
  - Drawer: Tasks (`tasksAtom`) then notifications grouped New / Today / Earlier, cards
    tinted by kind, Retry on errors, Mark read, dismiss, Clear all. Opening does not mark read.
  - Toasts: the Beacon drains `toastsAtom` into notifications. `ToastContainer` renders only in
    the catalog.
- Bert (`components/agent/AgentModal.tsx`, `atoms/agent.ts`): "Ask Bert" or ⌘K / Ctrl K. The name
  shows in the UI; code keeps `agent*`. Identity is `BertMark` (two squares); `UwaziLoader` means
  working. Replies are mocked and streamed. Context is a narrowing chain (`agentScopeAtom`,
  `agentChainAtom`). Dropdowns portal because the modal clips.

### Other surfaces
- Files view: `focusedId` (the open file) is separate from `selectedIds` (checkboxes). The drawer
  shows the open file when nothing is ticked.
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
  downloadable files, says it needs the server. Nothing in the block or its dialog is solid ink.
  The head carries the entity's `UploadStateMark` while its files upload.
  The record folds past five files; no files, no block. A section label is one line on desktops;
  on phones it wraps to two and clamps (full text in `title`), bound by `noStrayWords`.
- Import spreadsheet (`components/import-csv/ImportFlow.tsx`, mounted by the Library and by
  Tools › Import CSV; admins only): the file is read in the browser and nothing is created
  before the reader has seen what it would do.
  - Step one, `NewImportModal`: one CSV, or a ZIP with `import.csv` and its files at its root
    (`utils/csvParse.ts`: an RFC 4180 parser that detects `,` `;` or tab, and a ZIP reader on
    `DecompressionStream`; no ZIP64), and the template ("Select template…" when the rule gives
    none). Continue reads it; a file that cannot be used is refused there with the reason (not
    text, no rows, no `import.csv` at the root).
  - Step two, `ImportMappingModal`: `ColumnMapping` over the file's columns. A header matches a
    property's name or its label in any language, case- and accent-blind (`autoMap`); "Title"
    and the template's title label are Title; `id`, `file` / `files` and `attachments` are
    Uwazi's; a `__es` suffix names the column's language. Where the last import into the
    template put a header wins over the name (`rememberMapping`, localStorage
    `uwazi:import:mapping:<corpus>:<template>`; "Match by name instead" forgets it). A property
    takes one column per language. Each column reports its own problems ("12 values are not
    dates; use dd/mm/yyyy. First: row 14, …"); unknown thesaurus values offer "Add the N to
    <thesaurus>", never added in silence. The counts strip is the dry run.
  - Rules (`utils/csvImport.ts`; a row becomes a `BatchRow` and is checked by the grid's
    `checkRow`): several values with `|`, a multiselect also `;`; a thesaurus value as
    `group::value`; dates dd/mm/yyyy, dd-mm-yyyy or ISO; a range `from:to`; a location
    `lat|lon`; a link `label|url`; relationship values are titles (an unknown one is a new
    entity, counted; part of a title, or the title of several entities, is "to fix", and a
    background import fails those rows); a column for another language is kept as
    that language's value; an entity has one title. A property with no grid column is named
    and left out.
  - Up to 1,000 rows (`IMPORT_GRID_ROWS`) go to Batch entry's grid as rows from an import
    (`src`: file and spreadsheet row, printed on the record as "↳ from casos.csv · row 14",
    `IntakeSource` kind `import`), where they are fixed and created. No import record is
    kept for them: the batch is the record.
  - More rows, any ZIP, and any file on a phone run as a background import
    (`atoms/csvImports.ts`, `real`; the work is `atoms/csvImportRun.ts`): Uwazi's stages and
    copy, one Beacon task. "Creating thesauri" adds the accepted values, "Creating
    relationships" the new related entities, "Creating entities" writes a tenth of the file
    per step (25 to 500 rows) through `commitRowsAtom`; a ZIP's files are read out of it and
    queued as their entities' uploads. A row that fails names its value and the form it should
    have. Uwazi's stop rules apply (500 failed rows, 25 in a row, 60% of the first 50). The
    rows live in memory: a reload ends the import as failed, and says so.
  - When it ends (completed, cancelled or stopped) what it created is one batch: the grid's
    notification with Show them and Undo, and a log entry with its failed rows. The status
    page's footer adds Show them, "Download failed rows" (the file's own header and cells, plus
    "Import row" and "Import problem", to correct and import again) and the lead "Fix N rows in
    the grid" (`fixImportRowsAtom`), disabled with the reason after a reload and on phones.
  - The Sample's seeded imports have no file. `registerCsvImport` without a `payload` still
    runs the old scripted job; nothing in the app calls it that way.
  - Sample files with rows that fit and rows that do not: `app/public/import-samples/`.
- Metadata extraction: extractors and suggestion states are per-corpus stores (`atoms/extraction.ts`).
  Suggestion rows are derived from the entities (current value read through the entity overlay);
  Accept writes the entity. Train and process runs are timers with one Beacon task each;
  the page restarts a run that a reload interrupted. No Reject, no "Accept all".
- Nepal protests 2024–2026 (`data/nepal/`, `public/nepal-data/`): a real open-source corpus,
  built from Research's seed by `scripts/build-nepal-corpus.mjs` (the seed lives in the main
  checkout's `dev/results/nepal-seed`, outside git). Rerun the script; do not edit the JSON.
  The build enforces the privacy rules (no named minor or withheld casualty, no phone or
  e-mail). Verification is the first property facet (`defaultfilter`), after Status, Template
  and Content, the order Uwazi gives built-in and property filters. Its List opens on its own columns
  (`COLLECTION_COLUMNS` and `listCells` in `listColumns.tsx`). A reference's quote is a search
  field ("Quote" on both ends), so search and Adv. Search snippets
  reach it through `entitySearchFields`, with no second index.
  - Documents: 23 Government of Nepal PDFs, unaltered, in `public/nepal-data/docs/`; their
    per-page OCR text, issuer and source in `docs.json`. 51 records (sources and the actions they
    record) have one as primary document. The OCR text is the rendition and the search text.
    A reference whose quote was found in a PDF carries `file` and `page`; the page tag shows
    only on a record that displays that PDF.
  - Media items (`nepal_media`): the record leads with `MediaItemCard` (its own chunk, preloaded
    when the collection loads); the properties in `MediaItemView.covers` are not repeated as
    fields. A bundled image always shows attribution and licence, in the lightbox too
    (`EntityImage.credit`). `graphic` / `distressing` items are covered until revealed and never
    show a picture on a Library card. `misattributed` opens with an amber note and its
    fact-checks. The record's document and media builders (`profileParts.ts`) load with the
    corpus.
  - `[data-covered]` belongs to the overlay stack (`index.css` hides everything under it);
    a component's own covered state uses another attribute.
  - The build also stops on a bundled image without licence, licence link or attribution, a
    document without issuer or source URL or listed as link only, and a contact in document
    text that is not an institution's.
- Las Vegas, 1 October 2017 (`data/vegas/`, `public/vegas-data/`): a real open-source corpus
  Juan asked for, the recordings of the shooting placed and timed to the second, built from
  Research's seed by `scripts/build-vegas-corpus.mjs` (the seed lives in the main checkout's
  `dev/results/vegas-seed`, outside git). Rerun the script with `VEGAS_DENYLIST` pointing at the
  seed's `privacy-denylist.txt`; the list never enters the repo and the build stops without it.
  Do not edit the JSON. Then rerun `scripts/build-network-layout.mjs vegas`.
  - The build stops on every rule of the seed's `validate.py` and README §10.5: a denylisted
    name (victims, the gunman, private people), a phone or e-mail other than the map's group
    address in the map's Source, a social handle, short or thumbnail link, a recording without a
    graphic or distressing warning, a file/thumbnail/image/poster property, a label describing a
    person hit, a 911 call with title text, a label, an unlisted property or an unrounded
    position, an audio link outside the two archive.org items or without its evidence note, a
    select value outside its thesaurus, a reference joining templates its type does not allow, an
    unresolved id, a count without its as-of date.
  - Nothing is stored: recordings are links. Every recording is covered (`MediaItemCard`) and
    its card draws the video or audio mark, never a still. A 911 call's link is its archive.org
    audio file; its media card starts the compilation at the call's offset.
  - Dates are Las Vegas wall-clock time stored as UTC (`VEGAS_UTC_OFFSET`, named under the date
    filter). Timed records carry their time in `createdAt` and `span.seconds`, so the date sort,
    the brush (minute and second buckets), the filter's time fields and the spine work to the
    second. Only the clock properties print a time (`RecordContext.timed`).
  - `captures` and `derived_from` carry a media anchor (`Reference.mediaAnchor`): Relationships
    rows show it as a `TimeTag` that opens the recording at `&t=` where the host can seek, and
    the Notebook cites the recording at that offset and clock time.
  - Camera paths and venue footprints are `Entity.shape`, drawn under the pins by
    `LibraryMapView`. `sync_offset_seconds` is a range facet. Verification leads the facets, then
    Recording kind.
  - Sync analysis: `utils/syncAnalysis.ts` (pure, `vegasSyncAtom`) recomputes the seed's sync check
    from the `captures` anchors: per moment the median clock, spread, MAD and outliers (> 2 s);
    per recording the offset to the medians, drift (spread of implied starts), title check and
    confidence; volley intervals; the NYT and official comparisons, all from summaries. Check:
    `npm run check:sync`. It shows as the Sync card on a recording, Sync quality on the Overview
    (with a full table), and the Map's "Bearing to source, computed" layer, which is never a
    camera's facing.
- Paragraph extraction: extractors and per-entity statuses are per-corpus stores
  (`atoms/paragraphExtraction.ts`); paragraphs are derived per entity. A target template needs a
  rich text and a numeric property; only Red Travesía has one, so it holds the seed and the
  Sample starts empty, with the wizard saying what a target needs.
- Catalog: the logo toggles `ComponentCatalog`. Add shared components as a `CatalogEntry` with a
  live demo.
- Mobile: `<768` / `768–1023` / `≥1024` (`atoms/viewport.ts`). On phones every nested view is a
  bottom sheet, and sheets stack: `sheetStackAtom` (`atoms/sheetStack.ts`) holds the open layers
  and `useSheetLayer` registers one. `MobileBottomSheet` and `Modal` both register, so a dialog
  opened from a sheet is the next layer. Desktop never registers.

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
