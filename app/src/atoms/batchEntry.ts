import { atom } from "jotai";
import type { Language } from "./language";
import { appendActivityAtom } from "./activityLog";
import { dataSourceAtom, libraryEntitiesAtom, type DataSource } from "./dataSource";
import {
  createEntitiesAtom,
  createEntityAtom,
  intakeNow,
  libraryEntityOverlayAtom,
  leadRecents,
  newBatchId,
  newEntityId,
  recordCreatedUndoAtom,
  undoOpAtom,
} from "./entityChanges";
import { bindStagedAtom, discardStagedAtom, pruneStagedAtom, resumeStagedAtom, stagedStatesAtom } from "./fileUploads";
import { clearLibraryFiltersAtom, libraryStatusFiltersAtom, switchDataSourceAtom } from "./library";
import { appViewAtom } from "./navigation";
import { beaconOpenAtom, notificationsAtom, type Notification } from "./notifications";
import { registerSettingsReset } from "./settingsReset";
import { addThesaurusValueAtom, saveThesaurusAtom, thesauriAtom, thesaurusBindingsAtom } from "./thesauri";
import type { Corpus } from "../data/entityChanges";
import type { Entity } from "../data/entities";
import type { MetadataField } from "../data/metadata";
import {
  batchLabel,
  byTemplateText,
  checkRow,
  gridLookups,
  plural,
  relationParts,
  rowFields,
  sourceText,
  templateGrid,
  type BatchColumn,
  type BatchRow,
  type BatchSeedRow,
  type BatchSource,
  type TemplateGrid,
} from "../utils/batchGrid";
import { adapterFieldsOf, buildRecord, today } from "../utils/createEntity";
import { foldLabel } from "../utils/createRules";

/** Batch entry's draft, its runs and their records.
 *
 *  One draft per collection, for the session: the rows of the grid (or of
 *  the phone's list sheet), in sessionStorage. Batch entry in another
 *  collection opens that collection's draft and leaves this one as it is. Its files are staged uploads
 *  (`atoms/fileUploads.ts`): the bytes go up while the rows are reviewed, and
 *  the queue's IndexedDB manifest keeps their handles, so a draft resumed
 *  after a reload gets its files back after one permission prompt. Closing
 *  the grid keeps the draft; the Beacon says so and offers Discard.
 *
 *  Create runs once per press (`runBatchAtom`): the rows that can be created
 *  become entities, with the related entities and thesaurus values they
 *  name, and leave the draft; rows to fix stay. A run is one batch record:
 *  one notification (Show them, Undo), one Activity log entry. A later run of
 *  the same draft joins that record while its Undo is still the current
 *  one. */

/* ── The draft ──────────────────────────────────────────────────────────── */

export interface BatchDraft {
  corpus: Corpus;
  rows: BatchRow[];
  /** The templates in the batch, in tab order. */
  tabs: string[];
  /** The open tab. */
  active: string;
  /** Per template, the columns set to "All rows". */
  same: Record<string, string[]>;
  /** "Also create the N incomplete rows": ticked by default. */
  includeIncomplete: boolean;
  /** The row preview panel, remembered for the session. */
  preview: boolean;
  source: BatchSource;
  /** The record a later run joins. */
  batchId?: string;
  startedAt: number;
  /** A phone's list-sheet draft: every file on one template. */
  list?: boolean;
}

