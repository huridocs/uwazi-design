import { useEffect } from "react";
import { useStore } from "jotai";
import type { Corpus } from "../data/entityChanges";
import {
  CSV_STAGES,
  CSV_STATUS_TEXT,
  csvTitle,
  isTerminal,
  seedCsvImports,
  type CsvImport,
  type CsvRowError,
  type CsvStage,
} from "../data/imports";
import { createSettingsCollection, hasId } from "./settingsCollection";
import { tasksAtom, toastsAtom, type Task } from "./notifications";
import { appendActivityAtom } from "./activityLog";
import { consumeFailureAtom } from "./devSwitches";
import { cancelImportRun, hasImportRows, holdImport, importBusy, importChunkAtom, importFailedFile, importFinishAtom, importPreflightAtom, type ImportPayload } from "./csvImportRun";

/** Import CSV's imports: one list per collection, kept like every settings
 *  store (seed plus the session's changes, in sessionStorage), so an import's
 *  record survives leaving the view and a reload. The runner below moves
 *  every unfinished import along whatever view is open, and keeps one Beacon
 *  task per import, as Uwazi's `CsvImportTasksSubscriber` does.
 *
 *  An import registered from a file (`real`) does real work at each stage
 *  (`atoms/csvImportRun.ts`): its counts are what it created and its failed
 *  rows are the rows that failed. Its rows live in memory only, so a reload
 *  ends it as failed, with what it had created kept. The Sample's seeded
 *  imports have no file and are finished. */

const isImport = (r: unknown): boolean => {
  if (!hasId(r)) return false;
  const i = r as Partial<CsvImport>;
  return typeof i.filename === "string" && typeof i.templateId === "string" && typeof i.status === "string" && Array.isArray(i.rowErrors);
};

export const csvImports = createSettingsCollection<CsvImport>({
  name: "csv-imports",
  idPrefix: "imp",
  seedOf: (scope) => (scope === "mock" ? seedCsvImports : []),
  corpusScoped: true,
  isRecord: isImport,
});

const CORPORA: Corpus[] = ["mock", "cejil", "artworks", "travesia", "nepal", "vegas"];
/** One runner step. */
const TICK_MS = 700;
/** Steps each stage before "Creating entities" takes. */
const STAGE_TICKS = 2;

type Store = ReturnType<typeof useStore>;

const taskId = (i: CsvImport) => `csv-${i.id}`;

/** How far along the whole job is, 0–100: the stages before entities take
 *  the first fifth, entity rows the rest. */
function percent(i: CsvImport): number {
  if (i.status === "completed") return 100;
  const stage = CSV_STAGES.indexOf(i.status as CsvStage);
  if (i.status === "entities" || stage < 0) return 20 + Math.round((i.rowsProcessed / Math.max(1, i.totalRows)) * 80);
  return Math.round((stage / (CSV_STAGES.length - 1)) * 20);
}

function taskOf(i: CsvImport): Task {
  return {
    id: taskId(i),
    label: `CSV Import: ${csvTitle(i).title}`,
    detail: i.filename,
    current: percent(i),
    total: 100,
    driven: true,
    done: { title: "CSV import completed", detail: i.filename },
  };
}

/** Put the import's task in the Beacon, or bring it up to date. */
function syncTask(store: Store, i: CsvImport) {
  store.set(tasksAtom, (prev) => {
    const t = taskOf(i);
    const at = prev.findIndex((x) => x.id === t.id);
    if (at < 0) return [...prev, t];
    const next = [...prev];
    next[at] = { ...prev[at], label: t.label, current: Math.min(t.current, 99) };
    return next;
  });
}

