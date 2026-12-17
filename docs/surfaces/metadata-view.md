# Metadata view

Part of the conventions in the root `CLAUDE.md` (vocabulary, layout, accessibility apply here too).

- Drawer tabs: Relationships, Files, Template, Filters.
- The record on phones is rows, not boxed cards: `MetadataCard` under the `phone:` variant (a screen below `md`, so print keeps the cards) draws its label over
  its value on the pane's ground, inside the gutter, with a hairline under each row and no gap
  between rows (`MasonryItem` drops its gutter there). About eleven rows fit a screen where
  seven cards did. A relationship field's per-record cards stay boxed inside their row, at the
  row's width; `EntityFilesBlock` stays a box and brings its own gap. Tablets and desktops keep
  the cards.
- Click-to-fill: focusing an input arms it (`fillTargetAtom`), and the arm survives blur. The
  label row shows `ListeningChip`. A value is committed only by a click: "Fill <Field>" in
  `FloatingMenu`, or a value row in the record. Selecting text alone never writes.
- The signal is a value in `fillRequestAtom` (`{fieldId, value, nonce}`), like `scrollToPageAtom`,
  never a callback owned by the form. `MetadataEditBody` clears `fillTargetAtom` on unmount.
- Arming ends on fill, Escape (ignored inside a dialog), the chip's ×, or Save/Cancel. Date
  inputs do not arm. A filled field scrolls into view and flashes.
- Edit form, relationship field table (`RelationshipFieldEditor`): the connection is what edits
  (the picker adds, × removes; saved by the form's Save). With inherited columns the table is a
  `grid`: the inline-end arrow from the entity pill enters the row's cells, arrows move, Escape
  returns to the pill. Inherited cells are `aria-readonly`; Enter, F2 or a double-click opens
  the source entity in the slide-over, focused on the property it inherits. The actions cell
  (Source, ×) is sticky at the inline end; "Source" shows its word from 30rem of table width and
  its pencil below. Under 30rem (a 28rem drawer, a phone) the table takes the card's width with
  a fixed layout and its cells truncate, so nothing scrolls under the actions: in a
  collapsed-border table Chrome painted the next cell's text over a sticky cell.
- "Edit in form" from the Library List opens the preview on its form and focuses the field's
  control (`requestMetadataFocusAtom` with `edit`; the record view ignores an `edit` request).
- Edit form field labels (`EditSection`, `RelationshipFieldEditor`'s title) are `text-sm
  font-semibold text-ink` (the section-heading role), so each field's name leads its value, which
  is `text-sm` regular
  (huridocs/uwazi#10107). Sub-labels inside a field (Latitude, Longitude) stay
  `font-medium text-ink-secondary`. Every field is `--field-gap` (1.375rem, 22px) from the
  next, on `[data-edit-form]` (`index.css`): a field's reserved message line (`FieldMessage
  reserve`, the multi-language field's summary line) is pulled into the gap below it by a
  negative margin of the gap's size, so fields with and without that line space alike and a
  message still lands without a shift. Textareas there are `display: block`.
- The edit form body is inset 0.75rem inside the pane's gutter on both sides and 0.75rem below
  the usual `--body-top` gap, so its inputs neither run to the pane edge nor sit on the tab strip
  (huridocs/uwazi#10107). Inline padding on the form's scroll lane; the tab strip stays on the
  gutter.