type Drafts = Partial<Record<Corpus, BatchDraft>>;
const KEY = "uwazi:batch:drafts";
/** Before drafts were per collection: one draft. */
const OLD_KEY = "uwazi:batch:draft";
const isDraft = (raw: unknown): raw is BatchDraft => {
  const d = raw as Partial<BatchDraft> | null;
  return !!d && Array.isArray(d.rows) && Array.isArray(d.tabs) && typeof d.active === "string" && typeof d.corpus === "string";
};
function load(): Drafts {
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Record<string, unknown> | null;
    if (raw && typeof raw === "object") return Object.fromEntries(Object.entries(raw).filter(([, d]) => isDraft(d))) as Drafts;
    const old = JSON.parse(sessionStorage.getItem(OLD_KEY) ?? "null");
    return isDraft(old) ? { [old.corpus]: old } : {};
  } catch {
    return {};
  }
}
const draftsBase = atom<Drafts>(load());
let writeTimer: number | undefined;
/** Every collection's draft. */
export const batchDraftsAtom = atom(
  (get) => get(draftsBase),
  (get, set, next: Drafts | ((prev: Drafts) => Drafts)) => {
    const value = typeof next === "function" ? next(get(draftsBase)) : next;
    set(draftsBase, value);
    // Typing writes a cell per keystroke: storage follows a moment later.
    window.clearTimeout(writeTimer);
    writeTimer = window.setTimeout(() => {
      try {
        sessionStorage.setItem(KEY, JSON.stringify(value));
        sessionStorage.removeItem(OLD_KEY);
      } catch {
        // Storage blocked or full: the drafts last as long as the page.
      }
    }, 300);
  },
);
/** One collection's draft: written where `corpus` names. */
export const batchDraftForAtom = atom(null, (_get, set, { corpus, draft }: { corpus: Corpus; draft: BatchDraft | null }) =>
  set(batchDraftsAtom, (prev) => {
    const next = { ...prev };
    if (draft) next[corpus] = draft;
    else delete next[corpus];
    return next;
  }),
);
/** The draft of the collection shown: what the grid edits. */
export const batchDraftAtom = atom(
  (get) => get(batchDraftsAtom)[get(dataSourceAtom)] ?? null,
  (get, set, next: BatchDraft | null | ((prev: BatchDraft | null) => BatchDraft | null)) => {
    const corpus = get(dataSourceAtom);
    const prev = get(batchDraftsAtom)[corpus] ?? null;
    const value = typeof next === "function" ? next(prev) : next;
    set(batchDraftForAtom, { corpus: value?.corpus ?? corpus, draft: value });
  },
);
/** The staged files every draft names: what pruning keeps. */
const allDraftKeys = (drafts: Drafts) => Object.values(drafts).flatMap((d) => (d ? fileKeys(d.rows) : []));
/** Whether the grid (the list sheet on phones) is open on the draft. */
export const batchOpenAtom = atom(false);
/** A resumed draft's files are being read back. */
export const batchRestoringAtom = atom(false);

let rowSeq = 0;
export const newBatchRow = (typeId: string, part: Partial<BatchRow> = {}): BatchRow => ({
  key: `r${Date.now().toString(36)}-${++rowSeq}`,
  typeId,
  origin: "typed",
  cells: {},
  ...part,
});

const rowHasContent = (r: BatchRow) => !!r.doc || !!r.files?.length || Object.values(r.cells).some((v) => v.trim());
const fileKeys = (rows: BatchRow[]) => rows.flatMap((r) => [...(r.doc ? [r.doc.key] : []), ...(r.files ?? []).map((f) => f.key)]);

/** What a kept draft holds, for the Create menu's Resume row and the Beacon:
 *  null when there is none, or none with anything in it, or it belongs to
 *  another collection. */
export const batchDraftSummaryAtom = atom((get) => {
  const d = get(batchDraftAtom);
  if (!d || d.corpus !== get(dataSourceAtom)) return null;
  const rows = d.rows.filter(rowHasContent);
  if (!rows.length) return null;
  const files = fileKeys(rows).length;
  return { rows: rows.length, files, list: !!d.list, hint: `${plural(rows.length, "row")}${files ? `, ${plural(files, "file")}` : ""}` };
});

export const BATCH_START_ROWS = 10;
export const BATCH_MAX_ROWS = 300;

/** Open the grid. With a draft waiting for this collection, that draft opens
 *  (nothing typed is replaced); otherwise a new one on `typeId`, holding
 *  `rows` when a caller hands some (Upload with several files, an import's
 *  parsed rows; their files are attached by the caller through the grid's
 *  own drop) or ten empty rows. */
