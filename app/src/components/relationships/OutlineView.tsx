import { Fragment, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { ChevronRight, Trash2 } from "lucide-react";
import { useEntityScopeId, useRelAtomValue, useScopedReferences } from "../../hooks/useEntityScope";
import { ObeyedCommandContext, useGroupExpansion } from "../../hooks/useGroupExpansion";
import { relOutlineInverseNamesAtom, relSortOrderAtom } from "../../atoms/filters";
import { activeRefIdAtom, referencesAtom, referencesFor, scrollToHighlightAtom } from "../../atoms/references";
import { previewEntityIdAtom } from "../../atoms/entityPreview";
import { currentPageAtom } from "../../atoms/selection";
import { languageAtom } from "../../atoms/language";
import { breakpointAtom } from "../../atoms/viewport";
import { relationTypesCorpus, relationTypesOfAtom } from "../../atoms/relationTypes";
import { entityCorpusOf, getEntity, getEntityType } from "../../data/entities";
import { datesOf } from "../../data/entityDates";
import { selectionPage, type Reference } from "../../data/references";
import { formatMoment, formatMomentSpan, formatTime } from "../../utils/dateFormat";
import { formatOffset } from "../../data/vegas/links";
import { relationDisplayLabel } from "../../utils/inheritance";
import { evidenceSummary } from "../../utils/refEvidence";
import { entityCardFields } from "../../utils/entityFields";
import { VERIFICATION_LABEL, periodLabel } from "../../utils/relationships";
import { outlineGroups, type OutlineGroup, type OutlineRow, type OutlineSubGroup } from "../../utils/relationshipGroups";
import { noStrayWords } from "../../utils/typography";
import { PageTag } from "../shared/PageTag";
import { TimeTag } from "../shared/TimeTag";
import { PinToggle } from "../shared/PinToggle";
import { SectionLabel } from "../shared/SectionLabel";
import { PREVIEWED_RING } from "../library/EntitySelectBox";
import { EvidenceStatus } from "./rows/EvidenceStatus";
import { RefStatus, mixWords, statusMix } from "./rows/RefStatus";
import { GroupShapeEnd, GroupShapeSpan, groupShape, shapeMixWords, shapeSpanWords, type GroupShape } from "./GroupSummary";
import { outlineContextFor, relationIsUntyped } from "./outlineContext";
import { useFilteredReferences } from "./useFilteredReferences";

/* The outline (proposal 2026-11, C1–C4, C6): the record's relationships in
 * groups named by the templates, one row per connected record, opened in
 * place. A preview beside List, Tree, Graph and When; it reads the panel's
 * filtered references and filters nothing itself.
 *
 * Keyboard: one tab stop (`role="tree"`); Up and Down move, Right opens or
 * steps in, Left closes or steps out, Home and End, Enter runs the item (a
 * row's title opens its preview). The controls inside a line keep their own
 * tab stops. */

/** Rows a group shows before "Show N more". Every group opens. A generic
 *  type's group ("Cites") opens with fewer. A pane wide enough for columns
 *  shows more, and more again when it is also tall: read once, when the
 *  outline mounts, so a resize never changes what a list shows. */
const FIRST_ROWS = { plain: 5, generic: 3 };
const FIRST_ROWS_WIDE = { plain: 8, generic: 5 };
const FIRST_ROWS_TALL = { plain: 12, generic: 6 };
/** The scroller height, in rem, from which a wide pane counts as tall. */
const TALL_REM = 50;

/* Columns. From 40rem of pane a row is a grid: its record, then one cell
 * per fact, on one template for the whole outline, so the cells line up down
 * every group.
 *
 * One rule decides which: the record keeps `RECORD_MIN`, and the columns the
 * panel's references carry are added in `COL_PRIORITY` order while their
 * minimum widths fit the pane. The first that does not fit ends the list, so
 * a narrowing pane drops the lowest-ranked column first. */
type ColKey = "dir" | "type" | "template" | "props" | "when" | "status" | "sources" | "tag" | "refs" | "note";
/** Left to right: what a connection and its record say (Uwazi stores
 *  these), then what only some collections add to a link. The template is
 *  next to the record: a list whose head names its template gives that track
 *  to the record's title (UX audit M11). The reference count is last: its
 *  heading, "References", runs on over the end track, which has none. */
const COL_ORDER: ColKey[] = ["template", "dir", "type", "props", "when", "tag", "status", "sources", "note", "refs"];
/** Kept longest first. The first five are what the narrow row prints, so a
 *  pane that crosses `COLUMNS_FROM` loses nothing. The template is late: the
 *  row's dot already says it. */
const COL_PRIORITY: ColKey[] = ["when", "tag", "refs", "dir", "status", "props", "sources", "template", "type", "note"];
/** Minimum widths, in rem. Properties and the note take the spare width. */
const COL_MIN: Record<ColKey, number> = { dir: 1, type: 8, template: 7, props: 9, when: 6.5, status: 9, sources: 4.5, tag: 4, refs: 3.25, note: 12 };
const COL_FLEX: Partial<Record<ColKey, true>> = { props: true, note: true };
const RECORD_MIN = 13;
const COL_GAP = 0.75;
/** The line's end padding (`pe-1`). */
const LINE_PAD = 0.25;
const COLUMNS_FROM = 40;
/** What the narrow row prints: columns are drawn only once every one of
 *  these the panel carries fits, so a pane that crosses into columns loses
 *  none of them. */
const NARROW_FACTS: ColKey[] = ["when", "tag", "refs", "dir", "status"];
/** Card properties a row prints. */
const ROW_PROPS = 3;

/** The columns a pane of `w` rem draws, in priority order; null under
 *  `COLUMNS_FROM`, or while the narrow row's facts do not all fit. `end` is
 *  the last track (pin, delete). */
function fitColumns(w: number, carried: Set<ColKey>, end: number): ColKey[] | null {
  if (w < COLUMNS_FROM) return null;
  const keys: ColKey[] = [];
  let used = RECORD_MIN + COL_GAP + end + LINE_PAD;
  for (const k of COL_PRIORITY) {
    if (!carried.has(k)) continue;
    const need = COL_MIN[k] + COL_GAP;
    if (used + need > w) {
      if (NARROW_FACTS.some((n) => carried.has(n) && !keys.includes(n))) return null;
      break;
    }
    used += need;
    keys.push(k);
  }
  return keys;
}

/** The record's own verification (Nepal, Las Vegas). Left out of a row's
 *  properties: the Evidence column is the link's status, and the two often
 *  differ ("Disputed" beside "Confirmed", with nothing saying which is
 *  which). */
const OWN_STATUS = new Set(["verification", "verification_status"]);

/** The connected record's card properties, as its Library card prints them.
 *  Its date is the When column's. */
const rowProps = (entityId: string, lang: Parameters<typeof datesOf>[1]) => {
  const e = getEntity(entityId);
  if (!e) return [];
  // A property that repeats the title (Las Vegas names a recording twice)
  // says nothing beside it.
  const title = e.title.toLocaleLowerCase();
  return entityCardFields(e, lang).filter(
    (f) => f.kind !== "date" && f.value && !OWN_STATUS.has(f.id) && !title.includes(f.value.toLocaleLowerCase()),
  );
};

interface Cols {
  keys: ColKey[];
  has: (key: ColKey) => boolean;
  /** `grid-template-columns` of every line. */
  template: string;
  /** What the tag column holds. */
  tag: "Page" | "Time" | "Anchor";
  /** The pane's ground, for the sticky header. */
  ground: string;
}

/** The references' types, by name. An untyped reference (CEJIL's "related"
 *  stand-in) names no type. */
const typeNames = (refs: Reference[], untyped?: (type: string) => boolean) => [
  ...new Set(refs.filter((r) => !untyped?.(r.relationType)).map((r) => relationDisplayLabel(r.relationType)).filter(Boolean)),
];

/** The columns the panel's references carry, whatever the width. */
/** A group named for its template ("Judgment · via Cited cases") does not
 *  say the template again. */
const sameStart = (label: string, template: string) => label.toLocaleLowerCase().startsWith(template.toLocaleLowerCase());

/** Exported for the timing script (`scripts/time-outline.mjs`). */
export function panelColumns(
  groups: OutlineGroup[],
  lang: Parameters<typeof datesOf>[1],
  untyped?: (type: string) => boolean,
): { carried: Set<ColKey>; tag: Cols["tag"]; mixed: Set<string>; oneTemplate: Map<string, string> } {
  const carried = new Set<ColKey>();
  const mixed = new Set<string>();
  /** Groups whose rows are all of one template: the header says it once. */
  const oneTemplate = new Map<string, string>();
  let pages = false;
  let times = false;
  let dated = false;
  for (const g of groups) {
    if (g.kind !== "untyped" && g.kind !== "role-lost" && typeNames(g.refs, untyped).length > 1) mixed.add(g.key);
    const templates = new Set<string>();
    for (const row of g.rows) {
      // Listed together under a hub: one line of words, no cells.
      if (row.via) continue;
      if (row.direction) carried.add("dir");
      if (row.ownRefs.length > 1) carried.add("refs");
      // A record the collection lacks has no template to tell apart.
      const t = row.hub?.rule === "none" ? undefined : getEntity(row.entityId)?.typeId;
      if (templates.size < 2 && t) templates.add(t);
    }
    // The column is for a group that mixes templates in one list; a group
    // split into template sub-groups names them there.
    if (templates.size > 1 && !g.subGroups) carried.add("template");
    else if (templates.size === 1) oneTemplate.set(g.key, [...templates][0]);
    for (const row of g.rows) {
      if (!dated && firstDate(row.entityId, lang)) dated = true;
      if (!carried.has("props") && !row.via && row.hub?.rule !== "none" && rowProps(row.entityId, lang).length) carried.add("props");
    }
    for (const r of g.refs) {
      if (r.verification) carried.add("status");
      if (r.period) dated = true;
      if (r.sources?.length) carried.add("sources");
      if (r.note) carried.add("note");
      if (selectionPage(r.sourceSelection) !== undefined) pages = true;
      else if (r.mediaAnchor) times = true;
    }
  }
  if (mixed.size) carried.add("type");
  if (dated) carried.add("when");
  if (pages || times) carried.add("tag");
  return { carried, tag: pages && times ? "Anchor" : times ? "Time" : "Page", mixed, oneTemplate };
}
/** A group past this many rows opens only its first two template
 *  sub-groups. */
const LARGE_GROUP = 100;
/** Sub-groups a large group opens. */
const OPEN_SUBGROUPS = 2;
/** Rows each "Show N more" adds. */
const MORE_ROWS = 25;
/** Titles an "Its relationships" line names before "+N". */
const HOP_TITLES = 3;
/** Groups "Its relationships" lists before "+N more groups". */
const HOP_GROUPS = 4;

interface OutlineEnv {
  focusedId: string;
  all: Reference[];
  onDelete?: (id: string) => void;
  compact: boolean;
  /** Set from 40rem of pane: rows are grids on these columns. */
  cols: Cols | null;
  /** Groups whose references are of more than one type. */
  mixed: Set<string>;
  /** Groups of one template, by key: the template's id. */
  oneTemplate: Map<string, string>;
  firstRows: { plain: number; generic: number };
  inverseNames: boolean | null;
  untyped: (type: string) => boolean;
  focusKey: string | null;
  setFocusKey: (key: string) => void;
}
const Env = createContext<OutlineEnv | null>(null);
const useEnv = () => useContext(Env)!;

const keyAttr = (key: string) => (typeof CSS !== "undefined" ? CSS.escape(key) : key);

/** One item of the tree: the `li` is the focusable treeitem, its first child
 *  the drawn line (which carries the focus ring, inside its box), then its
 *  children. */
function TreeItem({
  itemKey,
  level,
  expanded,
  label,
  first,
  className = "",
  line,
  children,
}: {
  itemKey: string;
  level: number;
  expanded?: boolean;
  /** The accessible name: the line's title, not everything nested under it. */
  label: string;
  first?: boolean;
  className?: string;
  line: ReactNode;
  children?: ReactNode;
}) {
  const { focusKey, setFocusKey } = useEnv();
  const tabbable = focusKey === null ? !!first : focusKey === itemKey;
  return (
    <li
      role="treeitem"
      aria-level={level}
      aria-expanded={expanded}
      aria-label={label}
      data-tree-key={itemKey}
      tabIndex={tabbable ? 0 : -1}
      onFocus={(e) => {
        if (e.target === e.currentTarget) setFocusKey(itemKey);
      }}
      className={`outline-none [&:focus-visible>[data-line]]:ring-2 [&:focus-visible>[data-line]]:ring-inset [&:focus-visible>[data-line]]:ring-carbon/40 ${className}`}
    >
      {line}
      {children}
    </li>
  );
}

/** The outline view's body. */
export function OutlineView({ onDelete }: { onDelete?: (id: string) => void }) {
  const focusedId = useEntityScopeId();
  const filtered = useFilteredReferences();
  const own = useScopedReferences();
  const all = useAtomValue(referencesAtom);
  const chosenSort = useRelAtomValue(relSortOrderAtom);
  const compact = useAtomValue(breakpointAtom) === "mobile";
  const sort = chosenSort === "asc" || chosenSort === "desc" ? chosenSort : "status";
  // The names come from the registry (a type's name from the other end):
  // regroup when Settings changes it.
  const registry = useAtomValue(relationTypesOfAtom(relationTypesCorpus(entityCorpusOf(focusedId))));
  const lang = useAtomValue(languageAtom);
  const inverseNames = useRelAtomValue(relOutlineInverseNamesAtom);
  // With nothing filtered out, a field lists every record Metadata does, a
  // record with no reference of its type included.
  const fieldRows = filtered.length === own.length;

  const { groups } = useMemo(
    () => outlineGroups(filtered, outlineContextFor(focusedId, all, own, inverseNames), { sort, fieldRows }),
    // `registry` and `lang` are read through the context.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filtered, focusedId, all, own, sort, fieldRows, registry, lang, inverseNames],
  );
  const shapes = useMemo(() => groups.map((g) => groupShape(g.refs, "relation-type")), [groups]);

  // The pane's own width, in rem, whether it is tall, and its ground (the
  // sticky header paints it). Nothing is drawn before the first reading,
  // which is taken before paint.
  const wrapRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLElement | null>(null);
  const [pane, setPane] = useState<{ w: number; tall: boolean; ground: string } | null>(null);
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    let scroller: HTMLElement | null = el.parentElement;
    while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    scrollerRef.current = scroller;
    // The width a scrollbar takes in this scroller (0 where scrollbars
    // overlay the content). The pane is read as if the scrollbar were always
    // there, so one that comes and goes cannot flip a column, and nothing
    // else holds a reading back.
    let bar = 0;
    if (scroller) {
      const probe = document.createElement("div");
      probe.style.cssText = "position:absolute;visibility:hidden;width:100px;height:10px;overflow-y:scroll";
      scroller.appendChild(probe);
      bar = probe.offsetWidth - probe.clientWidth;
      probe.remove();
    }
    const read = () => {
      const cs = scroller ? getComputedStyle(scroller) : null;
      const shown = scroller && cs ? scroller.offsetWidth - scroller.clientWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth) : 0;
      const w = (el.clientWidth - (shown > 0 ? 0 : bar)) / rem;
      setPane((prev) => {
        if (prev) return Math.abs(prev.w - w) < 0.01 ? prev : { ...prev, w };
        return { w, tall: (scroller?.clientHeight ?? window.innerHeight) / rem >= TALL_REM, ground: el.closest(".bg-warm") ? "bg-warm" : "bg-paper" };
      });
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const corpus = entityCorpusOf(focusedId);
  const untyped = useMemo(() => (type: string) => relationIsUntyped(corpus, type), [corpus]);
  const carried = useMemo(() => panelColumns(groups, lang, untyped), [groups, lang, untyped]);
  const end = onDelete ? 3 : 1.5;
  const fitted = pane ? fitColumns(pane.w, carried.carried, end) : null;
  const fitKey = fitted ? fitted.join(" ") : null;
  const cols = useMemo<Cols | null>(() => {
    if (fitKey === null) return null;
    const drawn = new Set(fitKey.split(" "));
    const keys = COL_ORDER.filter((k) => drawn.has(k));
    const track = (k: ColKey) => (COL_FLEX[k] ? `minmax(${COL_MIN[k]}rem,1fr)` : `${COL_MIN[k]}rem`);
    return {
      keys,
      has: (k) => drawn.has(k),
      // The record shares the spare width with its properties and the note.
      // Without either it stops at 40rem and the cells follow it, so they
      // are not pushed to the far edge; the last track (pin, delete) stays
      // at the pane's end.
      template: keys.some((k) => COL_FLEX[k])
        ? `minmax(${RECORD_MIN}rem,1.5fr) ${keys.map(track).join(" ")} ${end}rem`
        : `minmax(${RECORD_MIN}rem,40rem) ${keys.map(track).join(" ")} minmax(${end}rem,1fr)`,
      tag: carried.tag,
      ground: pane?.ground ?? "bg-paper",
    };
    // `pane.ground` is read once, with the first width.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, carried.tag, end]);
  // Read once: the first width decides how many rows a group opens with.
  const firstRowsRef = useRef<OutlineEnv["firstRows"] | null>(null);
  if (pane && !firstRowsRef.current) firstRowsRef.current = !fitted ? FIRST_ROWS : pane.tall ? FIRST_ROWS_TALL : FIRST_ROWS_WIDE;
  const firstRows = firstRowsRef.current ?? FIRST_ROWS;

  const [focusKey, setFocusKey] = useState<string | null>(null);
  const treeRef = useRef<HTMLUListElement>(null);
  // A focused item that has gone (its group closed, the filters dropped it)
  // leaves the tree without a tab stop: fall back to the first group.
  useLayoutEffect(() => {
    const tree = treeRef.current;
    if (focusKey !== null && tree && !tree.querySelector(`[role=treeitem][data-tree-key="${keyAttr(focusKey)}"]`)) setFocusKey(null);
  });

  // The sticky column header covers the scroller's top: whatever is
  // scrolled into view there (a focused item, a control reached by Tab)
  // stops below it. Half a rem more clears the whole line of a control
  // that sits inside one.
  const headed = !!cols && groups.length > 0;
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const header = wrapRef.current?.querySelector<HTMLElement>("[data-part=columns]");
    if (!headed || !scroller || !header) return;
    const before = scroller.style.scrollPaddingTop;
    const cs = getComputedStyle(header);
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    scroller.style.scrollPaddingTop = `${parseFloat(getComputedStyle(scroller).paddingTop) + header.offsetHeight + parseFloat(cs.marginBottom) + rem / 2}px`;
    return () => {
      scroller.style.scrollPaddingTop = before;
    };
  }, [headed]);

  const env = useMemo<OutlineEnv>(
    () => ({ focusedId, all, onDelete, compact, cols, mixed: carried.mixed, oneTemplate: carried.oneTemplate, firstRows, inverseNames, untyped, focusKey, setFocusKey }),
    [focusedId, all, onDelete, compact, cols, carried, firstRows, inverseNames, untyped, focusKey],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    const tree = treeRef.current;
    const item = e.target as HTMLElement;
    if (!tree || item.getAttribute("role") !== "treeitem") return;
    const items = [...tree.querySelectorAll<HTMLElement>("[role=treeitem]")];
    const at = items.indexOf(item);
    const key = item.dataset.treeKey!;
    // The item's own line is brought into view, not the item: an open
    // group's item holds its rows and is often taller than the pane.
    const go = (el: HTMLElement | null | undefined) => {
      if (!el) return;
      setFocusKey(el.dataset.treeKey!);
      el.focus({ preventScroll: true });
      (el.querySelector<HTMLElement>(":scope > [data-line]") ?? el).scrollIntoView({ block: "nearest" });
    };
    const control = (kind: "toggle" | "activate") =>
      tree.querySelector<HTMLElement>(`[data-${kind}-for="${keyAttr(key)}"]`);
    const expanded = item.getAttribute("aria-expanded");
    switch (e.key) {
      case "ArrowDown":
        go(items[at + 1]);
        break;
      case "ArrowUp":
        go(items[at - 1]);
        break;
      case "Home":
        go(items[0]);
        break;
      case "End":
        go(items[items.length - 1]);
        break;
      case "ArrowRight":
        if (expanded === "false") control("toggle")?.click();
        else if (expanded === "true") go(items[at + 1]);
        else return;
        break;
      case "ArrowLeft":
        if (expanded === "true") control("toggle")?.click();
        else go(item.parentElement?.closest<HTMLElement>("[role=treeitem]"));
        break;
      case "Enter":
        (control("activate") ?? control("toggle"))?.click();
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  return (
    <Env.Provider value={env}>
      <div ref={wrapRef} data-part="outline" data-columns={cols ? cols.keys.join(" ") : undefined} className="@container body-top">
        {cols && groups.length > 0 && <ColumnHeader />}
        <ul
          ref={treeRef}
          role="tree"
          aria-label="Relationships outline"
          data-component="OutlineView"
          onKeyDown={onKeyDown}
          className="flex flex-col gap-stack"
        >
          {pane && groups.map((g, i) => <GroupItem key={g.key} group={g} shape={shapes[i]} first={i === 0} />)}
        </ul>
      </div>
    </Env.Provider>
  );
}

const LINE_GRID = "grid items-center gap-x-3 pe-1";

/** The cells of a line, in the outline's column order: a cell per drawn
 *  column, empty where the line has nothing for it. A cell stays under its
 *  own heading, so every row's properties start at one x. */
function ColCells({
  cells,
  className = "",
  hidden,
  from = 0,
}: {
  cells: Partial<Record<ColKey, ReactNode>>;
  className?: string;
  hidden?: boolean;
  /** Columns the line's first cell spans; their cells are not drawn. */
  from?: number;
}) {
  const { cols } = useEnv();
  return (
    <>
      {cols!.keys.slice(from).map((k) => (
        <span key={k} data-col={k} aria-hidden={hidden || undefined} className={`min-w-0 flex items-center ${className}`}>
          {cells[k]}
        </span>
      ))}
    </>
  );
}

/** The columns before the first of `filled`: a head line's name spans them
 *  rather than truncating beside empty cells. All of them when the line
 *  fills none. */
const spanBefore = (keys: ColKey[], filled: ColKey[]) => {
  const at = keys.findIndex((k) => filled.includes(k));
  return at === -1 ? keys.length : at;
};

const CELL_TEXT = "min-w-0 truncate text-xs text-ink-tertiary";
/** A title in its own direction (`dir="auto"`: a Latin title in Arabic
 *  truncates at its end) keeps the line's alignment. */
const MATCH_PARENT = "[text-align:match-parent]";

/** The row's first page or time tag, in words. */
function tagWords(refs: Reference[]): string | undefined {
  const pages = refs.map((r) => selectionPage(r.sourceSelection)).filter((p): p is number => p !== undefined);
  if (pages.length) return `page ${Math.min(...pages)}`;
  const timed = refs.find((r) => r.mediaAnchor);
  return timed ? `at ${formatOffset(timed.mediaAnchor!.offset)}` : undefined;
}

/** The columns' names, once, over the outline. Not read out: every row's
 *  name says what its cells hold. */
function ColumnHeader() {
  const { cols } = useEnv();
  const label: Record<ColKey, string> = {
    dir: "",
    type: "Type",
    template: "Template",
    props: "Properties",
    when: "When",
    status: "Evidence",
    sources: "Sources",
    tag: cols!.tag,
    refs: "References",
    note: "Note",
  };
  return (
    <div aria-hidden data-part="columns" style={{ gridTemplateColumns: cols!.template }} className={`${LINE_GRID} sticky top-0 z-10 h-7 mb-1 border-b border-border-soft ${cols!.ground}`}>
      <SectionLabel as="span" className="ps-5">
        Record
      </SectionLabel>
      {cols!.keys.map((k, i) => {
        // The last heading may use the end track (pin, delete), which has none.
        const last = i === cols!.keys.length - 1;
        return (
          <SectionLabel key={k} as="span" className={`truncate ${last ? "col-span-2" : ""}`}>
            {label[k]}
          </SectionLabel>
        );
      })}
      {cols!.keys.length === 0 && <span />}
    </div>
  );
}

/** The references' periods as one: the first start to the last end (open
 *  when one is). */
function mergedPeriod(refs: Reference[]): { period: NonNullable<Reference["period"]>; each: string[] } | undefined {
  const periods = refs.map((r) => r.period).filter((x): x is NonNullable<Reference["period"]> => !!x);
  if (!periods.length) return undefined;
  const froms = periods.map((x) => x.from);
  const tos = periods.map((x) => x.to);
  return {
    period: {
      ...periods[0],
      from: froms.some((x) => x === null) ? null : Math.min(...(froms as number[])),
      to: tos.some((x) => x === null) ? null : Math.max(...(tos as number[])),
    },
    each: [...new Set(periods.map(periodLabel).filter(Boolean))],
  };
}

const records = (n: number) => `${n.toLocaleString()} ${n === 1 ? "record" : "records"}`;

/** Closed, it points at the title: right, or left in a right-to-left
 *  language. */
function Chevron({ open }: { open: boolean }) {
  return (
    <ChevronRight
      size={12}
      aria-hidden
      className={`shrink-0 text-ink-tertiary transition-transform ${open ? "rotate-90" : "rtl:-scale-x-100"}`}
    />
  );
}

/** A group: its header line, then its rows (or template sub-groups). */
function GroupItem({ group, shape, first }: { group: OutlineGroup; shape: GroupShape; first: boolean }) {
  const { compact, cols, mixed, oneTemplate, firstRows: first_ } = useEnv();
  const lang = useAtomValue(languageAtom);
  const refIds = useMemo(() => group.refs.map((r) => r.id), [group.refs]);
  // "Listed together with" opens closed: most of its rows carry no
  // reference, and a hub can list a hundred of them.
  const { expanded, toggle, obeyed } = useGroupExpansion({
    defaultExpanded: group.kind !== "together",
    refIdsToWatch: refIds,
    clearJumpSignal: true,
  });
  const dates = useMemo(() => dateMode(group.rows, lang), [group.rows, lang]);
  const firstRows = group.generic ? first_.generic : first_.plain;
  const types = mixed.has(group.key);
  // One template for the whole group: the header says it, the rows do not.
  const only = group.subGroups ? undefined : getEntityType(oneTemplate.get(group.key) ?? "");
  const templates = !only && !group.subGroups;
  // The name spans the columns up to the span and the evidence mix.
  const headSpan = cols ? spanBefore(cols.keys, ["when", "status"]) : 0;
  const name = `${group.label}${group.context ? ` ${group.context}` : ""}`;
  const tip = [group.note, group.alsoMatched ? `Also matches: ${group.alsoMatched.join(", ")}` : undefined].filter(Boolean).join(". ");
  return (
    <TreeItem
      itemKey={group.key}
      level={1}
      expanded={expanded}
      first={first}
      // What the line draws: the span and the evidence mix too, where drawn.
      label={[
        `${name}, ${records(group.count)}`,
        only && cols && !sameStart(group.label, only.name) ? only.name : undefined,
        !cols || cols.has("when") ? shapeSpanWords(shape) : undefined,
        !cols || cols.has("status") ? shapeMixWords(shape) : undefined,
      ]
        .filter(Boolean)
        .join(", ")}
      line={
        cols ? (
          // Columns: the group's span and evidence mix sit over the rows'
          // When and Evidence cells.
          <div
            data-line
            data-part="group-header"
            data-toggle-for={group.key}
            onClick={toggle}
            title={tip || undefined}
            style={{ gridTemplateColumns: cols.template }}
            className={`${LINE_GRID} h-8 min-w-0 rounded-md cursor-pointer hover:bg-warm transition-colors`}
          >
            <span className="min-w-0 flex items-center gap-2" style={{ gridColumn: `1 / span ${headSpan + 1}` }}>
              <Chevron open={expanded} />
              <span className="min-w-0 flex items-baseline gap-2">
                <span data-part="group-name" title={name} className="min-w-0 truncate text-sm font-semibold text-ink">
                  {group.label}
                  {group.context && <span className="font-normal text-ink-tertiary"> {group.context}</span>}
                </span>
                <span className="shrink-0 text-xs text-ink-tertiary tabular-nums">{group.count.toLocaleString()}</span>
              </span>
              {only && !sameStart(group.label, only.name) && (
                <span data-part="group-template" className="shrink-0 flex items-center gap-1.5 ms-1 text-xs text-ink-tertiary">
                  <span aria-hidden className="w-2 h-2 rounded-[2px]" style={{ backgroundColor: only.color ?? "var(--text-muted)" }} />
                  {only.name}
                </span>
              )}
            </span>
            <ColCells
              hidden
              from={headSpan}
              className="text-meta text-ink-tertiary [&>[data-part=shape-end]]:ms-0"
              cells={{ when: <GroupShapeSpan shape={shape} />, status: <GroupShapeEnd shape={shape} direction={false} /> }}
            />
            <span />
          </div>
        ) : (
        <div
          data-line
          data-part="group-header"
          data-toggle-for={group.key}
          onClick={toggle}
          title={tip || undefined}
          // Phones: the name wraps to a second line rather than truncating.
          className={`flex items-center gap-2 min-w-0 rounded-md cursor-pointer hover:bg-warm transition-colors ${compact ? "min-h-8 py-1" : "h-8"}`}
        >
          <span className={`shrink-0 flex ${compact ? "self-start h-5 items-center" : ""}`}>
            <Chevron open={expanded} />
          </span>
          {/* Phones: the name wraps to two lines and the count follows its
              last word; elsewhere the name truncates before the count. */}
          <span className="min-w-0 flex items-baseline gap-2">
            <span data-part="group-name" className={`min-w-0 text-sm font-semibold text-ink ${compact ? "line-clamp-2" : "truncate"}`}>
              {compact ? noStrayWords(group.label) : group.label}
              {group.context && <span className="font-normal text-ink-tertiary">{compact ? "\u00a0" : " "}{group.context}</span>}
              {compact && <span className="ms-2 text-xs font-normal text-ink-tertiary tabular-nums">{group.count.toLocaleString()}</span>}
            </span>
            {!compact && <span className="shrink-0 text-xs text-ink-tertiary tabular-nums">{group.count.toLocaleString()}</span>}
          </span>
          {/* One bar, the evidence mix; the date range as text (no span bar). */}
          <span className="ms-auto shrink-0 flex items-center gap-2 text-meta text-ink-tertiary" aria-hidden>
            <GroupShapeSpan shape={shape} compact={compact} />
            <GroupShapeEnd shape={shape} direction={false} />
          </span>
        </div>
        )
      }
    >
      {expanded && (
        <ObeyedCommandContext.Provider value={obeyed}>
          <ul role="group" data-part="rows">
            {group.subGroups ? (
              group.subGroups.map((s, i) => (
                <SubGroupItem
                  key={s.templateId}
                  parent={group.key}
                  sub={s}
                  dates={dates}
                  firstRows={firstRows}
                  inverse={group.inverse}
                  types={types}
                  defaultOpen={i < OPEN_SUBGROUPS || group.rows.length <= LARGE_GROUP}
                />
              ))
            ) : (
              <RowList listKey={group.key} rows={group.rows} level={2} indent="ps-4" dates={dates} firstRows={firstRows} inverse={group.inverse} types={types} templates={templates} />
            )}
          </ul>
        </ObeyedCommandContext.Provider>
      )}
    </TreeItem>
  );
}

/** A template inside a group that mixes templates: the name once, its
 *  count and the span of its rows' dates. */
function SubGroupItem({
  parent,
  sub,
  dates,
  firstRows,
  inverse,
  types,
  defaultOpen,
}: {
  parent: string;
  sub: OutlineSubGroup;
  dates: DateMode;
  firstRows: number;
  inverse?: string;
  types: boolean;
  defaultOpen: boolean;
}) {
  const key = `${parent}#${sub.templateId}`;
  // Expand all and Collapse all reach it, the ones R7 closed included.
  const { expanded: open, toggle, obeyed } = useGroupExpansion({ defaultExpanded: defaultOpen });
  const { compact, onDelete, cols } = useEnv();
  const lang = useAtomValue(languageAtom);
  const color = getEntityType(sub.templateId)?.color;
  const span = useMemo(() => rowSpan(sub.rows, lang, dates), [sub.rows, lang, dates]);
  const subSpan = cols ? spanBefore(cols.keys, ["when"]) : 0;
  return (
    <TreeItem
      itemKey={key}
      level={2}
      expanded={open}
      label={`${sub.label}, ${records(sub.rows.length)}${span ? `, ${span}` : ""}`}
      line={
        cols ? (
          <div
            data-line
            data-part="subgroup-header"
            data-toggle-for={key}
            onClick={toggle}
            style={{ gridTemplateColumns: cols.template }}
            className={`${LINE_GRID} h-8 min-w-0 rounded-md cursor-pointer hover:bg-warm transition-colors`}
          >
            <span className="min-w-0 flex items-center gap-2 ps-4" style={{ gridColumn: `1 / span ${subSpan + 1}` }}>
              <Chevron open={open} />
              <span aria-hidden className="w-2 h-2 rounded-[2px] shrink-0" style={{ backgroundColor: color ?? "var(--text-muted)" }} />
              <span className="min-w-0 truncate text-xs font-medium text-ink-secondary">{sub.label}</span>
              <span className="shrink-0 text-xs text-ink-tertiary tabular-nums">{sub.rows.length.toLocaleString()}</span>
            </span>
            <ColCells
              from={subSpan}
              cells={{
                when: span && (
                  <span data-part="subgroup-span" className="min-w-0 truncate text-meta text-ink-tertiary tabular-nums">
                    {span}
                  </span>
                ),
              }}
            />
            <span />
          </div>
        ) : (
        <div
          data-line
          data-part="subgroup-header"
          data-toggle-for={key}
          onClick={toggle}
          className="flex items-center gap-2 h-8 ps-4 pe-1 min-w-0 rounded-md cursor-pointer hover:bg-warm transition-colors"
        >
          <Chevron open={open} />
          <span aria-hidden className="w-2 h-2 rounded-[2px] shrink-0" style={{ backgroundColor: color ?? "var(--text-muted)" }} />
          <span className="min-w-0 truncate text-xs font-medium text-ink-secondary">{sub.label}</span>
          <span className="shrink-0 text-xs text-ink-tertiary tabular-nums">{sub.rows.length.toLocaleString()}</span>
          {span && (
            <span data-part="subgroup-span" className="ms-auto shrink-0 text-meta text-ink-tertiary tabular-nums whitespace-nowrap">
              {span}
            </span>
          )}
          {/* The rows' pin and delete slots, so the range sits over their
              date column. Phones draw neither on the line. */}
          {span && !compact && <span aria-hidden className="w-6 shrink-0" />}
          {span && !compact && onDelete && <span aria-hidden className="w-5 shrink-0" />}
        </div>
        )
      }
    >
      {open && (
        <ObeyedCommandContext.Provider value={obeyed}>
          <ul role="group">
            <RowList listKey={key} rows={sub.rows} level={3} indent="ps-8" dates={dates} firstRows={firstRows} inverse={inverse} types={types} />
          </ul>
        </ObeyedCommandContext.Provider>
      )}
    </TreeItem>
  );
}

/** The first rows of a list, then "Show N more" adding 25 at a time. */
function RowList({
  listKey,
  rows,
  level,
  indent,
  dates,
  firstRows,
  inverse,
  types,
  templates,
}: {
  listKey: string;
  rows: OutlineRow[];
  level: number;
  indent: string;
  dates: DateMode;
  firstRows: number;
  inverse?: string;
  /** The group's references are of several types: rows say theirs. */
  types: boolean;
  /** The list mixes templates: rows say theirs. */
  templates?: boolean;
}) {
  const [limit, setLimit] = useState(firstRows);
  const shown = rows.slice(0, limit);
  const left = rows.length - shown.length;
  const moreKey = `${listKey}|more`;
  return (
    <>
      {shown.map((row) => (
        <RowItem key={row.key} row={row} level={level} indent={indent} dates={dates} inverse={inverse} types={types} templates={templates} />
      ))}
      {left > 0 && (
        <TreeItem
          itemKey={moreKey}
          level={level}
          label={`Show ${Math.min(MORE_ROWS, left)} more of ${left.toLocaleString()}`}
          line={
            <div data-line className={`flex items-center h-8 ${indent} rounded-md`}>
              <button
                type="button"
                tabIndex={-1}
                data-activate-for={moreKey}
                data-part="show-more"
                onClick={() => setLimit((n) => n + MORE_ROWS)}
                title={`${left.toLocaleString()} not shown`}
                className="ms-5 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
              >
                Show {Math.min(MORE_ROWS, left).toLocaleString()} more
              </button>
            </div>
          }
        />
      )}
    </>
  );
}

const firstDate = (id: string, lang: Parameters<typeof datesOf>[1]) => datesOf(id, lang)[0];

/** How a group prints its rows' dates: the day; nothing when every dated row
 *  falls on one day (two or more of them); the time of day instead when those
 *  rows are timed (Las Vegas's one night), one row included. */
type DateMode = "day" | "none" | "time";
const DAY_MS = 86_400_000;
function dateMode(rows: OutlineRow[], lang: Parameters<typeof datesOf>[1]): DateMode {
  let day: number | undefined;
  let dated = 0;
  let timed = false;
  for (const r of rows) {
    if (r.hub?.rule === "none") continue;
    const d = firstDate(r.entityId, lang);
    if (!d) continue;
    const at = Math.floor(d.t / DAY_MS);
    if (day === undefined) day = at;
    else if (day !== at) return "day";
    dated += 1;
    if (d.t % DAY_MS !== 0) timed = true;
  }
  // A timed record prints its time even alone; a day is worth printing
  // only when it tells one row from another, or there is one row.
  if (timed) return "time";
  return dated < 2 ? "day" : "none";
}

/** The span of a list's row dates, as its rows print them: the times on a
 *  timed list, one day, the days inside one year, else the years. */
function rowSpan(rows: OutlineRow[], lang: Parameters<typeof datesOf>[1], mode: DateMode): string | undefined {
  let from = Infinity;
  let to = -Infinity;
  for (const r of rows) {
    if (r.hub?.rule === "none") continue;
    const d = firstDate(r.entityId, lang);
    if (!d) continue;
    from = Math.min(from, d.t);
    to = Math.max(to, d.t);
  }
  if (from > to) return undefined;
  if (mode === "time") return from === to ? formatTime(from) : `${formatTime(from)}–${formatTime(to)}`;
  const year = (t: number) => new Date(t).getUTCFullYear();
  if (year(from) !== year(to)) return `${year(from)}–${year(to)}`;
  return formatMomentSpan(from, to, false);
}

/** The row's first page or time tag. */
function FirstTag({ refs }: { refs: Reference[] }) {
  const jump = useJump();
  const paged = refs
    .filter((r) => selectionPage(r.sourceSelection) !== undefined)
    .sort((a, b) => selectionPage(a.sourceSelection)! - selectionPage(b.sourceSelection)!)[0];
  if (paged) return <PageTag page={selectionPage(paged.sourceSelection)!} onClick={() => jump(paged)} />;
  const timed = refs.find((r) => r.mediaAnchor);
  if (timed) return <TimeTag anchor={timed.mediaAnchor!} recordingTitle={getEntity(timed.mediaAnchor!.recordingId)?.title} />;
  return null;
}

function useJump() {
  const setActiveRefId = useSetAtom(activeRefIdAtom);
  const setCurrentPage = useSetAtom(currentPageAtom);
  const setScrollToHighlight = useSetAtom(scrollToHighlightAtom);
  return (ref: Reference) => {
    const page = selectionPage(ref.sourceSelection);
    setActiveRefId(ref.id);
    if (page === undefined) return;
    setCurrentPage(page);
    setScrollToHighlight(ref.id);
  };
}

/** Delete, shown on hover and focus. Without `refId` it keeps the slot
 *  empty, so a row that cannot be deleted from its line keeps its facts
 *  where the others have them. */
function DeleteButton({ refId, label }: { refId?: string; label: string }) {
  const { onDelete } = useEnv();
  if (!onDelete) return null;
  if (!refId) return <span aria-hidden className="w-5 shrink-0" />;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onDelete(refId);
      }}
      aria-label={label}
      data-part="delete"
      className="hit-area shrink-0 p-1 rounded opacity-0 group-hover/line:opacity-100 group-focus-within/line:opacity-100 hover:bg-seal-tint text-ink-muted hover:text-seal-label transition-all cursor-pointer"
    >
      <Trash2 size={12} />
    </button>
  );
}

