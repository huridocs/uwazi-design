import { useMemo, useRef, useState } from "react";
import { useAtom, useAtomValue, useStore } from "jotai";
import { selectAtom } from "jotai/utils";
import { ChevronDown, FileText, Film, Image as ImageIcon, Music, Paperclip, Plus, X } from "lucide-react";
import type { EntityType } from "../../../data/entities";
import type { FileKind } from "../../../data/files";
import type { Language } from "../../../atoms/language";
import {
  BATCH_MAX_ROWS,
  batchDraftAtom,
  batchOpenAtom,
  closeBatchAtom,
  discardBatchAtom,
  listedRow,
  newBatchRow,
  rowHasContent,
  runBatchAtom,
  type BatchDraft,
} from "../../../atoms/batchEntry";
import { libraryEntitiesAtom } from "../../../atoms/dataSource";
import { recentTemplatesAtom } from "../../../atoms/entityChanges";
import { retryUploadsAtom, stageUploadsAtom, stagedStatesAtom } from "../../../atoms/fileUploads";
import { thesauriAtom, thesaurusBindingsAtom } from "../../../atoms/thesauri";
import { templateMirror } from "../../../data/templates/mirror";
import { KIND_LABEL, TITLE, checkRow, gridLookups, plural, relationParts, templateGrid, valueColumns, type BatchColumn, type BatchRow, type RowCheck, type TemplateGrid } from "../../../utils/batchGrid";
import { planRun } from "../../../utils/relatedRows";
import { noStrayWords } from "../../../utils/typography";
import { fileKindOf, proposedTitle } from "../../../utils/createEntity";
import { pickFiles } from "../../../utils/pickFiles";
import { MobileBottomSheet } from "../../layout/MobileBottomSheet";
import { RowStatusChip } from "../../shared/RowStatusChip";
import { MODAL_INPUT, MODAL_LABEL } from "../../shared/ModalParts";
import { BAR_DANGER, BAR_GHOST, COMMIT_FILL } from "../../shared/warmButton";
import { CreateEntityDialog } from "../CreateEntityDialog";
import { joinLabels } from "../IncompleteMark";

const ICON: Record<FileKind, typeof FileText> = { pdf: FileText, document: Paperclip, image: ImageIcon, video: Film, audio: Music, link: Paperclip };
const sizeOf = (n: number) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const shapeAtom = selectAtom(stagedStatesAtom, (m) => [...m].map(([k, s]) => `${k}:${s.state}`).join("|"));

/** Phones have no grid. Several files open this sheet instead: the draft's
 *  file rows grouped by template, each group with its template, then a card
 *  per file with its upload, its status and its Title, proposed from the
 *  filename. The sheet cannot fill a template's other required properties,
 *  so it says which ones they are and that the entities are created
 *  Incomplete. Same draft, same rules and same run as the grid
 *  (`atoms/batchEntry.ts`); closing keeps the draft and the Beacon offers
 *  Discard.
 *
 *  The sheet creates exactly what it lists. Rows typed or imported in the
 *  grid on a wider screen stay in the draft, and the sheet says how many. */
export function BatchListSheet({ types, language }: { types: EntityType[]; language: Language }) {
  const [draft, setDraft] = useAtom(batchDraftAtom);
  if (!draft) return null;
  // A grid's draft with no file rows has nothing a phone can show.
  if (!draft.list && !draft.rows.some(listedRow)) return <WiderScreenSheet />;
  return <ListSheet draft={draft} setDraft={setDraft} types={types} language={language} />;
}

