import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useActiveFilters } from "../../hooks/useActiveFilters";
import { ActiveFilterChip } from "../shared/ActiveFilterChip";

/** A sheet across the bottom of the Filters drawer, listing what's on.
 *
 *  The panel's twenty facet cards tell you what you COULD filter by; scrolling
 *  them to find the four boxes you ticked is not reading your query. This is the
 *  query, in one place, at the foot of the surface that owns it — chips you can
 *  drop individually. Clearing them all is the footer's Clear, below it.
 *
 *  It shares `useActiveFilters` with the action bar's popover, so the two views
 *  of the same state can't disagree. With no filter it is its header row only,
 *  always mounted at that height (on a phone the chip area would cost the
 *  sheet two facet cards); with filters the chips wrap and scroll in a box of
 *  one height, so chips coming and going do not resize the facet scroller. It
 *  can be collapsed to its handle when the facets matter more. */
export function ActiveFiltersSheet() {
  // The search is not a filter, as Search in and Match are not: the masthead
  // field holds it, and the masthead chip or Adv. Search's term chips end it.
  // So the sheet lists the facets only.
  const items = useActiveFilters().filter((f) => f.id !== "q");
  const count = items.length;
  const [open, setOpen] = useState(true);

  return (
    <section
      data-component="ActiveFiltersSheet"
      data-state={open ? "open" : "closed"}
      aria-label="Active filters"
      className="bleed shrink-0 bg-paper"
      style={{ borderTop: "1px solid var(--border-primary)" }}
    >
      <header data-part="header" className="flex items-center gap-2 h-9">
        <button
          type="button"
          data-part="toggle"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={count ? open : undefined}
          disabled={count === 0}
          className="flex items-center gap-1.5 text-meta font-semibold uppercase tracking-wider
            text-ink-tertiary enabled:hover:text-ink transition-colors enabled:cursor-pointer"
        >
          <ChevronDown
            aria-hidden
            size={13}
            className={`transition-transform ${open ? "" : "-rotate-90"}`}
          />
          Active filters
          <span
            data-part="count"
            className="inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-full text-meta tabular-nums"
            style={{ backgroundColor: "var(--bg-muted)", color: "var(--text-secondary)" }}
          >
            {count}
          </span>
        </button>
      </header>

      {open && count > 0 && (
        <div data-part="chips" className="h-16 overflow-y-auto pb-3 flex flex-wrap gap-1.5">
          {items.map((it) => (
            <ActiveFilterChip
              key={it.id}
              label={it.label}
              color={it.color}
              onRemove={it.remove}
            />
          ))}
        </div>
      )}
    </section>
  );
}
