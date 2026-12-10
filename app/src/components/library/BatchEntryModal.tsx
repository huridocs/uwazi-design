import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import { useAtom, useAtomValue, useStore } from "jotai";
import { selectAtom } from "jotai/utils";
import { ChevronDown, CircleCheck, CircleX, PanelRight, Plus, Undo2, Upload } from "lucide-react";
import type { EntityType } from "../../data/entities";
import type { Language } from "../../atoms/language";
import {
  BATCH_MAX_ROWS,
  batchDraftAtom,
  batchFailAtom,
  batchOpenAtom,
  batchRefuseAtom,
  batchRestoringAtom,
  closeBatchAtom,
  newBatchRow,
  runBatchAtom,
  showBatchAtom,
  type BatchDraft,
} from "../../atoms/batchEntry";
import { libraryEntitiesAtom } from "../../atoms/dataSource";
import { recentTemplatesAtom } from "../../atoms/entityChanges";
import { retryUploadsAtom, stageUploadsAtom, stagedStatesAtom, type StagedState } from "../../atoms/fileUploads";
import { thesauriAtom, thesaurusBindingsAtom } from "../../atoms/thesauri";
import { fileKindOf, proposedTitle } from "../../utils/createEntity";
import { foldLabel } from "../../utils/createRules";
import { cellsNaming, removeBatchRows, syncRelatedRows, type RelatedSaid } from "../../utils/relatedRows";
import { dragHasFiles, droppedFiles, pickFiles, type PickedFile } from "../../utils/pickFiles";
import {
  DOC,
  FILES,
  TITLE,
  UPDATE_ID,
  checkRow,
  gridLookups,
  plural,
  relationTitles,
  splitValues,
  templateGrid,
  valueColumns,
  type BatchColumn,
  type BatchFileRef,
  type BatchRow,
  type CellAction,
  type NewItem,
  type RowCheck,
  type TemplateGrid,
} from "../../utils/batchGrid";
import { Modal, MODAL_BUTTON, MODAL_COMMIT, MODAL_COMMIT_DISABLED } from "../shared/Modal";
import { ConfirmDialog } from "../shared/ConfirmDialog";
import { Checkbox } from "../shared/Checkbox";
import { CountStrip, type CountStripItem } from "../shared/CountStrip";
import { ColumnMapping } from "../shared/ColumnMapping";
import { analyseImport, autoMap, importRows, type ImportFile } from "../../utils/csvImport";
import { SectionLabel } from "../shared/SectionLabel";
import { UwaziLoader } from "../shared/UwaziLoader";
import { BAR_GHOST } from "../shared/warmButton";
import { TOOL_BUTTON, TOOL_BUTTON_ON, TOOL_SHAPE } from "../shared/toolButton";
import { CreateEntityDialog } from "./CreateEntityDialog";
import { BatchGridRow, STICK, type BatchRowApi } from "./batch/BatchGridRow";
import { BatchPreviewPanel } from "./batch/BatchPreviewPanel";

const HISTORY = 50;
/** An internal drag: a Document cell's file, on its way to another row. */
const ROW_DRAG = "application/x-uwazi-batch-row";
const MENU = "p-1 bg-paper rounded-md border border-border shadow-lg";
const MENU_ITEM = "w-full flex items-center gap-2 px-2.5 py-1.5 text-start text-xs text-ink rounded-sm hover:bg-parchment focus:bg-parchment focus:outline-none cursor-pointer";
const LINE_BUTTON = "shrink-0 px-2 h-6 rounded-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40";

/** The staged files' states without their progress: what a row's status
 *  depends on. A tick of the upload queue changes percentages only, and must
 *  not recheck every row. */
const stagedShapeAtom = selectAtom(stagedStatesAtom, (m) =>
  [...m].map(([k, s]) => `${k}:${s.state}:${s.retry ? 1 : 0}`).join("|"),
);

interface Snap {
  label: string;
  rows: BatchRow[];
  same: BatchDraft["same"];
  tabs: string[];
  active: string;
}
/** A pasted block waiting to be placed: its cells, whether its first row is a
 *  header, and which grid column each pasted column goes to (null = skip). */
interface PasteDraft {
  block: string[][];
  header: boolean;
  mapping: (string | null)[];
  at: number;
}
interface Notice {
  tone: "ok" | "err" | "info";
  text: string;
  /** With "Show them". */
  batchId?: string;
  /** Shown over the focused cell's own line until the reader's next move:
   *  what the grid did to the rows on its own (a merge, a link to an entity
   *  that exists). */
  over?: boolean;
}

/** The row a merged row went into, when the sync merged it. */
const mergedInto = (said: RelatedSaid[] | undefined, key: string) =>
  said?.find((x): x is Extract<RelatedSaid, { kind: "merged" }> => x.kind === "merged" && x.from === key)?.into;
const hasContent = (r: BatchRow) => !!r.doc || !!r.files?.length || Object.values(r.cells).some((v) => v.trim());
const refOf = (key: string, f: File): BatchFileRef => ({ key, name: f.name, size: f.size, kind: fileKindOf(f.name, f.type) });
const lowerFirst = (l: string) => l.charAt(0).toLowerCase() + l.slice(1);
/** A title's "no row" mark cleared: its related row is made again. */
function withoutUnmade(r: BatchRow, col: string, fold: string): BatchRow {
  const m = r.unmade?.[col];
  if (!m?.[fold]) return r;
  const rest = Object.fromEntries(Object.entries(m).filter(([f]) => f !== fold));
  const unmade = { ...r.unmade };
  if (Object.keys(rest).length) unmade[col] = rest;
  else delete unmade[col];
  const next: BatchRow = { ...r, unmade };
  if (!Object.keys(unmade).length) delete next.unmade;
  return next;
}

/** Batch entry: many entities at once, as rows of a grid.
 *
 *  One row per new entity, a tab per template in the batch. Columns: row
 *  number, Status, Title, Document, the template's properties in template
 *  order (a relationship field names existing entities by title; a title
 *  that matches none gets a row of its own on its template's tab, marked
 *  new and created with the batch: `utils/relatedRows.ts`), Supporting
 *  files. Row number, Status and Title stay put while the rest scrolls.
 *
 *  - Rows come from typing, from a pasted block (mapped to columns first),
 *    from files dropped on the grid (a row per file, titled from its
 *    filename; dropped on a row they attach to it) or from a caller's row
 *    set (`openBatchAtom`). Files upload while the rows are reviewed.
 *  - Every cell is checked as it is read, by the rules every creation path
 *    shares (`utils/createRules.ts`, `utils/batchGrid.ts`). The focused
 *    cell's line, always mounted above the counts, says what is wrong and
 *    offers the way out.
 *  - The counts strip above the commit is the review: ready, incomplete, to
 *    fix, new related entities, new thesaurus values, files. Create makes
 *    what can be made; rows to fix stay.
 *  - Close, Escape and × close at once and keep the draft
 *    (`atoms/batchEntry.ts`); the Beacon offers Discard.
 *  - Keys: Tab / Shift+Tab across; Enter / Shift+Enter and the arrows down
 *    and up (Enter on the last row adds one); Left / Right leave a cell at
 *    its text's edge; Cmd/Ctrl+D fills from above; Cmd/Ctrl+Z undoes the
 *    last grid change once the cell's own edit is undone. */
export function BatchEntryModal({ types, language }: { types: EntityType[]; language: Language }) {
  const [draft, setDraft] = useAtom(batchDraftAtom);
  if (!draft) return null;
  return <BatchGrid draft={draft} setDraft={setDraft} types={types} language={language} />;
}

