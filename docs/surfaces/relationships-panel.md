# Relationships panel

Part of the conventions in the root `CLAUDE.md` (vocabulary, layout, accessibility apply here too).

- `views/RelationshipsView.tsx` (main tab) and `RelationshipsDrawerSection.tsx` (drawer) render
  the same body, `RelationshipsPanelBody.tsx`, switched on `relViewAtom` (`list | tree | graph | when | outline`).
- Filtering happens only in `useFilteredReferences.ts` (cluster → facets → search → sort). No view
  body filters on its own.
- Toolbar: `SearchBar` with `ActiveFilterChips` inline, then `ViewControls`,
  `RelationshipsDisplayMenu` (zoom, group-by, sort) and `FiltersButton`. `ViewControls` names
  every view in words: the Library's labelled `Select` ("View: List", a sheet on phones), and
  in a toolbar of 42rem or more (the Relationships tab's main pane) the five names as a
  segment. The measure is the toolbar's own width (`@container/toolbar` on `SearchBar`), not
  the viewport's. Zoom applies to grouped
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
