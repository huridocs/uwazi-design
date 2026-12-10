import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { languageName } from "../../atoms/language";
import { resolveFileUrl } from "./FileViewerModal";
import { createPortal } from "react-dom";
import {
  FileText,
  Music,
  Video,
  Image,
  Link2,
  Eye,
  Download,
  MoreVertical,
  Pencil,
  Languages,
  ArrowUpCircle,
  ArrowDownCircle,
  Star,
  Plus,
  Trash2,
} from "lucide-react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { FileEntry } from "../../data/files";
import { breakpointAtom } from "../../atoms/viewport";
import {
  documentGroupsAtom,
  activePrimaryGroupIdAtom,
  setActivePrimaryAtom,
  drawerEditFocusAtom,
  viewerFileIdAtom,
} from "../../atoms/files";
import { Checkbox } from "../shared/Checkbox";
import { dateFormatAtom } from "../../atoms/settingsSingletons";
import { DataTable, type Column } from "../shared/DataTable";
import { formatFileDate } from "../../utils/dates";
import { useLibraryPane } from "../library/libraryPane";
import { useResizeWidth } from "../../hooks/useResizeWidth";

/** Below this width (rem) the table's fixed columns leave the file name no
 *  room, so a Split pane's entity view lists the files as stacked rows. */
const STACK_BELOW_REM = 36;

interface FileTableProps {
  files: FileEntry[];
  selectedIds: Set<string>;
  onSelect: (id: string) => void;
  onSelectAll: () => void;
  focusedId?: string | null;
  onFocus?: (id: string) => void;
  /** Invoked by the kebab "Delete" action; opens a confirmation upstream. */
  onRequestDelete: (id: string) => void;
  /** Invoked by the kebab "Add translation" action; opens AddFileModal
   *  (commit 4) pre-filled with the file's group. */
  onAddTranslation?: (groupId: string) => void;
  /** When true, hide the inner table's section header so a wrapper like
   *  DocumentGroupCard can provide its own. */
  embedded?: boolean;
}

const typeIcons: Record<FileEntry["type"], typeof FileText> = {
  pdf: FileText,
  audio: Music,
  video: Video,
  image: Image,
  link: Link2,
  document: FileText,
};

const typeLabels: Record<FileEntry["type"], string> = {
  pdf: "PDF",
  audio: "Audio",
  video: "Video",
  image: "Image",
  link: "Link",
  document: "Document",
};

/** How many characters of a file name stay at its end when it is cut. */
const NAME_TAIL = 12;

/** A file name cut in the middle: the start truncates and the end stays
 *  (its suffix and extension), so two translations of one document, which
 *  differ there, never read the same. One string to a screen reader. */
function FileName({ name, part }: { name: string; part?: string }) {
  const head = name.length > NAME_TAIL * 2 ? name.slice(0, -NAME_TAIL) : name;
  const tail = head === name ? "" : name.slice(-NAME_TAIL);
  return (
    <span data-part={part} dir="ltr" title={name} className="min-w-0 flex text-sm font-medium text-ink">
      <span className="truncate">{head}</span>
      {tail && <span className="shrink-0 whitespace-pre">{tail}</span>}
    </span>
  );
}

