import { useAtom, useAtomValue } from "jotai";
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from "lucide-react";
import { librarySortDirAtom, librarySortKindAtom } from "../../atoms/library";
import { orderLabel, type SortDir } from "../../utils/sortOrder";
import { SegmentedControl } from "../shared/SegmentedControl";
import { TOOL_BUTTON, TOOL_BUTTON_IDLE, TOOL_ICON_BOX, TOOL_SHAPE } from "../shared/toolButton";

/** The sort's direction, in front of the Sort select as one button group
 *  (`joined`): one press turns it. The icon
 *  points down for descending and up for ascending, as the card's sort box
 *  does; the name says the order in the sort's own terms ("Newest first",
 *  "A to Z"). Relevance has no direction, so the button stays in its slot,
 *  idle, and says why. */
export function SortDirectionButton({ joined = false }: { joined?: boolean } = {}) {
  const [dir, setDir] = useAtom(librarySortDirAtom);
  const kind = useAtomValue(librarySortKindAtom);
  const Icon = dir === "desc" ? ArrowDownWideNarrow : ArrowUpNarrowWide;
  // First half of a button group with Sort: square end corners, focus ring
  // above the neighbour.
  const join = joined ? "rounded-e-none focus-visible:z-10" : "";
  if (!kind) {
    return (
      <button
        type="button"
        data-component="SortDirectionButton"
        aria-disabled
        aria-label="Sort direction: best match first"
        title="Relevance always lists the best match first"
        className={`${TOOL_SHAPE} ${TOOL_ICON_BOX} ${TOOL_BUTTON_IDLE} ${join}`}
      >
        <ArrowDownWideNarrow size={14} aria-hidden />
      </button>
    );
  }
  const now = orderLabel(kind, dir);
  const next = orderLabel(kind, dir === "desc" ? "asc" : "desc");
  return (
    <button
      type="button"
      data-component="SortDirectionButton"
      onClick={() => setDir((d) => (d === "desc" ? "asc" : "desc"))}
      aria-label={`Sort direction: ${now}. Switch to ${next.toLowerCase()}`}
      title={`${now}. Switch to ${next.toLowerCase()}`}
      className={`${TOOL_SHAPE} ${TOOL_ICON_BOX} ${TOOL_BUTTON} ${join}`}
    >
      <Icon size={14} aria-hidden />
    </button>
  );
}

/** The same choice inside the Display menu, under the sort keys, where Sort
 *  lives once the toolbar folds it (narrow panes, phones). Two named segments
 *  instead of an icon, since the menu has the room. The sort's natural order
 *  comes first: A to Z for text, newest or highest first otherwise. Absent for
 *  Relevance. */
export function SortDirectionSegment() {
  const [dir, setDir] = useAtom(librarySortDirAtom);
  const kind = useAtomValue(librarySortKindAtom);
  if (!kind) return null;
  const order: SortDir[] = kind === "text" ? ["asc", "desc"] : ["desc", "asc"];
  return (
    <div data-part="sort-direction" className="px-2 pt-1 pb-1">
      <SegmentedControl
        size="sm"
        fill
        ariaLabel="Sort direction"
        value={dir}
        options={order.map((d) => ({ id: d, label: orderLabel(kind, d) }))}
        onChange={(id) => setDir(id as SortDir)}
      />
    </div>
  );
}
