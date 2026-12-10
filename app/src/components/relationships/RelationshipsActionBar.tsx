import { useMemo, useState, type ReactNode } from "react";
import { MoreVertical, Pencil, Plus, Settings2, Trash2 } from "lucide-react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { entityPickerOpenAtom, textSelectionAtom } from "../../atoms/selection";
import { manageRelationTypesOpenAtom, scopedReferencesAtom } from "../../atoms/references";
import {
  nextExpansionCommand,
  relEditModeAtom,
  relExpansionCommandAtom,
  selectedRefIdsAtom,
} from "../../atoms/filters";
import { breakpointAtom } from "../../atoms/viewport";
import { useSetRelAtom } from "../../hooks/useEntityScope";
import { useGroupTotals } from "../../hooks/useGroupExpansion";
import { MobileActionMenu } from "../layout/MobileActionMenu";
import { ConfirmDialog } from "../shared/ConfirmDialog";
import { SelectControls } from "../shared/SelectControls";
import { RelationshipsCollapseControls } from "./CollapseControls";
import { BarDivider } from "../shared/BarDivider";
import { BAR_DANGER, BAR_GHOST } from "../shared/warmButton";
import { toastsAtom } from "../../atoms/notifications";

interface RelationshipsActionBarProps {
  /** Compact (drawer) flavour. Drops Create relationship + Manage types +
   *  Select all/Deselect all — those belong on the dedicated Relationships
   *  tab where there's room. The drawer keeps Edit ⇄ Cancel/Save and the
   *  selection-aware Delete. */
  compact?: boolean;
  /** Mobile sheet trigger, pinned to the right of the bar. */
  menuSlot?: ReactNode;
}

/** Sticky action bar at the bottom of the Relationships panel. Mirrors the
 *  Files surface: create on the left, selection-aware delete on the right.
 *  Creates work without a text selection (entity-level relationship). */
