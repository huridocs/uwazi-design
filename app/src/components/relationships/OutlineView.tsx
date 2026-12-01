import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { ChevronRight, Trash2 } from "lucide-react";
import { useEntityScopeId, useRelAtomValue, useScopedReferences } from "../../hooks/useEntityScope";
import { ObeyedCommandContext, useGroupExpansion } from "../../hooks/useGroupExpansion";
import { relSortOrderAtom } from "../../atoms/filters";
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
import { outlineGroups, type OutlineGroup, type OutlineRow, type OutlineSubGroup } from "../../utils/relationshipGroups";
import { noStrayWords } from "../../utils/typography";
import { PageTag } from "../shared/PageTag";
import { TimeTag } from "../shared/TimeTag";
import { PinToggle } from "../shared/PinToggle";
import { PREVIEWED_RING } from "../library/EntitySelectBox";
import { EvidenceStatus } from "./rows/EvidenceStatus";
import { RefStatus } from "./rows/RefStatus";
import { GroupShapeEnd, GroupShapeSpan, groupShape, type GroupShape } from "./GroupSummary";
import { outlineContextFor } from "./outlineContext";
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

/** Rows a group shows before "Show N more". Every group opens. */
const FIRST_ROWS = 5;
/** A generic type's group ("Cites") opens with fewer. */
const GENERIC_FIRST_ROWS = 3;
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
  // With nothing filtered out, a field lists every record Metadata does, a
  // record with no reference of its type included.
  const fieldRows = filtered.length === own.length;

  const { groups } = useMemo(
    () => outlineGroups(filtered, outlineContextFor(focusedId, all, own), { sort, fieldRows }),
    // `registry` and `lang` are read through the context.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filtered, focusedId, all, own, sort, fieldRows, registry, lang],
  );
  const shapes = useMemo(() => groups.map((g) => groupShape(g.refs, "relation-type")), [groups]);

  const [focusKey, setFocusKey] = useState<string | null>(null);
  const treeRef = useRef<HTMLUListElement>(null);
  // A focused item that has gone (its group closed, the filters dropped it)
  // leaves the tree without a tab stop: fall back to the first group.
  useLayoutEffect(() => {
    const tree = treeRef.current;
    if (focusKey !== null && tree && !tree.querySelector(`[role=treeitem][data-tree-key="${keyAttr(focusKey)}"]`)) setFocusKey(null);
  });

  const env = useMemo<OutlineEnv>(
    () => ({ focusedId, all, onDelete, compact, focusKey, setFocusKey }),
    [focusedId, all, onDelete, compact, focusKey],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    const tree = treeRef.current;
    const item = e.target as HTMLElement;
    if (!tree || item.getAttribute("role") !== "treeitem") return;
    const items = [...tree.querySelectorAll<HTMLElement>("[role=treeitem]")];
    const at = items.indexOf(item);
    const key = item.dataset.treeKey!;
    const go = (el: HTMLElement | null | undefined) => {
      if (!el) return;
      setFocusKey(el.dataset.treeKey!);
      el.focus();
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
      <ul
        ref={treeRef}
        role="tree"
        aria-label="Relationships outline"
        data-component="OutlineView"
        onKeyDown={onKeyDown}
        className="@container body-top flex flex-col gap-stack"
      >
        {groups.map((g, i) => (
          <GroupItem key={g.key} group={g} shape={shapes[i]} first={i === 0} />
        ))}
      </ul>
    </Env.Provider>
  );
}

const records = (n: number) => `${n.toLocaleString()} ${n === 1 ? "record" : "records"}`;

function Chevron({ open }: { open: boolean }) {
  return (
    <ChevronRight
      size={12}
      aria-hidden
      className={`shrink-0 text-ink-tertiary transition-transform ${open ? "rotate-90" : ""}`}
    />
  );
}

