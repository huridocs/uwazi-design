# Creating entities

Part of the conventions in the root `CLAUDE.md` (vocabulary, layout, accessibility apply here too).

Phases 1 to 4 of the entity creation proposal (2026-11-30, six decisions approved by Juan), with
the fixes from Review's Phase 3 review. Every route in ends in the single form or in Batch
entry's grid; only a background import writes without the grid, after the same checks. The
single form is in the Create entity modal (2026-12-09, below), not in the Library drawer. For
the real repo: `handoff/DATA-SEAMS.md` §10 (what the server needs) and `handoff/PATTERNS.md`
Part 5 (the Create menu, the modal and the grid).
- One rule set, `utils/createRules.ts`, for the single form (`MetadataView`), Batch entry's grid,
  Upload and the relationship picker's New entity. Required = the template's Required flag plus
  Title; Description is not required. Values are checked by property type (numeric, date, link),
  and a select value must be one its thesaurus holds (`thesaurusValueFor`, case- and
  accent-blind). Required labels carry `*` (`requiredLabel`).
- A value typed into a table cell is read by `utils/cellValues.ts` (`linkParts`, `geoParts`,
  `rangeParts`, `typedFromText`, `scalarCellMessage`), shared by Batch entry's grid and the
  Library List's in-place cells, whose text editors share `components/shared/cellEditor.ts`.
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
  `scope="pane"`, which covers the form's pane and leaves the document beside it. An untouched
  draft closes without asking. Batch entry does not ask: it closes at once and keeps its draft (below).
- The Create menu (`components/library/CreateMenu.tsx`) is the Library footer's one way in. Its
  main half names the template `templateChoiceAtom` gives ("New Diligencia") and opens the draft;
  with none it reads "New entity…" and opens the template list. The chevron, "More ways to
  create", opens two groups: New entity (the button's template, the other recents, three rows at
  most, then "All templates…") and Many at once (Batch entry, Upload files, Import spreadsheet
  for admins). While a batch draft waits, "Resume batch entry" ("14 rows, 3 files") is the last
  row and Batch entry is left out, since it would open that same draft. There is no Upload or
  Import CSV button on the bar and no single-key shortcut. Phones: the Actions sheet has a
  "Create" group (New <template>, Another template…, Upload files, and "Resume upload" for a
  list-sheet draft) and one line saying Batch entry
  and spreadsheet import need a wider screen; the sheet is a layer on the sheet stack, so the
  template list opens on it with Back.