/** Titles as preview buttons: the first `max`, then "+N" (which shows the
 *  rest). "+N" follows the last title: titles that would push it off the
 *  line join it, and only a lone first title truncates. */
function TitleButtons({ ids, max, className = "" }: { ids: string[]; max: number; className?: string }) {
  const setPreview = useSetAtom(previewEntityIdAtom);
  const [all, setAll] = useState(false);
  const [fit, setFit] = useState(max);
  const [width, setWidth] = useState(0);
  const boxRef = useRef<HTMLSpanElement>(null);
  const shown = all ? ids : ids.slice(0, Math.min(fit, max));
  const left = ids.length - shown.length;
  // A new width or list measures again from `max`.
  useEffect(() => {
    const box = boxRef.current;
    if (!box || all) return;
    const ro = new ResizeObserver(() => setWidth(box.clientWidth));
    ro.observe(box);
    return () => ro.disconnect();
  }, [all]);
  const idsKey = ids.join("|");
  useLayoutEffect(() => setFit(max), [idsKey, max, width]);
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box || all || fit <= 1) return;
    if (box.scrollWidth > box.clientWidth + 1) setFit((n) => n - 1);
  });
  return (
    <span ref={boxRef} className={`min-w-0 flex items-center overflow-hidden ${all ? "flex-wrap" : ""} ${className}`}>
      {shown.map((id, i) => {
        const title = getEntity(id)?.title ?? "Unknown entity";
        return (
          // Only a lone title shrinks: while several are shown, an overflow
          // drops the last one into "+N".
          <span key={id} className={`flex items-center ${all ? "min-w-0 max-w-full" : shown.length === 1 ? "min-w-0" : "shrink-0"}`}>
            {i > 0 && <span className="text-ink-muted whitespace-pre">, </span>}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPreview(id);
              }}
              aria-label={`Open ${title}`}
              title={title}
              className="min-w-0 truncate text-ink hover:underline cursor-pointer rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40"
            >
              {title}
            </button>
          </span>
        );
      })}
      {!all && left > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setAll(true);
          }}
          aria-label={`Show ${left} more`}
          className="shrink-0 ms-1 text-carbon-label hover:underline cursor-pointer rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40"
        >
          +{left.toLocaleString()}
        </button>
      )}
    </span>
  );
}

