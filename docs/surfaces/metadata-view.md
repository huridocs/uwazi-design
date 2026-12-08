# Metadata view

Part of the conventions in the root `CLAUDE.md` (vocabulary, layout, accessibility apply here too).

- Drawer tabs: Relationships, Files, Template, Filters.
- Click-to-fill: focusing an input arms it (`fillTargetAtom`), and the arm survives blur. The
  label row shows `ListeningChip`. A value is committed only by a click: "Fill <Field>" in
  `FloatingMenu`, or a value row in the record. Selecting text alone never writes.
- The signal is a value in `fillRequestAtom` (`{fieldId, value, nonce}`), like `scrollToPageAtom`,
  never a callback owned by the form. `MetadataEditBody` clears `fillTargetAtom` on unmount.
- Arming ends on fill, Escape (ignored inside a dialog), the chip's ×, or Save/Cancel. Date
  inputs do not arm. A filled field scrolls into view and flashes.
