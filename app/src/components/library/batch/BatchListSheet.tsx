import { useMemo, useState } from "react";
import { useAtom, useAtomValue, useStore } from "jotai";
import { selectAtom } from "jotai/utils";
import { ChevronDown, FileText, Film, Image as ImageIcon, Music, Paperclip, Plus, X } from "lucide-react";
import type { EntityType } from "../../../data/entities";
import type { FileKind } from "../../../data/files";
import type { Language } from "../../../atoms/language";
import { BATCH_MAX_ROWS, batchDraftAtom, batchOpenAtom, closeBatchAtom, discardBatchAtom, newBatchRow, runBatchAtom, type BatchDraft } from "../../../atoms/batchEntry";
import { libraryEntitiesAtom } from "../../../atoms/dataSource";
import { recentTemplatesAtom } from "../../../atoms/entityChanges";
import { retryUploadsAtom, stageUploadsAtom, stagedStatesAtom } from "../../../atoms/fileUploads";
import { thesauriAtom, thesaurusBindingsAtom } from "../../../atoms/thesauri";
import { templateMirror } from "../../../data/templates/mirror";
import { KIND_LABEL, TITLE, checkRow, gridLookups, plural, templateGrid, valueColumns, type BatchRow } from "../../../utils/batchGrid";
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

/** Phones have no grid. Several files open this sheet instead: one template
 *  for all of them, then a card per file with its upload, its status and its
 *  Title, proposed from the filename. The sheet cannot fill a template's
 *  other required properties, so it says which ones they are and that the
 *  entities are created Incomplete. Same draft, same rules and same run as
 *  the grid (`atoms/batchEntry.ts`); closing keeps the draft and the Beacon
 *  offers Discard. */
export function BatchListSheet({ types, language }: { types: EntityType[]; language: Language }) {
  const [draft, setDraft] = useAtom(batchDraftAtom);
  if (!draft) return null;
  // A grid's draft (typed rows, several templates) has no phone form: the
  // sheet would show part of it and create all of it.
  if (!draft.list) return <WiderScreenSheet />;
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
  const [pick, setPick] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const type = types.find((t) => t.id === draft.active);
  const typeName = useMemo(() => (id: string) => types.find((t) => t.id === id)?.name ?? "entity", [types]);
  const grid = useMemo(() => templateGrid(corpus, draft.active, language), [corpus, draft.active, language]);
  const L = useMemo(
    () => gridLookups({ corpus, language, thesauri, bindings, entities, staged: store.get(stagedStatesAtom), typeName }),
    [corpus, language, thesauri, bindings, entities, shape, typeName, store], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const rows = draft.rows.filter((r) => r.typeId === draft.active && (r.doc || r.cells[TITLE]?.trim()));
  const checks = rows.map((r) => checkRow(r, grid, (c) => r.cells[c] ?? "", L));
  const count = (k: string) => checks.filter((c) => c.status?.kind === k).length;
  const go = count("ready") + count("incomplete");
  const fix = count("fix") + count("refused");
  const uploaded = rows.filter((r) => r.doc && staged.get(r.doc.key)?.state === "uploaded").length;
  const required = (templateMirror(corpus, draft.active)?.properties ?? []).filter((p) => p.required).map((p) => p.label);

  const patch = (key: string, fn: (r: BatchRow) => BatchRow) => setDraft((prev) => prev && { ...prev, rows: prev.rows.map((r) => (r.key === key ? fn(r) : r)) });
  const setTemplate = (typeId: string) => {
    setPick(false);
    // The rows the sheet lists move, keeping the values the new template has
    // a column for (the grid's move rule); any other row stays as it is.
    const keep = new Set(valueColumns(templateGrid(corpus, typeId, language)).map((c) => c.id));
    const listed = new Set(rows.map((r) => r.key));
    setDraft((prev) => {
      if (!prev) return prev;
      const next = prev.rows.map((r) =>
        listed.has(r.key)
          ? { ...r, typeId, asNew: undefined, refused: undefined, cells: Object.fromEntries(Object.entries(r.cells).filter(([k]) => keep.has(k))) }
          : r,
      );
      return { ...prev, active: typeId, tabs: [...new Set([typeId, ...next.filter((r) => !listed.has(r.key)).map((r) => r.typeId)])], rows: next };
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
              newBatchRow(prev.active, {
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
    const res = store.set(runBatchAtom, { language, typeName });
    if (!res.ok) return setError(`Nothing was created: ${res.error}. Your files are unchanged.`);
    setError(null);
    if (!res.left) store.set(batchOpenAtom, false);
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
                [plural(rows.length, "file"), count("ready") ? `${count("ready")} ready` : "", count("incomplete") ? `${count("incomplete")} incomplete` : "", fix ? `${fix} to fix` : "", `${uploaded} uploaded`]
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
          <div className="space-y-1">
            <span id="batch-list-template" className={MODAL_LABEL}>
              Template for {rows.length === 1 ? "this file" : `all ${rows.length.toLocaleString()} files`}
            </span>
            <button
              type="button"
              aria-labelledby="batch-list-template batch-list-template-value"
              aria-haspopup="dialog"
              onClick={() => setPick(true)}
              className="w-full h-11 flex items-center gap-2 px-3 bg-paper border border-border rounded-md text-start cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40"
            >
              <span aria-hidden className="w-2 h-2 rounded-[2px]" style={{ backgroundColor: type?.color }} />
              <span id="batch-list-template-value" className="flex-1 text-sm font-medium text-ink truncate">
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
          {rows.length === 0 && <p className="text-sm font-medium text-ink-secondary">No files yet.</p>}
          <ul className="space-y-2">
            {rows.map((r, i) => {
              const st = checks[i].status;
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
          <button type="button" onClick={() => void addFiles()} className={`w-full min-h-11 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-md cursor-pointer ${BAR_GHOST}`}>
            <Plus size={13} aria-hidden /> Add files
          </button>
        </div>
      </MobileBottomSheet>
      {pick && <CreateEntityDialog types={types} recent={recents} title="Template" subtitle="for every file in this upload" onChoose={setTemplate} onClose={() => setPick(false)} />}
    </>
  );
}
