# Other surfaces

Part of the conventions in the root `CLAUDE.md` (vocabulary, layout, accessibility apply here too).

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
  opened from a sheet is the next layer. Desktop never registers. A sheet is modal (scrim, focus
  trap, `aria-modal`) except the first layer below full height where the caller passes
  `nonModalBelowFull` (the Library's record over Network and Sync, `library.md`). A layer
  opened from outside a passive sheet starts its own stack (`sheetDetachedAtom`): a layer's
  `index`, `count` and `depth` are within its stack, `z` and `isTop` across all of them.
- Phone targets are 44px (`touch-target`, an invisible ::after that changes no drawing): the
  navbar's menu, Beacon, Notebook and Bert, every toolbar button (`TOOL_SHAPE`) and `Select`
  trigger, search tips, the Library footer's Actions and Filters, Pin, and the Files tab's
  checkboxes (`touch-target-corner`, which starts the box at the card's corner) and Select all.
  A control that already has `hit-area` (the pager) is 52px and takes nothing more.
- Tablets (768–1023): every drawer opens at its minimum, `DRAWER_MIN_WIDTH` (360), so the Library
  keeps two columns of cards and the PDF keeps its width. The resize handle stays; a width dragged
  there is kept apart from the desktop one (`drawerWidthTabletAtom`).