export function FileTable({
  files,
  selectedIds,
  onSelect,
  onSelectAll,
  focusedId,
  onFocus,
  onRequestDelete,
  onAddTranslation,
  embedded = false,
}: FileTableProps) {
  const allSelected = files.length > 0 && files.every((f) => selectedIds.has(f.id));
  const [breakpoint] = useAtom(breakpointAtom);
  /* In a Split pane the table can be narrower than any desktop window gives it:
     measured there, it stacks like a phone's when its columns would not fit.
     Outside Split, the breakpoint alone, as before. */
  const pane = useLibraryPane();
  const [width, setWidth] = useState(Infinity);
  const measure = useResizeWidth(setWidth);
  const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const isMobile = breakpoint === "mobile" || (!!pane && width < STACK_BELOW_REM * remPx);
  const host = (node: ReactNode) => (pane ? <div ref={measure} data-part="file-table-host">{node}</div> : node);
  const groups = useAtomValue(documentGroupsAtom);
  const datePattern = useAtomValue(dateFormatAtom);
  const [activeGroupId] = useAtom(activePrimaryGroupIdAtom);
  const setActivePrimary = useSetAtom(setActivePrimaryAtom);
  const setGroups = useSetAtom(documentGroupsAtom);
  const setDrawerFocus = useSetAtom(drawerEditFocusAtom);
  const setViewerFileId = useSetAtom(viewerFileIdAtom);

  /** Map of groupId → isPrimary, looked up per row to label badges. */
  const isPrimaryByGroup = new Map(groups.map((g) => [g.id, g.isPrimary]));

  const resolvedActiveGroupId =
    activeGroupId ??
    groups
      .filter((g) => g.isPrimary)
      .sort((a, b) => a.order - b.order)[0]?.id ??
    null;

  const promoteOrDemote = (groupId: string, makePrimary: boolean) => {
    setGroups((all) =>
      all.map((g) => (g.id === groupId ? { ...g, isPrimary: makePrimary } : g)),
    );
  };

  const renderMenu = (file: FileEntry) => {
    const isPrimary = isPrimaryByGroup.get(file.groupId) ?? false;
    const isActiveGroup = file.groupId === resolvedActiveGroupId;
    return (
      <RowKebab
        items={[
          {
            id: "view",
            label: "View",
            icon: Eye,
            onClick: () => {
              onFocus?.(file.id);
              setViewerFileId(file.id);
            },
          },
          // Straight to the file, without opening it first. A link has
          // nothing to download.
          ...(file.type !== "link" && resolveFileUrl(file)
            ? [{ id: "download", label: "Download", icon: Download, href: resolveFileUrl(file), download: file.name, onClick: () => {} }]
            : []),
          {
            id: "rename",
            label: "Rename",
            icon: Pencil,
            onClick: () => {
              onFocus?.(file.id);
              setDrawerFocus("name");
            },
          },
          {
            id: "language",
            label: "Change language",
            icon: Languages,
            onClick: () => {
              onFocus?.(file.id);
              setDrawerFocus("language");
            },
          },
          isPrimary
            ? {
                id: "demote",
                label: "Demote to supporting",
                icon: ArrowDownCircle,
                onClick: () => promoteOrDemote(file.groupId, false),
              }
            : {
                id: "promote",
                label: "Promote to primary",
                icon: ArrowUpCircle,
                onClick: () => promoteOrDemote(file.groupId, true),
              },
          isPrimary && !isActiveGroup
            ? {
                id: "activate",
                label: "Set as active primary",
                icon: Star,
                onClick: () => setActivePrimary(file.groupId),
              }
            : null,
          isPrimary
            ? {
                id: "add-translation",
                label: "Add translation",
                icon: Plus,
                onClick: () => onAddTranslation?.(file.groupId),
              }
            : null,
          { id: "sep", separator: true },
          {
            id: "delete",
            label: "Delete",
            icon: Trash2,
            danger: true,
            onClick: () => onRequestDelete(file.id),
          },
        ].filter(Boolean) as KebabItem[]}
      />
    );
  };

  // No per-row pill: the section header (Primary documents / Supporting files)
  // and the DocumentGroupCard's own Active indicator already say everything
  // a Primary/Active row could.
  const renderBadge = (_file: FileEntry) => null;

  if (isMobile) {
    return host(
      <div
        data-component="FileTable"
        data-variant="mobile"
        className="rounded-md overflow-hidden bg-paper"
        style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.1), 0 1px 2px rgba(0,0,0,0.06)" }}
      >
        <ul data-part="rows">
        {files.map((file) => {
          const isSelected = selectedIds.has(file.id);
          const isFocused = focusedId === file.id;
          const Icon = typeIcons[file.type];
          // Not `role="button"`: the row hosts a checkbox and a kebab. The
          // stretched primary-action button carries focus; content sits above
          // it (`relative`) and mouse clicks bubble to the row's onClick.
          return (
            <li
              key={file.id}
              data-part="row"
              data-state={isFocused ? "focused" : undefined}
              onClick={() => onFocus?.(file.id)}
              className={`relative flex items-start gap-3 p-3 cursor-pointer transition-colors hover:bg-warm ${isFocused ? "bg-parchment" : ""}`}
              style={{
                borderBottom: "1px solid var(--border-primary)",
              }}
            >
              <button
                type="button"
                data-part="primary-action"
                aria-pressed={isFocused}
                aria-label={`Focus ${file.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onFocus?.(file.id);
                }}
                className="absolute inset-0 w-full cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ink/20"
              />
              <label data-part="select" className="touch-target touch-target-corner relative flex items-center pt-0.5" onClick={(e) => e.stopPropagation()}>
                <Checkbox
                  checked={isSelected}
                  onChange={() => onSelect(file.id)}
                  ariaLabel={`Select ${file.name}`}
                />
              </label>
              <Icon size={16} className="relative text-ink-muted shrink-0 mt-0.5" aria-hidden />
              <div data-part="content" className="relative flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <FileName name={file.name} part="title" />
                  {renderBadge(file)}
                </div>
                {/* Only the facts the file has, one separator between them: a
                    CEJIL file has no size or date. */}
                <div data-part="meta" className="text-meta text-ink-tertiary truncate">
                  {[typeLabels[file.type], file.size && file.size !== "—" ? file.size : "", languageName(file.language), formatFileDate(file.modified, datePattern)]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
              <div data-part="actions" className="relative flex items-center" onClick={(e) => e.stopPropagation()}>
                {renderMenu(file)}
              </div>
            </li>
          );
        })}
        </ul>
        {!embedded && (
          <div
            data-part="footer"
            className="flex items-center justify-between px-3 h-10 text-xs text-ink-tertiary"
            style={{ backgroundColor: "var(--bg-warm)", borderTop: "1px solid var(--border-primary)" }}
          >
            <span>{files.length} files</span>
          </div>
        )}
      </div>
    );
  }

  const columns: Column<FileEntry>[] = [
    {
      id: "select",
      width: "28px",
      align: "center",
      header: (
        <label className="touch-target flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
          <Checkbox checked={allSelected} onChange={onSelectAll} ariaLabel="Select all files" />
        </label>
      ),
      cell: (file) => (
        <label className="touch-target flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
          <Checkbox
            checked={selectedIds.has(file.id)}
            onChange={() => onSelect(file.id)}
            ariaLabel={`Select ${file.name}`}
          />
        </label>
      ),
    },
    {
      id: "name",
      header: "File name",
      cell: (file) => {
        const Icon = typeIcons[file.type];
        return (
          <div className="flex items-center gap-2 min-w-0">
            <Icon size={14} className="text-ink-muted shrink-0" aria-hidden />
            <FileName name={file.name} />
            {renderBadge(file)}
          </div>
        );
      },
    },
    { id: "type", header: "Type", width: "70px", cell: (file) => <span className="text-xs text-ink-tertiary">{typeLabels[file.type]}</span> },
    { id: "size", header: "Size", width: "70px", cell: (file) => <span dir="ltr" className="text-xs text-ink-tertiary">{file.size}</span> },
    {
      id: "lang",
      header: "Lang",
      width: "50px",
      // A 50px column cannot hold "Français", and widening it takes the room
      // from the file NAME in an already dense grid. The code stays and carries
      // the name for hover and for a screen reader.
      cell: (file) => (
        <span
          className="text-xs text-ink-tertiary"
          title={languageName(file.language)}
          aria-label={languageName(file.language)}
        >
          {file.language}
        </span>
      ),
    },
    { id: "modified", header: "Modified", width: "90px", cell: (file) => <span className="text-xs text-ink-tertiary">{formatFileDate(file.modified, datePattern)}</span> },
    {
      id: "actions",
      header: <span className="sr-only">Actions</span>,
      width: "32px",
      align: "right",
      cell: (file) => (
        <div className="flex items-center justify-end" onClick={(e) => e.stopPropagation()}>
          {renderMenu(file)}
        </div>
      ),
    },
  ];

  return host(
    <DataTable
      columns={columns}
      data={files}
      getRowId={(f) => f.id}
      onRowClick={(f) => onFocus?.(f.id)}
      rowAriaLabel={(f) => `Focus ${f.name}`}
      isRowSelected={(f) => focusedId === f.id}
      footer={embedded ? undefined : <span>{files.length} files</span>}
    />,
  );
}

// ---------- Kebab menu ----------

interface KebabItemAction {
  id: string;
  label: string;
  icon: typeof Pencil;
  onClick: () => void;
  /** A link item (Download): rendered as `<a download>` to this URL. */
  href?: string;
  /** The saved file's name, and the item's accessible name with the label. */
  download?: string;
  danger?: boolean;
  separator?: never;
}
interface KebabSeparator {
  id: string;
  separator: true;
  label?: never;
  icon?: never;
  onClick?: never;
  danger?: never;
}
type KebabItem = KebabItemAction | KebabSeparator;

function RowKebab({ items }: { items: KebabItem[] }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // Portal-positioned: measure the trigger and place the menu in viewport
  // coords. Avoids being clipped by FileTable's rounded `overflow-hidden`.
  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    const measure = () => {
      const btn = buttonRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const menuWidth = 220;
      const menuHeight = menuRef.current?.offsetHeight ?? 240;
      const margin = 8;
      let top = rect.bottom + 4;
      // Flip up if it would overflow the viewport bottom.
      if (top + menuHeight > window.innerHeight - margin) {
        top = Math.max(margin, rect.top - menuHeight - 4);
      }
      let left = rect.right - menuWidth;
      if (left < margin) left = margin;
      if (left + menuWidth > window.innerWidth - margin) {
        left = window.innerWidth - menuWidth - margin;
      }
      setPos({ top, left });
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      )
        return;
      setOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        data-component="RowKebab"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Row actions"
        className="hit-area flex items-center justify-center p-1 rounded hover:bg-parchment transition-colors"
      >
        <MoreVertical size={14} className="text-ink-tertiary" aria-hidden />
      </button>
      {open && pos && createPortal(
        <div
          ref={menuRef}
          role="menu"
          data-component="RowKebab"
          data-part="menu"
          className="fixed z-50 min-w-55 rounded-md bg-paper border border-border shadow-xl py-1 animate-fade-in-up"
          style={{
            top: pos.top,
            left: pos.left,
          }}
        >
          {items.map((item) =>
            item.separator ? (
              <div
                key={item.id}
                className="my-1 mx-2 h-px"
                style={{ backgroundColor: "var(--border-soft)" }}
                role="separator"
                data-part="separator"
              />
            ) : item.href ? (
              <a
                key={item.id}
                role="menuitem"
                href={item.href}
                download={item.download}
                aria-label={`${item.label} ${item.download}`}
                data-part="menu-item"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer text-ink-secondary hover:bg-warm"
              >
                <item.icon size={12} className="shrink-0" aria-hidden />
                {item.label}
              </a>
            ) : (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                data-part="menu-item"
                data-variant={item.danger ? "danger" : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  item.onClick();
                }}
                className={`w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition-colors cursor-pointer ${
                  item.danger
                    ? "text-seal-label hover:bg-seal-tint"
                    : "text-ink-secondary hover:bg-warm"
                }`}
              >
                <item.icon size={12} className="shrink-0" aria-hidden />
                {item.label}
              </button>
            ),
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
