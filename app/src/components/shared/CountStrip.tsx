import type { ReactNode } from "react";

export interface CountStripItem {
  id: string;
  /** A number, or "–" while it is not known. */
  value: number | string;
  label: string;
  /** Makes the count a button (go to the first, open its list). */
  onClick?: () => void;
  /** With `popover`: whether the count's list is open. */
  expanded?: boolean;
  /** The count's list, drawn above it. */
  popover?: ReactNode;
  /** Seal text: the count is of failures. */
  failed?: boolean;
}

/** A row of counts that says what a commit will do, on the warm ground
 *  directly above the bar that holds the commit: figure, then its label. A
 *  zero is tertiary. A count with somewhere to go is a button; the rest are
 *  text. Always mounted at one height (`h-12`), in equal columns, so nothing
 *  moves as the counts change. */
export function CountStrip({ items, label, className = "" }: { items: CountStripItem[]; label: string; className?: string }) {
  return (
    <div
      data-component="CountStrip"
      role="group"
      aria-label={label}
      className={`shrink-0 h-12 grid gap-4 items-center border-t border-border bg-warm ${className}`}
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {items.map((it) => {
        const dim = it.value === 0 || it.value === "–";
        const inner = (
          <>
            <span className={`text-xl font-semibold tabular-nums ${it.failed && !dim ? "text-seal-label" : dim ? "text-ink-tertiary" : "text-ink"}`}>
              {typeof it.value === "number" ? it.value.toLocaleString() : it.value}
            </span>
            <span className="text-xs text-ink-tertiary truncate">{it.label}</span>
          </>
        );
        return (
          <div key={it.id} data-count={it.id} className="relative min-w-0">
            {it.onClick && !dim ? (
              <button
                type="button"
                onClick={it.onClick}
                aria-expanded={it.popover !== undefined || it.expanded !== undefined ? !!it.expanded : undefined}
                aria-haspopup={it.expanded !== undefined ? "dialog" : undefined}
                className="max-w-full flex items-baseline gap-2 min-w-0 text-start rounded-sm cursor-pointer hover:[&>span:last-child]:text-ink-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40"
              >
                {inner}
              </button>
            ) : (
              <p className="flex items-baseline gap-2 min-w-0">{inner}</p>
            )}
            {it.expanded && it.popover}
          </div>
        );
      })}
    </div>
  );
}
