import { useEffect } from "react";
import { atom, useStore } from "jotai";
import type { Language } from "./language";
import { appendActivityAtom } from "./activityLog";
import { corpusEntitiesAtom, dataSourceAtom, libraryEntitiesAtom, type DataSource } from "./dataSource";
import {
  createEntitiesAtom,
  createEntityAtom,
  intakeNow,
  libraryEntityOverlayAtom,
  leadRecents,
  newBatchId,
  newEntityId,
  patchEntitiesAtom,
  recordCreatedUndoAtom,
  undoStackAtom,
} from "./entityChanges";
import { bindStagedAtom, discardStagedAtom, pruneStagedAtom, resumeStagedAtom, stagedStatesAtom } from "./fileUploads";
import { clearLibraryFiltersAtom, libraryStatusFiltersAtom, switchDataSourceAtom } from "./library";
import { appViewAtom } from "./navigation";
import { beaconOpenAtom, notificationsAtom, type Notification } from "./notifications";
import { registerSettingsReset } from "./settingsReset";
import { addThesaurusValueAtom, saveThesaurusAtom, thesauriAtom, thesaurusBindingsAtom } from "./thesauri";
import { overlayRecord, type Corpus } from "../data/entityChanges";
import type { Entity } from "../data/entities";
import type { MetadataField } from "../data/metadata";
import {
  BATCH_MAX_ROWS,
  batchLabel,
  byTemplateText,
  checkRow,
  gridLookups,
  plural,
  relationParts,
  rowFields,
  rowSource,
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
import { planRun, relatedFirst } from "../utils/relatedRows";

export { BATCH_MAX_ROWS };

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
 *  the same draft joins that record while its Undo is still on the
 *  stack. */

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

export const rowHasContent = (r: BatchRow) => !!r.doc || !!r.files?.length || Object.values(r.cells).some((v) => v.trim());
/** A row the phone's list sheet shows and creates: one made from a file.
 *  Rows typed or imported in the grid wait for a wider screen. */
export const listedRow = (r: BatchRow) => r.origin === "file";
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
  return { rows: rows.length, files, list: !!d.list, listed: rows.filter(listedRow).length, hint: `${plural(rows.length, "row")}${files ? `, ${plural(files, "file")}` : ""}` };
});

export const BATCH_START_ROWS = 10;

/** How many more rows the collection's kept draft takes (a new draft: all). */
export const batchRoomAtom = atom((get) => BATCH_MAX_ROWS - (get(batchDraftAtom)?.rows.filter(rowHasContent).length ?? 0));

type SeedRow = BatchSeedRow & Pick<BatchRow, "doc" | "files" | "src" | "asNew" | "wanted" | "titles">;

/** Open the grid. With a draft waiting for this collection, that draft opens
 *  (nothing typed is replaced), and `rows` a caller hands (Upload with
 *  several files, already staged; an import's rows) are added after its
 *  own, on their template's tab. Otherwise a new draft on `typeId`, holding
 *  those rows or ten empty ones. Returns how many rows were added and
 *  whether they joined a kept draft. */
