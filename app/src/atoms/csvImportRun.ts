import { atom } from "jotai";
import type { Language } from "./language";
import { appendActivityAtom } from "./activityLog";
import { batchRecordsAtom, commitRowsAtom, openBatchAtom, type BatchRecord } from "./batchEntry";
import { corpusEntitiesAtom, dataSourceAtom, type DataSource } from "./dataSource";
import { createEntityAtom, leadRecents, newBatchId, newEntityId, recordCreatedUndoAtom } from "./entityChanges";
import { stageUploadsAtom, stagedStatesAtom } from "./fileUploads";
import { switchDataSourceAtom } from "./library";
import { notificationsAtom } from "./notifications";
import { addThesaurusValueAtom, thesauriAtom, thesaurusBindingsAtom } from "./thesauri";
import type { Corpus } from "../data/entityChanges";
import { templateMirror } from "../data/templates/mirror";
import { byTemplateText, checkRow, gridLookups, plural, relationParts, templateGrid, TITLE, UPDATE_ID, type BatchColumn, type BatchFileRef, type BatchRow } from "../utils/batchGrid";
import { fileKindOf } from "../utils/createEntity";
import { foldLabel } from "../utils/createRules";
import { failedRowsFile, importStop, rowProblem, zipNames, type RowProblem } from "../utils/csvImport";
import type { ZipArchive } from "../utils/csvParse";

/** A background import's real work. The file was read and mapped in the
 *  browser (`utils/csvImport.ts`); its rows wait here, in memory, while the
 *  runner (`atoms/csvImports.ts`) walks Uwazi's stages. Each stage does what
 *  its name says: the thesaurus values the reader agreed to add, the related
 *  entities the rows name, then the entities in chunks, through the same
 *  write as Create in the grid (`commitRowsAtom`).
 *
 *  The rows are not stored: a reload loses them, and the runner then ends
 *  the import as failed and says so. What it created stays. */

export interface ImportPayload {
  corpus: Corpus;
  typeId: string;
  language: Language;
  filename: string;
  /** The spreadsheet's header and, by spreadsheet row, its cells: what
   *  "Download failed rows" writes back. */
  header: string[];
  raw: Map<number, string[]>;
  rows: BatchRow[];
  includeIncomplete: boolean;
  zip?: ZipArchive;
  zipFiles?: string[];
}

interface Running extends ImportPayload {
  batchId: string;
  created: string[];
  /** Entities `id` rows updated. */
  updated: string[];
  incomplete: number;
  files: number;
  related: BatchRecord["related"];
  values: BatchRecord["values"];
  failed: { row: BatchRow; problem: RowProblem }[];
  /** Failed rows in a row, up to now. */
  streak: number;
  /** A chunk is reading files out of the ZIP. */
  busy: boolean;
  /** Cancel was pressed: a chunk reading files drops what it read. */
  cancelled: boolean;
  /** The entity each row becomes, decided up front: a row may link to a row
   *  of a later chunk (`rowIdsOf`). */
  rowIds?: Map<string, string>;
  /** Rows written, and rows a written row links to, by row key. */
  written: Set<string>;
  linked: Set<string>;
  /** "Fix N rows in the grid" handed the failed rows over: once. */
  handed: boolean;
}

const running = new Map<string, Running>();

export const holdImport = (id: string, p: ImportPayload) =>
  running.set(id, { ...p, batchId: newBatchId(), created: [], updated: [], incomplete: 0, files: 0, related: [], values: [], failed: [], streak: 0, busy: false, cancelled: false, written: new Set(), linked: new Set(), handed: false });
/** Whether the page still has the import's rows (false after a reload, and
 *  for the Sample's seeded imports, which never had a file). */
export const hasImportRows = (id: string) => running.has(id);
export const importBusy = (id: string) => !!running.get(id)?.busy;
export const importFailedRows = (id: string) => running.get(id)?.failed.length ?? 0;
/** The failed rows were handed to the grid. */
export const importRowsHanded = (id: string) => !!running.get(id)?.handed;
/** Cancel: the chunk in flight, if any, writes nothing. */
export const cancelImportRun = (id: string) => {
  const p = running.get(id);
  if (p) p.cancelled = true;
};