/** One connected record: chevron, template dot, title, then its date, status,
 *  first tag and reference count. Opened, its references and its own
 *  relationships. */
function RowItem({
  row,
  level,
  indent,
  dates,
  inverse,
  types,
  templates,
}: {
  row: OutlineRow;
  level: number;
  indent: string;
  dates: DateMode;
  /** A generic group's name from the other end, for its marked rows. */
  inverse?: string;
  types: boolean;
  templates?: boolean;
}) {
  const { focusedId, all, compact, cols, untyped } = useEnv();
  const lang = useAtomValue(languageAtom);
  const previewId = useAtomValue(previewEntityIdAtom);
  const activeRefId = useAtomValue(activeRefIdAtom);
  const setPreview = useSetAtom(previewEntityIdAtom);
  const [open, setOpen] = useState(false);
  const together = row.hub !== undefined && row.hub.rule === "none";
  const entity = getEntity(row.entityId);
  // A field's record the collection does not have: its stored label.
  const outside = !together && !entity && !!row.label;
  const title = together ? "" : (entity?.title ?? row.label ?? "Unknown entity");
  const color = entity ? getEntityType(entity.typeId)?.color : undefined;
  const dated = together || dates === "none" ? undefined : firstDate(row.entityId, lang);
  // A timed title that already says its time ("Taxi dash video · 22:09:50")
  // does not print it again.
  const date = dated && dates === "time" && title.includes(formatTime(dated.t)) ? undefined : dated;
  // In a generic group: links from the other end, or both ways.
  const ends = row.direction === "incoming" ? (inverse ?? "From the other end") : row.direction === "both" ? "Both ways" : undefined;
  // The chevron only where opening adds something (`opensTo`).
  const opens = useMemo(() => opensTo(row, focusedId, all), [row, focusedId, all]);
  const previewed = !together && previewId === row.entityId;
  const active = activeRefId !== null && row.refs.some((r) => r.id === activeRefId);
  // Reached only through hubs it shares with the focused record: the
  // centres they are both listed under. Two centres of one title (a case and
  // its provisional measure) say their templates.
  const via = useMemo(() => {
    const ids = row.via ?? [];
    const titles = ids.map((id) => getEntity(id)?.title ?? "Unknown entity");
    return titles.map((t, i) =>
      titles.indexOf(t) === titles.lastIndexOf(t) ? t : `${t} (${getEntityType(getEntity(ids[i])?.typeId ?? "")?.name ?? "not in this collection"})`,
    );
  }, [row.via]);
  const n = row.ownRefs.length;
  const key = row.key;
  const viaHint = via.length > 0 && (
    <span data-part="row-via" title={`Listed together under ${via.join(", ")}`} className="min-w-0 flex-1 truncate text-xs text-ink-tertiary">
      under {via[0]}
      {via.length > 1 ? ` +${via.length - 1}` : ""}
    </span>
  );
  // The row's cells, for the pane's columns.
  const held = useMemo(() => mergedPeriod(row.ownRefs.length ? row.ownRefs : row.refs), [row]);
  const when = held
    ? { text: periodLabel(held.period), title: `Held ${held.each.join(", ")}` }
    : date
      ? { text: dates === "time" ? formatTime(date.t) : formatMoment(date.t, false), title: formatMoment(date.t, dates === "time") }
      : undefined;
  const sources = useMemo(() => (cols?.has("sources") ? evidenceSummary(row.refs).sources.length : 0), [cols, row]);
  const notes = useMemo(() => [...new Set((row.ownRefs.length ? row.ownRefs : row.refs).map((r) => r.note).filter((x): x is string => !!x))], [row]);
  const props = useMemo(() => (cols?.has("props") && !together ? rowProps(row.entityId, lang).slice(0, ROW_PROPS) : []), [cols, together, row.entityId, lang]);
  const rowTypes = types ? typeNames(row.ownRefs.length ? row.ownRefs : row.refs, untyped).map((t) => t[0].toLocaleUpperCase() + t.slice(1)).join(", ") : "";
  const templateName = entity ? (getEntityType(entity.typeId)?.name ?? "") : "";
  // A list whose head names its template: the title takes the Template track.
  const recordSpan = !!cols && !templates && cols.keys[0] === "template" && via.length === 0;
  // The accessible name says what the line draws, cell by cell, in the
  // order it draws them: the column header is not read out.
  const drawn = (k: ColKey) => !cols || cols.has(k);
  const name = [
    together ? `Listed together with ${row.hub!.otherIds.map((id) => getEntity(id)?.title ?? "Unknown entity").join(", ")}` : title,
    outside ? "not in this collection" : undefined,
    via.length ? `listed together under ${via.length > 2 ? `${via.slice(0, 2).join(", ")} and ${via.length - 2} more` : via.join(" and ")}` : undefined,
    ...(via.length
      ? []
      : [
          ends?.toLocaleLowerCase(),
          cols?.has("template") && templates && !together ? templateName : undefined,
          cols?.has("type") ? rowTypes : undefined,
          ...(cols?.has("props") ? props.map((f) => `${f.label}: ${f.values?.length ? f.values.join(", ") : f.value}`) : []),
          cols ? (cols.has("when") ? when?.text : undefined) : date ? (dates === "time" ? formatTime(date.t) : formatMoment(date.t, false)) : undefined,
          !cols && held ? periodLabel(held.period) : undefined,
          drawn("tag") ? tagWords(row.ownRefs) : undefined,
          drawn("refs") && n > 1 ? `${n} references` : undefined,
          drawn("status") && row.verification ? (row.verification === "mixed" ? mixWords(statusMix(row.refs)) : VERIFICATION_LABEL[row.verification].toLocaleLowerCase()) : undefined,
          sources > 0 ? `${sources} ${sources === 1 ? "source" : "sources"}` : undefined,
          cols?.has("note") ? notes[0] : undefined,
        ]),
  ]
    .filter(Boolean)
    .join(", ");
  const lead = (
    <>
          {opens ? (
            <span
              data-toggle-for={key}
              onClick={() => setOpen((v) => !v)}
              className="touch-target shrink-0 flex items-center justify-center w-4 h-8 @max-md:h-5 @max-md:self-start cursor-pointer"
            >
              <Chevron open={open} />
            </span>
          ) : (
            <span aria-hidden className="shrink-0 w-4" />
          )}
          {/* Narrow: the chevron and the dot keep to the title's first line. */}
          {together ? (
            <>
              <span aria-hidden className="w-2 shrink-0" />
              <TitleButtons ids={row.hub!.otherIds} max={4} className="flex-1 text-sm" />
            </>
          ) : (
            <>
              <span
                aria-hidden
                className="w-2 h-2 rounded-[2px] shrink-0 @max-md:self-start @max-md:mt-1.5"
                style={{ backgroundColor: color ?? "var(--text-muted)" }}
              />
              {/* Phones and narrow panes: the title wraps to a second line
                  before it truncates. A record not in the collection has
                  nothing to preview: its stored label, plain. */}
              {outside ? (
                <span data-part="row-title" dir="auto" title={title} className={`min-w-0 flex-1 truncate text-sm text-ink-secondary @max-md:whitespace-normal @max-md:line-clamp-2 ${MATCH_PARENT}`}>
                  {noStrayWords(title)}
                  <span className="ms-2 text-xs text-ink-tertiary">not in this collection</span>
                </span>
              ) : (
              <button
                type="button"
                tabIndex={-1}
                data-activate-for={key}
                onClick={() => setPreview(row.entityId)}
                title={title}
                className={`min-w-0 ${via.length && !cols ? "shrink-0 max-w-[60%]" : "flex-1"} text-start text-sm text-ink cursor-pointer hover:underline`}
              >
                <span data-part="row-title" dir="auto" className={`block truncate @max-md:whitespace-normal @max-md:line-clamp-2 ${MATCH_PARENT}`}>
                  {ends && !cols && (
                    <span aria-hidden title={ends} data-part="other-end" className="me-1 text-ink-tertiary">
                      {row.direction === "both" ? "↔" : "←"}
                    </span>
                  )}
                  {/* A wrapped "… 2B · 22:07:39" keeps the dot with the words. */}
                  {noStrayWords(title).replace(/ · /g, "\u00a0· ")}
                </span>
              </button>
              )}
            </>
          )}
    </>
  );
  return (
    <TreeItem
      itemKey={key}
      level={level}
      expanded={opens ? open : undefined}
      label={name}
      line={
        cols ? (
          <div
            data-line
            data-part="row"
            style={{ gridTemplateColumns: cols.template }}
            className={`group/line relative ${LINE_GRID} h-8 min-w-0 rounded-md transition-colors ${
              previewed || active ? "bg-parchment" : "hover:bg-parchment/60"
            } ${previewed ? PREVIEWED_RING : ""}`}
          >
            <span className={`min-w-0 flex items-center gap-2 ${indent}`} style={recordSpan ? { gridColumn: "1 / span 2" } : undefined}>
              {lead}
            </span>
            {via.length > 0 && (
              // No reference, so no cells: where it is listed, across them.
              <span data-part="row-via" style={{ gridColumn: "2 / -2" }} title={`Listed together under ${via.join(", ")}`} className="min-w-0 truncate text-xs text-ink-tertiary">
                under {via.slice(0, 2).join(", ")}
                {via.length > 2 ? ` +${via.length - 2}` : ""}
              </span>
            )}
            <span data-part="facts" className={via.length ? "hidden" : "contents"}>
              <ColCells
                from={recordSpan ? 1 : 0}
                cells={{
                  dir: ends && (
                    <span role="img" aria-label={ends} title={ends} data-part="other-end" className="text-xs text-ink-tertiary">
                      {row.direction === "both" ? "↔" : "←"}
                    </span>
                  ),
                  type: types && !together && (
                    <span className={CELL_TEXT} title={rowTypes}>
                      {rowTypes}
                    </span>
                  ),
                  template: templates && !together && entity && (
                    <span className={CELL_TEXT} title={templateName}>
                      {templateName}
                    </span>
                  ),
                  props: props.length > 0 && (
                    // One run of text, so it ends in one ellipsis.
                    <span data-part="row-props" className={`${CELL_TEXT} block`} title={props.map((f) => `${f.label}: ${f.values?.join(", ") ?? f.value}`).join("\n")}>
                      {props.map((f, i) => (
                        <Fragment key={f.id}>
                          {i > 0 && <span aria-hidden className="text-ink-muted"> · </span>}
                          {f.values?.length ? f.values.join(", ") : f.value}
                        </Fragment>
                      ))}
                    </span>
                  ),
                  when: when && (
                    <span className={`${CELL_TEXT} tabular-nums`} title={when.title}>
                      {when.text}
                    </span>
                  ),
                  status: <EvidenceStatus verification={row.verification} refs={row.refs} showMix />,
                  sources: sources > 0 && (
                    <span dir="auto" className={`${CELL_TEXT} tabular-nums`}>
                      {sources} {sources === 1 ? "source" : "sources"}
                    </span>
                  ),
                  tag: <FirstTag refs={row.ownRefs} />,
                  refs: n > 1 && (
                    <span dir="auto" className={`${CELL_TEXT} tabular-nums`} title={`${n} references`}>
                      {n}
                    </span>
                  ),
                  note: notes.length > 0 && (
                    <span className={CELL_TEXT} title={notes.join("\n")}>
                      {notes[0]}
                    </span>
                  ),
                }}
              />
            </span>
            <span className="flex items-center justify-end gap-1">
              {!together && !outside && <PinToggle entityId={row.entityId} title={title} reveal />}
              <DeleteButton refId={row.refs.length === 1 && row.ownRefs.length === 1 ? row.refs[0].id : undefined} label={`Delete relationship with ${title || "these records"}`} />
            </span>
          </div>
        ) : (
        <div
          data-line
          data-part="row"
          // Below 28rem of pane (phones, a narrow drawer) the facts take a
          // second line under the title, so the title keeps the width.
          className={`group/line relative flex items-center gap-2 h-8 ${indent} pe-1 min-w-0 rounded-md transition-colors
            @max-md:grid @max-md:grid-cols-[auto_auto_minmax(0,1fr)_auto_auto] @max-md:h-auto @max-md:min-h-8 @max-md:gap-y-0 @max-md:py-1.5 ${
            previewed || active ? "bg-parchment" : "hover:bg-parchment/60"
          } ${previewed ? PREVIEWED_RING : ""}`}
        >
          {lead}
          {viaHint}
          <span
            data-part="facts"
            className="shrink-0 flex items-center gap-2 @max-md:col-start-3 @max-md:col-span-3 @max-md:row-start-2 @max-md:empty:hidden"
          >
            {date && (
              <span className="text-xs text-ink-tertiary tabular-nums whitespace-nowrap" title={formatMoment(date.t, dates === "time")}>
                {dates === "time" ? formatTime(date.t) : formatMoment(date.t, false)}
              </span>
            )}
            <EvidenceStatus verification={row.verification} period={held?.period} refs={row.refs} showMix />
            <FirstTag refs={row.ownRefs} />
            {n > 1 && (
              <span dir="auto" className="text-xs text-ink-tertiary tabular-nums whitespace-nowrap" title={`${n} references`}>
                {n} refs
              </span>
            )}
          </span>
          {/* Phones: the pin is in the opened row only. */}
          {!together && !outside && (!compact || (open && opens)) && <PinToggle entityId={row.entityId} title={title} reveal />}
          <DeleteButton refId={row.refs.length === 1 && row.ownRefs.length === 1 ? row.refs[0].id : undefined} label={`Delete relationship with ${title || "these records"}`} />
        </div>
        )
      }
    >
      {open && opens && <RowBody row={row} level={level + 1} indent={indent} />}
    </TreeItem>
  );
}

