import { useRelAtom } from "../../hooks/useEntityScope";
import { relViewAtom, type View } from "../../atoms/filters";
import { SegmentedControl, type Segment } from "../shared/SegmentedControl";
import { Select } from "../shared/Select";

const VIEWS: { value: View; label: string }[] = [
  { value: "list", label: "List" },
  { value: "tree", label: "Tree" },
  { value: "graph", label: "Graph" },
  { value: "when", label: "When" },
  { value: "outline", label: "Outline (preview)" },
];
const SEGMENTS: Segment[] = VIEWS.map((v) => ({ id: v.value, label: v.label }));

/** The view switcher: list / tree / graph / when, and the outline preview.
 *  Orthogonal to grouping.
 *
 *  Every view is named in words. The control is the Library's labelled
 *  `Select` ("View: List") on `toolButton`; a toolbar of 42rem or more (the
 *  Relationships tab's main pane) has room for the five names side by side
 *  and draws them as a segment, one click each. The width is the toolbar's
 *  (`@container/toolbar` on `SearchBar`), not the viewport's; with no such
 *  container (the catalog) it is the Select. */
export function ViewControls() {
  const [view, setView] = useRelAtom(relViewAtom);
  const onChange = (id: string) => setView(id as View);
  return (
    <>
      <div data-part="view-select" className="@2xl/toolbar:hidden">
        <Select value={view} options={VIEWS} onChange={onChange} ariaLabel="View" triggerPrefix="View:" sheetTitle="View" steady />
      </div>
      <div data-part="view-segment" className="hidden @2xl/toolbar:block">
        <SegmentedControl ariaLabel="View" value={view} options={SEGMENTS} onChange={onChange} />
      </div>
    </>
  );
}