function endTask(store: Store, i: CsvImport, outcome: "completed" | "failed" | "cancelled", detail?: string) {
  const id = taskId(i);
  if (i.real && outcome !== "failed") {
    // What a real import did is said once, by its batch's notification
    // (Show them, Undo): the task leaves without a second one.
    store.set(tasksAtom, (prev) => prev.filter((t) => t.id !== id));
    if (!i.entitiesCreated && !i.entitiesUpdated)
      store.set(toastsAtom, (prev) => [
        ...prev,
        { id: `${id}-${outcome}`, type: outcome === "completed" ? "error" : "info", message: outcome === "completed" ? "CSV import created nothing" : "CSV import cancelled", detail: outcome === "completed" ? `${i.filename}: every row failed.` : `${i.filename}: nothing had been created.` },
      ]);
    return;
  }
  if (outcome === "completed") {
    // The Beacon turns a finished task into its "done" notification.
    store.set(tasksAtom, (prev) => prev.map((t) => (t.id === id ? { ...t, current: t.total } : t)));
    return;
  }
  if (outcome === "cancelled") {
    // Uwazi relabels the task and ends it; its notification names the file.
    store.set(tasksAtom, (prev) =>
      prev.map((t) =>
        t.id === id
          ? { ...t, label: "CSV Import: Cancelled", current: t.total, done: { title: "CSV import cancelled", detail: i.filename } }
          : t,
      ),
    );
    return;
  }
  store.set(tasksAtom, (prev) => prev.filter((t) => t.id !== id));
  store.set(toastsAtom, (prev) => [
    ...prev,
    { id: `${id}-failed`, type: "error", message: "CSV import failed", detail: detail ?? i.filename },
  ]);
}

/** One step of one import. Returns the patch, or null when nothing moves. */
function step(store: Store, i: CsvImport, all: CsvImport[]): Partial<CsvImport> | null {
  if (isTerminal(i.status)) return null;
  if (i.status === "queued" && i.waitFor) {
    const ahead = all.find((x) => x.id === i.waitFor);
    if (ahead && !isTerminal(ahead.status)) return null;
  }
  const now = Date.now();
  if (i.real && !hasImportRows(i.id))
    return {
      status: "failed",
      stoppedAt: i.status === "retrying" ? "entities" : (i.status as CsvStage),
      updated: now,
      failure: {
        message: "The page was reloaded while this import ran, and the browser no longer has the file. Import it again.",
        stage: CSV_STATUS_TEXT[i.status === "retrying" ? "entities" : (i.status as CsvStage)].title,
        code: "FILE_NOT_IN_BROWSER",
        retryable: false,
      },
    };
  if (i.status !== "entities") {
    const ticks = (i.ticks ?? 0) + 1;
    if (ticks < STAGE_TICKS) return { ticks };
    const stage = i.status === "retrying" ? "entities" : CSV_STAGES[CSV_STAGES.indexOf(i.status) + 1];
    // A Dev panel "Run" failure lands as the job enters its next stage.
    const reason = store.set(consumeFailureAtom, "run");
    if (reason)
      return {
        status: "failed",
        stoppedAt: stage,
        updated: now,
        ticks: 0,
        failure: { message: reason, stage: CSV_STATUS_TEXT[stage].title, code: "JOB_FAILED", retryable: false },
      };
    // The preflight stages leave their counts behind as they finish.
    const made: Partial<CsvImport> =
      i.status === "thesauri" ? { thesauriValuesCreated: i.real ? store.set(importPreflightAtom, { id: i.id, kind: "value" }) : Math.floor(Math.random() * 6) }
      : i.status === "relationships" ? { relatedEntitiesCreated: i.real ? store.set(importPreflightAtom, { id: i.id, kind: "entity" }) : Math.floor(Math.random() * 12) }
      : {};
    return { status: stage, ticks: 0, updated: now, ...made };
  }
  // A real import's rows are written by `runChunk`, which may wait on a ZIP.
  if (i.real) return null;
  const rate = i.rate ?? Math.max(1, Math.ceil(i.totalRows / 10));
  const processed = Math.min(i.totalRows, i.rowsProcessed + rate);
  const hit = (i.plannedErrors ?? []).filter((e) => e.row - 1 > i.rowsProcessed && e.row - 1 <= processed);
  const rowsFailed = i.rowsFailed + hit.length;
  const patch: Partial<CsvImport> = {
    rowsProcessed: processed,
    rowsFailed,
    entitiesCreated: processed - rowsFailed - i.entitiesUpdated,
    rowErrors: hit.length ? [...i.rowErrors, ...hit] : i.rowErrors,
    updated: now,
  };
  if (processed >= i.totalRows) patch.status = "completed";
  return patch;
}