- The Create entity modal (`components/library/CreateEntityModal.tsx`) holds the single form.
  `App` mounts it while there is a draft (`draftEntityIdAtom`), so every route only starts one
  (`startDraftAtom`): the Create menu and its template list, Upload of one file (button or drop),
  the phone's Actions sheet, Duplicate, and a relationship field's "New <template> “title”". The
  drawer never hosts a draft, and what it holds stays under the modal. Editing an existing entity
  is unchanged.
  - Shell: `Modal` size `full` (the viewport less the same 1rem inset on all four sides; full
    screen below md), `flush`, not dismissed by the scrim. The form's own bar is the footer.
  - The header's title is the template switch: "New" and a quiet `TemplateSelect` (toolbar
    shape, dot, name, chevron) beside the crumb's `aria-current` text, never inside it. The
    modal owns the switch and passes each choice to the form (`draft.templateRequest`), which
    holds the retype rule and its confirm. The form mounts again over the new template's
    record; values, machine marks and fresh thesaurus labels go with it (`draftMarksAtom`,
    cleared once read), and the focus stays on the switch. The list is at least 17rem wide,
    starts at the trigger's inline-start edge (its right edge in RTL) and stays inside the
    viewport; it ends with "Changing it keeps the values both templates share." Template is
    not a field of a new entity's form. An existing entity's
    edit form keeps Template as a field. With no template chosen yet `CreateEntityDialog`
    still opens first. Phones: the same, in the header.
  - The modal keeps its own focus, viewer page, text selection, click-to-fill and preview stack
    (a `jotai-scope` scope over `ENTITY_VIEW_ATOMS` and the overlay atoms), so the view under it
    is not refocused. The form's field ids are `new-field-<id>`: an existing entity's edit form
    (`field-<id>`) can be mounted under it.
  - The form follows its pane's width (`draft.measure`, `FormMeasure`; the pane is the `form`
    container). Under 64rem: one column at 40rem, centred. From 64rem: up to 80rem, fields in
    two columns (`form-flow`, `index.css`). Short text, date, number, link, generated id and
    select take one column (`data-span="half"`); Title, Files, Description, long and rich text,
    multiselects, places, media and relationship fields span both. Template order is kept row
    by row; a half field alone on its row fills it, so a spanning field leaves no hole.
  - From 80rem of pane an outline column (`FormOutline`, 14rem, sticky at the inline end) lists
    the fields in order with "N of M filled": a required field carries its asterisk, a filled
    one a solid dot, an empty one a ring. A row scrolls to its field and focuses its input,
    or the first control of its widget (a picker's search, the first option, a relationship
    field's add control), never a control of the label row (`data-part="label-row"`:
    languages, Add icon, the pin). The bar's "N required left" stays. `FormOutline` is in
    `components/metadata/`, with a story and a catalog entry.
  - While a PDF is listed the document is in a pane beside the form: `DocumentViewer` with
    `fileOverride`, read from the local file, nothing uploaded before Save. Without a PDF
    there is no pane. Not on phones. The split has a handle (`role="separator"`): drag, arrow
    keys in 24px steps, Home and End, double-click to reset. Each pane keeps 24rem; the width
    is kept for the session (sessionStorage). It reports the form's share of the split in
    percent (`aria-valuetext` "Form 50% of the width"). A drag ends on release, on a
    cancelled pointer and when the modal unmounts. The form applies the same column rule to its own
    width, so two columns and the outline appear beside a document only when dragged that wide.
  - A text field's languages are a chip in its label row (`MultiLanguageField` `chip`): the
    number of other languages that hold a value, in words ("+3 languages", "+1 language",
    "Languages" with none), with the full count in its tooltip and accessible name. It opens
    the per-language panel under the field. The line under the field holds only
    its message, at a reserved height. The chip is drawn 16px high with a 24px hit box, 44px
    on phones. One Auto-translate for the form sits in the bar beside Copy from; it fills
    every text field's empty languages from the one being read and is dimmed when there is
    nothing to translate (UX audit M18). A run opens the languages panel of every field it
    fills and brings the first into view, and a chip carries the panel's "Auto" mark while a
    language holds a machine value nobody has edited. An existing entity's edit form has the
    same chip and bar button.
  - Click-to-fill arms only while a document is beside the form (`draft.beside`); with nothing
    to select from no field listens. A layer that opens takes the focus on Title, which arms it.
    After a fill the next empty required field that takes a passage arms (not dates or thesaurus
    values). Over a draft the floating menu offers Fill and Copy only. Escape first ends
    listening, then closes the top layer.
  - After Save the modal closes, the Beacon gets "Created <title>" with Open and Undo, and the
    Library's drawer opens on the saved entity unless another form there holds changes. In
    Split that is the pane the draft was started from (`draftOriginPaneAtom`; the modal's scope
    takes that pane's side, so its forms register as that pane's).
  - The modal draws no Beacon. After a child is saved the parent's bar shows "Created Ana
    Ministerio · Undo" in a fixed slot (`role="status"`, `draft.status`), until the next save,
    save or close. Undo there leaves "Undone: Ana Ministerio was removed" in the slot, and the
    notification's dimmed Undo then says "Already undone" (`undoneRefsAtom`). The Beacon
    notification is still recorded. On a narrow bar the sentence is
    for screen readers only and Undo stays.
  - A file dropped anywhere on the modal (the document, the rail, the header, the scrim) lands
    in the open draft's Files (`draft.dropHost`). A drop nothing takes is stopped, so the
    browser never opens the file.
  - Escape goes to the topmost thing: a field's picker or menu, the entity preview opened from
    a pill or Source, a listening field, then the layer. `Modal` leaves Escape alone while an
    overlay layer is open above it, and the preview claims the key. On phones the preview is a
    sheet over the modal (`MobileOverlayStack` mounted in the modal's scope).
- Entities created on the way are layers in the same modal (`draftParentsAtom`,
  `components/shared/ModalLayers.tsx`). A relationship field's picker matches what is typed as
  Batch entry's relationship cells do (`utils/titleMatch.ts`: case and accents folded, words in
  any order, the exact title first). Each candidate shows its card line under the pill
  (`entityCardLine`, the template's first two `showInCard` values, "Ecuador · Petitioner");
  candidates with the same title add the created date, then a number (`homonymNotes`). The list
  ends with "New Person “typed title”", read "New Person “typed title” anyway" when an entity of
  the template matches the text (`RelationshipFieldEditor`'s `onCreate`); it opens a child draft
  with that title.
  - Add several: text holding a line break or ";" between two names is a list
    (`isNameListIn`, `parseNameList`: bullets and numbers dropped, names that fold alike kept
    once; a pasted list's line breaks become "; " because an input drops them). A ";" alone does
    not make a list when the whole text is the title, or the same words, of an entity of the
    target template. The picker's only row
    is then "Add 5 names…" (Enter opens it too), and it opens `NameReviewList` in the picker's
    place. Each name is resolved with `resolveTitle`, the resolver Batch entry's relationship
    cells use, and printed in the grid's wording (`twinsMessage`, `closeMessage`, `twinLabel`,
    `useLabel`, `asNewLabel`): existing (pill and card line), already in the field, the same
    entity as an earlier name (added once), new (with "created incomplete: X is required" where
    the template requires values), or to choose (several with the title, or titles it matches).
    The commit, "Add 5 (2 new)", waits until nothing is left to choose. Escape and Back return
    to the search with the text kept. The commit (`addNamesAtom`) creates the new names as
    title-only entities of one run (intake `batch`, through `createEntityAtom`), adds every name
    to the field in list order, and records ONE undo (`nameAddUndo`: the created ids plus
    `fieldLinks`, which the editor reads from `fieldUnlinkRequestAtom` to let go of all of them).
    The Beacon line is "Added 5 to People involved; 2 created." with Undo; the focus returns to
    Add entity. Titles only: a selection in the document cannot start a list yet.
  - A child's template is the one the field takes and cannot be changed: its header title is
    plain, with no control, and the form opens with the caption "Set by People involved, which
    takes Person entities." The parent's link handler refuses an entity of another template as
    a guard. A child has no pins.
  - There is one draft in the mirror: the top one. A draft that waits for a child is written into
    `draftParentsAtom` as it stood (record with the form's values and connections, titles, files,
    whether it held changes) by `openChildDraftAtom` and put back by `closeChildDraftAtom`, where
    its form mounts again from it. An existing entity's edit form that asked for the child is the
    parent as it is: it stays mounted under the modal.
  - The parent folds to `LayerRail` at the start edge: template, name, "3 of 5 required
    filled", and the field that waits, marked. A layer's name (`layerNames`) is its draft
    title as typed, else "New <template>", with an ordinal when two untitled layers share a
    template. A parent's name is set as its child closes, with no wait for the form
    (`draftLiveTitleAtom`). The header is `LayerBreadcrumb`; past three crumbs it keeps the first and the
    last two. A parent put aside keeps its machine-translation marks and fresh thesaurus
    labels (`DraftParent.marks`). The rail
    shows the nearest parent and counts the ones under it. On a tablet with a document beside
    the form the rail is left out and the parent's crumb is the way back.
  - A child with no PDF of its own keeps the nearest parent's document beside it, captioned
    "Document of New Diligencia", so its fields fill from that document.
  - Cancel, Escape, the rail and the parent's crumb close the top layer only, through the form's
    own Cancel (`draftCancelRequestAtom`): an untouched child goes without a question, one that
    holds something asks with the guard that names it. Only the nearest parent's crumb is a link.
  - Saving a child commits it as any draft (`commitDraftAtom`, intake source `reference` naming
    the parent; files attached; its own "Created <title>" with Undo and "Added to <field>."),
    then returns to the parent: `draftLinkRequestAtom` adds the entity to the field that waited
    and moves the focus to that field's add control. A child has no "Save and create another".
  - A draft that waits for a child stays in the dirty registry (`WaitingDraft` in the modal),
    so a reload, a closed tab and a guarded navigation ask about it while its form is
    unmounted. The guard uses the close-all wording for several drafts, and its Discard drops
    the whole stack (`draftsDiscardedAtom`).
  - Undo of a saved child takes its id out of every form that links it without having saved
    the link: drafts waiting in `draftParentsAtom` and mounted forms (`draftUnlinkRequestAtom`).
  - A child saved before its parent is discarded stays in the library, unlinked, and every
    discard question for that parent says so: "Ana Ministerio was saved and stays in the
    collection, not linked." Two are named, the rest counted (`savedChildrenNote`).
  - × closes every layer. With one draft it is that form's Cancel. With more it asks once,
    "Discard 2 new entities?", with each draft that holds something named in the message; drafts
    that hold nothing go without being named.
  - Phones: each layer is full screen; the child replaces the parent, with a Back chevron before
    the title ("Back to New Diligencia", 44px). No rail, no document pane.
- The single form (`MetadataView`'s `EntityEditBody` with `draft`): Title, Files, then the
  properties (Template is in the modal's header).
  - Files (`DraftFilesSection`): one list and one drop row; a drop anywhere on the form lands in
    it. A PDF is a document, the first the primary one; its second line reads "Reading the
    file…", then "Primary document · 34 pages · Spanish" (`utils/pdfFacts.ts`, pdf.js on the
    local file; the language is guessed from the first two pages and left out when unclear).
    Another PDF offers "Make primary"; any other file is a supporting file.
  - The first file proposes the title (`proposedTitle`: no extension, hyphens and underscores as
    spaces, first letter capitalised) and the Title label row shows "from filename" until the
    title is edited (`draftFilesAtom.titleFrom`). A typed title is never replaced.
  - Filled from your filters: the Library's Create (`startDraftFromLibraryAtom`,
    `atoms/draftPrefill.ts`; rules in `utils/filterPrefill.ts`) fills a field from a facet only
    when exactly one value is ticked, Match is "any", the facet is in no OR or NOT group that
    changes the result, the template has a property of the facet's name, and the value is in
    that property's thesaurus (a relationship: the one entity of the field's target template
    with that title). Several values, "all", "none", "missing", the date brush, the search, Status
    and the Content card fill nothing. The fixed Countries facet is `country` on the Sample and
    `pa_s` on CEJIL; Descriptors is CEJIL's `descriptores`. Connections the form does not edit
    (every collection but the Sample) are not filled, so CEJIL's Country fills nothing. The
    values are written into the draft through `startDraftAtom`'s `fill`; the Create menu's label
    does not change. Upload of one file does not read the filters.
  - The line "Filled from your filters:" ("From filters:" on a phone) sits at the top of the form
    with one chip per field that still holds what the filter put there (field label, value, ×).
    × takes out the filter's value (a select empties; a multiselect keeps the values the reader
    added, `withoutFill`) and moves the focus to the next chip, else Title. A template change fills
    the new template's empty fields, except those whose chip was removed. The line is there, at
    a fixed `h-7`, for the whole draft when the filters fill a field of any of the collection's
    templates, and not at all otherwise, so a template change never moves the form. "Save and
    create another" (`startNextDraftAtom`) fills the next draft the same way, less the chips
    removed and the pinned fields, and keeps the line.
  - Already in the library: in the Title's message line, after three folded characters, the
    entities of the same template whose title is the same folded or the same words in another
    order (`sameTitles`, tiers 0 and 1): "Already in the library: <title> · Open", and "+N more"
    when there are several. Open shows it in the slide-over over the draft. It never blocks the
    Save, and gives way to a validation message. A child draft opened from "New Person “x”
    anyway" says nothing while its title is still that one (`draftKnownTitleAtom`).
  - The bar: Copy from, a fixed `w-[6.25rem]` slot reading "3 required left" (a button that moves
    to the next empty required field; empty at zero; seal after a blocked Save), Cancel, and
    `SplitCommit` ("Save ▾": Save, Save and create another). Save is ink (`COMMIT_FILL`), also on
    an existing entity's edit, and is not dimmed while values are missing. Inside the form
    Cmd/Ctrl+Enter saves and Cmd/Ctrl+Shift+Enter saves and creates another.
  - While a property is pinned, the bar's status slot reads "2 values pinned for the next one"
    (a phone: the pin and the count, the sentence read out). A host status (a child's "Created
    … · Undo") takes the slot first.
  - A missing required value reads "Fecha is required by the Diligencia template."; the line
    above the bar counts only values that are not valid. A failed save's commit reads "Retry".
  - A single save sends "Created <title>" to the Beacon with Open and Undo (`Notification.actions`,
    action kind `open`). The Undo is `recordCreatedUndoAtom`, taken after the files are attached so
    the `preview` patch attaching writes is its baseline; undoing cancels the entity's uploads
    (`cancelUploadsOfAtom`) and closes a surface showing it.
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
    title that matches none gets a related row (below); a title that is part of other titles
    is "to fix" until the reader picks one or chooses "Create … as a new …". A title several
    entities share exactly is "to fix" with one "Use the Person created 2026-11-30" per entity
    (`BatchRow.picks`, by folded title); nothing is chosen in silence. A title that is another
    row of the batch (`GridLookups.rowTargets`) links to the entity that row becomes, and the
    line says which row; a row whose named row is not created in the run stays in the grid.
  - Related rows (creation proposal step 6, option B; `utils/relatedRows.ts`). When the reader
    leaves a relationship cell, each title in it that matches no entity and no row gets a row on
    the target template's tab (the tab is added if needed), title filled, `BatchRow.related`. One
    row per folded title, however many cells name it. The row's Title cell shows `NewChip` and
    its accessible name ends "new related entity"; a cell naming it shows `NewChip` and its line
    reads "“Ana” is new: Person row 1 of this batch, created with it." with "Use …" for close
    existing titles. The row is reviewed as any typed row: its columns, "required", "to fix".
    Its Title line names the rows that name it. Each naming row keeps a link per title to the
    row's key (`BatchRow.links`), so the link holds while the row is retitled or rows move.
    - Retitling the row rewrites the naming cells to the new title (and accepts it as new).
      Retitled to another related row's title (folded), the two merge into the first: the
      naming cells link to it and name it once, and it takes the second's values where it has
      none (its own kept where both hold one). Retitled to an existing entity's title, the cells
      link to that entity and the row goes. Both say so on the line, over the focused cell's own
      message until the reader's next move; the focus stays in the grid, on the row in its place.
    - Removing it turns the naming cells to fix ("its new row was removed", `BatchRow.unmade`)
      with "Add its row back" and "Use …"; Undo brings the row back. The line says how many
      cells are to fix now.
    - A cell that comes to name an existing entity ("Use …", a twin chosen, another title)
      no longer names the row; a row nothing names goes if it holds only its title, and stays
      as the reader's own row otherwise. A title several entities share exactly never makes a
      row: it is a twin choice. Moving a related row to another template makes it the reader's.
    - Related rows count toward the 1,000 rows. Empty rows give way first; with no room the cell
      is to fix ("the batch is full … new related entities included") until there is. The cap
      messages (drop, Upload, import) say "new related entities included".
    - The rows follow the cells after each settled change (a cell left, an action, paste, Undo),
      not at every keystroke; the sync is not a history step. About 50 ms at 1,000 rows (dev
      server, 2026-12-09).
    - Only grids with relationship columns get them: the Sample. CEJIL and Nepal have none.
  - A title with no row of its own (a background import's) is still created only by Create,
    through `createEntityAtom` with a title only and `batch`, so it sets no Undo of its own: the
    run's Undo owns it.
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
    related entities, new thesaurus values, files. "To fix" and "incomplete" go to the first;
    "new related entities" counts the related rows and goes to the next one (its Title cell, on
    its tab); "new thesaurus values" opens the list of what Create will also add. The footer's "Also create the
    N incomplete rows" is ticked by default and shown only for rows from files or an import.
  - Create makes what can be made and removes those rows; rows to fix stay and the line reads "13
    entities created as Diligencia and Documento. 3 rows are left to fix." with Show them. Rows
    kept for another reason (held behind a row that is not created, incomplete rows not
    included) are counted apart: "1 other row stays in the grid." The subtitle counts the same
    rows to fix, else "N rows not created"; the footer reads "Undo for the 13 entities and 2
    related entities created is in Notifications." With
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
    notification ("13 entities created", or "13 created, 2 incomplete" with Show incomplete when
    the run made incomplete ones; both counts, the Activity log's summary and Show incomplete
    read one set, every entity created, related ones included; what else was created, rows left; Show them and Undo;
    `Notification.note` states Undo's scope) and one Activity log entry whose detail lists
    Source, Entities, Also created, Files, Undo's state and a "Rows not created" table. A later
    run of the same draft joins the record while its Undo is on the stack. Show them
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
    thesaurus values and title-only related entities first, then the related rows (one a related
    row names before it, `relatedFirst`), then the other rows' entities, then their files. It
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
    Upload or import joins becomes a grid draft. The sheet edits titles only, so it makes no
    related rows; ones the grid made go with the listed rows that name them ("Also creates 1 new
    related entity that these rows name."), and the rest are counted as waiting for a wider
    screen. A run creates a related row only with a row that names it. The sheet reads the run's
    own plan (`planRun`), with "Also create the incomplete rows" as the grid set it: a listed row
    that names a related row the run cannot create shows Waits, not Ready, and is not in the
    Create count.
- Every path creates through the entity store: the relationship picker's New entity uses
  `createEntityAtom` (template record, intake, recents, Undo) in the Relationships tab's dialog,
  which creates from a title alone. The edit form's relationship field (`RelationshipFieldEditor`)
  opens the new entity's form as a layer of the Create entity modal instead (above) and creates
  on its Save; without `onCreate` (the catalog) it creates at once as the dialog does. That picker
  lists the record's own collection with the session's changes (`corpusEntitiesAtom`). An `uncreate` Undo is refused once
  an entity it created is edited, published (a patch), deleted or linked (a reference at either end).
- Undo is a stack keyed by ref (`undoStackAtom`, rules in `utils/undoStack.ts`, 20 deep): every
  notification's Undo stays live until it is used or one of its entities is changed after it
  (`undoConflicts`), so five children saved in a row keep five working Undos. An older Undo never
  reverts a newer change: a later write to the same entity refuses it until that write is undone
  too. `undoStatusAtom(ref)` gives a button its op, its conflict count and whether it ran.
  An Add several's Undo works until the form that holds the field is saved: the saved record then
  links the created entities, which counts as linking them. An Add several that created nothing
  records no Undo; each entity leaves the field with its ×. A creation's op keeps the record each
  entity was stored with (`stored`), so any later edit refuses it, whatever patch that edit wrote.
- Every entity search box over titles (the picker, the Relationships tab's dialog, Connect to,
  Copy from, Bert's add menu) ranks through `searchTitles` / `rankByTitle`.
