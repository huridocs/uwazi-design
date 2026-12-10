import { useDeferredValue, useMemo, useRef, useState } from "react";
import { useAtomValue, useStore } from "jotai";
import { Checkbox } from "../shared/Checkbox";
import { ColumnMapping, type MappingColumn } from "../shared/ColumnMapping";
import { CountStrip, type CountStripItem } from "../shared/CountStrip";
import { Modal, MODAL_BUTTON, MODAL_COMMIT, MODAL_COMMIT_DISABLED } from "../shared/Modal";
import { NativeSelect } from "../shared/NativeSelect";
import { BAR_GHOST } from "../shared/warmButton";
import { BATCH_MAX_ROWS, batchRoomAtom, openBatchAtom } from "../../atoms/batchEntry";
import { dataSourceAtom, libraryEntitiesAtom } from "../../atoms/dataSource";
import { languageAtom } from "../../atoms/language";
import { breakpointAtom } from "../../atoms/viewport";
import { templatesAtom } from "../../atoms/templates";
import { thesauriAtom, thesaurusBindingsAtom } from "../../atoms/thesauri";
import type { ImportPayload } from "../../atoms/csvImportRun";
import { gridLookups, plural, templateGrid, TITLE, UPDATE_ID, type BatchRow } from "../../utils/batchGrid";
import {
  analyseImport,
  autoMap,
  forgetMapping,
  headerLang,
  IMPORT_GRID_ROWS,
  importRows,
  importTargets,
  rememberMapping,
  type ColumnMap,
  type ImportFile,
} from "../../utils/csvImport";

const NO_FILES = new Map();
/** The first distinct values of a column, as the file has them. */
function samplesOf(rows: string[][], j: number): string[] {
  const out: string[] = [];
  for (const r of rows) {
    const v = (r[j] ?? "").trim();
    if (v && !out.includes(v)) out.push(v);
    if (out.length === 3) break;
  }
  return out;
}
const DELIMITER = { ",": "comma-separated", ";": "semicolon-separated", "\t": "tab-separated" } as const;

/** Import spreadsheet, step two: where each column of the file goes, and
 *  what the rows would do, before anything is placed or created.
 *
 *  Every column is matched to a property by name (or as the last import
 *  into this template placed it), and reports its own problems: "12 values
 *  are not dates; use dd/mm/yyyy". The counts strip is the dry run: nothing
 *  is written by this dialog.
 *
 *  A file of up to 1,000 rows goes to Batch entry's grid, where its rows
 *  are fixed and created. A larger file, or a ZIP with its files, runs as a
 *  background import, started here after the same counts; so does any file
 *  on a phone, which has no grid (the counts are then a sentence, since six
 *  figures do not fit its width). */
