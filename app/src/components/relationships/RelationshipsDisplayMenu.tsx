import { useEntityScopeId, useRelAtom, useRelAtomValue } from "../../hooks/useEntityScope";
import { entityCorpusOf } from "../../data/entities";
import { outlineInverseNamesDefault } from "./outlineContext";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAtomValue } from "jotai";
import { SlidersHorizontal } from "lucide-react";
import {
  relViewAtom,
  relGroupByAtom,
  relSubGroupByAtom,
  relSortOrderAtom,
  relOutlineInverseNamesAtom,
  relZoomAtom,
  DEFAULT_GROUP_BY,
  DEFAULT_SUB_GROUP_BY,
  DEFAULT_ZOOM,
  defaultSortFor,
  type GroupBy,
  type SortOrder, isUngroupedView
} from "../../atoms/filters";
import { groupingOptions } from "../../utils/connectionGrouping";
import { Select } from "../shared/Select";
import { ZoomControl } from "./ZoomControl";
import { TOOL_BUTTON, TOOL_BUTTON_ON, TOOL_ICON_BOX, TOOL_SHAPE } from "../shared/toolButton";

const SORTS: { id: SortOrder; label: string }[] = [
  { id: "appearance", label: "Appearance" },
  { id: "evidence", label: "Most evidence" },
  { id: "asc", label: "A → Z" },
  { id: "desc", label: "Z → A" },
  { id: "none", label: "None" },
];

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div data-part="row" className="flex items-center justify-between gap-3 px-1.5 py-1">
      <span data-part="label" className="text-meta font-medium text-ink-secondary shrink-0">{label}</span>
      {children}
    </div>
  );
}

/** How the connections are ARRANGED — grouping, sort, density — behind one
 *  icon-only trigger, matching the Library's Display menu.
 *
 *  These four controls used to sit open in the toolbar: "Group by: None",
 *  "Then by: None", "Sort: Appearance" and a 3-button density switch, plus the
 *  view segmented and Filters — six controls across a second row, most of them
 *  reading "None". They're refinements you set once, not things you steer with;
 *  spending the widest row in the panel on them (and shoving the rest sideways
 *  as they appear and disappear per view) is backwards.
 *
 *  Inside a popover they can also be HONEST about relevance — "Then by" only
 *  exists once you've grouped, density only where rows have density — without
 *  costing the toolbar a pixel of shift. The trigger carries a dot when anything
 *  is off its default, so a collapsed control is never a hidden one. */