function BatchGrid({
  draft,
  setDraft,
  types,
  language,
}: {
  draft: BatchDraft;
  setDraft: (next: BatchDraft | null | ((prev: BatchDraft | null) => BatchDraft | null)) => void;
  types: EntityType[];
  language: Language;
}) {
  const uid = useId();
  const store = useStore();
  const corpus = draft.corpus;
  const thesauri = useAtomValue(thesauriAtom(corpus));
  const bindings = useAtomValue(thesaurusBindingsAtom(corpus));
  const entities = useAtomValue(libraryEntitiesAtom);
  const stagedShape = useAtomValue(stagedShapeAtom);
  const restoring = useAtomValue(batchRestoringAtom);
  const recents = useAtomValue(recentTemplatesAtom)[corpus] ?? [];
  const typeById = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);
  const typeName = useMemo(() => (id: string) => typeById.get(id)?.name ?? "entity", [typeById]);
  const targetColor = useMemo(() => (id: string) => typeById.get(id)?.color, [typeById]);

  const [history, setHistory] = useState<Snap[]>([]);
  const [focus, setFocus] = useState<{ key: string; col: string } | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [view, setView] = useState<"grid" | "map">("grid");
  const [paste, setPaste] = useState<PasteDraft | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [failed, setFailed] = useState(false);
  /** The last run's counts: entities created from rows, and related ones. */
  const [lastRun, setLastRun] = useState<{ created: number; related: number } | null>(null);
  const [drag, setDrag] = useState<{ count: number; row: string | null } | null>(null);
  const [menu, setMenu] = useState<"move" | "values" | null>(null);
  /** The cell being typed in ("row:col"): related rows follow its titles
   *  once the reader leaves it, not at every keystroke. */
  const [typing, setTyping] = useState<string | null>(null);
  const [pick, setPick] = useState<"tab" | "move" | null>(null);
  const [pendingMove, setPendingMove] = useState<{ typeId: string; dropped: string[] } | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const focusValue = useRef("");
  const focusSnap = useRef<Omit<Snap, "label"> | null>(null);
  const anchor = useRef<string | null>(null);
  const holdNotice = useRef(false);

  /* ── What the rows mean ── */
  // The rows are read when asked (a relationship cell naming a row of the
  // batch links to it), so typing does not make new lookups: that would
  // check every row again on every keystroke.
  const rowsRef = useRef(draft.rows);
  rowsRef.current = draft.rows;
  const L = useMemo(
    () => gridLookups({ corpus, language, thesauri, bindings, entities, staged: store.get(stagedStatesAtom), typeName, rows: () => rowsRef.current }),
    [corpus, language, thesauri, bindings, entities, stagedShape, typeName, store], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const tabsKey = draft.tabs.join(",");
  const grids = useMemo(
    () => new Map(draft.tabs.map((t) => [t, templateGrid(corpus, t, language)])),
    [tabsKey, corpus, language], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const grid = grids.get(draft.active) ?? templateGrid(corpus, draft.active, language);
  const firstOf = useMemo(() => {
    const m = new Map<string, BatchRow>();
    for (const r of draft.rows) if (!m.has(r.typeId)) m.set(r.typeId, r);
    return m;
  }, [draft.rows]);
  const lockedOf = (typeId: string) => draft.same[typeId] ?? NONE;
  const valueOf = (row: BatchRow) => (colId: string) =>
    (colId !== TITLE && lockedOf(row.typeId).includes(colId) ? firstOf.get(row.typeId)?.cells[colId] : row.cells[colId]) ?? "";
  // One check per row object: a keystroke rechecks its own row only, and the
  // rows whose relationship cells may name the row whose title changed.
  const cache = useRef(new WeakMap<BatchRow, { L: unknown; grid: TemplateGrid; locked: string[]; first?: BatchRow; titles: string; check: RowCheck }>());
  const checks = useMemo(() => {
    const out = new Map<string, RowCheck>();
    // Per template, its rows' titles; a row's key holds those of the
    // templates its relationship columns link to.
    const titlesOf = new Map<string, string>();
    for (const r of draft.rows) titlesOf.set(r.typeId, `${titlesOf.get(r.typeId) ?? ""}\u0001${r.key}\u0000${r.related ? "+" : ""}${r.cells[TITLE] ?? ""}`);
    const relKey = new Map<string, string>();
    for (const [t, g] of grids)
      relKey.set(t, g.columns.flatMap((c) => (c.kind === "relation" ? [titlesOf.get(c.targetTypeId) ?? ""] : [])).join("\u0002"));
    for (const row of draft.rows) {
      const g = grids.get(row.typeId);
      if (!g) continue;
      const locked = lockedOf(row.typeId);
      const first = locked.length ? firstOf.get(row.typeId) : undefined;
      const titles = relKey.get(row.typeId) ?? "";
      const hit = cache.current.get(row);
      if (hit && hit.L === L && hit.grid === g && hit.locked === locked && hit.first === first && hit.titles === titles) out.set(row.key, hit.check);
      else {
        const check = checkRow(row, g, valueOf(row), L);
        cache.current.set(row, { L, grid: g, locked, first, titles, check });
        out.set(row.key, check);
      }
    }
    return out;
  }, [draft.rows, draft.same, L, grids]); // eslint-disable-line react-hooks/exhaustive-deps

  const tabRows = useMemo(() => draft.rows.filter((r) => r.typeId === draft.active), [draft.rows, draft.active]);
  const numberOf = (rowKey: string, typeId = draft.active) => draft.rows.filter((r) => r.typeId === typeId).findIndex((r) => r.key === rowKey) + 1;

  const totals = useMemo(() => {
    let ready = 0;
    let incomplete = 0;
    let choice = 0;
    let fix = 0;
    let files = 0;
    let uploaded = 0;
    let failedFiles = 0;
    let updates = 0;
    const news = new Map<string, { item: NewItem; rowKey: string; colId: string; typeId: string }>();
    const perTab = new Map<string, { n: number; fix: number }>();
    let firstBad: { key: string; col: string; typeId: string } | null = null;
    let firstIncomplete: { key: string; col: string; typeId: string } | null = null;
    let firstFailedFile: { key: string; col: string; typeId: string } | null = null;
    for (const row of draft.rows) {
      const c = checks.get(row.key);
      if (!c?.status) continue;
      const tab = perTab.get(row.typeId) ?? { n: 0, fix: 0 };
      tab.n++;
      const g = grids.get(row.typeId)!;
      if (c.status.kind === "ready") ready++;
      else if (c.status.kind === "incomplete") {
        incomplete++;
        if (c.status.choice) choice++;
        firstIncomplete ??= { key: row.key, col: g.columns.find((x) => c.infos[x.id]?.missing)?.id ?? TITLE, typeId: row.typeId };
      } else {
        fix++;
        tab.fix++;
        firstBad ??= { key: row.key, col: c.firstBad ?? TITLE, typeId: row.typeId };
      }
      perTab.set(row.typeId, tab);
      for (const f of [...(row.doc ? [row.doc] : []), ...(row.files ?? [])]) {
        files++;
        const s = L.file(f.key);
        if (s?.state === "uploaded") uploaded++;
        else if (!s || s.state === "failed" || s.state === "missing") {
          failedFiles++;
          firstFailedFile ??= { key: row.key, col: row.doc?.key === f.key ? DOC : FILES, typeId: row.typeId };
        }
      }
      if (c.status.kind === "fix" || c.status.kind === "refused") continue;
      if (c.update) updates++;
      for (const col of g.columns)
        for (const item of c.infos[col.id]?.news ?? []) {
          const k = `${item.kind}|${item.groupId}|${foldLabel(item.label)}`;
          if (!news.has(k)) news.set(k, { item, rowKey: row.key, colId: col.id, typeId: row.typeId });
        }
    }
    const list = [...news.values()];
    // The related rows, in tab order: what "new related entities" jumps to.
    const related = draft.tabs.flatMap((t) => draft.rows.filter((r) => r.typeId === t && r.related && checks.get(r.key)?.status));
    return {
      related,
      ready,
      incomplete,
      choice,
      fix,
      files,
      uploaded,
      failedFiles,
      updates,
      perTab,
      firstBad,
      firstIncomplete,
      firstFailedFile,
      entities: list.filter((x) => x.item.kind === "entity"),
      values: list.filter((x) => x.item.kind === "value"),
    };
  }, [draft.rows, checks, grids, L]);
  const willCreate = totals.ready + (totals.incomplete - totals.choice) + (draft.includeIncomplete ? totals.choice : 0);
  const filled = totals.ready + totals.incomplete + totals.fix;

  /* ── Changing the draft ── */
  const snapNow = (): Omit<Snap, "label"> => ({ rows: draft.rows, same: draft.same, tabs: draft.tabs, active: draft.active });
  const push = (label: string, snap = snapNow()) => setHistory((h) => [...h.slice(-(HISTORY - 1)), { label, ...snap }]);
  const change = (label: string | null, fn: (d: BatchDraft) => BatchDraft) => {
    if (label) push(label);
    setTyping(null);
    setDraft((prev) => (prev ? fn(prev) : prev));
  };
  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setTyping(null);
    setDraft((prev) => prev && { ...prev, rows: last.rows, same: last.same, tabs: last.tabs, active: last.active });
  };
  const patchRow = (d: BatchDraft, rowKey: string, fn: (r: BatchRow) => BatchRow) => ({ ...d, rows: d.rows.map((r) => (r.key === rowKey ? fn(r) : r)) });
  /** Replace one template's rows; the other templates' rows keep theirs. */
  const withTabRows = (d: BatchDraft, typeId: string, fn: (rows: BatchRow[]) => BatchRow[]): BatchDraft => ({
    ...d,
    rows: [...d.rows.filter((r) => r.typeId !== typeId), ...fn(d.rows.filter((r) => r.typeId === typeId))],
  });
  const roomFor = (d: BatchDraft) => BATCH_MAX_ROWS - d.rows.length;

  // A tab always has a row to type in.
  useEffect(() => {
    if (!tabRows.length && !restoring) setDraft((prev) => prev && { ...prev, rows: [...prev.rows, ...Array.from({ length: 5 }, () => newBatchRow(prev.active))] });
  }, [tabRows.length, restoring, setDraft]);

  // The related rows follow the relationship cells (`utils/relatedRows.ts`):
  // a row per title that matches nothing, re-pointed when retitled, gone when
  // nothing names it. Not a step of the history: Undo returns to a state
  // where rows and cells already agreed.
  useEffect(() => {
    if (restoring || typing) return;
    const next = syncRelatedRows({
      rows: draft.rows,
      tabs: draft.tabs,
      relationCols: (t) => (grids.get(t) ?? templateGrid(corpus, t, language)).columns.flatMap((c) => (c.kind === "relation" ? [{ id: c.id, targetTypeId: c.targetTypeId }] : [])),
      parts: (row, colId) => checks.get(row.key)?.infos[colId]?.parts,
      titles: (row, colId) => relationTitles(row, colId, row.cells[colId] ?? ""),
      fold: foldLabel,
      max: BATCH_MAX_ROWS,
      make: (typeId, title) => newBatchRow(typeId, { cells: { [TITLE]: title } }),
    });
    if (!next) return;
    setDraft((prev) => (prev && prev.rows === draft.rows ? { ...prev, rows: next.rows, tabs: next.tabs } : prev));
    if (next.said?.length)
      setNotice({
        tone: "info",
        over: true,
        text: next.said
          .map((x) =>
            x.kind === "merged"
              ? `Two new related rows were titled ${x.title}: they are one row now.${x.conflicts ? ` Where both held a value, the first row's was kept (${plural(x.conflicts, "cell")}).` : ""}`
              : `${x.title} exists: the cells now link to it.${x.kept ? " Its row stays, as a row of your own." : ""}`,
          )
          .join(" "),
      });
    // The focused row went (merged, or its title names an entity that
    // exists): the focus stays in the grid, on the row now in its place.
    const gone = focus && !next.rows.some((r) => r.key === focus.key) ? focus : null;
    if (gone) {
      const was = draft.rows.filter((r) => r.typeId === draft.active);
      const now = next.rows.filter((r) => r.typeId === draft.active);
      const at = Math.min(Math.max(0, was.findIndex((r) => r.key === gone.key)), now.length - 1);
      const to = mergedInto(next.said, gone.key) ?? now[at]?.key;
      if (to) {
        // The focus the grid moves keeps the notice.
        if (next.said?.length) holdNotice.current = true;
        requestAnimationFrame(() => focusCell(to, gone.col));
      }
    }
  }, [draft.rows, draft.tabs, checks, typing, restoring]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Rows drawn ── Past `VIRTUAL_FROM` rows only those in view (and
     `OVERSCAN` either side, and the focused one) are drawn; spacer rows keep
     the scroll height. A keystroke then draws a few dozen rows, not 1,000. */
  const rowH = useRef(33);
  const [lane, setLane] = useState({ top: 0, height: 900 });
  const viewFrame = useRef(0);
  const readView = () => {
    cancelAnimationFrame(viewFrame.current);
    viewFrame.current = requestAnimationFrame(() => {
      const el = gridRef.current;
      if (el) setLane((v) => (v.top === el.scrollTop && v.height === el.clientHeight ? v : { top: el.scrollTop, height: el.clientHeight }));
    });
  };
  useLayoutEffect(() => {
    const h = gridRef.current?.querySelector("tbody tr[data-row]")?.getBoundingClientRect().height;
    if (h) rowH.current = h;
  });
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    readView();
    const ro = new ResizeObserver(readView);
    ro.observe(el);
    return () => ro.disconnect();
  }, [restoring, draft.active, draft.preview]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Focus movement ── */
  /** Focus a cell; a row not drawn is scrolled to first, then focused once
   *  it is. */
  const focusCell = (rowKey: string, colId: string, tries = 3) => {
    const el = gridRef.current?.querySelector<HTMLElement>(`[data-cell="${CSS.escape(`${rowKey}:${colId}`)}"]`);
    if (!el) {
      const box = gridRef.current;
      const at = rowsRef.current.filter((r) => r.typeId === draft.active).findIndex((r) => r.key === rowKey);
      if (!box || at < 0 || tries <= 0) return;
      box.scrollTop = Math.max(0, at * rowH.current - box.clientHeight / 2);
      setLane({ top: box.scrollTop, height: box.clientHeight });
      requestAnimationFrame(() => focusCell(rowKey, colId, tries - 1));
      return;
    }
    el.focus();
    if (el instanceof HTMLInputElement) el.select();
  };
  const goTo = (at: { key: string; col: string; typeId: string } | null) => {
    if (!at) return;
    setMenu(null);
    if (at.typeId !== draft.active) setDraft((prev) => prev && { ...prev, active: at.typeId });
    requestAnimationFrame(() => focusCell(at.key, at.col));
  };
  const move = (rowKey: string, colId: string, dr: number, dc: number) => {
    const r = tabRows.findIndex((x) => x.key === rowKey) + dr;
    const c = Math.max(0, Math.min(grid.columns.length - 1, grid.columns.findIndex((x) => x.id === colId) + dc));
    if (r >= tabRows.length) {
      if (roomFor(draft) <= 0) return;
      const row = newBatchRow(draft.active);
      change("Add row", (d) => ({ ...d, rows: [...d.rows, row] }));
      requestAnimationFrame(() => focusCell(row.key, grid.columns[c].id));
      return;
    }
    focusCell(tabRows[Math.max(0, r)].key, grid.columns[c].id);
  };

  /* ── Files ── */
  const stage = (picked: PickedFile[]) => store.set(stageUploadsAtom, { corpus, picked }).map((key, i) => refOf(key, picked[i].file));
  const known = () => new Set(draft.rows.flatMap((r) => [...(r.doc ? [r.doc] : []), ...(r.files ?? [])]).map((f) => `${f.name}:${f.size}`));
  const fresh = (picked: PickedFile[]) => {
    const seen = known();
    const out: PickedFile[] = [];
    const dupes: string[] = [];
    for (const p of picked) {
      const k = `${p.file.name}:${p.file.size}`;
      if (seen.has(k)) dupes.push(p.file.name);
      else {
        seen.add(k);
        out.push(p);
      }
    }
    return { out, dupes };
  };
  const leftOut = (dupes: string[]) => (dupes.length ? ` Left out: ${dupes.slice(0, 2).join(", ")}${dupes.length > 2 ? ` and ${dupes.length - 2} more` : ""} (already in this batch).` : "");
  const countSource = (d: BatchDraft, n: number): BatchDraft["source"] =>
    d.source.kind === "import" ? d.source : { kind: "files", files: (d.source.kind === "files" ? (d.source.files ?? 0) : 0) + n };

  /** A row per file, after the tab's last row that holds anything. */
  const addFileRows = (picked: PickedFile[]) => {
    const { out, dupes } = fresh(picked);
    const used = draft.rows.filter(hasContent).length;
    const take = out.slice(0, Math.max(0, BATCH_MAX_ROWS - used));
    const over = out.length - take.length;
    if (take.length) {
      const refs = stage(take);
      const rows = refs.map((ref) => newBatchRow(draft.active, { origin: "file", cells: { [TITLE]: proposedTitle(ref.name) }, doc: ref }));
      change(`Add ${plural(rows.length, "row")}`, (d) => {
        const next = withTabRows(d, d.active, (mine) => {
          const last = mine.reduce((at, r, i) => (hasContent(r) ? i : at), -1);
          return [...mine.slice(0, last + 1), ...rows, ...mine.slice(last + 1)];
        });
        // Empty rows give way first when the batch is full.
        let extra = next.rows.length - BATCH_MAX_ROWS;
        const trimmed = extra > 0 ? [...next.rows].reverse().filter((r) => hasContent(r) || extra-- <= 0).reverse() : next.rows;
        return { ...next, rows: trimmed, source: countSource(d, rows.length) };
      });
      requestAnimationFrame(() => focusCell(rows[0].key, TITLE));
    }
    setNotice({
      tone: "info",
      text: `Added ${plural(take.length, "row")}.${leftOut(dupes)}${over ? ` ${plural(over, "file")} ${over === 1 ? "was" : "were"} left out: the batch holds ${BATCH_MAX_ROWS.toLocaleString()} rows, new related entities included.` : ""}`,
    });
  };
  /** Files onto a row: a PDF is its Document when it has none, anything else
   *  (and any further PDF) a supporting file. */
  const attachToRow = (rowKey: string, picked: PickedFile[], supportingOnly = false) => {
    const { out, dupes } = fresh(picked);
    if (out.length) {
      const refs = stage(out);
      change("Attach files", (d) => ({
        ...patchRow(d, rowKey, (r) => {
          let doc = r.doc;
          const files = [...(r.files ?? [])];
          for (const ref of refs) {
            if (!doc && !supportingOnly && ref.kind === "pdf") doc = ref;
            else if (!doc && !supportingOnly && !hasContent(r) && refs.length === 1) doc = ref;
            else files.push(ref);
          }
          return { ...r, doc, files, refused: undefined, cells: r.cells[TITLE]?.trim() || !doc ? r.cells : { ...r.cells, [TITLE]: proposedTitle(doc.name) }, origin: hasContent(r) ? r.origin : "file" };
        }),
        source: countSource(d, refs.length),
      }));
    }
    setNotice({ tone: "info", text: `Attached ${plural(out.length, "file")} to row ${numberOf(rowKey)}.${leftOut(dupes)}` });
  };
  const choose = async (rowKey: string, colId: string) => {
    const picked = await pickFiles();
    if (picked?.length) attachToRow(rowKey, picked, colId === FILES);
  };
  const replaceFile = async (rowKey: string, colId: string) => {
    const picked = await pickFiles();
    const p = picked?.[0];
    if (!p) return;
    const [ref] = stage([p]);
    change("Add file again", (d) =>
      patchRow(d, rowKey, (r) => {
        if (colId === DOC) return { ...r, doc: ref };
        const at = (r.files ?? []).findIndex((f) => !["queued", "uploading", "uploaded"].includes(L.file(f.key)?.state ?? ""));
        return { ...r, files: (r.files ?? []).map((f, i) => (i === at ? ref : f)) };
      }),
    );
  };
  const badFile = (row: BatchRow, colId: string) =>
    (colId === DOC ? (row.doc ? [row.doc] : []) : (row.files ?? [])).find((f) => {
      const s = L.file(f.key);
      return !s || s.state === "failed" || s.state === "missing";
    });

  /* ── Rows ── */
  const setCell = (rowKey: string, colId: string, value: string) => {
    const row = draft.rows.find((r) => r.key === rowKey);
    if (!row) return;
    // A column set to "All rows" is written on the tab's first row.
    const target = colId !== TITLE && lockedOf(row.typeId).includes(colId) ? (firstOf.get(row.typeId)?.key ?? rowKey) : rowKey;
    setDraft((prev) => prev && patchRow(prev, target, (r) => ({ ...r, cells: { ...r.cells, [colId]: value }, refused: undefined })));
    setTyping(`${rowKey}:${colId}`);
    if (notice) setNotice(null);
    if (failed) setFailed(false);
  };
  const addRows = (n: number) => {
    const count = Math.min(n, roomFor(draft));
    if (count > 0) change(count === 1 ? "Add row" : `Add ${count} rows`, (d) => ({ ...d, rows: [...d.rows, ...Array.from({ length: count }, () => newBatchRow(d.active))] }));
  };
  const duplicateRow = (rowKey: string) => {
    if (roomFor(draft) <= 0) return;
    // The copy takes the values, not the files: a file belongs to one entity.
    change("Duplicate row", (d) => {
      const at = d.rows.findIndex((r) => r.key === rowKey);
      const src = d.rows[at];
      return { ...d, rows: [...d.rows.slice(0, at + 1), newBatchRow(src.typeId, { cells: { ...src.cells }, origin: "typed", asNew: src.asNew }), ...d.rows.slice(at + 1)] };
    });
  };
  const removeRows = (keys: ReadonlySet<string>, label = "Remove row") => {
    // A related row removed turns the cells that named it to fix.
    const naming = cellsNaming(draft.rows, keys);
    change(keys.size === 1 ? label : `Remove ${keys.size} rows`, (d) => ({ ...d, rows: removeBatchRows(d.rows, keys) }));
    setSelected((prev) => new Set([...prev].filter((k) => !keys.has(k))));
    if (naming)
      setNotice({
        tone: "info",
        text: `${plural(naming, "cell")} named the new ${keys.size === 1 ? "entity" : "entities"} removed, so ${naming === 1 ? "it is" : "they are"} to fix now. Undo brings ${keys.size === 1 ? "the row" : "the rows"} back.`,
      });
  };
  const toggleSame = (colId: string) =>
    change("Same for all rows", (d) => {
      const mine = d.same[d.active] ?? [];
      return { ...d, same: { ...d.same, [d.active]: mine.includes(colId) ? mine.filter((x) => x !== colId) : [...mine, colId] } };
    });
  const select = (rowKey: string, range: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (range && anchor.current) {
        const a = tabRows.findIndex((r) => r.key === anchor.current);
        const b = tabRows.findIndex((r) => r.key === rowKey);
        if (a >= 0 && b >= 0) for (const r of tabRows.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(r.key);
      } else if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
    anchor.current = rowKey;
  };

  /* ── Templates: tabs, and moving rows between them ── */
  const openTab = (typeId: string) => {
    setSelected(new Set());
    setDraft((prev) => prev && { ...prev, active: typeId });
  };
  const addTab = (typeId: string) => {
    setPick(null);
    if (draft.tabs.includes(typeId)) return openTab(typeId);
    change("Add template", (d) => ({ ...d, tabs: [...d.tabs, typeId], active: typeId, rows: [...d.rows, ...Array.from({ length: Math.min(5, Math.max(1, roomFor(d))) }, () => newBatchRow(typeId))] }));
    setSelected(new Set());
  };
  const selectedRows = tabRows.filter((r) => selected.has(r.key));
  const requestMove = (typeId: string) => {
    setMenu(null);
    setPick(null);
    if (typeId === draft.active || !selectedRows.length) return;
    const keep = new Set(valueColumns(grids.get(typeId) ?? templateGrid(corpus, typeId, language)).map((c) => c.id));
    const dropped = valueColumns(grid)
      .filter((c) => !keep.has(c.id) && selectedRows.some((r) => r.cells[c.id]?.trim()))
      .map((c) => c.label);
    if (dropped.length) setPendingMove({ typeId, dropped });
    else moveRows(typeId);
  };
  const moveRows = (typeId: string) => {
    const keep = new Set(valueColumns(templateGrid(corpus, typeId, language)).map((c) => c.id));
    const keys = new Set(selectedRows.map((r) => r.key));
    change(`Move ${plural(keys.size, "row")}`, (d) => {
      const kept = <T,>(m?: Record<string, T>) => (m ? Object.fromEntries(Object.entries(m).filter(([k]) => keep.has(k))) : undefined);
      // A moved related row becomes the reader's own: the cells that named
      // it link to the template they target, which it no longer is.
      const moved = d.rows
        .filter((r) => keys.has(r.key))
        .map((r) => ({ ...r, typeId, asNew: undefined, refused: undefined, related: undefined, cells: kept(r.cells)!, links: kept(r.links), unmade: kept(r.unmade) }));
      const there = d.rows.filter((r) => r.typeId === typeId);
      const last = there.reduce((at, r, i) => (hasContent(r) ? i : at), -1);
      return {
        ...d,
        tabs: d.tabs.includes(typeId) ? d.tabs : [...d.tabs, typeId],
        rows: [...d.rows.filter((r) => !keys.has(r.key) && r.typeId !== typeId), ...there.slice(0, last + 1), ...moved, ...there.slice(last + 1)],
      };
    });
    setSelected(new Set());
    setNotice({ tone: "info", text: `Moved ${plural(keys.size, "row")} to ${typeName(typeId)}.` });
  };

  /* ── Paste ── */
  const pasteCols = valueColumns(grid);
  const onPaste = (rowKey: string, colId: string, e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text/plain");
    if (!text.includes("\t") && !text.includes("\n")) return;
    e.preventDefault();
    const block = text
      .replace(/\r/g, "")
      .replace(/\n+$/, "")
      .split("\n")
      .map((line) => line.split("\t").map((v) => v.trim()));
    // A header row names the properties: each pasted cell is matched as an
    // import's header is (a property's name or label, "Title"/"Título", or
    // where the last import into this template put it).
    const first = autoMap({ header: block[0], corpus, typeId: draft.active, grid, zip: false }).map((m) => (m.target && pasteCols.some((c) => c.id === m.target) ? m.target : null));
    const header = first.filter(Boolean).length >= Math.max(1, Math.ceil(block[0].length / 2));
    const from = Math.max(0, pasteCols.findIndex((c) => c.id === colId));
    setPaste({ block, header, mapping: header ? first : block[0].map((_, j) => pasteCols[from + j]?.id ?? null), at: Math.max(0, tabRows.findIndex((r) => r.key === rowKey)) });
    setView("map");
  };
  const pasteRows = (d: PasteDraft) => (d.header ? d.block.slice(1) : d.block);
  /** The pasted block read as an import reads a file, so its cells take the
   *  same forms ("a|b", ISO dates) and its columns report the same problems
   *  before anything is placed. The rows stay typed rows. */
  const pasted = useMemo(() => {
    if (!paste) return null;
    const data = pasteRows(paste);
    const file: ImportFile = { name: "the pasted rows", size: 0, csv: { header: paste.block[0], rows: data, line: data.map((_, i) => i + 1), delimiter: "\t" } };
    const mapping = paste.mapping.map((target) => ({ target }));
    const rows = importRows({ file, mapping, typeId: draft.active, grid, language, addNew: NO_NEW, L }).map((r) => ({ ...r, origin: "typed" as const, src: undefined }));
    return { rows, reports: analyseImport({ file, mapping, rows, grid, L, addNew: NO_NEW, includeIncomplete: true }).reports };
  }, [paste, draft.active, grid, language, L]); // eslint-disable-line react-hooks/exhaustive-deps
  const applyPaste = () => {
    if (!paste || !pasted) return;
    const data = pasted.rows.map((r) => r.cells);
    change("Paste", (d) =>
      withTabRows(d, d.active, (mine) => {
        const next = mine.slice();
        let room = roomFor(d);
        data.forEach((cells, i) => {
          const at = paste.at + i;
          while (next.length <= at && room > 0) {
            next.push(newBatchRow(d.active));
            room--;
          }
          if (!next[at]) return;
          next[at] = { ...next[at], cells: { ...next[at].cells, ...cells }, refused: undefined };
        });
        return next;
      }),
    );
    setPaste(null);
    setView("grid");
  };

  /* ── Keys ── */
  const onKey = (rowKey: string, colId: string, e: KeyboardEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const input = el instanceof HTMLInputElement ? el : null;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "d" && input) {
      e.preventDefault();
      const r = tabRows.findIndex((x) => x.key === rowKey);
      if (r <= 0) return;
      push("Fill down");
      const filled = valueOf(tabRows[r - 1])(colId);
      setCell(rowKey, colId, filled);
      // The fill is its own history entry: leaving the cell adds no second.
      focusValue.current = filled;
      return;
    }
    if (mod && e.key.toLowerCase() === "z" && !e.shiftKey && (!input || input.value === focusValue.current) && history.length) {
      e.preventDefault();
      undo();
      return;
    }
    if (e.key === "Enter" && input) {
      e.preventDefault();
      move(rowKey, colId, e.shiftKey ? -1 : 1, 0);
    } else if (e.key === "ArrowDown" && !input?.list) {
      e.preventDefault();
      move(rowKey, colId, 1, 0);
    } else if (e.key === "ArrowUp" && !input?.list) {
      e.preventDefault();
      move(rowKey, colId, -1, 0);
    } else if (e.key === "ArrowLeft" && (!input || (input.selectionStart === 0 && input.selectionEnd === 0))) {
      e.preventDefault();
      move(rowKey, colId, 0, -1);
    } else if (e.key === "ArrowRight" && (!input || input.selectionStart === input.value.length)) {
      e.preventDefault();
      move(rowKey, colId, 0, 1);
    }
  };

  /* ── One stable set of handlers for the rows ── */
  const live = { setCell, onKey, onPaste, select, duplicateRow, removeRows, choose, replaceFile, snapNow, draft, grid, badFile };
  const latest = useRef(live);
  latest.current = live;
  const api = useMemo<BatchRowApi>(
    () => ({
      setCell: (k, c, v) => latest.current.setCell(k, c, v),
      focus: (k, c, v) => {
        // A run's result stays through the focus the run itself moves; the
        // reader's next move gives the line back to the cell.
        if (holdNotice.current) holdNotice.current = false;
        else setNotice((n) => (n?.tone === "info" ? (n.over ? { ...n, over: false } : n) : null));
        setFocus({ key: k, col: c });
        focusValue.current = v;
        focusSnap.current = latest.current.snapNow();
      },
      blur: (_k, c, v) => {
        setTyping(null);
        if (v === focusValue.current || !focusSnap.current) return;
        const col = latest.current.grid.columns.find((x) => x.id === c);
        // Read now: the updater runs after the next cell's focus has taken
        // its own snapshot.
        const snap = focusSnap.current;
        setHistory((h) => [...h.slice(-(HISTORY - 1)), { label: `Edit ${col?.label ?? "cell"}`, ...snap }]);
      },
      key: (k, c, e) => latest.current.onKey(k, c, e),
      paste: (k, c, e) => latest.current.onPaste(k, c, e),
      select: (k, range) => latest.current.select(k, range),
      duplicate: (k) => latest.current.duplicateRow(k),
      remove: (k) => latest.current.removeRows(new Set([k])),
      choose: (k, c) => void latest.current.choose(k, c),
      fileAction: (k, c, state: StagedState["state"]) => {
        const row = latest.current.draft.rows.find((r) => r.key === k);
        const file = row && latest.current.badFile(row, c);
        if (state === "failed" && file) store.set(retryUploadsAtom, [file.key]);
        else void latest.current.replaceFile(k, c);
      },
      dragFile: (k, e) => {
        e.dataTransfer.setData(ROW_DRAG, k);
        e.dataTransfer.effectAllowed = "move";
      },
    }),
    [store],
  );

  /* ── Dropping files ── */
  const rowUnder = (e: DragEvent) => {
    const key = (e.target as Element).closest?.("tr[data-row]")?.getAttribute("data-row") ?? null;
    const row = key ? draft.rows.find((r) => r.key === key) : null;
    return row && hasContent(row) ? row.key : null;
  };
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    const inner = Array.from(e.dataTransfer.types).includes(ROW_DRAG);
    if (!inner && !dragHasFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    const row = rowUnder(e);
    const count = inner ? 0 : e.dataTransfer.items.length;
    setDrag((prev) => (prev?.row === row && prev.count === count ? prev : { count, row }));
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    const from = e.dataTransfer.getData(ROW_DRAG);
    if (!from && !dragHasFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    const row = rowUnder(e);
    setDrag(null);
    if (from) {
      // A Document cell's file onto another row: it becomes that row's
      // supporting file, and the row it came from goes (decision 3).
      const src = draft.rows.find((r) => r.key === from);
      if (!row || row === from || !src?.doc) return;
      const n = numberOf(row);
      const moved = [src.doc, ...(src.files ?? [])];
      change("Attach file to row", (d) => ({
        ...d,
        rows: removeBatchRows(d.rows, new Set([from])).map((r) => (r.key === row ? { ...r, files: [...(r.files ?? []), ...moved], refused: undefined } : r)),
      }));
      setNotice({ tone: "info", text: `${src.doc.name} is now a supporting file of row ${n > numberOf(from) ? n - 1 : n}. Its own row was removed.` });
      return;
    }
    void droppedFiles(e.dataTransfer).then((picked) => {
      if (!picked.length) return;
      if (row) attachToRow(row, picked);
      else addFileRows(picked);
    });
  };

  /* ── The focused cell's line ── */
  /** The rows whose cells name a related row: its title cell's line. */
  const namersOf = (key: string) =>
    draft.rows.filter((r) => Object.values(r.links ?? {}).some((m) => Object.values(m).includes(key))).map((r) => `${typeName(r.typeId)} row ${numberOf(r.key, r.typeId)}`);
  const focusRow = focus ? (draft.rows.find((r) => r.key === focus.key) ?? null) : null;
  const focusColumn = focusRow && focus ? ((grids.get(focusRow.typeId)?.columns.find((c) => c.id === focus.col) as BatchColumn | undefined) ?? null) : null;
  const cellInfoOf = focusRow && focusColumn ? checks.get(focusRow.key)?.infos[focusColumn.id] : undefined;
  // A related row's title says which rows name it, and what editing it does.
  const focusNamers = focusRow?.related && focusColumn?.kind === "title" && !cellInfoOf?.blocks ? namersOf(focusRow.key) : [];
  const focusInfo =
    cellInfoOf && focusNamers.length
      ? {
          ...cellInfoOf,
          message: `a new ${typeName(focusRow!.typeId)}, named by ${focusNamers.length > 2 ? `${focusNamers.slice(0, 2).join(", ")} and ${focusNamers.length - 2} more` : focusNamers.join(" and ")}. Retitling it renames it in those cells; removing the row sends them back to fix.`,
        }
      : cellInfoOf;
  const focusCheck = focusRow ? checks.get(focusRow.key) : undefined;
  const runAction = (a: CellAction) => {
    if (!focusRow || !focusColumn) return;
    const key = focusRow.key;
    const col = focusColumn.id;
    if (a.kind === "use" && a.from !== undefined && a.to !== undefined) {
      const raw = valueOf(focusRow)(col);
      const many = focusColumn.kind === "relation" || (focusColumn.kind === "field" && focusColumn.field.type === "multiselect");
      push("Use suggestion");
      const list = (focusColumn.kind === "relation" ? relationTitles(focusRow, col, raw) : splitValues(raw)).map((x) => (x === a.from ? a.to! : x));
      const next = many ? list.join("; ") : a.to;
      setCell(key, col, next);
      // An import's list of titles follows the cell.
      if (focusColumn.kind === "relation" && focusRow.titles?.[col]) setDraft((prev) => prev && patchRow(prev, key, (r) => ({ ...r, titles: { ...r.titles, [col]: list } })));
      focusValue.current = next;
    } else if (a.kind === "as-new" && a.to) {
      const label = foldLabel(a.to);
      change(focusColumn.kind === "relation" ? "New related entity" : "Add value", (d) =>
        patchRow(d, key, (r) => ({ ...withoutUnmade(r, col, label), asNew: { ...r.asNew, [col]: [...new Set([...(r.asNew?.[col] ?? []), label])] } })),
      );
    } else if (a.kind === "restore-row" && a.to) {
      const label = foldLabel(a.to);
      change("Add the row back", (d) => patchRow(d, key, (r) => withoutUnmade(r, col, label)));
    } else if (a.kind === "pick" && a.to && a.id) {
      const title = foldLabel(a.to);
      change("Choose entity", (d) => patchRow(d, key, (r) => ({ ...r, picks: { ...r.picks, [col]: { ...r.picks?.[col], [title]: a.id! } } })));
    } else if (a.kind === "clear-id") {
      change("Clear id", (d) =>
        patchRow(d, key, (r) => {
          const cells = { ...r.cells };
          delete cells[UPDATE_ID];
          return { ...r, cells };
        }),
      );
    } else if (a.kind === "drop-wanted") {
      change("Go on without the file", (d) => patchRow(d, key, (r) => ({ ...r, wanted: col === DOC ? { ...r.wanted, doc: undefined } : { ...r.wanted, files: undefined } })));
    } else if (a.kind === "retry") {
      const f = badFile(focusRow, col);
      if (f) store.set(retryUploadsAtom, [f.key]);
    } else if (a.kind === "add-again") void replaceFile(key, col);
    else if (a.kind === "choose") void choose(key, col);
    else if (a.kind === "remove-file" || a.kind === "remove-files")
      change(a.kind === "remove-file" ? "Remove file" : "Remove files", (d) => patchRow(d, key, (r) => (col === DOC ? { ...r, doc: undefined } : { ...r, files: [] })));
    // An action settles the cell: related rows follow it now.
    setTyping(null);
    requestAnimationFrame(() => focusCell(key, col));
  };

  /* ── Create ── */
  const create = () => {
    if (!willCreate) return;
    const res = store.set(runBatchAtom, { language, typeName });
    if (!res.ok) {
      setFailed(true);
      setNotice({ tone: "err", text: `Nothing was created: ${res.error}. Your rows are unchanged.` });
      return;
    }
    setFailed(false);
    setHistory([]);
    setSelected(new Set());
    setFocus(null);
    if (!res.left) {
      store.set(batchOpenAtom, false);
      return;
    }
    setLastRun({ created: res.created, related: res.related });
    holdNotice.current = true;
    setNotice({ tone: "ok", text: res.line, batchId: res.batchId });
  };
  // After a run, focus goes to the first cell left to fix.
  const ranRef = useRef<{ created: number; related: number } | null>(null);
  useEffect(() => {
    if (lastRun === null || ranRef.current === lastRun) return;
    ranRef.current = lastRun;
    goTo(totals.firstBad ?? totals.firstIncomplete);
  }, [lastRun]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => store.set(closeBatchAtom);
  // Dev: there is no server, so its two failures are switched on by hand.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __batch?: unknown }).__batch = {
      fail: (on = true) => store.set(batchFailAtom, on),
      refuse: (rows: number[]) => store.set(batchRefuseAtom, rows),
    };
  }, [store]);
  // A resumed draft says once how many files the browser could not give back.
  const told = useRef(false);
  useEffect(() => {
    if (restoring || told.current) return;
    told.current = true;
    const gone = draft.rows.flatMap((r) => [...(r.doc ? [r.doc] : []), ...(r.files ?? [])]).filter((f) => (L.file(f.key)?.state ?? "missing") === "missing").length;
    if (gone) setNotice({ tone: "info", text: `${plural(gone, "file")} ${gone === 1 ? "needs" : "need"} adding again.` });
  }, [restoring]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Drawing ── */
  const hintId = `${uid}-hint`;
  const drawn = (() => {
    if (tabRows.length <= VIRTUAL_FROM) return { start: 0, end: tabRows.length };
    let start = Math.max(0, Math.floor(lane.top / rowH.current) - OVERSCAN);
    let end = Math.min(tabRows.length, Math.ceil((lane.top + lane.height) / rowH.current) + OVERSCAN);
    // The focused row stays drawn, so its input keeps the focus.
    const at = focus ? tabRows.findIndex((r) => r.key === focus.key) : -1;
    if (at >= 0) {
      start = Math.min(start, at);
      end = Math.max(end, at + 1);
    }
    return { start, end };
  })();
  // Stable: the rows are memoised, and a new function would draw every row
  // again on every keystroke.
  const listId = useCallback(
    (colId: string) => {
      const c = grid.columns.find((x) => x.id === colId);
      return c?.kind === "relation" || (c?.kind === "field" && (c.field.type === "select" || c.field.type === "multiselect")) ? `${uid}-${colId}` : undefined;
    },
    [grid, uid],
  );
  const leftNote = grid.left.length
    ? `Not in the grid, add from each entity's form: ${grid.left.join(", ")}${
        grid.requiredLeft.length ? `. ${grid.requiredLeft.join(", ")} ${grid.requiredLeft.length === 1 ? "is" : "are"} required, so the entities are created as Incomplete` : ""
      }`
    : "";
  const lastLabel = history.length ? lowerFirst(history[history.length - 1].label) : "";
  // Rows typed into a draft that started from files or an import: the
  // subtitle names them too, so "from 2 dropped files" never covers them.
  const typedRows = draft.rows.filter((r) => r.origin === "typed" && !r.related && hasContent(r)).length;
  const andTyped = typedRows ? ` and ${plural(typedRows, "typed row")}` : "";
  const subtitle = restoring
    ? "restoring the draft"
    : view === "map"
      ? "place the pasted columns"
      : lastRun !== null
        ? totals.fix
          ? `${plural(totals.fix, "row")} left to fix`
          : `${plural(filled, "row")} not created`
        : draft.source.kind === "files"
          ? `from ${plural(draft.source.files ?? 0, "dropped file")}${andTyped}`
          : draft.source.kind === "import"
            ? `from ${draft.source.name ?? "an import"}${andTyped}`
            : "one row per new entity; type, paste or drop files";
  const focusN = focusRow ? numberOf(focusRow.key, focusRow.typeId) : 0;
  const dragRowN = drag?.row ? numberOf(drag.row) : 0;
  const otherTabs = draft.tabs.filter((t) => t !== draft.active);
  const moveExtras = [...new Set([...recents, ...types.map((t) => t.id)])].filter((t) => !draft.tabs.includes(t)).slice(0, 2);

  /** "new related entities": the next related row after the focused one,
   *  else a cell naming a title still without its row. */
  const nextRelated = () => {
    const list = totals.related;
    if (!list.length) {
      const n = totals.entities[0];
      return n ? { key: n.rowKey, col: n.colId, typeId: n.typeId } : null;
    }
    const at = focus ? list.findIndex((r) => r.key === focus.key) : -1;
    const r = list[(at + 1) % list.length];
    return { key: r.key, col: TITLE, typeId: r.typeId };
  };

  const newList = () => {
    const list = totals.values;
    return (
      <div
        role="dialog"
        aria-label="New thesaurus values"
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          setMenu(null);
        }}
        className={`absolute bottom-full start-0 mb-3 z-30 w-80 max-h-64 overflow-auto ${MENU} text-start`}
      >
        <p className="px-2.5 pt-1.5 pb-1">
          <SectionLabel as="span">Create will also add</SectionLabel>
        </p>
        {list.map(({ item, rowKey, colId, typeId }) => (
          <button key={`${item.groupId}:${item.label}`} type="button" autoFocus={list[0].item === item} onClick={() => goTo({ key: rowKey, col: colId, typeId })} className={MENU_ITEM}>
            <span className="font-medium truncate">{item.label}</span>
            <span className="ms-auto ps-2 text-meta text-ink-tertiary whitespace-nowrap">
              {item.groupName} · row {numberOf(rowKey, typeId)}
            </span>
          </button>
        ))}
        <p className="px-2.5 py-1.5 text-meta text-ink-tertiary text-pretty">Added to its thesaurus when the batch is created, and removed again by the batch's Undo.</p>
      </div>
    );
  };

  const counts: CountStripItem[] = restoring
    ? ["ready", "incomplete", "to fix", "new related entities", "new thesaurus values", "files"].map((label) => ({ id: label, value: "–", label }))
    : [
        { id: "ready", value: totals.ready, label: totals.updates ? `ready, ${totals.updates.toLocaleString()} ${totals.updates === 1 ? "updates" : "update"} an entity` : "ready" },
        { id: "incomplete", value: totals.incomplete, label: "incomplete", onClick: () => goTo(totals.firstIncomplete) },
        { id: "fix", value: totals.fix, label: "to fix", onClick: () => goTo(totals.firstBad) },
        // Each a row of its own tab: the count jumps from one to the next.
        {
          id: "entities",
          value: totals.related.length + totals.entities.length,
          label: totals.related.length + totals.entities.length === 1 ? "new related entity" : "new related entities",
          onClick: totals.related.length + totals.entities.length ? () => goTo(nextRelated()) : undefined,
        },
        {
          id: "values",
          value: totals.values.length,
          label: totals.values.length === 1 ? "new thesaurus value" : "new thesaurus values",
          onClick: () => setMenu((m) => (m === "values" ? null : "values")),
          expanded: menu === "values",
          popover: newList(),
        },
        {
          id: "files",
          value: totals.files,
          label: `${totals.files === 1 ? "file" : "files"}${totals.failedFiles ? `, ${totals.failedFiles} failed` : totals.files ? `, ${totals.uploaded} uploaded` : ""}`,
          onClick: totals.failedFiles ? () => goTo(totals.firstFailedFile) : undefined,
          failed: totals.failedFiles > 0,
        },
      ];

  const footer =
    view === "map" ? (
      <>
        <span className="me-auto text-meta text-ink-tertiary">{paste ? `${pasteRows(paste).length} rows from row ${paste.at + 1}` : ""}</span>
        <button
          type="button"
          onClick={() => {
            setPaste(null);
            setView("grid");
          }}
          className={`${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer`}
        >
          Cancel paste
        </button>
        <button type="button" onClick={applyPaste} className={MODAL_COMMIT}>
          Put in the grid
        </button>
      </>
    ) : (
      <>
        <span className="me-auto flex items-center gap-4 min-w-0">
          {totals.choice > 0 && !restoring && (
            <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer whitespace-nowrap">
              <Checkbox checked={draft.includeIncomplete} onChange={() => setDraft((prev) => prev && { ...prev, includeIncomplete: !prev.includeIncomplete })} />
              Also create the {totals.choice.toLocaleString()} incomplete {totals.choice === 1 ? "row" : "rows"}
              {totals.incomplete > totals.choice ? " from files" : ""}
            </label>
          )}
          <span className="min-w-0 truncate text-meta text-ink-tertiary">
            {restoring
              ? ""
              : lastRun !== null
                ? `Undo for the ${plural(lastRun.created, "entity", "entities")}${lastRun.related ? ` and ${plural(lastRun.related, "related entity", "related entities")}` : ""} created is in Notifications.`
                : filled
                  ? "Recorded as one batch, with Undo."
                  : "Nothing is created until you press Create."}
          </span>
        </span>
        <button type="button" onClick={close} className={`${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer`}>
          Close
        </button>
        <button type="button" data-part="batch-create" onClick={create} aria-disabled={!willCreate || restoring || undefined} className={willCreate && !restoring ? MODAL_COMMIT : MODAL_COMMIT_DISABLED}>
          {failed && willCreate ? "Try again" : willCreate && !restoring ? `Create ${plural(willCreate, "entity", "entities")}` : "Create"}
        </button>
      </>
    );

  const head = "px-2 py-1.5 text-start font-medium text-ink-secondary border-b border-e border-border";
  return (
    <Modal component="BatchEntryModal" size="grid" height="md:h-[min(44rem,100%)]" onClose={close} dismissOnScrim={false} title="Batch entry" subtitle={subtitle} flush footer={footer}>
      {/* Toolbar: the batch's templates, what the grid leaves out, the upload
          readout, Preview, Undo. Mounted in every view so the grid below
          never moves. */}
      <div className="bleed shrink-0 flex items-center gap-2 py-2 border-b border-border">
        {/* Inert while the pasted columns are placed: dimmed, and out of the
            tab order and the accessibility tree with it. */}
        <div ref={(el) => void el?.toggleAttribute("inert", view !== "grid")} className={`flex items-center gap-1 shrink-0 ${view === "grid" ? "" : "opacity-60"}`}>
        <div role="tablist" aria-label="Templates in this batch" className="flex items-center gap-1">
          {draft.tabs.map((t) => {
            const on = t === draft.active;
            const tab = totals.perTab.get(t);
            return (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => openTab(t)}
                className={`relative flex items-center gap-1.5 px-2.5 h-7 text-xs font-medium rounded-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40 ${
                  on ? "bg-vellum text-ink" : "text-ink-secondary hover:bg-warm"
                }`}
              >
                <span aria-hidden className="w-2 h-2 rounded-[2px]" style={{ backgroundColor: targetColor(t) }} />
                <span className="max-w-[10rem] truncate">{typeName(t)}</span>
                <span className="text-meta tabular-nums text-ink-tertiary">{restoring ? "–" : (tab?.n ?? 0)}</span>
                {!on && !!tab?.fix && (
                  <>
                    <span aria-hidden className="absolute top-0.5 end-0.5 w-1.5 h-1.5 rounded-full bg-warning" />
                    <span className="sr-only">, has rows to fix</span>
                  </>
                )}
              </button>
            );
          })}
        </div>
          <button type="button" onClick={() => setPick("tab")} aria-haspopup="dialog" aria-label="Add a template" className={`inline-flex items-center gap-1 px-2 h-7 text-xs font-medium rounded-md cursor-pointer ${BAR_GHOST}`}>
            <Plus size={12} aria-hidden />
            Template
          </button>
        </div>
        <p className="min-w-0 flex-1 truncate text-meta text-ink-tertiary" title={leftNote}>
          {leftNote}
        </p>
        <UploadReadout rows={draft.rows} />
        <button
          type="button"
          aria-pressed={draft.preview}
          onClick={() => setDraft((prev) => prev && { ...prev, preview: !prev.preview })}
          className={`${TOOL_SHAPE} ${draft.preview ? TOOL_BUTTON_ON : TOOL_BUTTON} shrink-0 h-8 px-2.5 gap-1.5 text-xs font-medium`}
        >
          <PanelRight size={14} aria-hidden />
          Preview
        </button>
        <button
          type="button"
          onClick={undo}
          disabled={!history.length || view !== "grid"}
          title={history.length ? `Undo ${lastLabel} (Cmd/Ctrl+Z)` : "Nothing to undo"}
          className={`shrink-0 max-w-[13rem] inline-flex items-center gap-1.5 ${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer disabled:opacity-40 disabled:cursor-default`}
        >
          <Undo2 size={12} aria-hidden className="shrink-0" />
          <span className="truncate">Undo{lastLabel ? ` ${lastLabel}` : ""}</span>
        </button>
      </div>

      {view === "map" && paste ? (
        <div className="bleed flex-1 min-h-0 overflow-auto py-4 space-y-3">
          <div className="flex items-center gap-4 text-xs text-ink-secondary">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={paste.header}
                onChange={(e) => {
                  const header = e.target.checked;
                  setPaste({ ...paste, header, mapping: header ? paste.mapping : paste.block[0].map((_, j) => pasteCols[j]?.id ?? null) });
                }}
                className="w-3.5 h-3.5 accent-ink"
              />
              The first row is a header
            </label>
            <label className="inline-flex items-center gap-1.5">
              Start at row
              <input
                type="number"
                min={1}
                max={BATCH_MAX_ROWS}
                value={paste.at + 1}
                onChange={(e) => setPaste({ ...paste, at: Math.max(0, Math.min(BATCH_MAX_ROWS - 1, Number(e.target.value) - 1)) })}
                className="w-16 h-7 px-2 text-xs bg-paper border border-border rounded-md"
              />
            </label>
          </div>
          <ColumnMapping
            label="Pasted columns"
            columns={paste.block[0].map((h, j) => ({
              name: paste.header && h ? h : `Column ${j + 1}`,
              samples: [...new Set(pasteRows(paste).map((r) => (r[j] ?? "").trim()).filter(Boolean))].slice(0, 3),
              target: paste.mapping[j] ?? "",
              report: pasted?.reports[j],
            }))}
            targets={pasteCols.map((c) => ({ id: c.id, label: c.label }))}
            onTarget={(j, target) => {
              // A property takes one column: the other gives way.
              const mapping = paste.mapping.map((m, k) => (k === j ? target || null : target && m === target ? null : m));
              setPaste({ ...paste, mapping });
            }}
          />
          <p className="text-meta text-ink-tertiary">
Nothing is created until you press Create; values to fix can be corrected in the grid.
          </p>
        </div>
      ) : (
        <div className="bleed-flush flex-1 min-h-0 flex">
          {/* The grid takes its own drops (`data-drop-owner`): the Library's
              drop overlay steps aside. */}
          <div
            data-drop-owner
            className="relative flex-1 min-w-0 flex"
            onDragOver={onDragOver}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDrag(null)}
            onDrop={onDrop}
          >
            {restoring ? (
              <div role="status" className="flex-1 flex flex-col items-center justify-center gap-3">
                <UwaziLoader />
                <p className="text-sm font-medium text-ink-secondary">
                  Restoring {plural(draft.rows.filter(hasContent).length, "row")}
                  {totals.files ? ` and ${plural(totals.files, "file")}` : ""}…
                </p>
              </div>
            ) : (
              /* A scroll lane edge to edge on purpose: the grid is as wide as
                 its columns and scrolls sideways inside it. */
              <div ref={gridRef} data-gutter-bleed onScroll={readView} className="flex-1 min-w-0 overflow-auto">
                <table
                  role="grid"
                  aria-label={`New ${typeName(draft.active)} entities`}
                  aria-rowcount={tabRows.length + 1}
                  aria-colcount={grid.columns.length + 2}
                  className="w-max min-w-full border-separate border-spacing-0 text-xs table-fixed"
                >
                  <thead className="sticky top-0 z-[3]">
                    <tr>
                      <th scope="col" className={`w-10 sticky z-[1] ${STICK.num} bg-warm border-b border-e border-border`}>
                        <span className="sr-only">Row</span>
                      </th>
                      <th scope="col" className={`w-[6.5rem] sticky z-[1] ${STICK.status} bg-warm ${head}`}>
                        Status
                      </th>
                      {grid.columns.map((c) => (
                        <th key={c.id} scope="col" className={`${c.width} bg-warm ${head} ${c.kind === "title" ? `sticky z-[1] ${STICK.title}` : ""}`}>
                          <span className="flex items-center gap-2 min-w-0">
                            <span className="truncate" title={c.label}>
                              {c.label}
                              {c.required ? "*" : ""}
                            </span>
                            {(c.kind === "field" || c.kind === "relation") && (
                              <label
                                title={`One ${c.label} for every row on this tab: type it in the first row`}
                                className="ms-auto inline-flex items-center gap-1 text-meta font-normal text-ink-tertiary whitespace-nowrap cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={lockedOf(draft.active).includes(c.id)}
                                  onChange={() => toggleSame(c.id)}
                                  aria-label={`Same ${c.label} for all rows`}
                                  className="w-3 h-3 accent-ink"
                                />
                                All rows
                              </label>
                            )}
                          </span>
                        </th>
                      ))}
                      <th scope="col" className="w-12 bg-warm border-b border-border">
                        <span className="sr-only">Row actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {drawn.start > 0 && (
                      <tr aria-hidden data-part="spacer">
                        <td colSpan={grid.columns.length + 3} style={{ height: drawn.start * rowH.current, padding: 0, border: 0 }} />
                      </tr>
                    )}
                    {tabRows.slice(drawn.start, drawn.end).map((row, j) => {
                      const i = drawn.start + j;
                      return (
                      <BatchGridRow
                        key={row.key}
                        row={row}
                        n={i + 1}
                        grid={grid}
                        check={checks.get(row.key) ?? EMPTY_CHECK}
                        focusCol={focus?.key === row.key ? focus.col : null}
                        selected={selected.has(row.key)}
                        dropOver={drag?.row === row.key}
                        locked={lockedOf(draft.active)}
                        first={i > 0 && lockedOf(draft.active).length ? tabRows[0] : undefined}
                        targetColor={targetColor}
                        hintId={hintId}
                        listId={listId}
                        api={api}
                      />
                      );
                    })}
                    {drawn.end < tabRows.length && (
                      <tr aria-hidden data-part="spacer">
                        <td colSpan={grid.columns.length + 3} style={{ height: (tabRows.length - drawn.end) * rowH.current, padding: 0, border: 0 }} />
                      </tr>
                    )}
                  </tbody>
                </table>
                {grid.columns.map((c) => {
                  const id = listId(c.id);
                  if (!id) return null;
                  const labels = c.kind === "relation" ? L.targets(c.targetTypeId).slice(0, 300).map((t) => t.title) : c.kind === "field" ? L.options(draft.active, c.field).map((v) => v.label) : [];
                  return (
                    <datalist key={id} id={id}>
                      {labels.map((l, i) => (
                        <option key={i} value={l} />
                      ))}
                    </datalist>
                  );
                })}
                <div className="sticky start-0 px-4 py-2 flex items-center gap-1">
                  <button type="button" onClick={() => addRows(1)} data-gutter-align="box" className={`inline-flex items-center gap-1.5 ${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer`}>
                    <Plus size={12} aria-hidden /> Add row
                  </button>
                  <button type="button" onClick={() => addRows(10)} className={`${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer`}>
                    Add 10
                  </button>
                  <span className="ms-auto text-meta text-ink-tertiary">Enter moves down · Cmd/Ctrl+D fills from above · paste a block to map it · drop files to add rows</span>
                </div>
              </div>
            )}
            {drag && !drag.row && drag.count > 0 && (
              <div
                aria-hidden
                className="absolute inset-2 z-10 rounded-lg bg-carbon-tint/90 flex flex-col items-center justify-center gap-1 text-center pointer-events-none"
                style={{ border: "1px dashed var(--accent-blue)" }}
              >
                <Upload size={22} className="text-carbon-label" />
                <p className="text-sm font-medium text-ink">
                  Drop to add {plural(drag.count, "row")} to {typeName(draft.active)}
                </p>
                <p className="text-xs text-ink-secondary">Each file becomes a row, titled from its filename. Drop on a row to attach to that row&nbsp;instead.</p>
              </div>
            )}
          </div>
          {draft.preview && !restoring && <BatchPreviewPanel row={focusRow && hasContent(focusRow) ? focusRow : null} n={focusN} />}
        </div>
      )}

      {/* The focused cell's line: what is wrong and the way out; a row
          selection's actions; what a drop or a run just did. Always mounted
          at one height. */}
      {view === "grid" && (
        <div id={hintId} aria-live="polite" data-part="line" className="bleed shrink-0 h-10 flex items-center gap-2 border-t border-border text-xs">
          {restoring ? null : drag?.row ? (
            <span className="min-w-0 truncate text-ink">Drop to attach to row {dragRowN}: a PDF becomes its Document, anything else a supporting file.</span>
          ) : selectedRows.length ? (
            <>
              <span className="font-medium text-ink tabular-nums whitespace-nowrap">{plural(selectedRows.length, "row")} selected</span>
              <span className="relative">
                <button type="button" aria-haspopup="menu" aria-expanded={menu === "move"} onClick={() => setMenu((m) => (m === "move" ? null : "move"))} className={`${LINE_BUTTON} inline-flex items-center gap-1 bg-warm text-ink hover:bg-parchment`}>
                  Move to <ChevronDown size={11} aria-hidden />
                </button>
                {menu === "move" && (
                  <div
                    role="menu"
                    aria-label="Move rows to a template"
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        setMenu(null);
                      }
                    }}
                    className={`absolute bottom-full start-0 mb-1.5 z-30 w-56 ${MENU}`}
                  >
                    {otherTabs.length > 0 && (
                      <>
                        <p className="px-2.5 pt-1.5 pb-1">
                          <SectionLabel as="span">In this batch</SectionLabel>
                        </p>
                        {otherTabs.map((t, i) => (
                          <button key={t} type="button" role="menuitem" autoFocus={i === 0} onClick={() => requestMove(t)} className={MENU_ITEM}>
                            <span aria-hidden className="w-2 h-2 rounded-[2px]" style={{ backgroundColor: targetColor(t) }} />
                            <span className="truncate">{typeName(t)}</span>
                            <span className="ms-auto text-meta text-ink-tertiary whitespace-nowrap">{plural(totals.perTab.get(t)?.n ?? 0, "row")}</span>
                          </button>
                        ))}
                        <div className="my-1 h-px bg-border-soft" aria-hidden />
                      </>
                    )}
                    {moveExtras.map((t, i) => (
                      <button key={t} type="button" role="menuitem" autoFocus={!otherTabs.length && i === 0} onClick={() => requestMove(t)} className={MENU_ITEM}>
                        <span aria-hidden className="w-2 h-2 rounded-[2px]" style={{ backgroundColor: targetColor(t) }} />
                        <span className="truncate">{typeName(t)}</span>
                      </button>
                    ))}
                    <button type="button" role="menuitem" onClick={() => { setMenu(null); setPick("move"); }} className={MENU_ITEM}>
                      <span aria-hidden className="w-2" />
                      All templates…
                    </button>
                  </div>
                )}
              </span>
              <button type="button" onClick={() => removeRows(new Set(selectedRows.map((r) => r.key)))} className={`${LINE_BUTTON} bg-warm text-ink hover:bg-parchment`}>
                Remove
              </button>
              <button type="button" onClick={() => setSelected(new Set())} className={`${LINE_BUTTON} text-ink-secondary hover:bg-warm`}>
                Clear
              </button>
            </>
          ) : notice?.tone === "err" ? (
            <>
              <CircleX size={14} aria-hidden className="shrink-0 text-seal-label" />
              <span className="min-w-0 truncate text-seal-label font-medium">{notice.text}</span>
            </>
          ) : notice?.tone === "ok" ? (
            <>
              <CircleCheck size={14} aria-hidden className="shrink-0 text-success" />
              <span className="min-w-0 truncate text-ink">{notice.text}</span>
              {notice.batchId && (
                <button type="button" onClick={() => store.set(showBatchAtom, notice.batchId!)} className={`${LINE_BUTTON} bg-warm text-ink hover:bg-parchment`}>
                  Show them
                </button>
              )}
            </>
          ) : notice?.over ? (
            <span className="min-w-0 truncate text-ink">{notice.text}</span>
          ) : focusRow && focusColumn && (focusInfo?.message || focusCheck?.status?.kind === "refused") ? (
            <>
              <span className="min-w-0 truncate text-ink">
                <span className="text-ink-tertiary">
                  Row {focusN}, {focusColumn.label}:
                </span>{" "}
                {focusInfo?.message ?? `this row was not created. ${focusCheck?.status?.kind === "refused" ? focusCheck.status.reason : ""}`}
              </span>
              {focusInfo?.actions?.map((a) => (
                <button
                  key={`${a.kind}:${a.label}`}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => runAction(a)}
                  className={`${LINE_BUTTON} ${a.adds ? "text-carbon-label hover:bg-warm" : "bg-warm text-ink hover:bg-parchment"}`}
                >
                  {a.label}
                </button>
              ))}
            </>
          ) : notice ? (
            <span className="min-w-0 truncate text-ink">{notice.text}</span>
          ) : (
            // The subtitle says how to fill the grid and the row under it the
            // keys; this line stays empty until there is something to say.
            <span aria-hidden />
          )}
        </div>
      )}
      {view === "grid" && <CountStrip items={counts} label="What Create will do" className="bleed" />}

      {pick && (
        <CreateEntityDialog
          types={types}
          recent={recents}
          title={pick === "tab" ? "Add a template" : `Move ${plural(selectedRows.length, "row")}`}
          subtitle={pick === "tab" ? "its rows get a tab of their own" : "choose their template"}
          onChoose={(t) => (pick === "tab" ? addTab(t) : requestMove(t))}
          onClose={() => setPick(null)}
        />
      )}
      <ConfirmDialog
        open={!!pendingMove}
        title={`Move to ${pendingMove ? typeName(pendingMove.typeId) : "this template"}?`}
        message={`It has no column for ${pendingMove?.dropped.join(", ")}, so ${
          pendingMove && pendingMove.dropped.length === 1 ? "that column's values are" : "those columns' values are"
        } dropped from the moved rows. Everything the two templates share stays. Undo brings them back.`}
        confirmLabel="Move rows"
        cancelLabel="Keep them here"
        onConfirm={() => {
          const t = pendingMove!.typeId;
          setPendingMove(null);
          moveRows(t);
        }}
        onCancel={() => setPendingMove(null)}
      />
    </Modal>
  );
}

