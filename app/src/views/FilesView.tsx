import { useCallback, useMemo, useState, type ReactNode } from "react";
import { SectionLabel } from "../components/shared/SectionLabel";
import { useAtom, useSetAtom } from "jotai";
import { AdaptiveSplitView } from "../components/layout/AdaptiveSplitView";
import { MainTabs } from "../components/layout/MainTabs";
import { DocMeta } from "../components/layout/DocMeta";
import { FileTable } from "../components/files/FileTable";
import { FileDrawer } from "../components/files/FileDrawer";
import { DocumentGroupCard } from "../components/files/DocumentGroupCard";
import { AddFileModal } from "../components/files/AddFileModal";
import {
  filesAtom,
  documentGroupsAtom,
  activePrimaryGroupIdAtom,
  addFileTargetAtom,
} from "../atoms/files";
import { LANGUAGES, languageAtom, type Language } from "../atoms/language";
import { ConfirmDialog } from "../components/shared/ConfirmDialog";
import { SelectControls } from "../components/shared/SelectControls";
import { DRAWER_MIN_WIDTH } from "../hooks/useDrawerWidth";
import { BAR_DANGER, BAR_GHOST, BAR_LEAD } from "../components/shared/warmButton";
import { useNotify } from "../hooks/useNotify";
import { useDrawerDrawn } from "../components/layout/drawerDrawn";
import { useResizeWidth } from "../hooks/useResizeWidth";
import { Hint } from "../components/shared/Hint";
import { Download, Plus, Trash2 } from "lucide-react";
import { BarDivider } from "../components/shared/BarDivider";

interface FilesViewProps {
  tabs: { id: string; label: string; count?: number }[];
  activeTab: string;
  onTabChange: (id: string) => void;
  onBack?: () => void;
}