export const openBatchAtom = atom(
  null,
  (get, set, { typeId, rows, source, list }: { typeId: string; rows?: SeedRow[]; source?: BatchSource; list?: boolean }): { added: number; joined: boolean } => {
    const corpus = get(dataSourceAtom);
    // This collection's draft; another collection's stays as it is.
    const kept = get(batchDraftAtom);
    const keptRows = kept?.rows.filter(rowHasContent) ?? [];
    const seeded = (rows ?? []).slice(0, Math.max(0, get(batchRoomAtom))).map((r) =>
      newBatchRow(r.typeId ?? typeId, {
        origin: r.origin ?? (r.doc ? "file" : "import"),
        cells: { ...(r.cells ?? {}), ...(r.title ? { title: r.title } : {}) },
        ...(r.doc ? { doc: r.doc } : {}),
        ...(r.files?.length ? { files: r.files } : {}),
        ...(r.src ? { src: r.src } : {}),
        ...(r.asNew ? { asNew: r.asNew } : {}),
        ...(r.wanted ? { wanted: r.wanted } : {}),
        ...(r.titles ? { titles: r.titles } : {}),
      }),
    );
    const given: BatchSource = source ?? { kind: seeded.some((r) => r.doc) ? "files" : seeded.length ? "import" : "typed", ...(seeded.some((r) => r.doc) ? { files: seeded.filter((r) => r.doc).length } : {}) };
    set(notificationsAtom, (prev) => prev.filter((n) => n.id !== draftNote(corpus)));
    if (kept && keptRows.length) {
      // Rows handed in (Upload, an import) join the kept draft after its
      // rows: nothing typed is replaced.
      if (seeded.length)
        set(batchDraftAtom, {
          ...kept,
          rows: [...keptRows, ...seeded],
          tabs: [...new Set([...kept.tabs, ...seeded.map((r) => r.typeId)])],
          active: seeded[0].typeId,
          // Each row keeps where it came from; the batch is named for the
          // first source that is not typing.
          source: kept.source.kind === "typed" ? given : kept.source.kind === "files" && given.kind === "files" ? { kind: "files", files: (kept.source.files ?? 0) + (given.files ?? 0) } : kept.source,
          ...(kept.list && !list ? { list: undefined } : {}),
        });
      void set(resumeBatchAtom);
      return { added: seeded.length, joined: true };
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
      source: given,
      startedAt: Date.now(),
      ...(list ? { list: true } : {}),
    });
    set(appViewAtom, "library");
    set(batchOpenAtom, true);
    return { added: seeded.length, joined: false };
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
  const note = keptDraftNote(d, rows, get(stagedStatesAtom), { time: Date.now(), read: false });
  set(notificationsAtom, (prev) => [note, ...prev.filter((n) => n.id !== draftNote(d.corpus))]);
});

/** The Beacon's "kept as a draft" notification for a draft and its rows with
 *  content. */
function keptDraftNote(
  d: BatchDraft,
  rows: BatchRow[],
  staged: Map<string, { state: string }>,
  { time, read }: { time: number; read: boolean },
): Notification {
  const keys = fileKeys(rows);
  const sending = keys.filter((k) => ["queued", "uploading"].includes(staged.get(k)?.state ?? "")).length;
  const held = `${plural(rows.length, "row")}${keys.length ? ` and ${plural(keys.length, "file")}` : ""}`;
  // "1 row stays", "1 row and 1 file stay".
  const stay = rows.length + keys.length === 1 ? "stays" : "stay";
  return {
    id: draftNote(d.corpus),
    kind: "info",
    title: d.list ? "Upload kept as a draft" : "Batch entry kept as a draft",
    detail: `${held} ${stay} for this session.${sending ? ` ${plural(sending, "file")} ${sending === 1 ? "keeps" : "keep"} uploading.` : ""}`,
    time,
    read,
    actions: [
      { label: "Resume", kind: "batch-resume", ref: d.corpus },
      { label: "Discard", kind: "batch-discard", ref: d.corpus },
    ],
  };
}

/* The notifications are not kept across a reload; the drafts are. What the
   reader saw of each draft's note (when it came, whether it was read) is kept
   beside the drafts, so the note a reload brings back is the one they had. */
const NOTES_KEY = "uwazi:batch:draft-notes";
type NoteSeen = { time: number; read: boolean };
function loadNotesSeen(): Partial<Record<Corpus, NoteSeen>> {
  try {
    const raw = JSON.parse(sessionStorage.getItem(NOTES_KEY) ?? "null") as Record<string, Partial<NoteSeen>> | null;
    if (!raw || typeof raw !== "object") return {};
    return Object.fromEntries(
      Object.entries(raw).filter(([, v]) => typeof v?.time === "number" && typeof v?.read === "boolean"),
    ) as Partial<Record<Corpus, NoteSeen>>;
  } catch {
    return {};
  }
}