/** The references an opened row lists, one per line: all of them when one
 *  says something the row does not (a quote, a page or time tag), or when
 *  their statuses or periods differ; else none. */
function refLinesOf(row: OutlineRow): Reference[] {
  const own = row.ownRefs;
  if (own.some((r) => r.sourceSelection?.text || selectionPage(r.sourceSelection) !== undefined || r.mediaAnchor)) return own;
  if (new Set(own.map((r) => r.verification ?? "")).size > 1) return own;
  if (new Set(own.map((r) => (r.period ? `${r.period.from}-${r.period.to}` : ""))).size > 1) return own;
  return [];
}

/** Whether opening a row adds anything: reference lines, a "Listed with"
 *  line, or relationships of its own beyond the focused record. */
function opensTo(row: OutlineRow, focusedId: string, all: Reference[]): boolean {
  if (row.hub) return true;
  if (refLinesOf(row).length) return true;
  return referencesFor(row.entityId, all).some((r) => r.targetEntityId !== focusedId);
}

/** What a reference line says: its quote, else what happens at its time,
 *  else its note, else its type. */
function refWords(r: Reference, typeLabel: string): { text: string; quote: boolean } {
  if (r.sourceSelection?.text) return { text: r.sourceSelection.text, quote: true };
  if (r.mediaAnchor) {
    const parts = [r.mediaAnchor.label, r.mediaAnchor.clock !== undefined ? formatTime(r.mediaAnchor.clock) : undefined].filter(Boolean);
    if (parts.length) return { text: parts.join(" · "), quote: false };
  }
  // What the researcher wrote about the link ("Chairman", "Prime Minister,
  // second term") tells two links of one type apart; the type alone does not.
  if (r.note) return { text: r.note, quote: false };
  return { text: typeLabel ? typeLabel[0].toLocaleUpperCase() + typeLabel.slice(1) : typeLabel, quote: false };
}