export function FilesView({ tabs, activeTab, onTabChange, onBack }: FilesViewProps) {
  const [language, setLanguage] = useAtom(languageAtom);
  const [files, setFiles] = useAtom(filesAtom);
  const [groups, setGroups] = useAtom(documentGroupsAtom);
  const [activeGroupId] = useAtom(activePrimaryGroupIdAtom);
  const setActiveGroupId = useSetAtom(activePrimaryGroupIdAtom);
  const setAddFileTarget = useSetAtom(addFileTargetAtom);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const notify = useNotify();
  const [focusedId, setFocusedId] = useState<string | null>(() => {
    const firstPrimary = [...groups]
      .filter((g) => g.isPrimary)
      .sort((a, b) => a.order - b.order)[0];
    return files.find((f) => f.groupId === firstPrimary?.id)?.id ?? files[0]?.id ?? null;
  });

  /** Pending deletion state: either a single id or a batch via the action bar. */
  const [pendingDelete, setPendingDelete] = useState<string[] | null>(null);

  const primaryGroups = useMemo(() => {
    // Active group floats to the top regardless of order; the rest sort
    // by their stored order. Keeps the doc the user is currently reading
    // at the head of the list every render.
    const resolvedActive = activeGroupId;
    return [...groups]
      .filter((g) => g.isPrimary)
      .sort((a, b) => {
        if (a.id === resolvedActive) return -1;
        if (b.id === resolvedActive) return 1;
        return a.order - b.order;
      });
  }, [groups, activeGroupId]);
  const supportingFiles = useMemo(() => {
    const supportingGroupIds = new Set(
      groups.filter((g) => !g.isPrimary).map((g) => g.id),
    );
    return files.filter((f) => supportingGroupIds.has(f.groupId));
  }, [files, groups]);

  const selectedFiles = files.filter((f) => selectedIds.has(f.id));
  const focusedFile = files.find((f) => f.id === focusedId) ?? null;
  const drawerFiles =
    selectedFiles.length > 0 ? selectedFiles : focusedFile ? [focusedFile] : [];

  const handleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const makeSelectAll = (subsetIds: string[]) => () => {
    const allSelected = subsetIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      subsetIds.forEach((id) => (allSelected ? next.delete(id) : next.add(id)));
      return next;
    });
  };

  /** Delete by id list. Removes files; deletes any group that ends up empty. */
  const performDelete = (ids: string[]) => {
    const idSet = new Set(ids);
    const remaining = files.filter((f) => !idSet.has(f.id));
    const stillUsedGroupIds = new Set(remaining.map((f) => f.groupId));
    setFiles(remaining);
    setGroups((all) => all.filter((g) => stillUsedGroupIds.has(g.id)));
    if (activeGroupId && !stillUsedGroupIds.has(activeGroupId)) {
      setActiveGroupId(null);
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
    if (focusedId && idSet.has(focusedId)) {
      setFocusedId(remaining[0]?.id ?? null);
    }
  };

  const renderLeft = (menuTrigger?: ReactNode) => (
    // The narrow-tier gutter host: tabs, DocMeta, the file lane and the action bar
    // all take their side inset from this padding (see `gutter-host`). Narrow,
    // like the Document and Relationships tabs: all four tabs share the tab
    // strip, so a different gutter here moved the strip 4px when switching.
    <div data-gutter-host className="gutter-host flex flex-col h-full min-h-0 bg-paper">
      <MainTabs
        tabs={tabs}
        activeId={activeTab}
        onChange={onTabChange}
        onBack={onBack}
        languages={LANGUAGES}
        availableLanguages={LANGUAGES}
        activeLanguage={language}
        onLanguageChange={(lang) => setLanguage(lang as Language)}
      />
      <DocMeta showPdfSelector={false} />
      <div className="bleed flex-1 overflow-auto body-top pb-8 bg-warm">
        <SectionLabel as="h3" className="mb-2">
          Primary documents
        </SectionLabel>
        {primaryGroups.length === 0 ? (
          <p className="text-xs italic text-ink-tertiary mb-5">
            No primary documents yet. Promote a supporting file or add a new one.
          </p>
        ) : (
          primaryGroups.map((group) => {
            const groupFiles = files.filter((f) => f.groupId === group.id);
            const resolvedActiveId =
              activeGroupId ?? primaryGroups[0]?.id ?? null;
            return (
              <DocumentGroupCard
                key={group.id}
                group={group}
                translationCount={groupFiles.length}
                active={group.id === resolvedActiveId}
              >
                <FileTable
                  files={groupFiles}
                  selectedIds={selectedIds}
                  onSelect={handleSelect}
                  onSelectAll={makeSelectAll(groupFiles.map((f) => f.id))}
                  focusedId={focusedId}
                  onFocus={setFocusedId}
                  onRequestDelete={(id) => setPendingDelete([id])}
                  onAddTranslation={(groupId) =>
                    setAddFileTarget({ mode: "translation", groupId })
                  }
                  embedded
                />
              </DocumentGroupCard>
            );
          })
        )}

        <SectionLabel as="h3" className="mb-2 mt-5">
          Supporting files
        </SectionLabel>
        {supportingFiles.length === 0 ? (
          <p className="text-xs italic text-ink-tertiary">
            No supporting files yet. Add a file to get started.
          </p>
        ) : (
          <FileTable
            files={supportingFiles}
            selectedIds={selectedIds}
            onSelect={handleSelect}
            onSelectAll={makeSelectAll(supportingFiles.map((f) => f.id))}
            focusedId={focusedId}
            onFocus={setFocusedId}
            onRequestDelete={(id) => setPendingDelete([id])}
          />
        )}
      </div>
      <FilesActionBar
        selectedCount={selectedIds.size}
        totalCount={files.length}
        onAddFile={() => setAddFileTarget({ mode: "new" })}
        onSelectAll={() => setSelectedIds(new Set(files.map((f) => f.id)))}
        onDeselectAll={() => setSelectedIds(new Set())}
        onDelete={() => setPendingDelete(Array.from(selectedIds))}
        onDownload={() =>
          notify(
            `Downloading ${selectedIds.size} files puts them in one .zip on the server. This\u00a0prototype has no server: download each file from its menu.`,
            "info",
          )
        }
        menuSlot={menuTrigger}
      />
    </div>
  );

  return (
    <>
      <AdaptiveSplitView
        mobileSections={[
          {
            id: "details",
            label:
              selectedFiles.length > 1
                ? `${selectedFiles.length} files`
                : drawerFiles[0]?.name ?? "File details",
            count: selectedFiles.length || undefined,
            content: (
              <FileDrawer
                selectedFiles={drawerFiles}
                onRequestDelete={(ids) => setPendingDelete(ids)}
                onFocusFile={setFocusedId}
                onAddTranslation={(groupId) =>
                  setAddFileTarget({ mode: "translation", groupId })
                }
              />
            ),
          },
        ]}
        left={renderLeft()}
        mobileLeft={(menuTrigger) => renderLeft(menuTrigger)}
        right={
          <FileDrawer
            selectedFiles={drawerFiles}
            onRequestDelete={(ids) => setPendingDelete(ids)}
            onFocusFile={setFocusedId}
            onAddTranslation={(groupId) => {
              // eslint-disable-next-line no-console
              console.info("Add translation requested for", groupId);
            }}
          />
        }
        defaultRightWidth={560}
        minRightWidth={DRAWER_MIN_WIDTH}
      />

      <AddFileModal />

      <ConfirmDialog
        open={pendingDelete !== null}
        variant="danger"
        title={
          pendingDelete && pendingDelete.length > 1
            ? `Delete ${pendingDelete.length} files?`
            : "Delete file?"
        }
        message={
          pendingDelete && pendingDelete.length > 1
            ? "Removes the selected files. Any document with no remaining translations is removed."
            : "Removes this file. If it's the last translation in its document, the document is removed too."
        }
        confirmLabel="Delete"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) performDelete(pendingDelete);
          setPendingDelete(null);
        }}
      />
    </>
  );
}