/** Write a step's patch and, when it ends the import, close its task and
 *  log it. */
function apply(store: Store, corpus: Corpus, i: CsvImport, patch: Partial<CsvImport>) {
  store.set(csvImports.patchAtom, { id: i.id, patch, corpus });
  const next = { ...i, ...patch };
  if (next.status === "completed" || next.status === "failed") {
    if (next.real) store.set(importFinishAtom, { id: next.id, outcome: next.status });
    endTask(store, next, next.status, next.failure?.message);
    store.set(appendActivityAtom, {
      method: "UPDATE",
      summary:
        next.status === "completed"
          ? `CSV import “${next.filename}” completed: ${next.entitiesCreated.toLocaleString()} entities created, ${next.rowsFailed.toLocaleString()} rows failed`
          : `CSV import “${next.filename}” failed: ${next.failure?.message ?? "error"}`,
      domain: "csv-import",
      targetId: next.id,
      scope: corpus,
    });
  } else syncTask(store, next);
}

/** Rows a real import writes per runner step: a tenth of the file, at least
 *  25 and at most 500, so a small file still shows its progress and a large
 *  one does not hold the page. */
const chunkOf = (total: number) => Math.max(25, Math.min(500, Math.ceil(total / 10)));

/** One chunk of a real import's rows, written for good. */
async function runChunk(store: Store, corpus: Corpus, i: CsvImport) {
  const from = i.rowsProcessed;
  const to = Math.min(i.totalRows, from + (i.rate ?? chunkOf(i.totalRows)));
  const out = await store.set(importChunkAtom, { id: i.id, from, to });
  // Null: cancelled while the chunk read its files, which wrote nothing.
  if (!out) return;
  const now = store.get(csvImports.listOfAtom(corpus)).find((x) => x.id === i.id);
  if (!now || isTerminal(now.status)) return;
  const end = from + out.processed;
  const counts: Partial<CsvImport> = {
    rowsProcessed: end,
    rowsFailed: now.rowsFailed + out.errors.length,
    entitiesCreated: now.entitiesCreated + out.created,
    entitiesUpdated: now.entitiesUpdated + out.updated,
    rowErrors: out.errors.length ? [...now.rowErrors, ...out.errors] : now.rowErrors,
    updated: Date.now(),
  };
  if (out.stop)
    return apply(store, corpus, now, {
      ...counts,
      status: "failed",
      stoppedAt: "entities",
      failure: {
        message: `Stopped: ${out.stop}. ${(now.entitiesCreated + out.created).toLocaleString()} entities were created before that and stay. Fix the rows and import the rest.`,
        stage: CSV_STATUS_TEXT.entities.title,
        code: "TOO_MANY_ROW_ERRORS",
        retryable: false,
      },
    });
  apply(store, corpus, now, { ...counts, ...(end >= now.totalRows ? { status: "completed" as const } : {}) });
}

function tick(store: Store) {
  for (const corpus of CORPORA) {
    const list = store.get(csvImports.listOfAtom(corpus));
    for (const i of list) {
      const patch = step(store, i, list);
      if (patch) apply(store, corpus, i, patch);
      else if (i.real && i.status === "entities" && !importBusy(i.id)) void runChunk(store, corpus, i);
    }
  }
}

/** Runs every unfinished import, in every collection, while the app is open.
 *  Mounted once, by `App`. On mount it also restores the Beacon tasks of the
 *  imports still running (a reload clears the task list). */