export function RelationshipsActionBar({ compact = false, menuSlot }: RelationshipsActionBarProps = {}) {
  const [selected, setSelected] = useAtom(selectedRefIdsAtom);
  const [editMode, setEditMode] = useAtom(relEditModeAtom);
  const [references, setReferences] = useAtom(scopedReferencesAtom);
  const setEntityPickerOpen = useSetAtom(entityPickerOpenAtom);
  const setTextSelection = useSetAtom(textSelectionAtom);
  const setManageOpen = useSetAtom(manageRelationTypesOpenAtom);
  const setToasts = useSetAtom(toastsAtom);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Below 768px the full bar's edit mode does not fit (Create, Manage types,
  // Select/Deselect all, the collapse pair, the selection, Delete, Cancel,
  // Save and the sheet menu measured ~700px at 360). There it keeps Create and
  // Delete as icons, Cancel and Save as words, and moves the rest into a More
  // menu. Compact (drawer) already fits and is unchanged.
  const mobile = useAtomValue(breakpointAtom) === "mobile";
  const setExpansionCommand = useSetRelAtom(relExpansionCommandAtom);
  const groups = useGroupTotals();

  const totalCount = references.length;
  const selectedCount = selected.size;
  const hasSelection = selectedCount > 0;
  const allSelected = totalCount > 0 && selectedCount === totalCount;

  const allRefIds = useMemo(() => references.map((r) => r.id), [references]);

  const handleCreate = () => {
    // Clear any lingering text-selection state so the modal opens in
    // entity-level mode rather than auto-anchoring to a stale snippet.
    setTextSelection(null);
    setEntityPickerOpen(true);
  };

  const handleSelectAll = () =>
    setSelected(new Set(allRefIds));
  const handleDeselectAll = () => setSelected(new Set());

  const performDelete = () => {
    const toDelete = new Set(selected);
    setReferences((prev) => prev.filter((r) => !toDelete.has(r.id)));
    setSelected(new Set());
    setConfirmDelete(false);
    setToasts((prev) => [
      ...prev,
      {
        id: Date.now().toString(),
        message: toDelete.size === 1 ? "Relationship deleted" : `${toDelete.size} relationships deleted`,
        type: "success" as const,
      },
    ]);
  };

  const enterEdit = () => setEditMode(true);

  // Cancel and Save both leave edit mode. They diverge in intent: Cancel
  // discards any unsubmitted state (selection), Save preserves it through
  // the exit (selection then collapses with the hidden checkboxes anyway).
  // In this prototype Delete is already a destructive commit, so the pair
  // is mostly an affordance for future inline edits.
  const cancelEdit = () => {
    setSelected(new Set());
    setEditMode(false);
  };
  const saveEdit = () => {
    setEditMode(false);
  };

  const editButton = (
    <button
      type="button"
      data-part="edit"
      onClick={enterEdit}
      /* Ghost with a hover fill: its BOX meets the gutter, so the fill never
         crosses the panel edge. */
      data-gutter-align="box"
      className={`flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-medium ${BAR_GHOST} rounded-md transition-colors cursor-pointer`}
    >
      {/* "Edit relationships" beside the Metadata bar's "Edit metadata". */}
      <Pencil size={12} aria-hidden className="text-ink-tertiary" /> {mobile ? "Edit" : "Edit relationships"}
    </button>
  );

  const confirmDialog = (
    <ConfirmDialog
      open={confirmDelete}
      title={
        selectedCount === 1 ? "Delete relationship?" : `Delete ${selectedCount} relationships?`
      }
      message={
        selectedCount === 1
          ? "The relationship is removed from this entity. This can’t be undone."
          : `${selectedCount} relationships are removed from this entity. This can’t be undone.`
      }
      confirmLabel="Delete"
      variant="danger"
      onConfirm={performDelete}
      onCancel={() => setConfirmDelete(false)}
    />
  );

  if (mobile && !compact && editMode) {
    const icon = "inline-flex items-center justify-center w-8 h-8 rounded-md transition-colors cursor-pointer";
    return (
      <>
        <div
          data-component="RelationshipsActionBar"
          data-mode="edit"
          data-layout="mobile"
          className="bleed flex items-center justify-between gap-2 h-12 shrink-0 bg-paper"
          style={{ borderTop: "1px solid var(--border-primary)" }}
        >
          <div data-part="start" className="flex items-center gap-1">
            <button
              type="button"
              data-part="create"
              onClick={handleCreate}
              aria-label="Create relationship"
              title="Create relationship"
              data-gutter-align="box"
              className={`${icon} ${BAR_GHOST}`}
            >
              <Plus size={14} className="text-ink-tertiary" aria-hidden />
            </button>
            {/* Mounted in both states so arriving at a selection shifts nothing:
                only its count and enablement change. */}
            <button
              type="button"
              data-part="delete"
              onClick={() => setConfirmDelete(true)}
              disabled={!hasSelection}
              aria-label={hasSelection ? `Delete ${selectedCount} of ${totalCount} selected` : "Delete selected"}
              className={`inline-flex items-center gap-1 h-8 px-2 rounded-md text-xs font-medium tabular-nums transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default ${BAR_DANGER}`}
            >
              <Trash2 size={13} aria-hidden />
              <span aria-hidden className="min-w-[1ch]">{hasSelection ? selectedCount : ""}</span>
            </button>
          </div>
          <div data-part="end" className="flex items-center gap-1">
            <button
              type="button"
              data-part="cancel"
              onClick={cancelEdit}
              className={`px-3 py-1.5 text-xs font-medium ${BAR_GHOST} rounded-md transition-colors cursor-pointer`}
            >
              Cancel
            </button>
            <button
              type="button"
              data-part="save"
              onClick={saveEdit}
              className="px-3 py-1.5 text-xs font-medium text-parchment bg-ink hover:bg-ink/90 rounded-md transition-colors cursor-pointer"
            >
              Save
            </button>
            <MobileActionMenu
              label="More actions"
              icon={<MoreVertical size={16} aria-hidden />}
              items={[
                { id: "manage-types", label: "Manage types", icon: <Settings2 size={12} />, onSelect: () => setManageOpen(true) },
                { id: "select-all", label: "Select all", disabled: totalCount === 0 || allSelected, onSelect: handleSelectAll },
                { id: "deselect-all", label: "Deselect all", disabled: !hasSelection, onSelect: handleDeselectAll },
                { id: "collapse-all", label: "Collapse all", disabled: groups.expanded === 0, onSelect: () => setExpansionCommand(nextExpansionCommand("collapse")) },
                { id: "expand-all", label: "Expand all", disabled: groups.expanded >= groups.total, onSelect: () => setExpansionCommand(nextExpansionCommand("expand")) },
              ]}
            />
            {menuSlot}
          </div>
        </div>
        {confirmDialog}
      </>
    );
  }

  return (
    <>
      <div
        data-component="RelationshipsActionBar"
        data-mode={editMode ? "edit" : "read"}
        /* Every host is a gutter host (the Relationships pane, the drawers):
           `bleed` runs the rule and the selection tint to the pane edge and
           puts the buttons back on the host's gutter. */
        className="bleed flex items-center justify-between h-12 shrink-0 bg-paper"
        style={{ borderTop: "1px solid var(--border-primary)" }}
      >
        <div data-part="start" className="flex items-center gap-2">
          {compact ? (
            /* Compact has no data actions to hold at the start, so the collapse
               pair takes it in both modes. If this cluster rendered nothing while
               editing, every control would sit in the end cluster and the bar
               would start far off the gutter. The pair never moves: entering
               edit mode only swaps Edit for Cancel/Save at the end edge. The
               entity preview footer (`EntityDetailBody`) uses the same order. */
            <RelationshipsCollapseControls />
          ) : editMode ? (
            <>
              <button
                type="button"
                data-part="create"
                onClick={handleCreate}
                /* Ghost: Save (ink) is this bar's one filled button while
                   editing. Its box meets the gutter, like Edit's. */
                data-gutter-align="box"
                className={`flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-medium ${BAR_GHOST} rounded-md transition-colors cursor-pointer`}
              >
                <Plus size={12} className="text-ink-tertiary" /> Create relationship
              </button>
              <button
                type="button"
                data-part="manage-types"
                onClick={() => setManageOpen(true)}
                className={`flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-medium ${BAR_GHOST} rounded-md transition-colors cursor-pointer`}
              >
                <Settings2 size={12} className="text-ink-tertiary" /> Manage types
              </button>
              <SelectControls
                allSelected={allSelected}
                hasSelection={hasSelection}
                totalCount={totalCount}
                onSelectAll={handleSelectAll}
                onDeselectAll={handleDeselectAll}
              />
            </>
          ) : (
            editButton
          )}
        </div>

        <div data-part="end" className="flex items-center gap-3">
          {/* The full bar keeps the collapse pair FIRST in the end cluster, in
              every view and both modes.

              It is not an action on the relationships but a control on how they
              are drawn, and the start cluster is where the full bar keeps the
              things that CHANGE data (Edit, Create, Manage types, Select all).
              The end cluster would otherwise be empty while not editing. */}
          {!compact && <RelationshipsCollapseControls />}
          {editMode ? (
            <>
              {hasSelection && (
                <span data-part="selection-group" className="flex items-center gap-1 whitespace-nowrap">
                  <span data-part="selection" className="text-xs text-ink-secondary tabular-nums">
                    Selected {selectedCount} of {totalCount}
                  </span>
                  <BarDivider />
                  <button
                    type="button"
                    data-part="delete"
                    onClick={() => setConfirmDelete(true)}
                    className={`px-3 py-1.5 text-xs font-medium ${BAR_DANGER} rounded-md transition-colors cursor-pointer`}
                  >
                    Delete
                  </button>
                  <BarDivider />
                </span>
              )}
              <button
                type="button"
                data-part="cancel"
                onClick={cancelEdit}
                className="px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-warm hover:text-ink rounded-md transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-part="save"
                onClick={saveEdit}
                className="px-3 py-1.5 text-xs font-medium text-parchment bg-ink hover:bg-ink/90 rounded-md transition-colors cursor-pointer"
              >
                Save
              </button>
            </>
          ) : (
            compact && editButton
          )}
          {menuSlot}
        </div>
      </div>

      {confirmDialog}
    </>
  );
}