/** On load, every collection whose kept draft has rows gets its "kept as a
 *  draft" notification back, unless it is already there; then the notes'
 *  time and read state follow the reader into sessionStorage. Mounted once,
 *  by `App`. */
export function useBatchDraftNotes() {
  const store = useStore();
  useEffect(() => {
    const seen = loadNotesSeen();
    const drafts = store.get(batchDraftsAtom);
    const staged = store.get(stagedStatesAtom);
    const have = new Set(store.get(notificationsAtom).map((n) => n.id));
    const restored: Notification[] = [];
    for (const d of Object.values(drafts)) {
      if (!d || have.has(draftNote(d.corpus))) continue;
      const rows = d.rows.filter(rowHasContent);
      if (!rows.length) continue;
      restored.push(keptDraftNote(d, rows, staged, seen[d.corpus] ?? { time: d.startedAt, read: false }));
    }
    if (restored.length) store.set(notificationsAtom, (prev) => [...restored, ...prev]);

    // A note dismissed or cleared keeps what was last seen of it; a draft that
    // is gone takes its entry with it.
    const save = () => {
      const now = store.get(batchDraftsAtom);
      const next: Partial<Record<Corpus, NoteSeen>> = {};
      for (const [c, v] of Object.entries(loadNotesSeen()) as [Corpus, NoteSeen][]) if (now[c]) next[c] = v;
      const notes = store.get(notificationsAtom);
      for (const c of Object.keys(now) as Corpus[]) {
        const n = notes.find((x) => x.id === draftNote(c));
        if (n) next[c] = { time: n.time, read: n.read };
      }
      try {
        sessionStorage.setItem(NOTES_KEY, JSON.stringify(next));
      } catch {
        // Storage blocked or full: a reload brings the note back unread.
      }
    };
    save();
    const offNotes = store.sub(notificationsAtom, save);
    const offDrafts = store.sub(batchDraftsAtom, save);
    return () => {
      offNotes();
      offDrafts();
    };
  }, [store]);
}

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
  /** Entities an import's `id` column updated: not created, so its Undo
   *  leaves them as they are now. */
  updated?: number;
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
  /** `created`: the rows' entities; `related`: the related entities created
   *  with them; `left`: rows kept, `fix` of them to fix. */
  | { ok: true; created: number; related: number; batchId: string; line: string; left: number; fix: number };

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

export interface CommitOut {
  /** The entity each row became or updated, by row key. */
  ids: Map<string, string>;
  /** New entities, related ones included. */
  created: string[];
  updated: string[];
  related: BatchRecord["related"];
  values: BatchRecord["values"];
  files: number;
}

/** Write rows that passed their checks: the thesaurus values and related
 *  entities they name first (a title with no row of its own; in the grid,
 *  the related rows it added, `utils/relatedRows.ts`), then one entity per
 *  row (or, for a row whose id names an entity of its template, that
 *  entity's values replaced), then their files. The one write behind Create in the grid and every chunk of
 *  a background import. Records no undo and says nothing: the caller does. */