/** The opened row: hub members, the row's references, then the connected
 *  record's own groups one line each. */
function RowBody({ row, level, indent }: { row: OutlineRow; level: number; indent: string }) {
  const { focusedId, all, cols, inverseNames } = useEnv();
  const jump = useJump();
  const together = row.hub?.rule === "none";
  const wide = !!cols;
  // Columns: the block is indented once and its lines carry no padding.
  const pad = wide ? "" : `${indent} ms-9`;
  const statuses = new Set(row.ownRefs.map((r) => r.verification ?? ""));
  const refLines = refLinesOf(row);
  const [allGroups, setAllGroups] = useState(false);
  const ctx = useMemo(() => (together ? null : outlineContextFor(row.entityId, all, undefined, inverseNames)), [together, row.entityId, all, inverseNames]);
  const hop = useMemo(() => {
    if (!ctx) return [];
    return outlineGroups(referencesFor(row.entityId, all), ctx, { fieldRows: false })
      .groups.map((g) => ({ g, ids: [...new Set(g.rows.flatMap((r) => (r.hub?.rule === "none" ? r.hub.otherIds : [r.entityId])))].filter((id) => id !== focusedId) }))
      .filter((x) => x.ids.length > 0);
  }, [ctx, row.entityId, all, focusedId]);
  const lineClass = `flex items-center gap-2 min-h-7 py-0.5 ${pad} min-w-0 rounded-md text-xs`;
  const members = row.hub ? row.hub.otherIds.filter((id) => id !== focusedId) : [];
  const caps = "text-meta font-semibold uppercase tracking-wider text-ink-tertiary";

  const membersItem = row.hub && members.length > 0 && (
    <TreeItem
      itemKey={`${row.key}|members`}
      level={level}
      className={wide ? "col-span-full" : ""}
      label={`${together ? "Members" : "Listed together with"}: ${members.length}`}
      line={
        <div data-line className={lineClass}>
          <span className="shrink-0 text-ink-tertiary">{together ? "Members" : "Listed together with"}</span>
          <TitleButtons ids={members} max={together ? members.length : HOP_TITLES} className="flex-1" />
        </div>
      }
    />
  );
  const refItems = refLines.map((r) => {
    const words = refWords(r, ctx?.typeLabel(r.relationType) ?? r.relationType);
    const page = selectionPage(r.sourceSelection);
    return (
      <TreeItem
        key={r.id}
        itemKey={`${row.key}|ref|${r.id}`}
        level={level}
        label={words.text}
        line={
          // Columns: a quote runs to two lines, its tags on the first.
          <div data-line data-part="reference" className={`group/line ${lineClass} ${wide ? "items-start py-1" : ""}`}>
            <span
              className={`min-w-0 flex-1 ${wide ? "line-clamp-2 leading-5 text-pretty" : "truncate"} ${words.quote ? "text-ink-secondary" : "text-ink-tertiary"}`}
              title={words.text}
            >
              {words.quote ? `“${words.text}”` : words.text}
            </span>
            <RefStatus verification={statuses.size > 1 ? r.verification : undefined} period={r.period} />
            {r.mediaAnchor && <TimeTag anchor={r.mediaAnchor} recordingTitle={getEntity(r.mediaAnchor.recordingId)?.title} />}
            {page !== undefined && <PageTag page={page} onClick={() => jump(r)} />}
            <DeleteButton refId={r.id} label="Delete this relationship" />
          </div>
        }
      />
    );
  });
  const hopItems = !together && (
    <>
      <TreeItem
        itemKey={`${row.key}|hop`}
        level={level}
        label="Its relationships"
        line={
          <div data-line className={`flex items-center h-7 ${pad}`}>
            <span className={caps}>Its relationships</span>
          </div>
        }
      />
      {hop.length === 0 && (
        <TreeItem
          itemKey={`${row.key}|hop-none`}
          level={level}
          label="No other relationships"
          line={
            <div data-line className={`${lineClass} text-ink-tertiary`}>
              No other relationships
            </div>
          }
        />
      )}
      {(allGroups ? hop : hop.slice(0, HOP_GROUPS)).map(({ g, ids }) => {
        const name = `${g.label}${g.context ? ` ${g.context}` : ""}`;
        return (
          <TreeItem
            key={g.key}
            itemKey={`${row.key}|hop|${g.key}`}
            level={level}
            label={`${name}: ${ids.length}`}
            line={
              <div data-line className={lineClass}>
                {/* Columns: the names keep one width, so the titles line up. */}
                <span className={`shrink-0 text-ink-tertiary ${wide ? "w-40 truncate" : "whitespace-nowrap"}`} title={wide ? name : undefined}>
                  {name}
                </span>
                <TitleButtons ids={ids} max={HOP_TITLES} className="flex-1" />
              </div>
            }
          />
        );
      })}
      {!allGroups && hop.length > HOP_GROUPS && (
        <TreeItem
          itemKey={`${row.key}|hop-more`}
          level={level}
          label={`${hop.length - HOP_GROUPS} more groups`}
          line={
            <div data-line className={lineClass}>
              <button
                type="button"
                tabIndex={-1}
                data-activate-for={`${row.key}|hop-more`}
                onClick={() => setAllGroups(true)}
                className="text-ink-secondary hover:text-ink font-medium cursor-pointer"
              >
                +{(hop.length - HOP_GROUPS).toLocaleString()} more {hop.length - HOP_GROUPS === 1 ? "group" : "groups"}
              </button>
            </div>
          }
        />
      )}
    </>
  );

  if (wide) {
    // Side by side: the row's references, then the record's own
    // relationships. With no reference line the relationships take the width.
    const two = refItems.length > 0 && !together;
    return (
      <ul role="group" data-part="opened" data-layout={two ? "two" : "one"} className={`grid ${two ? "grid-cols-2" : "grid-cols-1"} gap-x-8 pb-2 ${indent} ms-9 me-1`}>
        {membersItem}
        {refItems.length > 0 && (
          <li role="none" data-part="opened-references" className="min-w-0">
            <ul role="group">
              <TreeItem
                itemKey={`${row.key}|refs`}
                level={level}
                label="References"
                line={
                  <div data-line className="flex items-center h-7">
                    <span className={caps}>References</span>
                  </div>
                }
              />
              {refItems}
            </ul>
          </li>
        )}
        {hopItems && (
          <li role="none" data-part="opened-relationships" className="min-w-0">
            <ul role="group">{hopItems}</ul>
          </li>
        )}
      </ul>
    );
  }
  return (
    <ul role="group" data-part="opened" className="pb-1">
      {membersItem}
      {refItems}
      {hopItems}
    </ul>
  );
}