const NONE: string[] = [];
/** Past this many rows in a tab, only the rows in view are drawn. */
const VIRTUAL_FROM = 50;
/** Rows drawn beyond the view's edges. */
const OVERSCAN = 12;
const NO_NEW: ReadonlySet<string> = new Set();
const EMPTY_CHECK: RowCheck = { filled: false, status: null, infos: {} };

/** The toolbar's upload readout, in a fixed slot: "Uploading 9 of 17" and a
 *  bar, then "17 files uploaded", or "1 upload failed" in seal. Empty with no
 *  files. It reads the queue itself, so its ticks redraw nothing else. */
function UploadReadout({ rows }: { rows: BatchRow[] }) {
  const staged = useAtomValue(stagedStatesAtom);
  const files = rows.flatMap((r) => [...(r.doc ? [r.doc] : []), ...(r.files ?? [])]);
  const states = files.map((f) => staged.get(f.key));
  const failed = states.filter((s) => !s || s.state === "failed" || s.state === "missing").length;
  const done = states.filter((s) => s?.state === "uploaded").length;
  const percent = files.length ? Math.round(states.reduce((a, s) => a + (s?.percent ?? 0), 0) / files.length) : 0;
  return (
    <span role="status" data-part="upload-readout" className={`w-[11rem] shrink-0 flex items-center justify-end gap-2 text-meta tabular-nums ${failed ? "text-seal-label font-medium" : "text-ink-tertiary"}`}>
      {!files.length ? null : failed ? (
        `${plural(failed, "upload")} failed`
      ) : done === files.length ? (
        `${plural(files.length, "file")} uploaded`
      ) : (
        <>
          Uploading {done} of {files.length}
          <span aria-hidden className="w-12 h-1.5 rounded-full bg-vellum overflow-hidden">
            <span className="block h-full rounded-full bg-carbon" style={{ width: `${percent}%` }} />
          </span>
        </>
      )}
    </span>
  );
}