export const commitRowsAtom = atom(
  null,
  (
    get,
    set,
    {
      corpus,
      language,
      typeName,
      go,
      valueOf,
      batchId,
      size,
      rows,
      rowIds,
    }: {
      corpus: Corpus;
      language: Language;
      typeName: (typeId: string) => string;
      go: { row: BatchRow; n: number }[];
      valueOf: (row: BatchRow) => (colId: string) => string;
      batchId: string;
      size: number;
      /** The batch's rows, when a relationship cell may name one of them
       *  (the grid): such a cell links to the entity that row becomes, which
       *  the caller has put in `go`. */
      rows?: BatchRow[];
      /** The entity each of `rows` becomes, decided before it is written (a
       *  background import, whose rows link across chunks). */
      rowIds?: Map<string, string>;
    },
  ): CommitOut => {
    const lookups = () =>
      gridLookups({
        corpus,
        language,
        thesauri: get(thesauriAtom(corpus)),
        bindings: get(thesaurusBindingsAtom(corpus)),
        // The rows' collection, which a background import's may not be the
        // one shown.
        entities: get(corpusEntitiesAtom(corpus)),
        staged: get(stagedStatesAtom),
        typeName,
        rows,
      });
    let L = lookups();
    const grids = new Map<string, TemplateGrid>();
    const gridOf = (typeId: string) => grids.get(typeId) ?? grids.set(typeId, templateGrid(corpus, typeId, language)).get(typeId)!;
    const updates = new Map<string, string>();
    const ids = new Map<string, string>();
    const checks = new Map(go.map(({ row }) => [row.key, checkRow(row, gridOf(row.typeId), valueOf(row), L, false)]));
    for (const { row } of go) {
      const update = checks.get(row.key)!.update;
      if (update) updates.set(row.key, update.id);
      ids.set(row.key, update?.id ?? rowIds?.get(row.key) ?? newEntityId());
    }

    // 1. The thesaurus values the rows name that their thesauri lack.
    const values: BatchRecord["values"] = [];
    const addedValue = new Set<string>();
    // 2. The related entities the rows name that do not exist.
    const related: BatchRecord["related"] = [];
    const relatedId = new Map<string, string>();
    for (const { row } of go) {
      const grid = gridOf(row.typeId);
      const check = checks.get(row.key)!;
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
              batch: { id: batchId, size },
            });
            relatedId.set(key, made.id);
            related.push({ id: made.id, title: item.label, typeName: item.groupName });
          }
        }
    }
    // The thesauri and the library now hold them: the rows resolve against that.
    if (values.length || related.length) L = lookups();

    // The grid's related rows are written first: the rows that name them
    // link to entities that already exist.
    const built = relatedFirst(go).map(({ row, n }) => {
      const grid = gridOf(row.typeId);
      const get_ = valueOf(row);
      const relationIds = (col: BatchColumn & { kind: "relation" }) =>
        relationParts(row, col, get_(col.id), L, false)
          .map((p) => p.id ?? (p.rowKey ? (ids.get(p.rowKey) ?? rowIds?.get(p.rowKey)) : undefined) ?? relatedId.get(`${col.targetTypeId}|${foldLabel(p.text)}`))
          .filter((x): x is string => !!x);
      const anyByLang = rowFields(row, grid, get_, L, relationIds);
      const fieldsByLang = anyByLang as Record<Language, MetadataField[]>;
      const id = ids.get(row.key)!;
      const fields = corpus === "mock" ? null : adapterFieldsOf((anyByLang[language] ?? []).filter((f): f is MetadataField => f.type !== "relationship"));
      return { row, n, id, title: get_("title").trim(), fieldsByLang, fields };
    });
    const entryOf = ({ row, n, id, title, fieldsByLang, fields }: (typeof built)[number]) => {
      const entity: Entity = { id, title, typeId: row.typeId, createdAt: today(), published: false, intake: intakeNow(get, rowSource(row, n), { id: batchId, size }) };
      if (fields) {
        entity.fields = fields;
        entity.searchFields = fields;
      }
      return { entity, record: buildRecord({ id, typeId: row.typeId, fieldsByLang }) };
    };
    const relatedEntries = built.filter((b) => !updates.has(b.row.key) && b.row.related).map(entryOf);
    const rowEntries = built.filter((b) => !updates.has(b.row.key) && !b.row.related).map(entryOf);
    // Newest first in the Library, so the rows are reversed on the way in and
    // read in the grid's order.
    for (const list of [relatedEntries, rowEntries]) if (list.length) set(createEntitiesAtom, { corpus, entries: [...list].reverse() });
    for (const e of relatedEntries) related.push({ id: e.entity.id, title: e.entity.title, typeName: typeName(e.entity.typeId) });
    // An updated entity's values are the row's: what it held is reset first
    // (Uwazi's `id` column). Its files and its place in the Library stay.
    const changed = built.filter((b) => updates.has(b.row.key));
    if (changed.length)
      set(patchEntitiesAtom, {
        corpus,
        patches: Object.fromEntries(changed.map((b) => [b.id, { title: b.title, ...(b.fields ? { fields: b.fields, searchFields: b.fields } : {}) }])),
        records: Object.fromEntries(changed.map((b) => [b.id, { ...overlayRecord(b.id), typeId: b.row.typeId, metadata: b.fieldsByLang }])),
      });
    let files = 0;
    for (const { row } of go) {
      const list = [
        ...(row.doc ? [{ key: row.doc.key, role: row.doc.kind === "pdf" ? ("document" as const) : ("supporting" as const) }] : []),
        ...(row.files ?? []).map((f) => ({ key: f.key, role: "supporting" as const })),
      ];
      if (list.length) files += set(bindStagedAtom, { corpus, entityId: ids.get(row.key)!, files: list });
    }
    return { ids, created: [...rowEntries.map((e) => e.entity.id), ...related.map((r) => r.id)], updated: [...updates.values()], related, values, files };
  },
);