export const openBatchAtom = atom(
  null,
  (
    get,
    set,
    { typeId, rows, source, list }: { typeId: string; rows?: (BatchSeedRow & Pick<BatchRow, "doc" | "files">)[]; source?: BatchSource; list?: boolean },
  ) => {
    const corpus = get(dataSourceAtom);
    // This collection's draft; another collection's stays as it is.
    const kept = get(batchDraftAtom);
    const keptRows = kept?.rows.filter(rowHasContent) ?? [];
    if (keptRows.length && !rows?.length) {
      set(resumeBatchAtom);
      return;
    }
    const seeded = (rows ?? []).slice(0, BATCH_MAX_ROWS).map((r) =>
      newBatchRow(r.typeId ?? typeId, {
        origin: r.origin ?? (r.doc ? "file" : "import"),
        cells: { ...(r.cells ?? {}), ...(r.title ? { title: r.title } : {}) },
        ...(r.doc ? { doc: r.doc } : {}),
        ...(r.files?.length ? { files: r.files } : {}),
      }),
    );
    set(notificationsAtom, (prev) => prev.filter((n) => n.id !== draftNote(corpus)));
    if (kept && keptRows.length) {
      // Rows handed in (Upload, an import) join the kept draft after its
      // rows: nothing typed is replaced.
      set(batchDraftAtom, {
        ...kept,
        rows: [...keptRows, ...seeded].slice(0, BATCH_MAX_ROWS),
        tabs: [...new Set([...kept.tabs, typeId, ...seeded.map((r) => r.typeId)])],
        active: typeId,
        ...(list ? { list: true } : {}),
      });
      set(batchOpenAtom, true);
      return;
    }
    // An empty draft is replaced.
    if (kept) set(discardStagedAtom, fileKeys(kept.rows));
    const tabs = [...new Set([typeId, ...seeded.map((r) => r.typeId)])];
    set(batchDraftAtom, {
      corpus,
      rows: seeded.length ? seeded : Array.from({ length: BATCH_START_ROWS }, () => newBatchRow(typeId)),
      tabs,
      active: typeId,
      same: {},
      includeIncomplete: true,
      preview: false,
      source: source ?? { kind: seeded.some((r) => r.doc) ? "files" : seeded.length ? "import" : "typed", ...(seeded.some((r) => r.doc) ? { files: seeded.filter((r) => r.doc).length } : {}) },
      startedAt: Date.now(),
      ...(list ? { list: true } : {}),
    });
    set(batchOpenAtom, true);
  },
);

/** The kept-draft notification of a collection. Its actions' `ref` is the
 *  collection. */
const draftNote = (corpus: Corpus) => `n-batch-draft:${corpus}`;

/** Resume a kept draft (`corpus`: another collection's, which the Library
 *  switches to first): the grid opens at once and its files are read back
 *  (after a reload, one permission prompt; the ones the browser cannot give
 *  back read "File missing" in their cells). */
export const resumeBatchAtom = atom(null, async (get, set, corpus?: Corpus) => {
  if (corpus && corpus !== get(dataSourceAtom)) {
    if (!get(batchDraftsAtom)[corpus]) return;
    set(switchDataSourceAtom, corpus as DataSource);
  }
  const d = get(batchDraftAtom);
  if (!d) return;
  set(notificationsAtom, (prev) => prev.filter((n) => n.id !== draftNote(d.corpus)));
  set(beaconOpenAtom, false);
  set(appViewAtom, "library");
  set(batchOpenAtom, true);
  const missing = [...get(stagedStatesAtom).values()].some((s) => s.state === "missing");
  if (!missing) return;
  set(batchRestoringAtom, true);
  try {
    await set(resumeStagedAtom);
  } finally {
    set(batchRestoringAtom, false);
  }
});

/** Close the grid. A draft with anything in it is kept, without asking, and
 *  the Beacon says where it is and offers Discard; an empty one goes. */
export const closeBatchAtom = atom(null, (get, set, { quiet = false }: { quiet?: boolean } = {}) => {
  set(batchOpenAtom, false);
  const d = get(batchDraftAtom);
  if (!d) return;
  const rows = d.rows.filter(rowHasContent);
  if (!rows.length) {
    set(discardStagedAtom, fileKeys(d.rows));
    set(batchDraftAtom, null);
    return;
  }
  set(pruneStagedAtom, allDraftKeys(get(batchDraftsAtom)));
  if (quiet) return;
  const staged = get(stagedStatesAtom);
  const keys = fileKeys(rows);
  const sending = keys.filter((k) => ["queued", "uploading"].includes(staged.get(k)?.state ?? "")).length;
  const held = `${plural(rows.length, "row")}${keys.length ? ` and ${plural(keys.length, "file")}` : ""}`;
  const note: Notification = {
    id: draftNote(d.corpus),
    kind: "info",
    title: d.list ? "Upload kept as a draft" : "Batch entry kept as a draft",
    detail: `${held} stay for this session.${sending ? ` ${plural(sending, "file")} ${sending === 1 ? "keeps" : "keep"} uploading.` : ""}`,
    note: d.list ? "Resume from Actions." : "Resume from the Create menu.",
    time: Date.now(),
    read: false,
    actions: [
      { label: "Resume", kind: "batch-resume", ref: d.corpus },
      { label: "Discard", kind: "batch-discard", ref: d.corpus },
    ],
  };
  set(notificationsAtom, (prev) => [note, ...prev.filter((n) => n.id !== draftNote(d.corpus))]);
});

