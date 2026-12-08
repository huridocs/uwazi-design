# Entity preview

Part of the conventions in the root `CLAUDE.md` (vocabulary, layout, accessibility apply here too).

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