/** Create what the draft's rows allow. `only: "listed"`: the phone's list
 *  sheet creates the file rows it lists, and every other row stays in the
 *  draft as it is. */
export const runBatchAtom = atom(null, (get, set, { language, typeName, only }: { language: Language; typeName: (typeId: string) => string; only?: "listed" }): BatchRunResult => {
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
  const L = lookups();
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
  /** Rows left because a value is to fix (or the server refused them). */
  const toFix = new Set<string>();
  // Rows are numbered within their template's tab, as the grid shows them.
  const seenOf = new Map<string, number>();
  const several = d.tabs.length > 1;
  d.rows.forEach((row) => {
    const grid = gridOf(row.typeId);
    const at = (seenOf.get(row.typeId) ?? 0) + 1;
    seenOf.set(row.typeId, at);
    // A related row goes with the listed rows that name it (it is dropped
    // below when none of them is created).
    if (only === "listed" && !listedRow(row) && !row.related) return;
    const check = checkRow(row, grid, valueOf(row), L, false);
    if (!check.status) return;
    const n = several ? `${typeName(row.typeId)} ${at}` : String(at);
    if (check.status.kind === "fix") {
      const col = grid.columns.find((c) => c.id === check.firstBad);
      notCreated.push({ row: n, property: col?.label ?? "", message: capital(check.infos[check.firstBad!]?.message ?? "This row has a value to fix.") });
      toFix.add(row.key);
      return;
    }
    if (check.status.kind === "refused") {
      notCreated.push({ row: n, property: "", message: check.status.reason });
      toFix.add(row.key);
      return;
    }
    if (check.status.kind === "incomplete" && check.status.choice && !d.includeIncomplete) {
      notCreated.push({ row: n, property: check.status.missing[0] ?? "", message: "Left in the grid: a required value is missing and incomplete rows were not included." });
      return;
    }
    if (refuse.has(at)) {
      const reason = "The server refused this row.";
      refused.set(row.key, reason);
      toFix.add(row.key);
      notCreated.push({ row: n, property: "", message: reason });
      return;
    }
    go.push({ row, n: at, incomplete: check.status.kind === "incomplete" });
  });
  set(batchRefuseAtom, []);
  // A row whose relationship cell names another row of the batch links to
  // that row's entity, so it waits for that row: it is left in the grid while
  // the named row is not created in this run. A related row the grid added
  // goes with a row that names it: one that no row of this run names is left
  // in the grid with them (`planRun`).
  const plan = planRun(go, (row) =>
    gridOf(row.typeId)
      .columns.filter((c): c is BatchColumn & { kind: "relation" } => c.kind === "relation")
      .flatMap((c) => relationParts(row, c, valueOf(row)(c.id), L).flatMap((p) => (p.rowKey ? [{ key: p.rowKey, c, p }] : []))),
  );
  go.splice(0, go.length, ...plan.go);
  for (const { item: g, waits } of plan.held)
    notCreated.push({
      row: several ? `${typeName(g.row.typeId)} ${g.n}` : String(g.n),
      property: waits?.c.label ?? "",
      message: waits
        ? `Left in the grid: it links to ${typeName(waits.c.targetTypeId)} row ${waits.p.rowN} (“${waits.p.text}”), which was not created in this run.`
        : "Left in the grid: a new related entity, and no row created in this run names it.",
    });
  if (!go.length) {
    if (refused.size) set(batchDraftAtom, { ...d, rows: d.rows.map((r) => (refused.has(r.key) ? { ...r, refused: refused.get(r.key) } : r)) });
    return { ok: false, error: refused.size ? "the server refused every row" : "no row is ready" };
  }

  // A later run joins the draft's batch while that batch's Undo is on the stack.
  const onStack = !!d.batchId && get(undoStackAtom).some((o) => o.kind === "uncreate" && o.batch === d.batchId);
  const joined = onStack ? get(batchRecordsAtom).find((r) => r.id === d.batchId && !r.undone) : undefined;
  const batchId = joined?.id ?? newBatchId();
  const out = set(commitRowsAtom, { corpus, language, typeName, go, valueOf, batchId, size: go.length, rows: d.rows });
  const { related, values, files } = out;
  // The open tab's template leads the collection's recents.
  for (const t of [...new Set(go.map((g) => g.row.typeId))].filter((t) => t !== d.active)) leadRecents(set, corpus, t);
  if (go.some((g) => g.row.typeId === d.active)) leadRecents(set, corpus, d.active);
  const ref = set(recordCreatedUndoAtom, { corpus, ids: out.created, batch: batchId, updated: out.updated });

  const gone = new Set(go.map((g) => g.row.key));
  const kept = d.rows.filter((r) => !gone.has(r.key)).map((r) => (refused.has(r.key) ? { ...r, refused: refused.get(r.key) } : r));
  const left = kept.filter(rowHasContent).length;
  const fixLeft = kept.filter((r) => toFix.has(r.key) && rowHasContent(r)).length;
  const otherLeft = left - fixLeft;

  const countOf = (rows: BatchRow[]): [string, number][] => [...new Set(rows.map((r) => r.typeId))].map((t) => [typeName(t), rows.filter((r) => r.typeId === t).length]);
  const allRows = [...(joined?.rows ?? []), ...go.map((g) => g.row)];
  // Counts are of entities created: a row that updated an entity is counted
  // as an update, the same in the grid's line, the notification and the log.
  const updatedIds = new Set(out.updated);
  // Related rows are counted as related entities ("Also created"), as a
  // related entity named by title has always been.
  const made = go.filter((g) => !g.row.related && !updatedIds.has(out.ids.get(g.row.key) ?? ""));
  const relatedIncomplete = go.filter((g) => g.row.related && g.incomplete).length;
  const runCounts = countOf(made.map((g) => g.row));
  const counts = [...(joined?.counts ?? [])];
  for (const [name, k] of runCounts) {
    const at = counts.findIndex(([x]) => x === name);
    if (at < 0) counts.push([name, k]);
    else counts[at] = [name, counts[at][1] + k];
  }
  const updatedLine = out.updated.length ? `${plural(out.updated.length, "entity", "entities")} updated` : "";
  const record: BatchRecord = {
    id: batchId,
    corpus,
    at: joined?.at ?? Date.now(),
    source: d.source,
    ids: [...(joined?.ids ?? []), ...out.created],
    ...((joined?.updated ?? 0) + out.updated.length ? { updated: (joined?.updated ?? 0) + out.updated.length } : {}),
    counts,
    // Every entity created counts, related ones included: the headline, its
    // incomplete count and "Show incomplete" (the batch's records) read one set.
    incomplete: (joined?.incomplete ?? 0) + go.filter((g) => g.incomplete && !updatedIds.has(out.ids.get(g.row.key) ?? "")).length,
    related: [...(joined?.related ?? []), ...related],
    values: [...(joined?.values ?? []), ...values],
    files: (joined?.files ?? 0) + files,
    rows: allRows,
  };
  set(batchRecordsAtom, (prev) => [record, ...prev.filter((r) => r.id !== batchId)]);

  const n = record.ids.length;
  const detail = [
    `${byTemplateText(record.counts) || "None created"}, ${sourceText(record.source)}.`,
    record.updated ? `${plural(record.updated, "row")} updated an existing entity.` : "",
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
      // "13 created, 2 incomplete": the count to act on sits in the title,
      // beside the action that lists them.
      title: record.incomplete
        ? `${n.toLocaleString()} created, ${record.incomplete.toLocaleString()} incomplete`
        : n || !record.updated
          ? `${plural(n, "entity", "entities")} created`
          : `${plural(record.updated, "entity", "entities")} updated`,
      detail,
      note: `Undo removes ${n === 1 ? "it" : n ? "all of them" : "nothing"}. It works until one is edited, linked, published or deleted.${record.updated ? " Updated entities keep their new values." : ""}`,
      time: Date.now(),
      read: false,
      actions: [
        { label: "Show them", kind: "batch-show", ref: batchId },
        ...(record.incomplete ? [{ label: "Show incomplete", kind: "batch-show-incomplete" as const, ref: batchId }] : []),
        { label: "Undo", kind: "undo", ref },
      ],
    },
    ...prev.filter((x) => x.id !== `n-${batchId}`),
  ]);
  set(appendActivityAtom, {
    method: "CREATE",
    // Every entity this run created, related ones included, as the
    // notification's headline counts them.
    summary: `Batch entry: ${plural(made.length + related.length, "entity", "entities")} created${updatedLine ? `, ${updatedLine}` : ""} ${sourceText(d.source)}`,
    domain: "batch",
    targetId: batchId,
    scope: corpus,
    batch: {
      id: batchId,
      source: capital(sourceText(d.source).replace(/^from /, "")),
      entities: `${byTemplateText(runCounts) || "None"}${out.updated.length ? `, ${out.updated.length.toLocaleString()} updated` : ""}${made.some((g) => g.incomplete) ? ` (${made.filter((g) => g.incomplete).length} Incomplete)` : ""}`,
      also:
        [
          related.length
            ? `${plural(related.length, "related entity", "related entities")}${relatedIncomplete ? ` (${relatedIncomplete} Incomplete)` : ""}: ${related.map((r) => `${r.title} (${r.typeName})`).join(", ")}.`
            : "",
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
    created: made.length,
    related: related.length,
    fix: fixLeft,
    batchId,
    left,
    line: `${[made.length ? `${plural(made.length, "entity", "entities")} created as ${byTemplateText(runCounts).replace(/\d[\d,.]* /g, "")}` : "", updatedLine].filter(Boolean).join(", ")}.${fixLeft ? ` ${plural(fixLeft, "row")} ${fixLeft === 1 ? "is" : "are"} left to fix.` : ""}${
      otherLeft ? ` ${plural(otherLeft, fixLeft ? "other row" : "row")} ${otherLeft === 1 ? "stays" : "stay"} in the grid.` : ""
    }`,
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
  // A background import keeps no rows: its file is imported again instead.
  if (!rows.length) {
    // Nothing returns to the grid.
  } else if (d)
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
  const n = record.ids.length - record.related.length;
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
            note: !rows.length
              ? `Import the file again to create them.${record.updated ? " Updated entities keep their new values." : ""}`
              : back === rows.length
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

/** Show incomplete: the batch's records that still miss a required value,
 *  the Status facet's Incomplete ANDed with the Batch value. */
export const showBatchIncompleteAtom = atom(null, (_get, set, batchId: string) => {
  set(showBatchAtom, batchId);
  set(libraryStatusFiltersAtom, { [`batch:${batchId}`]: true, incomplete: true });
});

/** The batches the Status facet lists for the collection shown: the session's
 *  runs that were not undone, newest first. */
export const libraryBatchesAtom = atom((get) => {
  const corpus = get(dataSourceAtom);
  return get(batchRecordsAtom)
    .filter((r) => r.corpus === corpus && !r.undone)
    .map((r) => ({ id: r.id, label: batchLabel(r.at) }));
});
