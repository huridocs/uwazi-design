# Creating entities

Part of the conventions in the root `CLAUDE.md` (vocabulary, layout, accessibility apply here too).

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
  `createEntityAtom` (template record, intake, recents, Undo). There are two such pickers: the
  Relationships tab's dialog and the edit form's relationship field (`RelationshipFieldEditor`),
  whose list ends with "New Person “typed title”" when no entity of the field's template has that
  title; it creates the entity, puts its Undo in the Beacon and adds it to the field. That picker
  lists the record's own collection with the session's changes (`corpusEntitiesAtom`). An `uncreate` Undo is refused once
  an entity it created is edited, published (a patch) or linked (a reference at either end).