/** Below this bar width the labels fold: Add file and the selection's actions
 *  to icons with a Hint, the select pair to one toggle, the count to "2 of 2".
 *  Measured on the bar, not the viewport, so a narrow Split pane folds too. */
const BAR_FOLD_BELOW = 480;

function FilesActionBar({
  selectedCount,
  totalCount,
  onAddFile,
  onSelectAll,
  onDeselectAll,
  onDelete,
  onDownload,
  menuSlot,
}: {
  selectedCount: number;
  totalCount: number;
  onAddFile: () => void;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onDelete: () => void;
  onDownload: () => void;
  /** Mobile sheet trigger, pinned to the right of the bar. */
  menuSlot?: ReactNode;
}) {
  const drawerDrawn = useDrawerDrawn();
  const hasSelection = selectedCount > 0;
  const allSelected = totalCount > 0 && selectedCount === totalCount;
  const [folded, setFolded] = useState(false);
  const onWidth = useCallback((w: number) => setFolded(w < BAR_FOLD_BELOW), []);
  const measureRef = useResizeWidth(onWidth);
  const icon = `flex items-center justify-center w-8 h-8 shrink-0 rounded-md transition-colors cursor-pointer`;

  return (
    <div
      ref={measureRef}
      data-component="FilesActionBar"
      data-folded={folded || undefined}
      /* No selection tint: the count and the Delete beside it are the
         signal, as on the Library bar. */
      className="flex items-center justify-between gap-2 h-12 bleed shrink-0 bg-paper whitespace-nowrap"
      style={{ borderTop: "1px solid var(--border-primary)" }}
    >
      <div className="flex items-center gap-3 min-w-0">
        {folded ? (
          <Hint text="Add file" describe={false}>
            {(hint) => (
              <button {...hint} type="button" onClick={onAddFile} aria-label="Add file" data-gutter-align="box" className={`${icon} ${BAR_LEAD}`}>
                <Plus size={15} aria-hidden />
              </button>
            )}
          </Hint>
        ) : (
          // Its box meets the gutter, as the Library footer's first action.
          <button
            onClick={onAddFile}
            data-gutter-align="box"
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium ${BAR_LEAD} rounded-md transition-colors cursor-pointer`}
          >
            <span className="text-ink-tertiary">+</span> Add file
          </button>
        )}
        {folded ? (
          // One toggle: it selects all until all are, then clears them.
          <button
            type="button"
            onClick={allSelected ? onDeselectAll : onSelectAll}
            disabled={totalCount === 0}
            className="touch-target text-meta font-medium px-1 text-ink hover:text-ink-secondary disabled:text-ink-muted transition-colors cursor-pointer disabled:cursor-default"
          >
            {allSelected ? "Deselect all" : "Select all"}
          </button>
        ) : (
          <SelectControls
            allSelected={allSelected}
            hasSelection={hasSelection}
            totalCount={totalCount}
            onSelectAll={onSelectAll}
            onDeselectAll={onDeselectAll}
          />
        )}
        {/* The count's place is after the select controls, whatever the bar
            shows at its end, so it holds still when the drawer opens or
            closes. */}
        {hasSelection && (
          <span
            data-part="selection-count"
            aria-label={`Selected ${selectedCount} of ${totalCount}`}
            className="text-xs text-ink-secondary tabular-nums"
          >
            {folded ? `${selectedCount} of ${totalCount}` : `Selected ${selectedCount} of ${totalCount}`}
          </span>
        )}
      </div>

      <div className={`flex items-center ${folded ? "gap-1" : "gap-4"} shrink-0`}>
        {/* With the drawer drawn, the selection's actions are the drawer's
            (its own bar beside this one); without it, here. */}
        {hasSelection && !drawerDrawn && (
          folded ? (
            <>
              <Hint text={`Download ${selectedCount}`} describe={false}>
                {(hint) => (
                  <button {...hint} type="button" onClick={onDownload} aria-label={`Download ${selectedCount} files`} className={`${icon} ${BAR_GHOST}`}>
                    <Download size={15} aria-hidden />
                  </button>
                )}
              </Hint>
              <Hint text={`Delete ${selectedCount}`} describe={false}>
                {(hint) => (
                  <button {...hint} type="button" onClick={onDelete} aria-label={`Delete ${selectedCount} files`} className={`${icon} ${BAR_DANGER}`}>
                    <Trash2 size={15} aria-hidden />
                  </button>
                )}
              </Hint>
            </>
          ) : (
            <>
              <button
                onClick={onDownload}
                className={`px-3 py-1.5 text-xs font-medium ${BAR_GHOST} rounded-md transition-colors cursor-pointer tabular-nums`}
              >
                Download {selectedCount}
              </button>
              <button
                onClick={onDelete}
                data-gutter-align="box"
                className={`px-3 py-1.5 text-xs font-medium ${BAR_DANGER} rounded-md transition-colors cursor-pointer`}
              >
                Delete
              </button>
            </>
          )
        )}
        {menuSlot}
      </div>
    </div>
  );
}
