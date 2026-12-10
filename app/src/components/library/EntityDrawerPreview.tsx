import { useEffect, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { overlayStackBase } from "../../atoms/rightPane";
import { closeAllOverlaysAtom } from "../../atoms/entityPreview";
import { libraryEditRequestAtom, libraryOpenEntityIdAtom } from "../../atoms/library";
import { openEntityAtom, focusEntityForPreviewAtom } from "../../atoms/focusedEntity";
import { EntityDetailBody } from "../entity/EntityDetailBody";
import { EntityPreviewSlideOver } from "../relationships/EntityPreviewSlideOver";
import { useDirtyGuard } from "../../hooks/useDirtyGuard";
import { draftEntityIdAtom } from "../../atoms/entityChanges";
import { useLibraryPane } from "./libraryPane";

/** The right-drawer entity preview. Selecting a library entity focuses it (see
 *  {@link focusEntityForPreviewAtom}) and renders the shared entity detail body
 *  — the same main-tab navigation (Document / Metadata / Relationships / Files)
 *  as the full entity view, with the drawer-flavoured body for each tab, which
 *  the connection overlay renders too. "View entity" navigates into the
 *  full-screen entity (in Split, into the pane's); Close returns the drawer to
 *  Filters. */
export function EntityDrawerPreview({ entityId, closeLabel = "Back to filters" }: { entityId: string; closeLabel?: string }) {
  const setSelected = useSetAtom(libraryOpenEntityIdAtom);
  const openEntity = useSetAtom(openEntityAtom);
  const focusForPreview = useSetAtom(focusEntityForPreviewAtom);
  const stackDepth = useAtomValue(overlayStackBase).length;
  const closeAll = useSetAtom(closeAllOverlaysAtom);
  /* In a Split pane the preview takes the slide-over's flavour: Metadata and
     Relationships, and "View entity" for the rest, which opens the entity view
     in this pane. The preview leaves the pane's focus to that view. A new
     record (Create entity) is the exception: it is only a form, and the form
     waits for the focus. So is a preview asked to open on its form (the List's
     "Edit in form", Edit with one selected): it keeps the focus until another
     entity is previewed. */
  const inPane = !!useLibraryPane();
  const isDraft = useAtomValue(draftEntityIdAtom) === entityId;
  const editAsked = useAtomValue(libraryEditRequestAtom) === entityId;
  const [formFor, setFormFor] = useState<string | null>(null);
  if (inPane && editAsked && formFor !== entityId) setFormFor(entityId);
  const focuses = !inPane || isDraft || formFor === entityId;

  // Safety net: keep the focused entity in sync with the previewed one even if
  // selection changed without going through LibraryView's handler. The focus is
  // what lets this flavour offer the Document, Files and edit surfaces.
  useEffect(() => {
    if (focuses) focusForPreview(entityId);
  }, [entityId, focusForPreview, focuses]);

  // Leaving the drawer while an edit is dirty is a navigation like any other, so
  // Close runs through the dirty guard and gets the discard-confirm instead of
  // dropping the edits on the floor.
  const guard = useDirtyGuard();
  const close = () => guard(() => setSelected(null));

  return (
    <EntityDetailBody
      entityId={entityId}
      focused={focuses}
      onClose={close}
      closeLabel={closeLabel}
      onOpen={() => openEntity(entityId)}
      openLabel="View entity"
      overlay={<EntityPreviewSlideOver />}
      covered={{ on: stackDepth > 0, onBack: closeAll }}
    />
  );
}