export function RelationshipsDisplayMenu({ size = "md" }: { size?: "sm" | "md" }) {
  const view = useRelAtomValue(relViewAtom);
  const [groupBy, setGroupBy] = useRelAtom(relGroupByAtom);
  const [subGroupBy, setSubGroupBy] = useRelAtom(relSubGroupByAtom);
  const [chosenSort, setSortOrder] = useRelAtom(relSortOrderAtom);
  const sortOrder = chosenSort ?? defaultSortFor(view);
  const zoom = useAtomValue(relZoomAtom);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Escape closes it wherever focus is, as the Library's Display menu; a
  // Select that closes its own list on Escape calls preventDefault first.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      setOpen(false);
      if (document.activeElement === document.body || triggerRef.current?.parentElement?.contains(document.activeElement))
        triggerRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  // The outline's incoming group names: the collection's default until the
  // reader picks.
  const [inverseChoice, setInverseChoice] = useRelAtom(relOutlineInverseNamesAtom);
  const inverseDefault = outlineInverseNamesDefault(entityCorpusOf(useEntityScopeId()));
  const inverseNames = inverseChoice ?? inverseDefault;

  const isGraph = isUngroupedView(view);
  // The outline groups by template fields and draws one density: only Sort
  // applies to it.
  const isOutline = view === "outline";
  const grouped = groupBy !== "none";
  const showGroupBy = !isOutline;
  const showThenBy = grouped && !isGraph && !isOutline;
  const showDensity = !isGraph && !isOutline;

  // "Off its DEFAULT", not "off some notional zero". `groupBy` starts at
  // `relation-type`, so testing `grouped` (i.e. `!== "none"`) lit the dot on
  // every fresh panel — advertising a change the menu couldn't show, because
  // opening it revealed nothing but the defaults. Each term is also gated by
  // the same condition that RENDERS its row, so the dot never points at a
  // control this view mode hides.
  const modified =
    (showGroupBy && groupBy !== DEFAULT_GROUP_BY) ||
    (showThenBy && subGroupBy !== DEFAULT_SUB_GROUP_BY) ||
    sortOrder !== defaultSortFor(view) ||
    (showDensity && zoom !== DEFAULT_ZOOM) ||
    (view === "outline" && inverseNames !== inverseDefault);


  // "None" plus every axis not already spoken for on the other level — the two
  // levels can't group by the same thing.
  const groupOptions = (exclude: GroupBy) =>
    groupingOptions
      .filter((o) => o.id === "none" || o.id !== exclude)
      .map((o) => ({ value: o.id, label: o.label }));

  return (
    <div data-component="RelationshipsDisplayMenu" className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Display options"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-part="trigger"
        // The toolbar control (`toolButton.ts`), as the Library's Display.
        className={`${TOOL_SHAPE} ${size === "sm" ? "h-6 w-6" : TOOL_ICON_BOX} ${open || modified ? TOOL_BUTTON_ON : TOOL_BUTTON}`}
      >
        <SlidersHorizontal size={size === "sm" ? 12 : 14} aria-hidden />
        {modified && (
          <span
            data-part="modified"
            aria-hidden
            className="absolute -top-0.5 -end-0.5 w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: "var(--accent-blue)" }}
          />
        )}
      </button>

      {open && (
        <>
          <div data-part="scrim" className="fixed inset-0 z-30" aria-hidden onClick={() => setOpen(false)} />
          <div
            // Selects with their labels, not menu items — so a dialog, not a `menu`.
            role="dialog"
            aria-label="Display options"
            data-part="panel"
            className="absolute end-0 mt-1 z-40 w-[17rem] rounded-md bg-paper p-1.5 animate-fade-in-up"
            style={{ border: "1px solid var(--border-primary)", boxShadow: "0 6px 18px rgba(0,0,0,0.12)" }}
          >
            {showGroupBy && (
              <Row label="Group by">
                <Select
                  value={groupBy}
                  onChange={(v) => {
                    setGroupBy(v as GroupBy);
                    if (v === subGroupBy) setSubGroupBy("none");
                  }}
                  ariaLabel="Group by"
                  align="end"
                  options={groupOptions(subGroupBy)}
                />
              </Row>
            )}

            {showThenBy && (
              <Row label="Then by">
                <Select
                  value={subGroupBy}
                  onChange={(v) => setSubGroupBy(v as GroupBy)}
                  ariaLabel="Then by"
                  align="end"
                  options={groupOptions(groupBy)}
                />
              </Row>
            )}

            <Row label="Sort">
              <Select
                value={sortOrder}
                onChange={(v) => setSortOrder(v as SortOrder)}
                ariaLabel="Sort"
                align="end"
                options={SORTS.map((s) => ({ value: s.id, label: s.label }))}
              />
            </Row>

            {isOutline && (
              <Row label="Group names">
                <Select
                  value={inverseNames ? "inverse" : "uwazi"}
                  onChange={(v) => setInverseChoice(v === "inverse")}
                  ariaLabel="Group names"
                  align="end"
                  options={[
                    { value: "uwazi", label: "As Uwazi stores them" },
                    { value: "inverse", label: "From the other end" },
                  ]}
                />
              </Row>
            )}

            {showDensity && (
              <Row label="Density">
                <ZoomControl size="sm" />
              </Row>
            )}
          </div>
        </>
      )}
    </div>
  );
}