const typeNameOf = (corpus: Corpus) => (typeId: string) => templateMirror(corpus, typeId)?.name ?? "entity";

type Getter = <T>(a: import("jotai").Atom<T>) => T;
/** A title in a relationship cell that is another row's title resolves to
 *  that row, as in the grid: the row's entity is linked, never a second
 *  title-only one. */
const lookupsOf = (get: Getter, p: ImportPayload) =>
  gridLookups({
    rows: p.rows,
    corpus: p.corpus,
    language: p.language,
    thesauri: get(thesauriAtom(p.corpus)),
    bindings: get(thesaurusBindingsAtom(p.corpus)),
    // The import's own collection: the Library may show another by now.
    entities: get(corpusEntitiesAtom(p.corpus)),
    staged: get(stagedStatesAtom),
    typeName: typeNameOf(p.corpus),
  });

/** The entity every row becomes: the one its `id` names, else a new id. */
function rowIdsOf(get: Getter, p: Running): Map<string, string> {
  if (p.rowIds) return p.rowIds;
  const L = lookupsOf(get, p);
  p.rowIds = new Map(
    p.rows.map((r) => {
      const e = r.cells[UPDATE_ID]?.trim() ? L.entity(r.cells[UPDATE_ID].trim()) : undefined;
      return [r.key, e?.typeId === r.typeId ? e.id : newEntityId()];
    }),
  );
  return p.rowIds;
}

/** "Creating thesauri" / "Creating relationships": add what the rows that
 *  will be written name and the collection lacks. Returns how many. */