export function ImportMappingModal({
  file,
  templateId,
  onBack,
  onClose,
  onStart,
}: {
  file: ImportFile;
  templateId: string;
  /** Back to the file and template. */
  onBack: () => void;
  onClose: () => void;
  /** The background import to register (a large file, a ZIP). */
  onStart: (templateId: string, payload: ImportPayload) => void;
}) {
  const store = useStore();
  const corpus = useAtomValue(dataSourceAtom);
  const language = useAtomValue(languageAtom);
  const templates = useAtomValue(templatesAtom(corpus));
  const thesauri = useAtomValue(thesauriAtom(corpus));
  const bindings = useAtomValue(thesaurusBindingsAtom(corpus));
  const entities = useAtomValue(libraryEntitiesAtom);
  const room = useAtomValue(batchRoomAtom);
  const [typeId, setTypeId] = useState(templateId);
  const zip = !!file.zip;
  const grid = useMemo(() => templateGrid(corpus, typeId, language), [corpus, typeId, language]);
  const [mapping, setMapping] = useState<ColumnMap[]>(() => autoMap({ header: file.csv.header, corpus, typeId, grid, zip }));
  const [addNew, setAddNew] = useState<ReadonlySet<string>>(new Set());
  const [includeIncomplete, setIncludeIncomplete] = useState(true);

  const typeName = useMemo(() => (id: string) => templates.find((t) => t.id === id)?.name ?? "entity", [templates]);
  // The file's own rows: a title in a relationship cell that is another
  // row's title is that row, not a new related entity (the grid and the
  // background import resolve it the same way).
  const ownRows = useRef<BatchRow[]>([]);
  const L = useMemo(
    () => gridLookups({ corpus, language, thesauri, bindings, entities, staged: NO_FILES, typeName, rows: () => ownRows.current }),
    [corpus, language, thesauri, bindings, entities, typeName],
  );
  const targets = useMemo(() => importTargets(grid, zip), [grid, zip]);

  // The checks run a moment behind a change, so choosing a property in a
  // large file does not wait on them.
  const shown = useDeferredValue(mapping);
  const rows = useMemo(() => importRows({ file, mapping: shown, typeId, grid, language, addNew, L }), [file, shown, typeId, grid, language, addNew, L]);
  const total = file.csv.rows.length;
  const phone = useAtomValue(breakpointAtom) === "mobile";
  const job = zip || total > IMPORT_GRID_ROWS || phone;
  const { reports, dry } = useMemo(() => {
    ownRows.current = rows;
    return analyseImport({ file, mapping: shown, rows, grid, L, addNew, includeIncomplete, job });
  }, [file, shown, rows, grid, L, addNew, includeIncomplete, job]);

  const changeTemplate = (id: string) => {
    setTypeId(id);
    setAddNew(new Set());
    setMapping(autoMap({ header: file.csv.header, corpus, typeId: id, grid: templateGrid(corpus, id, language), zip }));
  };
  const setTarget = (j: number, target: string) =>
    setMapping((prev) => {
      const lang = headerLang(file.csv.header[j] ?? "");
      return prev.map((m, k) =>
        k === j
          ? { target: target || null, ...(target && lang ? { lang } : {}), ...(target ? {} : { why: "Not imported." }), chosen: true }
          : // A property takes one column per language: the other gives way.
            target && m.target === target && (m.lang ?? "") === (lang ?? "")
            ? { target: null, why: "Another column now fills this property.", chosen: true }
            : m,
      );
    });
  const rememberedN = mapping.filter((m) => m.remembered).length;
  const matchAgain = () => {
    forgetMapping(corpus, typeId);
    setMapping(autoMap({ header: file.csv.header, corpus, typeId, grid, zip, useMemory: false }));
  };

  const hasTitle = mapping.some((m) => m.target === TITLE);
  const willWrite = dry.ready + (includeIncomplete ? dry.incomplete : 0);
  const fits = Math.min(total, Math.max(0, room));
  const can = hasTitle && (job ? willWrite > 0 : fits > 0);

  const commit = () => {
    if (!can) return;
    rememberMapping(corpus, typeId, file.csv.header, mapping);
    const fresh = importRows({ file, mapping, typeId, grid, language, addNew, L });
    if (job) {
      onStart(typeId, {
        corpus,
        typeId,
        language,
        filename: file.name,
        header: file.csv.header,
        raw: new Map(file.csv.rows.map((cells, i) => [file.csv.line[i], cells])),
        rows: fresh,
        includeIncomplete,
        ...(file.zip ? { zip: file.zip, zipFiles: file.zipFiles } : {}),
      });
      return;
    }
    store.set(openBatchAtom, {
      typeId,
      rows: fresh.map((r) => ({ typeId, cells: r.cells, origin: "import" as const, src: r.src, asNew: r.asNew, titles: r.titles })),
      source: { kind: "import", name: file.name },
    });
    onClose();
  };

  const columns: MappingColumn[] = file.csv.header.map((h, j) => {
    const m = mapping[j];
    const report = reports[j];
    const add = report?.add;
    return {
      name: h || `Column ${j + 1}`,
      samples: samplesOf(file.csv.rows, j),
      target: m?.target ?? "",
      ...(m?.remembered ? { mark: "remembered" } : {}),
      report: mapping === shown ? report : undefined,
      action: add ? (
        <label className="inline-flex items-center gap-1.5 max-w-[14rem] text-xs text-ink-secondary cursor-pointer">
          <Checkbox
            checked={add.on}
            onChange={() =>
              setAddNew((prev) => {
                const next = new Set(prev);
                if (next.has(add.colId)) next.delete(add.colId);
                else next.add(add.colId);
                return next;
              })
            }
          />
          <span className="truncate">Add {add.n === 1 ? "it" : `the ${add.n.toLocaleString()}`} to {add.thesaurus}</span>
        </label>
      ) : undefined,
    };
  });

  const items: CountStripItem[] = [
    { id: "ready", value: dry.ready, label: "ready" },
    { id: "incomplete", value: dry.incomplete, label: "incomplete" },
    { id: "fix", value: dry.fix, label: job ? "would fail" : "to fix in the grid", failed: job },
    ...(mapping.some((m) => m.target === UPDATE_ID) ? [{ id: "updates", value: dry.updates, label: dry.updates === 1 ? "existing entity updated" : "existing entities updated" }] : []),
    { id: "entities", value: dry.entities.length, label: dry.entities.length === 1 ? "new related entity" : "new related entities" },
    { id: "values", value: dry.values.length, label: dry.values.length === 1 ? "new thesaurus value" : "new thesaurus values" },
    ...(zip ? [{ id: "files", value: dry.files, label: dry.files === 1 ? "file" : "files" }] : []),
  ];

  const line = !hasTitle
    ? "Choose the column that holds each entity's title."
    : job && dry.stop
      ? `This import would stop at row ${dry.stop.row.toLocaleString()}: ${dry.stop.reason}. Fix the file, or the rows after it are not imported.`
      : job
      ? phone && !zip && total <= IMPORT_GRID_ROWS
        ? "A phone has no grid, so this import runs in the background. Rows that fail are listed on its page, to fix on a wider screen."
        : zip
        ? `A ZIP's files are read as the import runs, so it runs in the background. Rows that fail are listed on its page and can be opened in the grid.${file.nested ? ` ${plural(file.nested, "file")} in folders inside the ZIP ${file.nested === 1 ? "is" : "are"} not used.` : ""}`
        : `${total.toLocaleString()} rows are more than the grid holds (${IMPORT_GRID_ROWS.toLocaleString()}), so this import runs in the background. Rows that fail are listed on its page and can be opened in the grid.`
      : fits < total
        ? `Batch entry already holds ${(BATCH_MAX_ROWS - room).toLocaleString()} of its ${BATCH_MAX_ROWS.toLocaleString()} rows, new related entities included: ${fits ? `the first ${fits.toLocaleString()} of these fit` : "no more fit"}. Create or discard that batch first to place them all.`
        : "Nothing is created yet. The rows open in batch entry, where each can be fixed before Create.";

  return (
    <Modal
      component="ImportMappingModal"
      size="grid"
      height="md:h-[min(44rem,100%)]"
      onClose={onClose}
      dismissOnScrim={false}
      title="Import spreadsheet"
      subtitle={`${file.name}: place its columns`}
      flush
      footer={
        <>
          <span className="me-auto flex items-center gap-4 min-w-0">
            {job && dry.incomplete > 0 && (
              <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer whitespace-nowrap">
                <Checkbox checked={includeIncomplete} onChange={() => setIncludeIncomplete((v) => !v)} />
                Also create the {dry.incomplete.toLocaleString()} incomplete {dry.incomplete === 1 ? "row" : "rows"}
              </label>
            )}
          </span>
          <button type="button" onClick={onBack} className={`${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer`}>
            Back
          </button>
          <button type="button" onClick={onClose} className={`${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer`}>
            Cancel
          </button>
          <button type="button" data-part="commit" onClick={commit} aria-disabled={!can || undefined} className={`${can ? MODAL_COMMIT : MODAL_COMMIT_DISABLED} tabular-nums`}>
            {job ? `Start import: ${plural(willWrite, "row")}` : `Put ${fits < total ? "the first " : ""}${plural(fits, "row")} in the grid`}
          </button>
        </>
      }
    >
      <div className="bleed shrink-0 flex flex-wrap items-center gap-x-4 gap-y-2 py-2 border-b border-border text-xs text-ink-secondary">
        <label className="inline-flex items-center gap-2">
          <span className="text-ink-tertiary">Template</span>
          <NativeSelect size="sm" wrapClassName="relative flex w-[14rem]" value={typeId} onChange={(e) => changeTemplate(e.target.value)} className="h-8 max-md:h-11 text-xs font-medium text-ink bg-paper border border-border rounded-md">
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <span className="tabular-nums">
          {plural(total, "row")} · {plural(file.csv.header.length, "column")} · {DELIMITER[file.csv.delimiter]}
          {zip ? ` · ${plural(file.zipFiles?.length ?? 0, "file")} in the ZIP` : ""}
        </span>
        <span className="ms-auto flex items-center gap-2 min-h-8">
          {rememberedN > 0 && (
            <>
              <span className="text-ink-tertiary">
                {plural(rememberedN, "column")} placed as in the last import into {typeName(typeId)}.
              </span>
              <button type="button" onClick={matchAgain} className={`${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer`}>
                Match by name instead
              </button>
            </>
          )}
        </span>
      </div>
      {(file.encoding || file.csv.openQuote) && (
        <div data-part="file-notes" role="note" className="bleed shrink-0 py-2 space-y-1 border-b border-border text-xs text-warning-label text-pretty">
          {file.encoding && <p>Read as Windows (Western) encoding; save as CSV UTF-8 to avoid&nbsp;this.</p>}
          {file.csv.openQuote && (
            <p>
              Row {file.csv.openQuote.toLocaleString()} opens a quote that never closes, so every row after it was read into one cell. Close the quote and choose the file&nbsp;again.
            </p>
          )}
        </div>
      )}
      <div className="bleed flex-1 min-h-0 overflow-auto py-4 space-y-3">
        <ColumnMapping columns={columns} targets={targets} onTarget={setTarget} label={`Columns of ${file.name}`} />
        <p className="text-xs text-ink-tertiary text-pretty">
          Several values in one cell are separated with “|”. Dates are dd/mm/yyyy or yyyy-mm-dd, a range from:to, a location latitude|longitude, a link label|address. A thesaurus value inside a group is written&nbsp;group::value.
        </p>
      </div>
      <p role="status" className={`bleed shrink-0 md:h-10 max-md:py-2 flex items-center border-t border-border text-xs ${hasTitle && !(job && dry.stop) ? "text-ink-secondary" : "text-warning-label"}`}>
        <span className="md:truncate max-md:text-pretty" title={line}>
          {line}
        </span>
      </p>
      {phone ? (
        <p aria-label="What this import would do" className="bleed shrink-0 min-h-12 py-2 flex items-center border-t border-border bg-warm text-xs text-ink-secondary tabular-nums text-pretty">
          {items
            .filter((it) => it.value !== 0 || it.id === "ready")
            .map((it) => `${it.value.toLocaleString()} ${it.label}`)
            .join(" · ")}
        </p>
      ) : (
        <CountStrip label="What this import would do" className="bleed" items={items} />
      )}
    </Modal>
  );
}