export function useCsvImportRunner() {
  const store = useStore();
  useEffect(() => {
    for (const corpus of CORPORA)
      for (const i of store.get(csvImports.listOfAtom(corpus))) if (!isTerminal(i.status)) syncTask(store, i);
    const id = setInterval(() => tick(store), TICK_MS);
    return () => clearInterval(id);
  }, [store]);
}

/** Register an import (the modal's Accept). It starts Queued, with its task
 *  "CSV Import: Queued". Returns its id. */
export function registerCsvImport(
  store: Store,
  { filename, templateId, user, corpus, payload }: { filename: string; templateId: string; user: string; corpus: Corpus; /** The file's mapped rows. */ payload?: ImportPayload },
): string {
  const totalRows = payload ? payload.rows.length : 60 + Math.floor(Math.random() * 420);
  // Without a file (the catalog's demo): none, one or two rows that will fail.
  const planned: CsvRowError[] = payload
    ? []
    : [
        { row: 2 + Math.floor(totalRows * 0.3), property: "date", message: "Value cannot be transformed to the correct type." },
        { row: 2 + Math.floor(totalRows * 0.7), property: "", message: "Row is empty or malformed." },
      ].slice(0, Math.floor(Math.random() * 3));
  const now = Date.now();
  const value: Omit<CsvImport, "id"> = {
    filename,
    templateId,
    status: "queued",
    created: now,
    updated: now,
    user,
    totalRows,
    rowsProcessed: 0,
    entitiesCreated: 0,
    entitiesUpdated: 0,
    rowsFailed: 0,
    thesauriValuesCreated: 0,
    relatedEntitiesCreated: 0,
    rowErrors: [],
    ...(payload ? { real: true } : { plannedErrors: planned }),
  };
  const id = store.set(csvImports.createAtom, { value, corpus });
  if (payload) holdImport(id, payload);
  syncTask(store, { ...value, id });
  return id;
}

/** Cancel a running import (Uwazi's `cancel`): created entities stay. Its task
 *  is relabelled "Cancelled" and ends with "CSV import cancelled". Returns
 *  false when the import had already ended. */
export function cancelCsvImport(store: Store, corpus: Corpus, id: string): boolean {
  const i = store.get(csvImports.listOfAtom(corpus)).find((x) => x.id === id);
  if (!i || isTerminal(i.status)) return false;
  const patch: Partial<CsvImport> = { status: "cancelled", stoppedAt: i.status === "retrying" ? "entities" : i.status, updated: Date.now() };
  store.set(csvImports.patchAtom, { id, patch, corpus });
  if (i.real) {
    // A chunk still reading its files writes nothing after this: the batch
    // is recorded here, once, and its Undo is final.
    cancelImportRun(id);
    store.set(importFinishAtom, { id, outcome: "cancelled" });
  }
  endTask(store, { ...i, ...patch }, "cancelled");
  return true;
}

/** The running import behind a Beacon task (`csv-<id>`), in whichever
 *  collection it runs, for the task's ×. Null for any other task, and for an
 *  import that has already ended. */
export function runningCsvImportOfTask(store: Store, taskId: string): { corpus: Corpus; entry: CsvImport } | null {
  if (!taskId.startsWith("csv-")) return null;
  const id = taskId.slice("csv-".length);
  for (const corpus of CORPORA) {
    const entry = store.get(csvImports.listOfAtom(corpus)).find((x) => x.id === id);
    if (entry) return isTerminal(entry.status) ? null : { corpus, entry };
  }
  return null;
}

/** The failed rows. For an import whose file the page still has: the file's
 *  own header and cells with each row's number and problem, to correct and
 *  import again. Otherwise Uwazi's report: Row, Property, Message. */
export function failedRowsCsv(i: CsvImport): string {
  const real = i.real ? importFailedFile(i.id) : null;
  if (real) return real;
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return ["Row,Property,Message", ...i.rowErrors.map((e) => [e.row, e.property, e.message].map(cell).join(","))].join("\n") + "\n";
}
