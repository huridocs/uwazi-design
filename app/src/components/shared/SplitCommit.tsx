import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { COMMIT_FILL } from "./warmButton";
import { UwaziLoader } from "./UwaziLoader";

export interface SplitCommitItem {
  label: string;
  /** One line under the label saying what the choice does. */
  sub?: string;
  /** The shortcut, as text ("⌘ Enter"). */
  keys?: string;
  onSelect: () => void;
}

/** A bar's commit with more than one way to commit: the main segment runs
 *  the first way ("Save"), and a chevron segment, 1px apart on the same
 *  fill, opens a menu of all of them ("Save", "Save and create another").
 *
 *  The fill is `COMMIT_FILL`, the bar's one solid button (`warmButton.ts`).
 *  - `busy`: the label hides under the loader so the width holds, and the
 *    chevron is inert.
 *  - `failed`: seal text on the seal tint; the caller passes the label
 *    ("Retry") and says why on its own line.
 *  - `blocked`: `aria-disabled` with the click kept, for a commit that
 *    validates and moves focus to the first problem.
 *  Without `items` it is a plain commit button of the same size.
 *
 *  The menu opens upward from the bar's end (`role="menu"`): ArrowUp/Down,
 *  Home/End, Escape closes and returns focus to the chevron. */
export function SplitCommit({
  label,
  onCommit,
  items,
  menuLabel = "More ways to save",
  busy = false,
  failed = false,
  blocked = false,
  touch = false,
}: {
  label: string;
  onCommit: () => void;
  items?: SplitCommitItem[];
  /** The chevron's accessible name, and the menu's. */
  menuLabel?: string;
  busy?: boolean;
  failed?: boolean;
  blocked?: boolean;
  /** Phones: 44px hit boxes (`touch-target`) and 44px menu rows. */
  touch?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const chevronRef = useRef<HTMLButtonElement | null>(null);
  const fill = failed ? "bg-seal-tint text-seal-label hover:bg-seal-tint/70" : COMMIT_FILL;
  const split = !!items?.length;
  const hit = touch ? "touch-target" : "";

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
  useEffect(() => {
    if (busy) setOpen(false);
  }, [busy]);

  return (
    <span ref={wrapRef} data-component="SplitCommit" data-state={busy ? "busy" : failed ? "failed" : undefined} className="relative flex shrink-0"
    >
      <button
        type="button"
        data-part="commit"
        onClick={onCommit}
        aria-disabled={busy || blocked || undefined}
        className={`relative ${split ? "ps-4 pe-3 rounded-s-md" : "px-4 rounded-md"} py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40 focus-visible:z-10 ${fill} ${hit}`}
      >
        <span className={busy ? "opacity-0" : undefined}>{label}</span>
        {busy && (
          <span className="absolute inset-0 flex items-center justify-center">
            <UwaziLoader size="xs" color="paper" />
          </span>
        )}
      </button>
      {split && (
        <button
          ref={chevronRef}
          type="button"
          data-part="more"
          aria-label={menuLabel}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-disabled={busy || undefined}
          onClick={() => !busy && setOpen((o) => !o)}
          className={`ms-px flex items-center px-1.5 rounded-e-md transition-colors cursor-pointer
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40 focus-visible:z-10 ${fill} ${
              // Its 44px box starts at its own inline start and runs toward
              // the bar's end: centred, it would cover the commit's edge.
              touch ? "relative after:absolute after:content-[''] after:start-0 after:top-1/2 after:-translate-y-1/2 after:w-11 after:h-11" : ""
            }`}
        >
          <ChevronDown size={12} aria-hidden />
        </button>
      )}
      {split && open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={menuLabel}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              // The menu's own Escape: the form or dialog under it stays.
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
              chevronRef.current?.focus();
              return;
            }
            if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
            e.preventDefault();
            const rows = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
            const i = rows.indexOf(document.activeElement as HTMLElement);
            const next =
              e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
            rows[next]?.focus();
          }}
          className="absolute bottom-full end-0 mb-1.5 z-30 w-64 p-1 bg-paper rounded-md border border-border shadow-lg"
        >
          {items!.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                chevronRef.current?.focus();
                item.onSelect();
              }}
              className={`w-full flex gap-2 px-2.5 py-1.5 ${touch ? "min-h-11 items-center" : "items-start"} text-start text-xs text-ink rounded-sm
                hover:bg-parchment focus:bg-parchment focus:outline-none cursor-pointer`}
            >
              <span className="min-w-0 flex-1 flex flex-col">
                <span>{item.label}</span>
                {item.sub && <span className="text-meta text-ink-tertiary">{item.sub}</span>}
              </span>
              {/* No keyboard on a phone: the shortcut is left out there. */}
              {item.keys && !touch && <span className="shrink-0 ps-3 text-meta text-ink-tertiary whitespace-nowrap">{item.keys}</span>}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