/** Discard a draft (the shown collection's, or `corpus`'s): its rows go and
 *  its uploads are dropped. */
export const discardBatchAtom = atom(null, (get, set, corpus?: Corpus) => {
  const c = corpus ?? get(dataSourceAtom);
  const d = get(batchDraftsAtom)[c] ?? null;
  if (c === get(dataSourceAtom)) set(batchOpenAtom, false);
  if (!d) return;
  const rows = d.rows.filter(rowHasContent);
  const keys = fileKeys(d.rows);
  set(discardStagedAtom, keys);
  set(batchDraftForAtom, { corpus: c, draft: null });
  set(notificationsAtom, (prev) =>
    prev.map((n) =>
      n.id === draftNote(c)
        ? {
            id: `n-batch-discarded-${Date.now()}`,
            kind: "info" as const,
            title: "Batch draft discarded",
            detail: `${plural(rows.length, "row")}${keys.length ? ` and ${plural(keys.length, "file")}` : ""} were removed. Nothing was created from them.`,
            time: Date.now(),
            read: true,
          }
        : n,
    ),
  );
});
registerSettingsReset((set) => {
  set(batchOpenAtom, false);
  set(batchDraftsAtom, {});
  set(batchRecordsAtom, []);
});

/* ── Records ────────────────────────────────────────────────────────────── */

export interface BatchNotCreated {
  /** The row's number in its tab ("4"), with the template's name when the
   *  batch holds several ("Diligencia 4"). */
  row: string;
  property: string;
  message: string;
}

/** A run's facts, as the Activity log entry keeps them. */
export interface BatchLogDetail {
  id: string;
  source: string;
  entities: string;
  also: string;
  files: string;
  notCreated: BatchNotCreated[];
}

export interface BatchRecord {
  id: string;
  corpus: Corpus;
  at: number;
  source: BatchSource;
  /** Every entity the batch created, related ones included. */
  ids: string[];
  /** Rows by template name. */
  counts: [name: string, n: number][];
  incomplete: number;
  related: { id: string; title: string; typeName: string }[];
  values: { thesaurusId: string; thesaurusName: string; valueId: string; label: string }[];
  files: number;
  /** The rows as they were, returned to the draft by Undo. */
  rows: BatchRow[];
  /** When its Undo was used. */
  undone?: number;
}

export const batchRecordsAtom = atom<BatchRecord[]>([]);

/** Dev: the next Create fails whole (`window.__batch.fail()`), or the server
 *  refuses these row numbers (`window.__batch.refuse([2, 5])`). There is no
 *  server, so the error states have no other way to show. */
export const batchFailAtom = atom(false);
export const batchRefuseAtom = atom<number[]>([]);

export type BatchRunResult =
  | { ok: false; error: string }
  | { ok: true; created: number; batchId: string; line: string; left: number };

const relatedLine = (r: BatchRecord) =>
  r.related.length
    ? `Also created: ${byTemplateText(
        [...new Set(r.related.map((x) => x.typeName))].map((name) => [name, r.related.filter((x) => x.typeName === name).length]),
      )} (${r.related
        .slice(0, 2)
        .map((x) => x.title)
        .join(", ")}${r.related.length > 2 ? ` and ${r.related.length - 2} more` : ""}).`
    : "";
const valuesLine = (r: BatchRecord) =>
  r.values.length ? `${plural(r.values.length, "thesaurus value")} added (${r.values.slice(0, 3).map((v) => v.label).join(", ")}${r.values.length > 3 ? "…" : ""}).` : "";

