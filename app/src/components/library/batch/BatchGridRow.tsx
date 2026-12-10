import { memo, useMemo, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import { useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";
import { Check, CopyPlus, Paperclip, X } from "lucide-react";
import { stagedStatesAtom, type StagedState } from "../../../atoms/fileUploads";
import { DOC, FILES, KIND_LABEL, TITLE, type BatchColumn, type BatchFileRef, type BatchRow, type CellInfo, type RowCheck, type TemplateGrid } from "../../../utils/batchGrid";
import { CELL_FRAME, CELL_INPUT } from "../../shared/cellEditor";
import { FileCell } from "../../shared/FileCell";
import { NewChip } from "../../shared/NewChip";
import { RowStatusChip } from "../../shared/RowStatusChip";

/** The grid's handlers, one stable object for every row (rows are memoised;
 *  a new function per render would redraw all of them on each keystroke). */
export interface BatchRowApi {
  setCell: (rowKey: string, colId: string, value: string) => void;
  focus: (rowKey: string, colId: string, value: string) => void;
  blur: (rowKey: string, colId: string, value: string) => void;
  key: (rowKey: string, colId: string, e: KeyboardEvent<HTMLElement>) => void;
  paste: (rowKey: string, colId: string, e: ClipboardEvent<HTMLInputElement>) => void;
  select: (rowKey: string, range: boolean) => void;
  duplicate: (rowKey: string) => void;
  remove: (rowKey: string) => void;
  choose: (rowKey: string, colId: string) => void;
  fileAction: (rowKey: string, colId: string, state: StagedState["state"]) => void;
  dragFile: (rowKey: string, e: DragEvent<HTMLElement>) => void;
}

const same = (a?: StagedState, b?: StagedState) => a?.state === b?.state && a?.percent === b?.percent;

/** One staged file's state, read by the cell that shows it: a tick of the
 *  upload queue redraws the file cells and nothing else. */
function useStaged(key: string): StagedState | undefined {
  const one = useMemo(() => selectAtom(stagedStatesAtom, (m) => m.get(key), same), [key]);
  return useAtomValue(one);
}

function LiveFile({ file, onAction }: { file: BatchFileRef; onAction: (state: StagedState["state"]) => void }) {
  const s = useStaged(file.key);
  const state = s?.state ?? "missing";
  return (
    <FileCell
      name={file.name}
      kind={file.kind === "pdf" ? undefined : KIND_LABEL[file.kind]}
      state={state}
      percent={s?.percent}
      action={state === "failed" ? (s?.retry ? { label: "Retry", onClick: () => onAction(state) } : undefined) : state === "missing" ? { label: "Add again", onClick: () => onAction(state) } : undefined}
    />
  );
}

/** Several supporting files in one cell: the count, and their upload as one
 *  figure. */
function LiveFiles({ files }: { files: BatchFileRef[] }) {
  const keys = files.map((f) => f.key).join("|");
  const one = useMemo(
    () =>
      selectAtom(
        stagedStatesAtom,
        (m) => {
          const states = files.map((f) => m.get(f.key));
          const bad = states.some((s) => !s || s.state === "failed" || s.state === "missing");
          const done = states.every((s) => s?.state === "uploaded");
          return `${bad ? "bad" : done ? "done" : "up"}:${Math.round(states.reduce((a, s) => a + (s?.percent ?? 0), 0) / Math.max(1, states.length))}`;
        },
      ),
    [keys], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [state, percent] = useAtomValue(one).split(":");
  return (
    <span className="flex items-center gap-1.5 min-w-0 flex-1">
      <Paperclip size={13} aria-hidden className={`shrink-0 ${state === "bad" ? "text-seal-label" : "text-ink-tertiary"}`} />
      <span className="min-w-0 flex-1 truncate text-start">{files.length} files</span>
      {state === "done" && <Check size={12} aria-hidden className="shrink-0 text-success" />}
      {state === "up" && (
        <>
          <span className="shrink-0 text-meta tabular-nums text-ink-tertiary">{percent}%</span>
          <span aria-hidden className="absolute bottom-0 start-0 h-0.5 bg-carbon" style={{ width: `${percent}%` }} />
        </>
      )}
    </span>
  );
}

const TINT = { "": "", warn: "bg-warning-light", fail: "bg-seal-tint" } as const;
/** Where the pinned columns stop: row number (2.5rem), Status (6.5rem). */
export const STICK = { num: "start-0", status: "start-10", title: "start-[9rem]" } as const;

interface RowProps {
  row: BatchRow;
  /** The row's number in its tab. */
  n: number;
  grid: TemplateGrid;
  check: RowCheck;
  /** The focused column, when the focus is on this row. */
  focusCol: string | null;
  selected: boolean;
  /** Files are dragged over this row. */
  dropOver: boolean;
  /** The columns set to "All rows", and the row that holds their value
   *  (absent on that row itself). */
  locked: string[];
  first?: BatchRow;
  targetColor: (typeId: string) => string | undefined;
  hintId: string;
  listId: (colId: string) => string | undefined;
  api: BatchRowApi;
}

export const BatchGridRow = memo(function BatchGridRow({ row, n, grid, check, focusCol, selected, dropOver, locked, first, targetColor, hintId, listId, api }: RowProps) {
  const lit = selected || focusCol !== null;
  const ground = lit ? "bg-parchment" : "bg-paper";
  const st = check.status;
  const issue = st?.kind === "fix" || st?.kind === "refused";
  const valueOf = (colId: string) => (first && colId !== TITLE && locked.includes(colId) ? first.cells[colId] : row.cells[colId]) ?? "";

  const cell = (c: BatchColumn, i: number) => {
    const info: CellInfo | undefined = check.infos[c.id];
    const tint = TINT[info?.tint ?? ""];
    const sticky = c.kind === "title" ? `sticky z-[1] ${STICK.title} ${tint || ground}` : tint || (lit ? "bg-parchment" : "");
    const label = `Row ${n}, ${c.label}`;
    const invalid = info?.blocks || undefined;
    const ring = "focus:outline-none focus:ring-2 focus:ring-inset focus:ring-carbon/40";
    if (c.kind === "doc" || c.kind === "files") {
      const list = c.kind === "doc" ? (row.doc ? [row.doc] : []) : (row.files ?? []);
      return (
        <td key={c.id} role="gridcell" aria-colindex={i + 3} className={`p-0 border-b border-e border-border-soft ${sticky}`}>
          <div
            className="relative h-8 text-xs text-ink"
            draggable={c.kind === "doc" && !!row.doc}
            onDragStart={c.kind === "doc" && row.doc ? (e) => api.dragFile(row.key, e) : undefined}
          >
            {/* The cell's own target: Enter chooses a file, the arrows move. */}
            <button
              type="button"
              data-cell={`${row.key}:${c.id}`}
              aria-label={`${label}${list.length ? `: ${list.map((f) => f.name).join(", ")}` : ", empty"}`}
              aria-invalid={invalid}
              aria-describedby={info?.message ? hintId : undefined}
              onFocus={() => api.focus(row.key, c.id, "")}
              onKeyDown={(e) => api.key(row.key, c.id, e)}
              onClick={() => !list.length && api.choose(row.key, c.id)}
              className={`absolute inset-0 w-full cursor-pointer ${ring}`}
            />
            <div className="absolute inset-0 flex items-center gap-1.5 px-2 whitespace-nowrap overflow-hidden pointer-events-none [&_button]:pointer-events-auto">
              {list.length === 0 ? (
                c.kind === "doc" && check.filled ? <span className="text-ink-tertiary">Drop a PDF</span> : null
              ) : list.length === 1 ? (
                <LiveFile file={list[0]} onAction={(s) => api.fileAction(row.key, c.id, s)} />
              ) : (
                <LiveFiles files={list} />
              )}
            </div>
          </div>
        </td>
      );
    }
    const isLocked = !!first && locked.includes(c.id);
    const value = valueOf(c.id);
    // "new" in words: a related row's title, a cell naming one, a title or
    // value the run will add.
    const newRow = c.kind === "title" && !!row.related;
    const fresh = !!info?.news?.length || !!info?.made || newRow;
    const lead =
      fresh ? (
        <NewChip />
      ) : c.kind === "relation" && value.trim() && !info?.blocks ? (
        <span aria-hidden className="w-2 h-2 shrink-0 rounded-[2px]" style={{ backgroundColor: targetColor(c.targetTypeId) }} />
      ) : null;
    return (
      <td key={c.id} role="gridcell" aria-colindex={i + 3} className={`p-0 border-b border-e border-border-soft ${sticky}`}>
        <div className={`flex items-center h-8 ${lead ? "ps-2 gap-1.5" : ""} ${CELL_FRAME}`}>
          {lead}
          <input
            data-cell={`${row.key}:${c.id}`}
            aria-label={newRow ? `${label}, new related entity` : info?.made ? `${label}, names a new related entity` : label}
            aria-invalid={invalid}
            aria-describedby={info?.message ? hintId : undefined}
            value={value}
            readOnly={isLocked}
            list={listId(c.id)}
            placeholder={info?.placeholder ?? (n === 1 && c.kind === "field" ? (c.field.type === "date" ? "dd/mm/yyyy" : c.field.type === "multiselect" ? "a; b" : "") : "")}
            onFocus={(e) => api.focus(row.key, c.id, e.currentTarget.value)}
            onBlur={(e) => api.blur(row.key, c.id, e.currentTarget.value)}
            onChange={(e) => api.setCell(row.key, c.id, e.target.value)}
            onKeyDown={(e) => api.key(row.key, c.id, e)}
            onPaste={(e) => api.paste(row.key, c.id, e)}
            title={isLocked ? "Same for all rows: edit the first row" : undefined}
            className={`${CELL_INPUT} h-8 ${lead ? "pe-2" : "px-2"} text-xs ${isLocked ? "text-ink-tertiary" : "text-ink"}`}
          />
        </div>
      </td>
    );
  };

  return (
    <tr data-row={row.key} aria-rowindex={n + 1} aria-selected={selected || undefined} className={`group ${dropOver ? "outline-2 -outline-offset-2 outline-carbon/60" : ""}`}>
      <th
        scope="row"
        className={`sticky z-[1] ${STICK.num} p-0 text-center text-meta font-normal tabular-nums border-b border-e border-border-soft ${ground} ${
          issue ? "text-warning-label" : "text-ink-tertiary"
        }`}
      >
        <button
          type="button"
          aria-label={`Select row ${n}`}
          aria-pressed={selected}
          onClick={(e) => api.select(row.key, e.shiftKey)}
          className="w-full h-8 inline-flex items-center justify-center cursor-pointer rounded-sm hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-carbon/40"
        >
          {selected ? <Check size={12} aria-hidden className="text-ink" /> : n}
        </button>
      </th>
      <td role="gridcell" aria-colindex={2} className={`sticky z-[1] ${STICK.status} p-0 border-b border-e border-border-soft ${ground}`}>
        <div className="flex items-center h-8 px-2">
          {st?.kind === "ready" &&
            (check.update ? <RowStatusChip tone="ready" label="Updates" title={`Updates “${check.update.title}”: its values are replaced by this row's`} /> : <RowStatusChip tone="ready" label="Ready" />)}
          {st?.kind === "incomplete" && <RowStatusChip tone="quiet" label="Incomplete" title={`No value yet for ${st.missing.join(", ")}`} />}
          {st?.kind === "fix" && <RowStatusChip tone="fix" label={`${st.n} to fix`} />}
          {st?.kind === "refused" && <RowStatusChip tone="failed" label="Not created" title={st.reason} />}
        </div>
      </td>
      {grid.columns.map(cell)}
      <td className={`p-0 border-b border-border-soft ${lit ? "bg-parchment" : ""}`}>
        <span className="flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
          <button
            type="button"
            aria-label={`Duplicate row ${n}`}
            title="Duplicate row"
            onClick={() => api.duplicate(row.key)}
            className="w-6 h-7 inline-flex items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-warm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30"
          >
            <CopyPlus size={12} aria-hidden />
          </button>
          <button
            type="button"
            aria-label={`Remove row ${n}`}
            title="Remove row"
            onClick={() => api.remove(row.key)}
            className="w-6 h-7 inline-flex items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-warm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30"
          >
            <X size={12} aria-hidden />
          </button>
        </span>
      </td>
    </tr>
  );
});

export { DOC, FILES };
