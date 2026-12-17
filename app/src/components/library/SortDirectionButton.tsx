import { useAtom, useAtomValue } from "jotai";
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from "lucide-react";
import { librarySortAtom, librarySortDirAtom } from "../../atoms/library";
import { dataSourceAtom } from "../../atoms/dataSource";
import { templatesAtom } from "../../atoms/templates";
import { orderLabel, sortKind } from "../../utils/sortOrder";

/** The sort direction, in front of the Sort select and joined to it as one
 *  control (huridocs/uwazi#10144): one border, outer corners only. The label
 *  words the order by what the sort compares ("Newest first", "A to Z"). */
export function SortDirectionButton() {
  const sort = useAtomValue(librarySortAtom);
  const [dir, setDir] = useAtom(librarySortDirAtom);
  const templates = useAtomValue(templatesAtom(useAtomValue(dataSourceAtom)));
  const kind = sortKind(sort, templates) ?? "text";
  const next = dir === "asc" ? "desc" : "asc";
  const now = orderLabel(kind, dir);
  const label = `Sort direction: ${now}. Switch to ${orderLabel(kind, next).toLowerCase()}`;
  const Icon = dir === "desc" ? ArrowDownWideNarrow : ArrowUpNarrowWide;
  return (
    <button
      type="button"
      data-part="sort-direction"
      onClick={() => setDir(next)}
      aria-label={label}
      title={label}
      className="inline-flex items-center justify-center h-8 w-8 shrink-0 rounded-s-md rounded-e-none
        text-ink-secondary bg-paper border border-border hover:bg-parchment hover:text-ink transition-colors cursor-pointer
        focus:outline-none focus-visible:relative focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ink/35"
    >
      <Icon size={14} aria-hidden />
    </button>
  );
}