/** Create what the draft's rows allow. */
export const runBatchAtom = atom(null, (get, set, { language, typeName }: { language: Language; typeName: (typeId: string) => string }): BatchRunResult => {
  const d = get(batchDraftAtom);
  if (!d) return { ok: false, error: "there is no batch to create" };
  if (get(batchFailAtom)) return { ok: false, error: "the server did not answer" };
  const corpus = d.corpus;
  const lookups = () =>
    gridLookups({
      corpus,
      language,
      thesauri: get(thesauriAtom(corpus)),
      bindings: get(thesaurusBindingsAtom(corpus)),
      entities: get(libraryEntitiesAtom),
      staged: get(stagedStatesAtom),
      typeName,
      rows: d.rows,
    });
  let L = lookups();
  const grids = new Map<string, TemplateGrid>();
  const gridOf = (typeId: string) => grids.get(typeId) ?? grids.set(typeId, templateGrid(corpus, typeId, language)).get(typeId)!;
  const firstOf = new Map<string, BatchRow>();
  for (const r of d.rows) if (!firstOf.has(r.typeId)) firstOf.set(r.typeId, r);
  const valueOf = (row: BatchRow) => (colId: string) =>
    (colId !== "title" && d.same[row.typeId]?.includes(colId) ? firstOf.get(row.typeId)?.cells[colId] : row.cells[colId]) ?? "";

  const refuse = new Set(get(batchRefuseAtom));
  const go: { row: BatchRow; n: number; incomplete: boolean }[] = [];
  const notCreated: BatchNotCreated[] = [];
  const refused = new Map<string, string>();
  // Rows are numbered within their template's tab, as the grid shows them.
  const seenOf = new Map<string, number>();
  const several = d.tabs.length > 1;
  d.rows.forEach((row) => {
    const grid = gridOf(row.typeId);
    const at = (seenOf.get(row.typeId) ?? 0) + 1;
    seenOf.set(row.typeId, at);
    const check = checkRow(row, grid, valueOf(row), L);
    if (!check.status) return;
    const n = several ? `${typeName(row.typeId)} ${at}` : String(at);
    if (check.status.kind === "fix") {
      const col = grid.columns.find((c) => c.id === check.firstBad);
      notCreated.push({ row: n, property: col?.label ?? "", message: capital(check.infos[check.firstBad!]?.message ?? "This row has a value to fix.") });
      return;
    }
    if (check.status.kind === "refused") {
      notCreated.push({ row: n, property: "", message: check.status.reason });
      return;
    }
    if (check.status.kind === "incomplete" && check.status.choice && !d.includeIncomplete) {
      notCreated.push({ row: n, property: check.status.missing[0] ?? "", message: "Left in the grid: a required value is missing and incomplete rows were not included." });
      return;
    }
    if (refuse.has(at)) {
      const reason = "The server refused this row.";
      refused.set(row.key, reason);
      notCreated.push({ row: n, property: "", message: reason });
      return;
    }
    go.push({ row, n: at, incomplete: check.status.kind === "incomplete" });
  });
  set(batchRefuseAtom, []);
  // A row whose relationship cell names another row of the batch links to
  // that row's entity, so it waits for that row: it is left in the grid while
  // the named row is not created in this run.
  for (let held = true; held; ) {
    held = false;
    const inRun = new Set(go.map((g) => g.row.key));
    for (const g of [...go]) {
      const grid = gridOf(g.row.typeId);
      const waits = grid.columns
        .filter((c): c is BatchColumn & { kind: "relation" } => c.kind === "relation")
        .flatMap((c) => relationParts(g.row, c, valueOf(g.row)(c.id), L).filter((p) => p.rowKey && !inRun.has(p.rowKey)).map((p) => ({ c, p })));
      if (!waits.length) continue;
      go.splice(go.indexOf(g), 1);
      const { c, p } = waits[0];
      notCreated.push({
        row: several ? `${typeName(g.row.typeId)} ${g.n}` : String(g.n),
        property: c.label,
        message: `Left in the grid: it links to ${typeName(c.targetTypeId)} row ${p.rowN} (“${p.text}”), which was not created in this run.`,
      });
      held = true;
    }
  }
  if (!go.length) {
    if (refused.size) set(batchDraftAtom, { ...d, rows: d.rows.map((r) => (refused.has(r.key) ? { ...r, refused: refused.get(r.key) } : r)) });
    return { ok: false, error: refused.size ? "the server refused every row" : "no row is ready" };
  }

  // A later run joins the draft's batch while that batch's Undo is current.
  const op = get(undoOpAtom);
  const joined = d.batchId && op?.kind === "uncreate" && op.batch === d.batchId ? get(batchRecordsAtom).find((r) => r.id === d.batchId && !r.undone) : undefined;
  const batchId = joined?.id ?? newBatchId();
  const ids = new Map(go.map((g) => [g.row.key, newEntityId()]));

  // 1. The thesaurus values the rows name that their thesauri lack.
  const values: BatchRecord["values"] = [];
  const addedValue = new Set<string>();
  // 2. The related entities the rows name that do not exist.
  const related: BatchRecord["related"] = [];
  const relatedId = new Map<string, string>();
  for (const { row } of go) {
    const grid = gridOf(row.typeId);
    const check = checkRow(row, grid, valueOf(row), L);
    for (const c of grid.columns)
      for (const item of check.infos[c.id]?.news ?? []) {
        const key = `${item.groupId}|${foldLabel(item.label)}`;
        if (item.kind === "value") {
          if (!item.groupId || addedValue.has(key)) continue;
          addedValue.add(key);
          const v = set(addThesaurusValueAtom, { corpus, thesaurusId: item.groupId, label: item.label });
          if (v.id) values.push({ thesaurusId: item.groupId, thesaurusName: item.groupName, valueId: v.id, label: v.label });
        } else if (!relatedId.has(key)) {
          const made = set(createEntityAtom, {
            corpus,
            typeId: item.groupId,
            title: item.label,
            source: { kind: "reference", fromEntityId: ids.get(row.key)! },
            batch: { id: batchId, size: go.length },
          });
          relatedId.set(key, made.id);
          related.push({ id: made.id, title: item.label, typeName: item.groupName });
        }
      }
  }
  // The thesauri and the library now hold them: the rows resolve against that.
  L = lookups();

  const entries = go.map(({ row, n }) => {
    const grid = gridOf(row.typeId);
    const get_ = valueOf(row);
    const relationIds = (col: BatchColumn & { kind: "relation" }) =>
      relationParts(row, col, get_(col.id), L)
        .map((p) => p.id ?? (p.rowKey ? ids.get(p.rowKey) : undefined) ?? relatedId.get(`${col.targetTypeId}|${foldLabel(p.text)}`))
        .filter((x): x is string => !!x);
    const fieldsByLang = rowFields(row, grid, get_, L, relationIds);
    const id = ids.get(row.key)!;
    const entity: Entity = {
      id,
      title: get_("title").trim(),
      typeId: row.typeId,
      createdAt: today(),
      published: false,
      intake: intakeNow(get, row.origin === "file" && row.doc ? { kind: "upload", filename: row.doc.name } : { kind: "batch", row: n }, { id: batchId, size: go.length }),
    };
    if (corpus !== "mock") {
      const fields = adapterFieldsOf((fieldsByLang[language] ?? []).filter((f): f is MetadataField => f.type !== "relationship"));
      entity.fields = fields;
      entity.searchFields = fields;
    }
    return { entity, record: buildRecord({ id, typeId: row.typeId, fieldsByLang: fieldsByLang as Record<Language, MetadataField[]> }) };
  });
  // Newest first in the Library, so the rows are reversed on the way in and
  // read in the grid's order.
  set(createEntitiesAtom, { corpus, entries: [...entries].reverse() });
  let files = 0;
  for (const { row } of go) {
    const list = [
      ...(row.doc ? [{ key: row.doc.key, role: row.doc.kind === "pdf" ? ("document" as const) : ("supporting" as const) }] : []),
      ...(row.files ?? []).map((f) => ({ key: f.key, role: "supporting" as const })),
    ];
    if (list.length) files += set(bindStagedAtom, { corpus, entityId: ids.get(row.key)!, files: list });
  }
  // The open tab's template leads the collection's recents.
  for (const t of [...new Set(go.map((g) => g.row.typeId))].filter((t) => t !== d.active)) leadRecents(set, corpus, t);
  if (go.some((g) => g.row.typeId === d.active)) leadRecents(set, corpus, d.active);
  const created = [...ids.values(), ...related.map((r) => r.id)];
  const ref = set(recordCreatedUndoAtom, { corpus, ids: created, batch: batchId });

  const gone = new Set(go.map((g) => g.row.key));
  const kept = d.rows.filter((r) => !gone.has(r.key)).map((r) => (refused.has(r.key) ? { ...r, refused: refused.get(r.key) } : r));
  const left = kept.filter(rowHasContent).length;

  const countOf = (rows: BatchRow[]): [string, number][] => [...new Set(rows.map((r) => r.typeId))].map((t) => [typeName(t), rows.filter((r) => r.typeId === t).length]);
  const allRows = [...(joined?.rows ?? []), ...go.map((g) => g.row)];
  const record: BatchRecord = {
    id: batchId,
    corpus,
    at: joined?.at ?? Date.now(),
    source: d.source,
    ids: [...(joined?.ids ?? []), ...created],
    counts: countOf(allRows),
    incomplete: (joined?.incomplete ?? 0) + go.filter((g) => g.incomplete).length,
    related: [...(joined?.related ?? []), ...related],
    values: [...(joined?.values ?? []), ...values],
    files: (joined?.files ?? 0) + files,
    rows: allRows,
  };
  set(batchRecordsAtom, (prev) => [record, ...prev.filter((r) => r.id !== batchId)]);

  const n = allRows.length;
  const detail = [
    `${byTemplateText(record.counts)}, ${sourceText(record.source)}.`,
    record.incomplete ? `${record.incomplete.toLocaleString()} ${record.incomplete === 1 ? "is" : "are"} Incomplete.` : "",
    relatedLine(record),
    valuesLine(record),
    left ? `${plural(left, "row")} ${left === 1 ? "is" : "are"} still in ${d.list ? "the upload" : "batch entry"}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  set(notificationsAtom, (prev) => [
    {
      id: `n-${batchId}`,
      kind: "success",
      title: `${plural(n, "entity", "entities")} created`,
      detail,
      note: `Undo removes ${n === 1 && !record.related.length ? "it" : "all of them"}. It works until one is edited, linked or published.`,
      time: Date.now(),
      read: false,
      actions: [
        { label: "Show them", kind: "batch-show", ref: batchId },
        { label: "Undo", kind: "undo", ref },
      ],
    },
    ...prev.filter((x) => x.id !== `n-${batchId}`),
  ]);
  const runCounts = countOf(go.map((g) => g.row));
  set(appendActivityAtom, {
    method: "CREATE",
    summary: `Batch entry: ${plural(go.length, "entity", "entities")} created ${sourceText(d.source)}`,
    domain: "batch",
    targetId: batchId,
    scope: corpus,
    batch: {
      id: batchId,
      source: capital(sourceText(d.source).replace(/^from /, "")),
      entities: `${byTemplateText(runCounts)}${go.some((g) => g.incomplete) ? ` (${go.filter((g) => g.incomplete).length} Incomplete)` : ""}`,
      also:
        [
          related.length ? `${plural(related.length, "related entity", "related entities")}: ${related.map((r) => `${r.title} (${r.typeName})`).join(", ")}.` : "",
          values.length ? `${plural(values.length, "thesaurus value")}: ${values.map((v) => `${v.label} (${v.thesaurusName})`).join(", ")}.` : "",
        ]
          .filter(Boolean)
          .join(" ") || "Nothing else.",
      files: files ? `${plural(files, "file")} attached` : "None",
      notCreated,
    },
  });

  const others = Object.fromEntries(Object.entries(get(batchDraftsAtom)).filter(([c]) => c !== corpus)) as Drafts;
  set(pruneStagedAtom, [...fileKeys(kept), ...allDraftKeys(others)]);
  // The rows created leave the draft; a tab with none left goes.
  const tabs = d.tabs.filter((t) => t === d.active || kept.some((r) => r.typeId === t && rowHasContent(r)));
  if (!left) {
    set(batchDraftAtom, null);
    set(notificationsAtom, (prev) => prev.filter((x) => x.id !== draftNote(corpus)));
  } else set(batchDraftAtom, { ...d, rows: kept, tabs, batchId });
  return {
    ok: true,
    created: go.length,
    batchId,
    left,
    line: `${plural(go.length, "entity", "entities")} created as ${byTemplateText(runCounts).replace(/\d[\d,.]* /g, "")}.${left ? ` ${plural(left, "row")} ${left === 1 ? "is" : "are"} left to fix.` : ""}`,
  };
});

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** After a batch's Undo took its entities back (`undoAtom`): the thesaurus
 *  values the run added go too, its rows return to the draft (their files
 *  went with the entities, so the cells ask for them again), the
 *  notification becomes "Batch undone" and the log gets a DELETE entry. */
export const batchUndoneAtom = atom(null, (get, set, batchId: string) => {
  const record = get(batchRecordsAtom).find((r) => r.id === batchId);
  if (!record || record.undone) return;
  const corpus = record.corpus;
  // A value an entity outside the batch now holds stays: removing it would
  // leave that entity pointing at nothing. Only the session's records can
  // hold a value the run added.
  const layer = get(libraryEntityOverlayAtom)[corpus];
  const batchIds = new Set(record.ids);
  const gone = new Set(layer.deleted);
  const used = new Set<string>();
  for (const [id, rec] of Object.entries(layer.records)) {
    if (batchIds.has(id) || gone.has(id)) continue;
    for (const fields of Object.values(rec.metadata ?? {}))
      for (const f of fields ?? []) if (f.type !== "relationship") for (const v of (f as MetadataField).valueIds ?? []) used.add(v);
  }
  const keptValues = record.values.filter((v) => used.has(v.valueId));
  const removedValues = record.values.filter((v) => !used.has(v.valueId));
  const byThesaurus = new Map<string, Set<string>>();
  for (const v of removedValues) byThesaurus.set(v.thesaurusId, (byThesaurus.get(v.thesaurusId) ?? new Set()).add(v.valueId));
  for (const [id, gone] of byThesaurus) {
    const t = get(thesauriAtom(corpus)).find((x) => x.id === id);
    if (t) set(saveThesaurusAtom, { corpus, id, name: t.name, values: t.values.filter((v) => !gone.has(v.id)) });
  }
  set(batchRecordsAtom, (prev) => prev.map((r) => (r.id === batchId ? { ...r, undone: Date.now() } : r)));
  // The rows return to their own collection's draft, before what it holds.
  const d = get(batchDraftsAtom)[corpus] ?? null;
  const rows = record.rows.map((r) => ({ ...r, refused: undefined }));
  const held = d ? d.rows.filter(rowHasContent) : [];
  const back = Math.max(0, Math.min(rows.length, BATCH_MAX_ROWS - held.length));
  if (d)
    set(batchDraftForAtom, {
      corpus,
      draft: { ...d, rows: [...rows.slice(0, back), ...held], tabs: [...new Set([...d.tabs, ...rows.map((r) => r.typeId)])], batchId: undefined },
    });
  else
    set(batchDraftForAtom, {
      corpus,
      draft: {
      corpus,
      rows,
      tabs: [...new Set(rows.map((r) => r.typeId))],
      active: rows[0]?.typeId ?? "",
      same: {},
      includeIncomplete: true,
      preview: false,
      source: record.source,
      startedAt: Date.now(),
      },
    });
  set(libraryStatusFiltersAtom, (prev) => {
    if (!prev[`batch:${batchId}`]) return prev;
    const next = { ...prev };
    delete next[`batch:${batchId}`];
    return next;
  });
  const what = `${byTemplateText(record.counts)} ${sourceText(record.source)}`;
  const n = record.rows.length;
  set(notificationsAtom, (prev) =>
    prev.map((x) =>
      x.id === `n-${batchId}`
        ? {
            id: x.id,
            kind: "info" as const,
            title: "Batch undone",
            detail: `${what} ${n === 1 ? "was" : "were"} removed${record.files ? `, with ${record.files === 1 ? "its file" : `their ${record.files.toLocaleString()} files`}` : ""}.${
              record.related.length || removedValues.length
                ? ` Also removed: ${[
                    record.related.length ? plural(record.related.length, "related entity", "related entities") : "",
                    removedValues.length ? plural(removedValues.length, "thesaurus value") : "",
                  ]
                    .filter(Boolean)
                    .join(" and ")}.`
                : ""
            }${
              keptValues.length
                ? ` Kept: ${plural(keptValues.length, "thesaurus value")} (${keptValues.map((v) => v.label).join(", ")}), used by ${
                    keptValues.length === 1 ? "an entity" : "entities"
                  } outside the batch.`
                : ""
            }`,
            note:
              back === rows.length
                ? "Its rows are back in batch entry."
                : back
                  ? `${plural(back, "row")} of ${rows.length.toLocaleString()} ${back === 1 ? "is" : "are"} back in batch entry; the draft holds ${BATCH_MAX_ROWS.toLocaleString()} rows at most.`
                  : `Its rows could not return: the draft already holds ${BATCH_MAX_ROWS.toLocaleString()} rows.`,
            time: x.time,
            read: true,
            actions: back ? [{ label: "Resume", kind: "batch-resume" as const, ref: corpus }] : [],
          }
        : x,
    ),
  );
  set(appendActivityAtom, { method: "DELETE", summary: `Batch undone: ${what} removed`, domain: "batch", targetId: batchId, scope: corpus });
});

/** Show them: the Library on the batch, through the Status facet's Batch
 *  value. Other filters and the search are cleared, since they could hide
 *  part of it. The grid closes and keeps its draft. */
export const showBatchAtom = atom(null, (get, set, batchId: string) => {
  set(beaconOpenAtom, false);
  if (get(batchOpenAtom)) set(closeBatchAtom, { quiet: true });
  set(appViewAtom, "library");
  set(clearLibraryFiltersAtom);
  set(libraryStatusFiltersAtom, { [`batch:${batchId}`]: true });
});

/** The batches the Status facet lists for the collection shown: the session's
 *  runs that were not undone, newest first. */
export const libraryBatchesAtom = atom((get) => {
  const corpus = get(dataSourceAtom);
  return get(batchRecordsAtom)
    .filter((r) => r.corpus === corpus && !r.undone)
    .map((r) => ({ id: r.id, label: batchLabel(r.at) }));
});