/** A grid's draft resumed on a phone: kept as it is, or discarded. */
function WiderScreenSheet() {
  const store = useStore();
  const close = () => store.set(closeBatchAtom);
  return (
    <MobileBottomSheet
      open
      onClose={close}
      title="Batch entry"
      footer={
        <div data-part="wider-footer" className="flex items-center gap-2 px-4 pt-2 pb-3">
          <button type="button" onClick={close} className={`me-auto min-h-11 px-4 text-xs font-medium rounded-md cursor-pointer ${BAR_GHOST}`}>
            Close
          </button>
          <button
            type="button"
            data-part="batch-discard"
            onClick={() => store.set(discardBatchAtom)}
            className={`min-h-11 px-4 text-xs font-medium rounded-md cursor-pointer ${BAR_DANGER}`}
          >
            Discard draft
          </button>
        </div>
      }
    >
      <p data-part="wider-screen" className="px-4 py-3 text-sm text-ink-secondary">
        {noStrayWords("Batch entry needs a wider screen. Your draft is kept.")}
      </p>
    </MobileBottomSheet>
  );
}

function ListSheet({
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
  const store = useStore();
  const corpus = draft.corpus;
  const thesauri = useAtomValue(thesauriAtom(corpus));
  const bindings = useAtomValue(thesaurusBindingsAtom(corpus));
  const entities = useAtomValue(libraryEntitiesAtom);
  const shape = useAtomValue(shapeAtom);
  const staged = useAtomValue(stagedStatesAtom);
  const recents = useAtomValue(recentTemplatesAtom)[corpus] ?? [];
  /** The group whose template is being chosen. */
  const [pick, setPick] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const typeName = useMemo(() => (id: string) => types.find((t) => t.id === id)?.name ?? "entity", [types]);
  // The draft's rows, read when asked: a relationship cell naming a row of
  // the batch links to it, as in the grid.
  const rowsRef = useRef(draft.rows);
  rowsRef.current = draft.rows;
  const L = useMemo(
    () => gridLookups({ corpus, language, thesauri, bindings, entities, staged: store.get(stagedStatesAtom), typeName, rows: () => rowsRef.current }),
    [corpus, language, thesauri, bindings, entities, shape, typeName, store], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const rows = draft.rows.filter(listedRow);
  const groups = [...new Set(rows.map((r) => r.typeId))];
  const grids = new Map<string, TemplateGrid>(groups.map((t) => [t, templateGrid(corpus, t, language)]));
  const checks = new Map(rows.map((r) => [r.key, checkRow(r, grids.get(r.typeId)!, (c) => r.cells[c] ?? "", L)]));
  const count = (k: string) => [...checks.values()].filter((c) => c.status?.kind === k).length;
  const fix = count("fix") + count("refused");
  // The run's own plan (`planRun`): a listed row waits for a related row it
  // names that cannot be created here; a related row goes with the listed
  // rows that name it.
  const gridOf = (t: string) => grids.get(t) ?? templateGrid(corpus, t, language);
  const creatable = (c?: RowCheck) => c?.status?.kind === "ready" || (c?.status?.kind === "incomplete" && (!c.status.choice || draft.includeIncomplete));
  const relatedRows = draft.rows.filter((r) => r.related && rowHasContent(r));
  const plan = planRun(
    [...rows.filter((r) => creatable(checks.get(r.key))), ...relatedRows.filter((r) => creatable(checkRow(r, gridOf(r.typeId), (c) => r.cells[c] ?? "", L)))].map((row) => ({ row })),
    (row) =>
      gridOf(row.typeId)
        .columns.filter((c): c is BatchColumn & { kind: "relation" } => c.kind === "relation")
        .flatMap((c) => relationParts(row, c, row.cells[c.id] ?? "", L).flatMap((p) => (p.rowKey ? [{ key: p.rowKey }] : []))),
  );
  const waits = new Set(plan.held.filter((h) => listedRow(h.item.row)).map((h) => h.item.row.key));
  const go = plan.go.filter((g) => listedRow(g.row)).length;
  // The chips' counts: a row that waits is counted as waiting, not ready.
  const shown = (k: string) => rows.filter((r) => !waits.has(r.key) && checks.get(r.key)?.status?.kind === k).length;
  const ready = shown("ready");
  const incomplete = shown("incomplete");
  const uploaded = rows.filter((r) => r.doc && staged.get(r.doc.key)?.state === "uploaded").length;
  // Rows the grid made on a wider screen: kept, not shown, not created here.
  const waiting = draft.rows.filter((r) => !listedRow(r) && rowHasContent(r));
  // The grid's related rows (`utils/relatedRows.ts`) the plan creates with
  // the listed rows; the rest wait.
  const relatedGo = plan.go.filter((g) => g.row.related).map((g) => g.row);
  const related = waiting.filter((r) => r.related && !relatedGo.includes(r)).length;
  const typed = waiting.filter((r) => r.origin === "typed" && !r.related).length;
  const imported = waiting.length - typed - related - relatedGo.length;
  const waitParts = [typed ? plural(typed, "typed row") : "", imported ? plural(imported, "imported row") : "", related ? plural(related, "new related entity", "new related entities") : ""].filter(Boolean);
  const waitCount = waiting.length - relatedGo.length;
  const waitLine = [
    relatedGo.length ? `Also creates ${plural(relatedGo.length, "new related entity", "new related entities")} that these rows\u00a0name.` : "",
    waitCount ? `${waitParts.length > 1 ? `${waitParts.slice(0, -1).join(", ")} and ${waitParts[waitParts.length - 1]}` : waitParts[0]} ${waitCount === 1 ? "waits" : "wait"} for a wider\u00a0screen.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  // New files join the open template's group, or the last group.
  const addTo = groups.includes(draft.active) ? draft.active : (groups[groups.length - 1] ?? draft.active);

  const patch = (key: string, fn: (r: BatchRow) => BatchRow) => setDraft((prev) => prev && { ...prev, rows: prev.rows.map((r) => (r.key === key ? fn(r) : r)) });
  const setTemplate = (from: string, typeId: string) => {
    setPick(null);
    // The group's rows move, keeping the values the new template has a
    // column for (the grid's move rule); any other row stays as it is.
    const keep = new Set(valueColumns(templateGrid(corpus, typeId, language)).map((c) => c.id));
    const moved = new Set(rows.filter((r) => r.typeId === from).map((r) => r.key));
    setDraft((prev) => {
      if (!prev) return prev;
      const next = prev.rows.map((r) =>
        moved.has(r.key)
          ? { ...r, typeId, asNew: undefined, refused: undefined, cells: Object.fromEntries(Object.entries(r.cells).filter(([k]) => keep.has(k))) }
          : r,
      );
      return { ...prev, active: typeId, tabs: [...new Set([...prev.tabs.filter((t) => next.some((r) => r.typeId === t)), typeId])], rows: next };
    });
  };
  const addFiles = async () => {
    const picked = await pickFiles();
    if (!picked?.length) return;
    const have = new Set(draft.rows.flatMap((r) => (r.doc ? [`${r.doc.name}:${r.doc.size}`] : [])));
    const take = picked.filter((p) => !have.has(`${p.file.name}:${p.file.size}`)).slice(0, BATCH_MAX_ROWS - draft.rows.length);
    if (!take.length) return;
    const keys = store.set(stageUploadsAtom, { corpus, picked: take });
    setDraft(
      (prev) =>
        prev && {
          ...prev,
          source: { kind: "files", files: (prev.source.files ?? 0) + take.length },
          rows: [
            ...prev.rows,
            ...take.map((p, i) =>
              newBatchRow(addTo, {
                origin: "file",
                cells: { [TITLE]: proposedTitle(p.file.name) },
                doc: { key: keys[i], name: p.file.name, size: p.file.size, kind: fileKindOf(p.file.name, p.file.type) },
              }),
            ),
          ],
        },
    );
  };
  const create = () => {
    if (!go) return;
    const res = store.set(runBatchAtom, { language, typeName, only: "listed" });
    if (!res.ok) return setError(`Nothing was created: ${res.error}. Your files are unchanged.`);
    setError(null);
    // Nothing left to list: the sheet closes, and rows waiting for a wider
    // screen stay in the draft.
    if (!store.get(batchDraftAtom)?.rows.some(listedRow)) store.set(batchOpenAtom, false);
  };
  const close = () => store.set(closeBatchAtom);

  return (
    <>
      <MobileBottomSheet
        open
        onClose={close}
        title={`Upload ${plural(rows.length, "file")}`}
        defaultSnap="full"
        footer={
          <div data-part="list-footer" className="px-4 pt-2 pb-3">
            <p role="status" className={`pb-2 text-xs tabular-nums ${error ? "text-seal-label" : "text-ink-tertiary"}`}>
              {error ??
                [
                  plural(rows.length, "file"),
                  ready ? `${ready} ready` : "",
                  incomplete ? `${incomplete} incomplete` : "",
                  waits.size ? `${waits.size} ${waits.size === 1 ? "waits" : "wait"}` : "",
                  fix ? `${fix} to fix` : "",
                  `${uploaded} uploaded`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
            </p>
            <div className="flex items-center gap-2">
              <button type="button" onClick={close} className={`me-auto min-h-11 px-4 text-xs font-medium rounded-md cursor-pointer ${BAR_GHOST}`}>
                Close
              </button>
              <button
                type="button"
                data-part="batch-create"
                onClick={create}
                aria-disabled={!go || undefined}
                className={`min-h-11 px-4 text-xs font-medium rounded-md ${go ? `${COMMIT_FILL} cursor-pointer` : "bg-action/40 text-on-action cursor-not-allowed"}`}
              >
                {go ? `${error ? "Try again: create" : "Create"} ${plural(go, "entity", "entities")}` : "Create"}
              </button>
            </div>
          </div>
        }
      >
        <div data-component="BatchListSheet" className="px-4 pt-3 pb-4 space-y-3">
          {waitLine && (
            <p data-part="waiting" className="text-xs text-ink-tertiary text-pretty">
              {waitLine}
            </p>
          )}
          {rows.length === 0 && <p className="text-sm font-medium text-ink-secondary">No files yet.</p>}
          {groups.map((g) => {
            const list = rows.filter((r) => r.typeId === g);
            const type = types.find((t) => t.id === g);
            const required = (templateMirror(corpus, g)?.properties ?? []).filter((p) => p.required).map((p) => p.label);
            const id = `batch-list-template-${g}`;
            return (
              <section key={g} data-part="group" aria-labelledby={id} className="space-y-3">
                <div className="space-y-1">
                  <span id={id} className={MODAL_LABEL}>
                    Template for {list.length === 1 ? "this file" : groups.length === 1 ? `all ${list.length.toLocaleString()} files` : `these ${list.length.toLocaleString()} files`}
                  </span>
                  <button
                    type="button"
                    aria-labelledby={`${id} ${id}-value`}
                    aria-haspopup="dialog"
                    onClick={() => setPick(g)}
                    className="w-full h-11 flex items-center gap-2 px-3 bg-paper border border-border rounded-md text-start cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40"
                  >
                    <span aria-hidden className="w-2 h-2 rounded-[2px]" style={{ backgroundColor: type?.color }} />
                    <span id={`${id}-value`} className="flex-1 text-sm font-medium text-ink truncate">
                      {type?.name ?? "Choose a template"}
                    </span>
                    <ChevronDown size={14} aria-hidden className="text-ink-tertiary" />
                  </button>
                  {required.length > 0 && (
                    <p className="text-xs text-ink-tertiary text-pretty">
                      {type?.name} requires {joinLabels(required)}. These entities are created as Incomplete until {required.length === 1 ? "it is" : required.length === 2 ? "both are" : "all are"}&nbsp;filled.
                    </p>
                  )}
                </div>
                <ul className="space-y-2">
                  {list.map((r) => {
                    const st = checks.get(r.key)?.status;
                    const f = r.doc;
                    const s = f ? staged.get(f.key) : undefined;
                    const bad = !!f && (!s || s.state === "failed" || s.state === "missing");
                    const Icon = ICON[f?.kind ?? "pdf"];
                    const empty = !r.cells[TITLE]?.trim();
                    const meta = !f
                      ? "No file"
                      : !s || s.state === "missing"
                        ? "The browser no longer has this file. Remove it and add it again."
                        : s.state === "failed"
                          ? `Upload failed${s.error ? `: ${s.error}` : "."}${s.retry ? " Tap Retry." : ""}`
                          : [KIND_LABEL[f.kind], sizeOf(f.size), s.state === "uploaded" ? "Uploaded" : s.state === "queued" ? "Queued" : `${s.percent}%`].join(" · ");
                    return (
                      <li key={r.key} className="rounded-md border border-border bg-paper p-3 space-y-2">
                        <div className="flex items-center gap-2.5">
                          <Icon size={16} aria-hidden className={`shrink-0 ${bad ? "text-seal-label" : "text-ink-tertiary"}`} />
                          <span className="min-w-0 flex-1 flex flex-col">
                            <span className="text-xs font-medium text-ink truncate">{f?.name ?? r.cells[TITLE]}</span>
                            <span className={`text-meta truncate ${bad ? "text-seal-label" : "text-ink-tertiary"}`}>{meta}</span>
                          </span>
                          {bad && s?.state === "failed" && s.retry ? (
                            <button type="button" onClick={() => store.set(retryUploadsAtom, [f!.key])} className="min-h-11 px-2 text-xs font-medium text-ink-secondary rounded-md cursor-pointer">
                              Retry
                            </button>
                          ) : waits.has(r.key) ? (
                            <RowStatusChip tone="quiet" label="Waits" title="It names a new related entity that needs a wider screen to fix" />
                          ) : st?.kind === "ready" ? (
                            <RowStatusChip tone="ready" label="Ready" />
                          ) : st?.kind === "incomplete" ? (
                            <RowStatusChip tone="quiet" label="Incomplete" />
                          ) : st?.kind === "fix" ? (
                            <RowStatusChip tone="fix" label={`${st.n} to fix`} />
                          ) : st?.kind === "refused" ? (
                            <RowStatusChip tone="failed" label="Not created" />
                          ) : null}
                          <button
                            type="button"
                            aria-label={`Remove ${f?.name ?? "this row"}`}
                            onClick={() => setDraft((prev) => prev && { ...prev, rows: prev.rows.filter((x) => x.key !== r.key) })}
                            className="touch-target relative shrink-0 flex items-center justify-center w-6 h-6 rounded-md text-ink-muted hover:text-ink cursor-pointer"
                          >
                            <X size={14} aria-hidden />
                          </button>
                        </div>
                        {s?.state === "uploading" && (
                          <div aria-hidden className="h-1 rounded-full bg-vellum overflow-hidden">
                            <div className="h-full bg-carbon rounded-full" style={{ width: `${s.percent}%` }} />
                          </div>
                        )}
                        <label className="block space-y-1">
                          <span className={MODAL_LABEL}>Title*</span>
                          <input
                            value={r.cells[TITLE] ?? ""}
                            onChange={(e) => patch(r.key, (x) => ({ ...x, cells: { ...x.cells, [TITLE]: e.target.value }, refused: undefined }))}
                            aria-invalid={empty || undefined}
                            className={`${MODAL_INPUT} h-11 ${empty ? "border-seal" : ""}`}
                          />
                          {empty && <span className="block text-xs text-seal-label">Title is required.</span>}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
          <button type="button" onClick={() => void addFiles()} className={`w-full min-h-11 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-md cursor-pointer ${BAR_GHOST}`}>
            <Plus size={13} aria-hidden /> Add files
          </button>
        </div>
      </MobileBottomSheet>
      {pick && (
        <CreateEntityDialog
          types={types}
          recent={recents}
          title="Template"
          subtitle={groups.length === 1 ? "for every file in this upload" : `for the ${typeName(pick)} files`}
          onChoose={(t) => setTemplate(pick, t)}
          onClose={() => setPick(null)}
        />
      )}
    </>
  );
}