/** A group: its header line, then its rows (or template sub-groups). */
function GroupItem({ group, shape, first }: { group: OutlineGroup; shape: GroupShape; first: boolean }) {
  const { compact } = useEnv();
  const lang = useAtomValue(languageAtom);
  const refIds = useMemo(() => group.refs.map((r) => r.id), [group.refs]);
  const { expanded, toggle, obeyed } = useGroupExpansion({
    defaultExpanded: true,
    refIdsToWatch: refIds,
    clearJumpSignal: true,
  });
  const dates = useMemo(() => dateMode(group.rows, lang), [group.rows, lang]);
  const firstRows = group.generic ? GENERIC_FIRST_ROWS : FIRST_ROWS;
  const name = `${group.label}${group.context ? ` ${group.context}` : ""}`;
  const tip = [group.note, group.alsoMatched ? `Also matches: ${group.alsoMatched.join(", ")}` : undefined].filter(Boolean).join(". ");
  return (
    <TreeItem
      itemKey={group.key}
      level={1}
      expanded={expanded}
      first={first}
      label={`${name}, ${records(group.count)}`}
      line={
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
                  defaultOpen={i < OPEN_SUBGROUPS || group.rows.length <= LARGE_GROUP}
                />
              ))
            ) : (
              <RowList listKey={group.key} rows={group.rows} level={2} indent="ps-4" dates={dates} firstRows={firstRows} inverse={group.inverse} />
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
  defaultOpen,
}: {
  parent: string;
  sub: OutlineSubGroup;
  dates: DateMode;
  firstRows: number;
  inverse?: string;
  defaultOpen: boolean;
}) {
  const key = `${parent}#${sub.templateId}`;
  // Expand all and Collapse all reach it, the ones R7 closed included.
  const { expanded: open, toggle, obeyed } = useGroupExpansion({ defaultExpanded: defaultOpen });
  const { compact, onDelete } = useEnv();
  const lang = useAtomValue(languageAtom);
  const color = getEntityType(sub.templateId)?.color;
  const span = useMemo(() => rowSpan(sub.rows, lang, dates), [sub.rows, lang, dates]);
  return (
    <TreeItem
      itemKey={key}
      level={2}
      expanded={open}
      label={`${sub.label}, ${records(sub.rows.length)}${span ? `, ${span}` : ""}`}
      line={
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
      }
    >
      {open && (
        <ObeyedCommandContext.Provider value={obeyed}>
          <ul role="group">
            <RowList listKey={key} rows={sub.rows} level={3} indent="ps-8" dates={dates} firstRows={firstRows} inverse={inverse} />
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
}: {
  listKey: string;
  rows: OutlineRow[];
  level: number;
  indent: string;
  dates: DateMode;
  firstRows: number;
  inverse?: string;
}) {
  const [limit, setLimit] = useState(firstRows);
  const shown = rows.slice(0, limit);
  const left = rows.length - shown.length;
  const moreKey = `${listKey}|more`;
  return (
    <>
      {shown.map((row) => (
        <RowItem key={row.key} row={row} level={level} indent={indent} dates={dates} inverse={inverse} />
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
          className="shrink-0 ms-1 text-carbon hover:underline cursor-pointer rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40"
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
}: {
  row: OutlineRow;
  level: number;
  indent: string;
  dates: DateMode;
  /** A generic group's name from the other end, for its marked rows. */
  inverse?: string;
}) {
  const { focusedId, all, compact } = useEnv();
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
  const n = row.ownRefs.length;
  const key = row.key;
  const name = together
    ? `Listed together with ${row.hub!.otherIds.map((id) => getEntity(id)?.title ?? "Unknown entity").join(", ")}`
    : `${title}${outside ? ", not in this collection" : ""}${ends ? `, ${ends.toLocaleLowerCase()}` : ""}${row.verification ? `, ${row.verification === "mixed" ? "mixed status" : row.verification.replace("-", " ")}` : ""}${n > 1 ? `, ${n} references` : ""}`;
  return (
    <TreeItem
      itemKey={key}
      level={level}
      expanded={opens ? open : undefined}
      label={name}
      line={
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
                <span data-part="row-title" title={title} className="min-w-0 flex-1 truncate text-sm text-ink-secondary @max-md:whitespace-normal @max-md:line-clamp-2">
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
                className="min-w-0 flex-1 text-start text-sm text-ink cursor-pointer hover:underline"
              >
                <span data-part="row-title" className="block truncate @max-md:whitespace-normal @max-md:line-clamp-2">
                  {ends && (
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
          <span
            data-part="facts"
            className="shrink-0 flex items-center gap-2 @max-md:col-start-3 @max-md:col-span-3 @max-md:row-start-2 @max-md:empty:hidden"
          >
            {date && (
              <span className="text-xs text-ink-tertiary tabular-nums whitespace-nowrap" title={formatMoment(date.t, dates === "time")}>
                {dates === "time" ? formatTime(date.t) : formatMoment(date.t, false)}
              </span>
            )}
            <EvidenceStatus verification={row.verification} period={row.ownRefs.find((r) => r.period)?.period} refs={row.refs} />
            <FirstTag refs={row.ownRefs} />
            {n > 1 && (
              <span className="text-xs text-ink-tertiary tabular-nums whitespace-nowrap" title={`${n} references`}>
                {n} refs
              </span>
            )}
          </span>
          {/* Phones: the pin is in the opened row only. */}
          {!together && !outside && (!compact || (open && opens)) && <PinToggle entityId={row.entityId} title={title} reveal />}
          <DeleteButton refId={row.refs.length === 1 && row.ownRefs.length === 1 ? row.refs[0].id : undefined} label={`Delete relationship with ${title || "these records"}`} />
        </div>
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
 *  else its type. */
function refWords(r: Reference, typeLabel: string): { text: string; quote: boolean } {
  if (r.sourceSelection?.text) return { text: r.sourceSelection.text, quote: true };
  if (r.mediaAnchor) {
    const parts = [r.mediaAnchor.label, r.mediaAnchor.clock !== undefined ? formatTime(r.mediaAnchor.clock) : undefined].filter(Boolean);
    if (parts.length) return { text: parts.join(" · "), quote: false };
  }
  return { text: typeLabel ? typeLabel[0].toLocaleUpperCase() + typeLabel.slice(1) : typeLabel, quote: false };
}

/** The opened row: hub members, the row's references, then the connected
 *  record's own groups one line each. */
function RowBody({ row, level, indent }: { row: OutlineRow; level: number; indent: string }) {
  const { focusedId, all } = useEnv();
  const jump = useJump();
  const together = row.hub?.rule === "none";
  const pad = `${indent} ms-9`;
  const statuses = new Set(row.ownRefs.map((r) => r.verification ?? ""));
  const refLines = refLinesOf(row);
  const [allGroups, setAllGroups] = useState(false);
  const ctx = useMemo(() => (together ? null : outlineContextFor(row.entityId, all)), [together, row.entityId, all]);
  const hop = useMemo(() => {
    if (!ctx) return [];
    return outlineGroups(referencesFor(row.entityId, all), ctx, { fieldRows: false })
      .groups.map((g) => ({ g, ids: [...new Set(g.rows.flatMap((r) => (r.hub?.rule === "none" ? r.hub.otherIds : [r.entityId])))].filter((id) => id !== focusedId) }))
      .filter((x) => x.ids.length > 0);
  }, [ctx, row.entityId, all, focusedId]);
  const lineClass = `flex items-center gap-2 min-h-7 py-0.5 ${pad} min-w-0 rounded-md text-xs`;
  const members = row.hub ? row.hub.otherIds.filter((id) => id !== focusedId) : [];

  return (
    <ul role="group" data-part="opened" className="pb-1">
      {row.hub && members.length > 0 && (
        <TreeItem
          itemKey={`${row.key}|members`}
          level={level}
          label={`${together ? "Members" : "Listed with"}: ${members.length}`}
          line={
            <div data-line className={lineClass}>
              <span className="shrink-0 text-ink-tertiary">{together ? "Members" : "Listed with"}</span>
              <TitleButtons ids={members} max={together ? members.length : HOP_TITLES} className="flex-1" />
            </div>
          }
        />
      )}
      {refLines.map((r) => {
        const words = refWords(r, ctx?.typeLabel(r.relationType) ?? r.relationType);
        const page = selectionPage(r.sourceSelection);
        return (
          <TreeItem
            key={r.id}
            itemKey={`${row.key}|ref|${r.id}`}
            level={level}
            label={words.text}
            line={
              <div data-line data-part="reference" className={`group/line ${lineClass}`}>
                <span className={`min-w-0 flex-1 truncate ${words.quote ? "text-ink-secondary" : "text-ink-tertiary"}`} title={words.text}>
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
      })}
      {!together && (
        <TreeItem
          itemKey={`${row.key}|hop`}
          level={level}
          label="Its relationships"
          line={
            <div data-line className={`flex items-center h-7 ${pad}`}>
              <span className="text-meta font-semibold uppercase tracking-wider text-ink-tertiary">Its relationships</span>
            </div>
          }
        />
      )}
      {!together && hop.length === 0 && (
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
      {(allGroups ? hop : hop.slice(0, HOP_GROUPS)).map(({ g, ids }) => (
        <TreeItem
          key={g.key}
          itemKey={`${row.key}|hop|${g.key}`}
          level={level}
          label={`${g.label}${g.context ? ` ${g.context}` : ""}: ${ids.length}`}
          line={
            <div data-line className={lineClass}>
              <span className="shrink-0 text-ink-tertiary whitespace-nowrap">
                {g.label}
                {g.context ? ` ${g.context}` : ""}
              </span>
              <TitleButtons ids={ids} max={HOP_TITLES} className="flex-1" />
            </div>
          }
        />
      ))}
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
    </ul>
  );
}

