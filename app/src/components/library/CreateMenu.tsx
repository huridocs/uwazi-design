import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, FileSpreadsheet, Plus, RotateCcw, Rows3, Search, Upload } from "lucide-react";
import type { EntityType } from "../../data/entities";
import { BAR_GHOST, BAR_LEAD } from "../shared/warmButton";
import { Hint } from "../shared/Hint";
import { SectionLabel } from "../shared/SectionLabel";
import { useFooterFold } from "./footerFold";

const ITEM =
  "w-full flex items-center gap-2 px-2.5 py-1.5 text-start text-xs text-ink rounded-sm hover:bg-parchment focus:bg-parchment focus:outline-none cursor-pointer";

/** The Library footer's Create menu: every way of making entities, behind
 *  one split button.
 *
 *  The main half names the template and creates at once: "New Diligencia"
 *  opens the draft in the Create entity modal on the template `templateChoiceAtom` settles
 *  on (the one the Library is filtered to, else the last used in this
 *  collection). With none it reads "New entity…" and opens the template list
 *  (`onAll`). The template can still be changed in the form.
 *
 *  The chevron ("More ways to create") opens one menu in two groups:
 *  - New entity: the button's template, then the other recent ones (three
 *    rows at most), then "All templates…".
 *  - Many at once: Batch entry, Upload files, Import spreadsheet (left out
 *    when `onImport` is not given: imports are for admins).
 *  `resume` adds a last row for a batch draft that is waiting.
 *
 *  Keys: ArrowUp/Down move across both groups, Home/End, Escape closes and
 *  returns focus to the chevron. */