export const importPreflightAtom = atom(null, (get, set, { id, kind }: { id: string; kind: "value" | "entity" }): number => {
  const p = running.get(id);
  if (!p) return 0;
  const L = lookupsOf(get, p);
  const grid = templateGrid(p.corpus, p.typeId, p.language);
  const zipFiles = p.zipFiles ? new Set(p.zipFiles) : undefined;
  const seen = new Set<string>();
  let n = 0;
  for (const row of p.rows) {
    const check = checkRow(row, grid, (c) => row.cells[c] ?? "", L, false);
    if (!check.status || rowProblem(row, check, grid, zipFiles)) continue;
    if (check.status.kind === "incomplete" && check.status.choice && !p.includeIncomplete) continue;
    for (const info of Object.values(check.infos))
      for (const item of info.news ?? []) {
        if (item.kind !== kind || !item.groupId) continue;
        const key = `${item.groupId}|${foldLabel(item.label)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (kind === "value") {
          const v = set(addThesaurusValueAtom, { corpus: p.corpus, thesaurusId: item.groupId, label: item.label });
          if (v.id) p.values.push({ thesaurusId: item.groupId, thesaurusName: item.groupName, valueId: v.id, label: v.label });
        } else {
          const made = set(createEntityAtom, {
            corpus: p.corpus,
            typeId: item.groupId,
            title: item.label,
            source: { kind: "import", filename: p.filename, row: row.src?.row ?? 0 },
            batch: { id: p.batchId, size: p.rows.length },
          });
          p.created.push(made.id);
          p.related.push({ id: made.id, title: item.label, typeName: item.groupName });
        }
        n++;
      }
  }
  return n;
});

export interface ChunkOut {
  /** Rows read: fewer than asked when the job stops inside the chunk. */
  processed: number;
  created: number;
  updated: number;
  errors: RowProblem[];
  /** Why the job stops here, when it does. */
  stop: string | null;
}

/** Write rows `from` to `to` of the import. A ZIP's files are read out of it
 *  first and queued as uploads of their entities. The stop rules are checked
 *  after every row, as Uwazi does. Nothing is written until every file of the
 *  chunk is read, and nothing at all once Cancel was pressed (null). */
export const importChunkAtom = atom(null, async (get, set, { id, from, to }: { id: string; from: number; to: number }): Promise<ChunkOut | null> => {
  const p = running.get(id);
  if (!p || p.busy || p.cancelled) return null;
  p.busy = true;
  try {
    const L = lookupsOf(get, p);
    const grid = templateGrid(p.corpus, p.typeId, p.language);
    const zipFiles = p.zipFiles ? new Set(p.zipFiles) : undefined;
    const go: { row: BatchRow; n: number; picked: File[]; doc?: string }[] = [];
    const errors: RowProblem[] = [];
    const failed: Running["failed"] = [];
    let streak = p.streak;
    let processed = 0;
    let stop: string | null = null;
    let incomplete = 0;
    for (const source of p.rows.slice(from, to)) {
      processed++;
      const check = checkRow(source, grid, (c) => source.cells[c] ?? "", L, false);
      const problem =
        rowProblem(source, check, grid, zipFiles) ??
        (!check.status
          ? { row: source.src?.row ?? 0, property: "", message: "The row is empty." }
          : check.status.kind === "incomplete" && check.status.choice && !p.includeIncomplete
            ? { row: source.src?.row ?? 0, property: check.status.missing[0] ?? "", message: `${check.status.missing.join(", ")} ${check.status.missing.length === 1 ? "is" : "are"} required and empty, and incomplete rows were not included.` }
            : null);
      if (problem) {
        errors.push(problem);
        failed.push({ row: source, problem });
        streak++;
      } else {
        streak = 0;
        let picked: File[] = [];
        const names = zipNames(source);
        if (p.zip && names.all.length) {
          picked = (await Promise.all(names.all.map((n) => p.zip!.file(n)))).filter((f): f is File => !!f);
          // Cancelled while the files were read: the chunk is dropped.
          if (p.cancelled) return null;
        }
        if (check.status!.kind === "incomplete") incomplete++;
        go.push({ row: source, n: source.src?.row ?? 0, picked, doc: names.doc });
      }
      stop = importStop(p.failed.length + failed.length, streak, from + processed);
      if (stop) break;
    }
    if (p.cancelled) return null;
    p.failed.push(...failed);
    p.streak = streak;
    // The files read become uploads of their rows' entities.
    const rows = go.map(({ row, n, picked, doc: docName }) => {
      if (!picked.length) return { row, n };
      const keys = set(stageUploadsAtom, { corpus: p.corpus, picked: picked.map((file) => ({ file })) });
      const refs: BatchFileRef[] = picked.map((f, k) => ({ key: keys[k], name: f.name, size: f.size, kind: fileKindOf(f.name, f.type) }));
      const doc = docName ? refs.find((r) => r.name === docName) : undefined;
      return { row: { ...row, ...(doc ? { doc } : {}), files: refs.filter((r) => r !== doc) }, n };
    });
    let created = 0;
    let updated = 0;
    if (rows.length) {
      const out = set(commitRowsAtom, {
        corpus: p.corpus,
        language: p.language,
        typeName: typeNameOf(p.corpus),
        go: rows,
        valueOf: (row) => (c) => row.cells[c] ?? "",
        batchId: p.batchId,
        size: p.rows.length,
        rows: p.rows,
        rowIds: rowIdsOf(get, p),
      });
      // Which rows of the file these rows link to: a row never written (it
      // failed, or the job ended first) is made title-only at the end.
      const relations = grid.columns.filter((c): c is BatchColumn & { kind: "relation" } => c.kind === "relation");
      for (const { row } of rows) {
        p.written.add(row.key);
        for (const c of relations) for (const part of relationParts(row, c, row.cells[c.id] ?? "", L, false)) if (part.rowKey) p.linked.add(part.rowKey);
      }
      p.created.push(...out.created);
      p.related.push(...out.related);
      p.values.push(...out.values);
      p.updated.push(...out.updated);
      p.files += out.files;
      p.incomplete += incomplete;
      created = out.created.length - out.related.length;
      updated = out.updated.length;
    }
    return { processed, created, updated, errors, stop };
  } finally {
    p.busy = false;
  }
});

/** The import ended (completed, cancelled, or stopped): what it created
 *  becomes one batch, with the grid's notification (Show them, Undo), and
 *  the log keeps its failed rows. */
export const importFinishAtom = atom(null, (get, set, { id, outcome }: { id: string; outcome: "completed" | "cancelled" | "failed" }) => {
  const p = running.get(id);
  if (!p) return;
  // A row other rows link to that was never written (it failed, or the job
  // stopped or was cancelled first): its entity is made from its title, with
  // the id the links carry, as a related entity.
  const ids = p.rowIds;
  const have = new Set(get(corpusEntitiesAtom(p.corpus)).map((e) => e.id));
  for (const key of p.linked) {
    const eid = ids?.get(key);
    const row = p.rows.find((r) => r.key === key);
    if (p.written.has(key) || !eid || !row || have.has(eid)) continue;
    const title = row.cells[TITLE]?.trim() ?? "";
    set(createEntityAtom, { id: eid, corpus: p.corpus, typeId: row.typeId, title, source: { kind: "import", filename: p.filename, row: row.src?.row ?? 0 }, batch: { id: p.batchId, size: p.rows.length } });
    p.created.push(eid);
    p.related.push({ id: eid, title, typeName: typeNameOf(p.corpus)(row.typeId) });
  }
  p.linked.clear();
  const typeName = typeNameOf(p.corpus)(p.typeId);
  const rows = p.created.length - p.related.length;
  const failed = p.failed.length;
  const source = { kind: "import" as const, name: p.filename };
  if (p.created.length || p.updated.length) {
    const record: BatchRecord = {
      id: p.batchId,
      corpus: p.corpus,
      at: Date.now(),
      source,
      ids: p.created,
      ...(p.updated.length ? { updated: p.updated.length } : {}),
      // Entities created: updates are counted apart, as `updated`.
      counts: rows ? [[typeName, rows]] : [],
      incomplete: p.incomplete,
      related: p.related,
      values: p.values,
      files: p.files,
      rows: [],
    };
    set(batchRecordsAtom, (prev) => [record, ...prev.filter((r) => r.id !== p.batchId)]);
    if (rows) leadRecents(set, p.corpus, p.typeId);
    const ref = p.created.length ? set(recordCreatedUndoAtom, { corpus: p.corpus, ids: p.created, batch: p.batchId, updated: p.updated }) : null;
    const how = outcome === "completed" ? "" : outcome === "cancelled" ? " before the import was cancelled" : " before the import stopped";
    set(notificationsAtom, (prev) => [
      {
        id: `n-${p.batchId}`,
        kind: failed || outcome !== "completed" ? ("warning" as const) : ("success" as const),
        title: p.incomplete
          ? `${rows.toLocaleString()} created, ${p.incomplete.toLocaleString()} incomplete`
          : rows || !p.updated.length
            ? `${plural(rows, "entity", "entities")} created`
            : `${plural(p.updated.length, "entity", "entities")} updated`,
        detail: [
          `${rows ? `${rows.toLocaleString()} ${typeName}` : "None created"} from ${p.filename}${how}.`,
          p.updated.length ? `${plural(p.updated.length, "row")} updated an existing entity.` : "",
          p.related.length ? `Also created: ${plural(p.related.length, "related entity", "related entities")}.` : "",
          p.values.length ? `${plural(p.values.length, "thesaurus value")} added.` : "",
          failed ? `${plural(failed, "row")} failed: open the import to fix ${failed === 1 ? "it" : "them"}.` : "",
        ]
          .filter(Boolean)
          .join(" "),
        note: ref ? `Undo removes ${p.created.length === 1 ? "it" : "all of them"}. It works until one is edited, linked, published or deleted.${p.updated.length ? " Updated entities keep their new values." : ""}` : undefined,
        time: Date.now(),
        read: false,
        actions: [{ label: "Show them", kind: "batch-show" as const, ref: p.batchId }, ...(p.incomplete ? [{ label: "Show incomplete", kind: "batch-show-incomplete" as const, ref: p.batchId }] : []), ...(ref ? [{ label: "Undo", kind: "undo" as const, ref }] : [])],
      },
      ...prev.filter((x) => x.id !== `n-${p.batchId}`),
    ]);
  }
  set(appendActivityAtom, {
    method: "CREATE",
    summary: `Import ${outcome}: ${plural(rows, "entity", "entities")} created from ${p.filename}`,
    domain: "batch",
    targetId: p.batchId,
    scope: p.corpus,
    batch: {
      id: p.batchId,
      source: p.filename,
      entities: `${byTemplateText([[typeName, rows]]) || "None"}${p.updated.length ? `, ${p.updated.length.toLocaleString()} updated` : ""}${p.incomplete ? ` (${p.incomplete} Incomplete)` : ""}`,
      also:
        [
          p.related.length ? `${plural(p.related.length, "related entity", "related entities")}: ${p.related.slice(0, 20).map((r) => `${r.title} (${r.typeName})`).join(", ")}${p.related.length > 20 ? "…" : ""}.` : "",
          p.values.length ? `${plural(p.values.length, "thesaurus value")}: ${p.values.slice(0, 20).map((v) => `${v.label} (${v.thesaurusName})`).join(", ")}${p.values.length > 20 ? "…" : ""}.` : "",
        ]
          .filter(Boolean)
          .join(" ") || "Nothing else.",
      files: p.files ? `${plural(p.files, "file")} attached` : "None",
      notCreated: p.failed.slice(0, 100).map((f) => ({ row: String(f.problem.row), property: f.problem.property, message: f.problem.message })),
    },
  });
});

/** The batch an import's entities are in, for "Show them". */
export const importBatchId = (id: string) => running.get(id)?.batchId;

/** The failed rows as a spreadsheet to correct: the file's header and cells,
 *  then each row's number and problem. Null when the rows are gone. */
export function importFailedFile(id: string): string | null {
  const p = running.get(id);
  if (!p) return null;
  return failedRowsFile(
    p.header,
    p.failed.map((f) => ({ cells: p.raw.get(f.problem.row) ?? [], problem: f.problem })),
  );
}

/** "Fix N rows in the grid": the failed rows open in Batch entry, with the
 *  values they had, their place in the file and the ZIP files they name
 *  (read out of it and uploading). A file the ZIP did not hold is named in
 *  the row's Document or Supporting files cell. The rows are handed over
 *  once: a second press would add them again. */
export const fixImportRowsAtom = atom(null, async (get, set, id: string): Promise<number> => {
  const p = running.get(id);
  if (!p?.failed.length || p.handed) return 0;
  p.handed = true;
  const rows = await Promise.all(
    p.failed.map(async (f) => {
      const names = zipNames(f.row);
      const found = p.zip ? await Promise.all(names.all.map((n) => p.zip!.file(n))) : [];
      const picked = found.filter((x): x is File => !!x);
      const keys = picked.length ? set(stageUploadsAtom, { corpus: p.corpus, picked: picked.map((file) => ({ file })) }) : [];
      const refs: BatchFileRef[] = picked.map((x, k) => ({ key: keys[k], name: x.name, size: x.size, kind: fileKindOf(x.name, x.type) }));
      const doc = names.doc ? refs.find((r) => r.name === names.doc) : undefined;
      const have = new Set(refs.map((r) => r.name));
      const missingFiles = names.attachments.filter((n) => !have.has(n));
      const wanted = {
        ...(names.doc && !doc && p.zip ? { doc: names.doc } : {}),
        ...(missingFiles.length && p.zip ? { files: missingFiles } : {}),
      };
      return {
        typeId: p.typeId,
        cells: f.row.cells,
        origin: "import" as const,
        src: f.row.src,
        asNew: f.row.asNew,
        titles: f.row.titles,
        ...(doc ? { doc } : {}),
        ...(refs.some((r) => r !== doc) ? { files: refs.filter((r) => r !== doc) } : {}),
        ...(wanted.doc || wanted.files ? { wanted } : {}),
      };
    }),
  );
  // The rows join their own collection's draft.
  if (get(dataSourceAtom) !== p.corpus) set(switchDataSourceAtom, p.corpus as DataSource);
  const out = set(openBatchAtom, { typeId: p.typeId, rows, source: { kind: "import", name: p.filename } });
  return out.added;
});
