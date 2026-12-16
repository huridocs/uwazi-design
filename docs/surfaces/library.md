# Library

Part of the conventions in the root `CLAUDE.md` (vocabulary, layout, accessibility apply here too).

- Search evidence comes from one path, `buildSnippetsFor` / `matchCategories`
  (`utils/librarySnippets.ts`, tokens from `utils/queryTokens.ts`), used by:
  - `MatchOrigin`: a row mark in the List table and the timeline spine, shown only when the match
    is in a field the row does not display.
  - The card's sort-and-search box (`EntityCard`, `data-part="sort-search"`, huridocs/uwazi#10144,
    temporary): the first item of the metadata track, `bg-vellum/40`, extra to First 3 / First 5 and
    shown with Metadata off. It holds the value the order is by (Date added, Date modified,
    Country, a `prioritySorting` property; full date for a date sort; "No value" when empty), and
    up to two properties the query matched that the card does not show (`hiddenMatchFields`,
    excerpt marked, then "+N more matches"; a field counts as shown by key or label). The sorted
    value shows only when the card does not already show it: a sorted property that is one of
    the card's visible lines stays there with no box (Metadata off or past the limit, the box
    carries it). A date line that prints only years (CEJIL's "2021") does not count: the box shows
    the full date the order compares. No arrow in the box; the toolbar's direction button says the order. Title,
    Template and Relationships are always on the card: no box, no shade. Relevance adds nothing. It appears or goes only on a
    sort or query change; with a box sort every card claims the metadata track, and with a query only when some card on
    screen has a match to list (`matchTrack`, one answer for the grid), so a title-only result
    keeps no empty track. The fill goes from `bg-vellum/40` to `bg-vellum` on a hovered,
    previewed or ticked card, which is `bg-parchment`. The
    phone List (`MobileEntityList`) does not have it: its line shows template, country and date.
- Sort direction: `SortDirectionButton` and the Sort select are one button group, direction first
  (`joined` on both: shared border, outer corners only), in the same measured box, so
  it folds into the Display menu with Sort; there `SortDirectionSegment` shows the two orders by
  name under the keys. Both word the order by the sort's kind (`utils/sortOrder.ts`: "Newest
  first", "A to Z", "Highest first"); Relevance has no direction and the button goes idle. A
  record without the sorted value (date added, date modified, country, a property) sorts last in
  either direction.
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
    pages; a field label after the first line of its run, and every field label where its
    matches are in one property (the `WhereBadge` names it; beside pages that property's name
    is the section label in place of "Properties"); identical quote text (printed once with
    "N references"); template · country · year unless the set mixes templates.
  - A record names a property once per place, with one name: the `WhereBadge` and the label
    over the excerpts both read `MetadataSnippet.field`, which is the template's label. The
    properties an adapter hoists (`country`, `descriptors`) take it from `Entity.hoistedLabels`
    (CEJIL: "País", "Descriptores"). No line between the badge and the excerpts repeats the
    fields: `MatchedTerms` there is `missedOnly`, the terms the record does not hold.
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
    applied in one click; the empty Filters lane says why its cards are gone. It is the one
    zero-result state in Results, Adv. Search, Cards and List: one line in Settings' words
    ("Nothing matches “q” with 2 filters on"), the switches, then Clear search and Clear filters.
    The time strip keeps its "No results to plot" line and no button. A query with no result is
    not recorded in recent searches (`logSearchIfFound` in `LibraryView`).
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
  anchor's edges draw over the receded nodes. On phones a tap opens the entity in the Library's
  sheet at its low detent and it stays the canvas's selection (the open entity, as on desktop; Sync
  too); a connected entity opened from the sheet stacks over it and does not move the
  selection. Over these two views the sheet has three detents, low (40dvh, where it opens),
  half (60) and full (92), one per drag of the handle; a drag down from low closes it. Every
  other sheet has half and full. At 60dvh the sheet covered the Sync lanes and left the
  canvas about 70px. Below full height that sheet is not modal (`MobileBottomSheet nonModalBelowFull`, only over
  Network and Sync): no scrim, the canvas and the lanes above it pan and take taps, a tap on
  another node or lane swaps the sheet's record, a tap on empty canvas closes it, and Tab is
  not held in it (`useFocusTrap` with `trap: false`; the dialog drops `aria-modal` and keeps its
  label). Escape and × close it and the focus goes back to what opened it. Dragged to full
  height, or with another sheet stacked on it, it is modal again, with the scrim and the trap.
  While it is passive:
  - Escape closes it only when the focus is inside it or on nothing; in the search box or on
    another control the key is that control's. On the canvas Escape ends the selection, which
    closes the sheet through the canvas's own rule.
  - A sheet the page opens (View, Display, Views, Filters, the navbar's menu, Notebook, any
    `Select` outside it) does not stack on it: it is a first layer of its own
    (`sheetDetachedAtom`), with no "Back to Entity" and a × that closes only itself, and the
    record stays parked under its scrim, inert, at its detent. Parking was chosen over closing
    the record first: closing would lose the reader's place, and with unsaved edits it would
    raise the dirty guard for a record they did not close. What is opened from inside the
    sheet (its own Select, a dialog, a connected record) stacks on it as before; the test is
    where the press or key landed.
  - Opening the form (`editSessionOpenAtom`, the sheet's `raised`), or focusing a text field in
    it, takes it to full height, where it is modal: the keyboard's inset comes out of the
    sheet's height, and at 40dvh the form had no room left.
  - The sheet passes the record's id as `contentKey`, so after the record is swapped the focus
    goes back to the last node or lane on close, not the first.
  It takes its height in the render that opens it: the canvas selects on pointer-up, and one
  frame of scrim took the browser's follow-up click and closed the sheet. Like the map, the canvas fills its pane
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
  visual, and featured entities as Library cards (most connected, two per template at most,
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
  - Every open-entity path (card or row, the preview's "Open entity", a passage hit, Network,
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
    "Open entity" for the rest; a draft is the exception. A passage hit opens the pane's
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
- Records created this session (`utils/createdThisSession.ts`: `intake.createdAt` at or after
  the session's start, kept in sessionStorage). The Library's rule stays: the search and the
  filters decide what is listed. No row is injected and no row carries a "new" mark.
  - Readout: when the list leaves out records created this session, the readout ends with
    `ReadoutAction` "1 new entity hidden · Show". In the 15rem slot it reads "1 new hidden ·
    Show" and the sentence gives up its noun and the query chip ("10 results", "92 of 107");
    on the readout's own line (phones, narrow panes) the sentence stays whole. The button is a
    filter chip's height, so the slot does not change height.
  - Show (`showSessionCreatedAtom`) sets the search and every filter aside
    (`librarySetAsideAtom`, a `LibrarySnapshot`, per pane) and ticks Status › Created this
    session, so the list is those records. The readout then offers "Back to search" (or "Back
    to filters"), which restores the search, the filters and the view as they were
    (`restoreSetAsideAtom`). Unticking the value by another route drops what was set aside.
    Focus moves from Show to Back and back.
  - Status › "Created this session" sits after Incomplete and before the Batch values, is
    ANDed with the rest of the card as they are, and is listed only while the collection holds
    such a record (or the value is ticked).
  - "Date added" breaks ties within a day by `intake.createdAt` (`compareDateAdded`), so the
    records of one day keep the order they were made in, newest first by default.
  - The List's Date cell prints a new record's day where the collection's own records carry a
    `datePrecision` (Nepal), and the year where they do not (the Sample), as its neighbours.
  - A batch or import that made incomplete records titles its notification "13 created, 2
    incomplete" and adds "Show incomplete" beside "Show them": the Library on the batch's
    Status value ANDed with Incomplete, the search and other filters cleared
    (`showBatchIncompleteAtom`). The card's action row wraps; a button's label does not.
- In-place editing in the List (`components/library/ListGrid.tsx`, rules in
  `utils/listCellEdit.ts`; creation proposal area 5, phases 1 to 3). Desktop only: a tablet's
  List is the plain `DataTable`. The phone List has no editing: a row opens the Library's
  preview sheet (the drawer's preview, `EntityDrawerPreview`), whose Edit opens the form in the
  sheet; a connected entity opened from it stacks on top (`MobileOverlayStack`). Bulk edit is
  listed in the phone's Actions sheet, disabled ("Bulk edit needs a wider screen").
  - Where a cell edits (`listCellKind`): title, text, numeric, date, select and link in the cell
    (a link as `label|url` or the address, split at the last "|", `utils/linkValue.ts`; an
    address without its scheme is stored as https; refused with Batch entry's message when it
    is not an http(s) link, also on a record with no link yet; a label edit that keeps the
    stored address is not checked); multiselect (ticks with a search),
    relationship (the form's picker, `RelationshipFieldEditor compact`, on the connection) and
    markdown (a textarea) in a popover; every other property type, a select or multiselect
    bound to no thesaurus and a relationship to any template in the drawer's edit form ("Edit in
    form": the preview opens on its form, focused on that field through
    `requestMetadataFocusAtom` with `edit`; in a Split pane, whose preview leaves the pane's focus
    alone, a preview asked for its form takes the focus until another entity is previewed). `aria-readonly`: built-in columns (Template, Date
    added, Relationships, Country), `listCells` columns, a property the row's template does not
    declare, and a relationship field the form shows read-only (CEJIL's projections). A
    relationship that inherits still edits its connection: the List prints the connected
    titles, never the inherited values.
  - A popover is a portal under the cell (above it where there is more room), so the sideways
    lane does not clip it. It opens on the value as it is (a typed character opens it too),
    traps the focus, and closes with Done, Escape (one a control inside claims is the
    control's, as the picker's Escape with text typed) or a click outside. It commits what it
    holds when that changed, as one undo. Done and Escape give the focus back to the cell; a
    click outside leaves it on what was clicked (the search field, another cell), and gives it
    to the cell only when it fell to the page. A picked entity stays in the picker for the next
    one.
  - Cells print several values as "A, B +2" (a relationship: its first title "+4") and a
    paragraph's first line. A markdown property is a column, off by default in Display: its
    cell prints the first line that holds text, without the markup or code fences
    (`markdownLine`). Each row is printed by its own property's type, so a column a markdown
    and a text property share by name prints each as its own. CEJIL reads it from the Spanish
    record (its card lines leave paragraphs out). The Sample's Court Case has two (Articles
    invoked, Bench); CEJIL's Causa has Resumen.
  - The table is a `grid` (`DataTable`'s `grid` prop: `aria-rowcount`/`colcount` for the whole
    list, row and column indexes). The row is one tab stop: its preview button. The select box
    is not a stop (`EntitySelectBox tabIndex -1`); Space on the row's button toggles the row while
    there is a selection, Shift+Space always (APG's row select), and never opens the preview. The
    inline-end arrow enters the cells (`tabIndex -1`, moved by focus); arrows move, Up/Down keep
    the column, Home/End reach the row's ends, Escape returns to the row. A cell focused under
    the sticky Title column is scrolled out from under it.
  - Enter or F2 edits, a typed character replaces the value, a double-click or the hover and
    focus pencil edits. In the editor Enter commits and moves down, Tab commits and moves right
    (Shift+Tab left), Escape cancels, a blur commits a valid value and drops an invalid one.
  - Validation is Batch entry's (`utils/cellValues.ts`: `scalarCellMessage`, the parsers). A
    select takes one of its thesaurus's values, case- and accent-blind; a date reads the
    collection's format first, then dd/mm/yyyy, ISO or a named month. A required property
    cannot be emptied. A refused value keeps its editor (`aria-invalid`) and its message on the
    line under the table.
  - A commit saves one field through `saveCellEditsAtom` (`saveEntityEditAtom` with that field
    alone): text and markdown in the reading language (CEJIL: the Spanish record), a number, a
    date, a link, a select's or multiselect's values in every language, a relationship's
    connection under every field sharing it. A text or markdown editor whose other languages
    hold a value says so on the line ("3 other languages are not changed", `otherLanguagesNote`);
    there is no Auto-translate here, and the other types say nothing. A commit is one undo
    (`restore`) with the Beacon line "Case number changed on Case 11.137" and Undo. Cmd/Ctrl+Z
    undoes the List's latest change while the focus is not in a text box and no dialog is open:
    with the focus in a List, that List's; with it on no control, the List that made the newest
    change still undoable (Split draws two). Changes are kept per collection (`latestFor`): after
    a collection switch it never reaches the other collection's edit. A later write to the entity refuses it, as every
    restore undo, and a refused one stays the latest (the next Cmd/Ctrl+Z says so again, never
    undoing an older change). The editor sits over the cell at the row's height,
    so no row moves while a cell is edited.
  - After a commit the rows keep their places (the ids as they stood, for this page and sort)
    until the focus leaves the List or the page or sort changes, so a commit that re-sorts or
    filters its row out moves nothing, and Enter goes to the row that was below.
  - Fill down, Cmd/Ctrl+D on a cell: the first selected row's value into the other selected
    rows' cells of that column, or with no selection the cell above into this one
    (`fillScope`, `fillDownPlan`). The selection counts across pages and only this page's rows
    are filled; the line says the rest: "Set Status on 3 of 3 on this page; 9 selected on other
    pages are not changed". One selected row, or one on this page, is refused with the reason
    (it needs two; clear the selection to fill from the row above). One undo for all, one Beacon
    line, and the count on the line, of the rows it changes: "Set Status on 7 of 12; 4 already
    held it; 1 skipped: no Status property" (also skipped: read-only, being edited in the form,
    a value not in another template's thesaurus, a relationship whose property links to another
    template there; a select matches by id, else by label). As Uwazi's multi-edit, it writes
    values only: no titles, no form-only types, never a clear. Rows that all hold the value
    already: "The 2 rows already hold this Status.", nothing to undo.
  - Finishing incomplete rows: with Status › Incomplete ticked, the List adds the columns of the
    required properties the shown rows leave empty (`incompleteColumns`, from
    `missingRequiredNames`; `listIncompleteColumnsAtom`, per pane). They are not Display choices
    and stay while the value is ticked, so a filled cell keeps its column and the header does
    not move; unticking takes them away. An empty required cell says "required" on the seal
    tint (`bg-seal-tint`, the editor's box), as Batch entry marks one. A fill updates the
    Incomplete mark at once, and the row keeps its place (above) though it leaves the filter.
  - "Set <property> for N selected…" in the selection bar (`selectionActions`, the property of
    the cell last focused, `listActiveColumnAtom`; desktop, two or more selected) opens the bulk
    drawer with that field's control focused (`libraryBulkEditFocusAtom`). A Title or read-only
    cell clears it, and so does hiding its column in Display.
  - The line under the table (`role="status"`, fixed height, sticky at the inline start) says
    "Case number saved", "… restored", a refused value's problem, or that the row is locked.
  - The open-form lock: while an entity's edit form or draft is open (`DirtyForm.entityId`,
    `formEntityIdsAtom`, either Split pane, dirty or not), its cells are read-only with the hint
    "Being edited in the form". Save, Cancel or Discard unregister the form and unlock them.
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
    Select / Deselect this page, Drop N hidden by filters, Show the selected entities,
    Clear selection. A selection still spans pages and filters by cherrypicking. The pager after the group shares a grid cell
    with an unseen copy of the unfiltered collection's pager (`FooterHold`), so a filter
    turned on or off never moves the group. The selection list opens in the drawer only
    when a selection starts from nothing (a modifier click or long press) or select mode
    starts (`enterSelectModeAtom`); later ticks leave the drawer on its tab or preview,
    which the list would replace, and "Show the selected entities" reopens it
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
  whose template carries the property. The Content card's Contains group has the same Match
  row with any / all (no none or missing). Facet counts are locale-formatted (`4,398`) in the
  count role. The drawer's Active filters block has no Clear of its own (the footer's Clear is
  the one): with nothing active it is only its header row, disabled, at a fixed height. Several facets are counted in one pass with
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
  - Phones draw landscape and side cards in one column, whatever Columns says: at 390px two
    columns wrapped every label, made a card about 550px tall and dropped the template's name
    from its footer. Portrait keeps its two columns. Display › Columns reports the count in
    effect.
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