export function CreateMenu({
  preset,
  recent,
  types,
  onCreate,
  onAll,
  onBatch,
  onUpload,
  onImport,
  resume,
}: {
  /** The template the main half creates; null asks with the list. */
  preset: string | null;
  /** Recently used template ids, newest first. */
  recent: string[];
  types: EntityType[];
  onCreate: (typeId: string) => void;
  onAll: () => void;
  onBatch: () => void;
  onUpload: () => void;
  onImport?: () => void;
  /** A batch draft to return to: what it holds ("14 rows, 3 files"). */
  resume?: { hint: string; onSelect: () => void };
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const typeOf = (id: string) => types.find((t) => t.id === id);
  const presetType = preset ? typeOf(preset) : undefined;
  const label = presetType ? `New ${presetType.name}` : "New entity…";
  // The button's template first, then the recents, three rows at most.
  const listed = [...new Set([...(presetType ? [presetType.id] : []), ...recent])]
    .map(typeOf)
    .filter((t): t is EntityType => !!t)
    .slice(0, 3);
  // Folded bar (`footerFold.tsx`): the plus alone, named, with its label as
  // the tooltip.
  const iconOnly = useFooterFold() >= 1;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    // Focus landing outside it (Tab out, or a focus trap moving it) closes it
    // too. A click on its own padding moves no focus anywhere.
    const onFocus = (e: FocusEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("focusin", onFocus);
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("focusin", onFocus);
    };
  }, [open]);

  const pick = (fn: () => void) => {
    setOpen(false);
    // The menu item is about to unmount. Focus goes back to the chevron
    // FIRST, so a dialog the item opens (Batch entry) captures the chevron as
    // its trigger and returns focus there on close, not to <body>.
    triggerRef.current?.focus();
    fn();
  };

  const slot = (inner?: ReactNode) => (
    <span aria-hidden className="w-3.5 flex justify-center shrink-0 text-ink-tertiary">
      {inner}
    </span>
  );
  const hintText = (text: string) => (
    <span aria-hidden className="ms-auto ps-3 text-meta text-ink-tertiary whitespace-nowrap">{text}</span>
  );

  return (
    <div ref={wrapRef} data-component="CreateMenu" className="relative hidden sm:flex shrink-0 items-center"
    >
      <Hint text={label} describe={false} muted={!iconOnly}>
        {(hint) => (
          <button
            {...hint}
            type="button"
            data-part="create"
            // Its box meets the gutter: the footer's first action.
            data-gutter-align="box"
            onClick={() => (presetType ? onCreate(presetType.id) : onAll())}
            aria-label={label}
            aria-haspopup={presetType ? undefined : "dialog"}
            className={`flex items-center gap-1.5 ${iconOnly ? "ps-2.5" : "ps-3"} pe-1.5 py-1.5 text-xs ${BAR_LEAD} rounded-s-md transition-colors cursor-pointer`}
          >
            <Plus size={13} className="text-ink-tertiary" aria-hidden />
            {!iconOnly && <span className="max-w-[14rem] truncate">{label}</span>}
          </button>
        )}
      </Hint>
      <button
        ref={triggerRef}
        type="button"
        data-part="more"
        aria-label="More ways to create"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center px-1 py-1.5 ${BAR_GHOST} aria-expanded:bg-warm rounded-e-md transition-colors cursor-pointer`}
      >
        <ChevronDown size={12} className="text-ink-tertiary" aria-hidden />
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Create"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
              triggerRef.current?.focus();
              return;
            }
            if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
            e.preventDefault();
            const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
            const i = items.indexOf(document.activeElement as HTMLElement);
            const next =
              e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
            items[next]?.focus();
          }}
          className="absolute bottom-full start-0 mb-1.5 z-30 w-72 p-1 bg-paper rounded-md border border-border shadow-lg"
        >
          <div role="group" aria-labelledby="create-menu-new">
            <p id="create-menu-new" className="px-2.5 pt-1.5 pb-1">
              <SectionLabel as="span">New entity</SectionLabel>
            </p>
            {listed.map((t) => (
              <button key={t.id} type="button" role="menuitem" onClick={() => pick(() => onCreate(t.id))} className={ITEM}>
                {slot(<span className="w-2 h-2 rounded-[2px]" style={{ backgroundColor: t.color }} />)}
                <span className="truncate">{t.name}</span>
              </button>
            ))}
            <button type="button" role="menuitem" onClick={() => pick(onAll)} className={ITEM}>
              {listed.length ? slot() : slot(<Search size={13} />)}
              {listed.length ? "All templates…" : "Choose a template…"}
            </button>
          </div>
          <div className="my-1 h-px bg-border-soft" aria-hidden />
          <div role="group" aria-labelledby="create-menu-many">
            <p id="create-menu-many" className="px-2.5 pt-1.5 pb-1">
              <SectionLabel as="span">Many at once</SectionLabel>
            </p>
            {/* While a draft waits, Batch entry would open that draft: Resume,
                below, is the one item for it. */}
            {!resume && (
              <button type="button" role="menuitem" data-part="batch" aria-label="Batch entry, type or paste rows" onClick={() => pick(onBatch)} className={ITEM}>
                {slot(<Rows3 size={13} />)}
                Batch entry
                {hintText("type or paste rows")}
              </button>
            )}
            <button type="button" role="menuitem" data-part="upload" aria-label="Upload files, one entity per file" onClick={() => pick(onUpload)} className={ITEM}>
              {slot(<Upload size={13} />)}
              Upload files
              {hintText("one entity per file")}
            </button>
            {onImport && (
              <button type="button" role="menuitem" data-part="import" aria-label="Import spreadsheet, CSV or ZIP" onClick={() => pick(onImport)} className={ITEM}>
                {slot(<FileSpreadsheet size={13} />)}
                Import spreadsheet
                {hintText("CSV or ZIP")}
              </button>
            )}
          </div>
          {resume && (
            <>
              <div className="my-1 h-px bg-border-soft" aria-hidden />
              <button type="button" role="menuitem" data-part="resume" aria-label={`Resume batch entry, ${resume.hint}`} onClick={() => pick(resume.onSelect)} className={ITEM}>
                {slot(<RotateCcw size={13} />)}
                Resume batch entry
                {hintText(resume.hint)}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
