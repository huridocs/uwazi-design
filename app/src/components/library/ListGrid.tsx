import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { Pencil } from "lucide-react";
import { DataTable, type Column, type DataTableProps } from "../shared/DataTable";
import { CELL_FRAME, CELL_FRAME_INVALID, CELL_INPUT } from "../shared/cellEditor";
import { formEntityIdsAtom } from "../../atoms/dirtyGuard";
import { saveCellEditAtom, undoAtom, undoStatusAtom } from "../../atoms/entityChanges";
import { notificationsAtom } from "../../atoms/notifications";
import { labelsForKeys, thesauriAtom, thesaurusBindingsAtom } from "../../atoms/thesauri";
import { LANGUAGES, type Language } from "../../atoms/language";
import { entityCorpusOf, getEntity, type Entity } from "../../data/entities";
import { getEntityProfile } from "../../data/entityProfiles";
import type { MetadataField } from "../../data/metadata";
import { templateMirror } from "../../data/templates/mirror";
import { gridLookups } from "../../utils/batchGrid";
import { asRecordDate, scalarCellMessage } from "../../utils/cellValues";
import { requiredNames } from "../../utils/createRules";
import type { EditResult } from "../../utils/createEntity";
import { parseDateValue } from "../../utils/dateValue";
import { activeDatePattern, datePatternLabel, formatDateDisplay, parsePatternInput } from "../../utils/dateFormat";
import { LOCKED_HINT, cellEditResult, listCellKind, metaColumnName, parseCell, type ListCellKind } from "../../utils/listCellEdit";
import { foldLabel } from "../../utils/titleMatch";

/** The Library List with its cells editable in place (creation proposal,
 *  area 5, phase 1; desktop only). The row keeps its meaning: one tab stop
 *  (the row's button), a click previews, modifier clicks select. Cells are a
 *  second layer:
 *  - the inline-end arrow on a row enters its cells (roving, `tabIndex -1`);
 *    arrows move, Up and Down keep the column, Home and End go to the row's
 *    ends, Escape returns to the row;
 *  - Enter or F2 edits a cell, a typed character replaces its value, a
 *    double-click or the hover and focus pencil edits it;
 *  - in the editor Enter commits and moves down, Tab commits and moves right,
 *    Escape cancels, a blur commits a valid value and drops an invalid one.
 *  Title, text, numeric, date and select cells edit; every other cell is
 *  `aria-readonly`, and so is every cell of an entity whose form is open.
 *  Each commit writes one field (`saveCellEditAtom`), as ONE undo with its
 *  Beacon line; Cmd/Ctrl+Z undoes the latest outside a text box. */

type TableProps = Omit<DataTableProps<Entity>, "grid" | "columns" | "data">;

export interface ListGridProps extends TableProps {
  columns: Column<Entity>[];
  data: Entity[];
  /** The columns' labels by id, as the messages name them. */
  labels: Record<string, string>;
  /** Rows in the whole list, and the page's first row's index in it. */
  total: number;
  rowOffset: number;
  language: Language;
}

interface Editing {
  rowId: string;
  colId: string;
  /** What the cell's editor opened with: the same text again is no change. */
  before: string;
  /** A typed character that replaced the value and opened the editor. */
  seed: string | null;
  message: string | null;
}

/** The grid that made the latest cell change: a Cmd/Ctrl+Z with the focus on
 *  no control is its (Split draws two Lists). */
let lastGrid: object | null = null;

export function ListGrid({ columns, data, labels, total, rowOffset, language, ...table }: ListGridProps) {
  const store = useStore();
  const locked = useAtomValue(formEntityIdsAtom);
  const saveCell = useSetAtom(saveCellEditAtom);
  const setNotifications = useSetAtom(notificationsAtom);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [line, setLine] = useState<{ text: string; error: boolean } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const lineId = useId();
  const optionsId = useId();
  const self = useRef({});
  /** The changes this List made, newest last: what Cmd/Ctrl+Z undoes. */
  const undoRefs = useRef<{ ref: string; rowId: string; colId: string; label: string }[]>([]);
  /** Set by a key handler before the editor closes, so the blur that follows
   *  does not commit a second time. */
  const closing = useRef(false);
  /** The cell to focus once the table has drawn: by row, else the row now at
   *  that place on the page (a commit can filter its row out). */
  const pendingFocus = useRef<{ rowId: string; colId: string; index: number } | null>(null);

  const colIds = columns.map((c) => c.id);
  const rowIndex = (rowId: string) => data.findIndex((e) => e.id === rowId);
  const cellEl = (rowId: string, colId: string) =>
    wrapRef.current?.querySelector<HTMLElement>(`tr[data-row-id="${CSS.escape(rowId)}"] td[data-column="${CSS.escape(colId)}"]`) ?? null;
  useLayoutEffect(() => {
    const p = pendingFocus.current;
    if (!p) return;
    pendingFocus.current = null;
    const row = rowIndex(p.rowId) >= 0 ? p.rowId : data[Math.min(p.index, data.length - 1)]?.id;
    const td = row ? cellEl(row, p.colId) : null;
    td?.focus();
    if (td) revealCell(td);
  });

  /* ── What a cell edits ── */
  const cellLang = (e: Entity): Language => (entityCorpusOf(e.id) === "cejil" ? "ES" : language);
  const kindOf = (e: Entity, colId: string): ListCellKind | null => {
    if (colId === "title") return "title";
    const name = metaColumnName(colId);
    if (!name) return null;
    const prop = templateMirror(entityCorpusOf(e.id), e.typeId)?.properties.find((p) => p.name === name);
    // A select bound to no thesaurus has no values to choose from.
    if (prop?.type === "select" && !prop.content) return null;
    return listCellKind(colId, prop);
  };
  const fieldOf = (e: Entity, name: string, l: Language) =>
    (getEntityProfile(e.id).metadata[l] ?? []).find((f) => f.id === name && f.type !== "relationship") as MetadataField | undefined;
  const lookups = (e: Entity) => {
    const corpus = entityCorpusOf(e.id);
    return gridLookups({
      corpus,
      language: cellLang(e),
      thesauri: store.get(thesauriAtom(corpus)),
      bindings: store.get(thesaurusBindingsAtom(corpus)),
      entities: [],
      staged: new Map(),
      typeName: () => "",
    });
  };
  const openText = (e: Entity, colId: string, kind: ListCellKind) => {
    if (kind === "title") return e.title;
    const f = fieldOf(e, metaColumnName(colId)!, cellLang(e));
    if (!f) return "";
    return kind === "date" ? formatDateDisplay(f.value) : f.value;
  };

  const start = (e: Entity, colId: string, seed: string | null) => {
    if (locked.has(e.id)) {
      setLine({ text: `${e.title}: ${LOCKED_HINT}.`, error: false });
      return;
    }
    const kind = kindOf(e, colId);
    if (!kind) return;
    closing.current = false;
    setEditing({ rowId: e.id, colId, before: openText(e, colId, kind), seed, message: null });
    setLine(null);
  };

  /** Commit `text` in the open editor. False when the value is refused: the
   *  editor stays, with the problem on the line under the table. */
  const commit = (text: string): boolean => {
    if (!editing) return true;
    const e = data.find((x) => x.id === editing.rowId) ?? getEntity(editing.rowId);
    const kind = e ? kindOf(e, editing.colId) : null;
    if (!e || !kind) return true;
    const corpus = entityCorpusOf(e.id);
    const template = templateMirror(corpus, e.typeId);
    const lang = cellLang(e);
    const name = kind === "title" ? "title" : metaColumnName(editing.colId)!;
    const label = labels[editing.colId] ?? name;
    const field = kind === "title" ? undefined : fieldOf(e, name, lang);
    const L = kind === "select" && field ? lookups(e) : null;
    const parsed = parseCell(kind, text, {
      label,
      required: requiredNames(template).has(name),
      templateName: template?.name ?? "its",
      before: editing.before,
      options: L && field ? L.options(e.typeId, field) : undefined,
      fold: foldLabel,
      // The collection's format first, then what Batch entry reads
      // (dd/mm/yyyy, ISO, a named month).
      date: (t) => {
        const iso = parsePatternInput(t);
        const d = iso ? new Date(`${iso}T00:00:00Z`) : parseDateValue(t);
        return d && !Number.isNaN(d.getTime()) ? asRecordDate(d) : null;
      },
      datePattern: datePatternLabel(activeDatePattern()),
      issue: (t) => (field ? scalarCellMessage(field, t) : null),
    });
    if (parsed.kind === "refused") {
      setEditing({ ...editing, message: parsed.message });
      setLine({ text: `${e.title}, ${label}: ${parsed.message}`, error: true });
      return false;
    }
    setEditing(null);
    if (parsed.kind === "same") return true;

    const t = L && field ? L.thesaurus(e.typeId, field) : null;
    const edit = cellEditResult(kind, parsed, {
      lang,
      languages: LANGUAGES,
      fieldIn: (l) => fieldOf(e, name, l),
      selectLabel: (l, id) => labelsForKeys([id], t ? t.values : null, corpus).byLang[l][0] ?? "",
    });
    const result: EditResult = { titles: edit.titles as Record<Language, string>, fieldsByLang: edit.fieldsByLang };
    const ref = saveCell({ id: e.id, result, language: lang });
    if (!ref) return true;
    const title = getEntity(e.id)?.title ?? e.title;
    setNotifications((prev) => [
      {
        id: `n-cell-${Date.now()}`,
        kind: "success",
        title: `${label} changed on ${title}`,
        detail: "Undo restores the previous value until the entity is changed again.",
        time: Date.now(),
        read: false,
        action: { label: "Undo", kind: "undo" as const, ref },
      },
      ...prev,
    ]);
    setLine({ text: `${label} saved`, error: false });
    undoRefs.current.push({ ref, rowId: e.id, colId: editing.colId, label });
    lastGrid = self.current;
    return true;
  };

  /* ── Cmd/Ctrl+Z: the latest change this List made, outside a text box ── */
  useEffect(() => {
    const onKey = (ev: globalThis.KeyboardEvent) => {
      if (!(ev.metaKey || ev.ctrlKey) || ev.shiftKey || ev.altKey || ev.key.toLowerCase() !== "z" || ev.defaultPrevented) return;
      const t = ev.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable='true'], [contenteditable='']")) return;
      // An open dialog's (a closed slide-over keeps `aria-modal`, inert).
      if ([...document.querySelectorAll('[aria-modal="true"]')].some((m) => !m.closest("[inert]"))) return;
      const inside = !!t && !!wrapRef.current?.contains(t);
      if (!inside && (lastGrid !== self.current || (t && t !== document.body))) return;
      // The newest change still on the undo stack (a Beacon Undo may have
      // taken some already).
      // A refused one stays the latest: the next Cmd/Ctrl+Z says so again
      // rather than undoing an older change.
      while (undoRefs.current.length && !store.get(undoStatusAtom(undoRefs.current[undoRefs.current.length - 1].ref)).op) undoRefs.current.pop();
      const last = undoRefs.current[undoRefs.current.length - 1];
      if (!last) return;
      ev.preventDefault();
      const title = getEntity(last.rowId)?.title ?? "the entity";
      if (store.set(undoAtom, last.ref)) {
        undoRefs.current.pop();
        setLine({ text: `${last.label} restored on ${title}`, error: false });
        const index = rowIndex(last.rowId);
        if (index >= 0) pendingFocus.current = { rowId: last.rowId, colId: last.colId, index };
      } else setLine({ text: `${title} was changed again after this edit, so its Undo is refused.`, error: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* ── Moving ── */
  const focusCell = (rowId: string, colId: string) => {
    const td = cellEl(rowId, colId);
    if (!td) return;
    td.focus();
    revealCell(td);
  };
  const neighbour = (rowId: string, colId: string, dRow: number, dCol: number) => {
    const r = Math.max(0, Math.min(data.length - 1, rowIndex(rowId) + dRow));
    const c = Math.max(0, Math.min(colIds.length - 1, colIds.indexOf(colId) + dCol));
    return { rowId: data[r]?.id ?? rowId, colId: colIds[c] ?? colId, index: r };
  };

  const onGridKeyDown = (ev: KeyboardEvent<HTMLDivElement>) => {
    if (ev.defaultPrevented || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const t = ev.target as HTMLElement;
    const rtl = getComputedStyle(t).direction === "rtl";
    const fwd = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    const rowId = t.closest("tr")?.getAttribute("data-row-id");
    if (!rowId) return;
    if (t.getAttribute("data-part") === "primary-action") {
      if (ev.key === fwd && colIds.length) {
        ev.preventDefault();
        focusCell(rowId, colIds[0]);
      }
      return;
    }
    if (t.tagName !== "TD") return;
    const colId = t.getAttribute("data-column") ?? "";
    const go = (dRow: number, dCol: number) => {
      ev.preventDefault();
      const n = neighbour(rowId, colId, dRow, dCol);
      focusCell(n.rowId, n.colId);
    };
    const e = data.find((x) => x.id === rowId);
    switch (ev.key) {
      case fwd:
        return go(0, 1);
      case back:
        return go(0, -1);
      case "ArrowDown":
        return go(1, 0);
      case "ArrowUp":
        return go(-1, 0);
      case "Home":
        ev.preventDefault();
        return focusCell(rowId, colIds[0]);
      case "End":
        ev.preventDefault();
        return focusCell(rowId, colIds[colIds.length - 1]);
      case "Escape":
        ev.preventDefault();
        t.closest("tr")?.querySelector<HTMLElement>('[data-part="primary-action"]')?.focus();
        return;
      case "Enter":
      case "F2":
        ev.preventDefault();
        if (e) start(e, colId, null);
        return;
    }
    // A typed character replaces the value and starts editing.
    if (e && ev.key.length === 1 && ev.key !== " " && kindOf(e, colId)) {
      ev.preventDefault();
      start(e, colId, ev.key);
    }
  };

  /* ── The editor's keys ── */
  const onEditorKey = (ev: KeyboardEvent<HTMLInputElement>, text: string) => {
    if (!editing) return;
    const { rowId, colId } = editing;
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      closing.current = true;
      setEditing(null);
      setLine(null);
      pendingFocus.current = { rowId, colId, index: rowIndex(rowId) };
      return;
    }
    if (ev.key === "Enter" || ev.key === "Tab") {
      ev.preventDefault();
      ev.stopPropagation();
      const next = ev.key === "Enter" ? neighbour(rowId, colId, 1, 0) : neighbour(rowId, colId, 0, ev.shiftKey ? -1 : 1);
      closing.current = true;
      if (commit(text)) pendingFocus.current = next;
      else closing.current = false;
      return;
    }
    // Arrows, Home and End move the caret while editing.
    ev.stopPropagation();
  };
  const onEditorBlur = (text: string) => {
    if (closing.current) return;
    // A valid value is kept; an invalid one is dropped.
    if (!commit(text)) {
      setEditing(null);
      setLine(null);
    }
  };

  /* ── Cells ── */
  const editable = (e: Entity, colId: string) => !locked.has(e.id) && !!kindOf(e, colId);
  const wrapped: Column<Entity>[] = columns.map((col) => ({
    ...col,
    cell: (row, i) => {
      if (editing?.rowId === row.id && editing.colId === col.id) {
        const kind = kindOf(row, col.id);
        const options =
          kind === "select"
            ? (() => {
                const f = fieldOf(row, metaColumnName(col.id)!, cellLang(row));
                return f ? lookups(row).options(row.typeId, f) : [];
              })()
            : [];
        return (
          <>
            <span aria-hidden className="invisible flex min-w-0">
              {col.cell(row, i)}
            </span>
            <CellEditor
            key={`${row.id}:${col.id}`}
            initial={editing.seed ?? editing.before}
            label={`${labels[col.id] ?? col.id}, ${row.title}`}
            invalid={!!editing.message}
            describedBy={editing.message ? lineId : undefined}
            listId={options.length ? optionsId : undefined}
            options={options.map((o) => o.label)}
            onKey={onEditorKey}
            onBlur={onEditorBlur}
          />
          </>
        );
      }
      const content = col.cell(row, i);
      if (!editable(row, col.id)) return content;
      return (
        <>
          {content}
          <button
            type="button"
            tabIndex={-1}
            data-part="edit-cell"
            aria-label={`Edit ${labels[col.id] ?? col.id}, ${row.title}`}
            title="Edit"
            onClick={(ev: MouseEvent) => {
              ev.stopPropagation();
              start(row, col.id, null);
            }}
            className="shrink-0 ms-auto w-6 h-6 inline-flex items-center justify-center rounded-md text-ink-tertiary hover:text-ink hover:bg-warm cursor-pointer
              opacity-0 group-hover/cell:opacity-100 group-focus/cell:opacity-100"
          >
            <Pencil size={12} aria-hidden />
          </button>
        </>
      );
    },
  }));

  return (
    <div ref={wrapRef} data-component="ListGrid" onKeyDown={onGridKeyDown}>
      <DataTable
        {...table}
        columns={wrapped}
        data={data}
        grid={{
          rowCount: total,
          rowIndexOffset: rowOffset,
          cellProps: (row, colId) => {
            const kind = kindOf(row, colId);
            const isLocked = !!kind && locked.has(row.id);
            const here = editing?.rowId === row.id && editing.colId === colId;
            return {
              tabIndex: -1,
              "aria-readonly": !kind || isLocked ? true : undefined,
              "aria-invalid": here && editing?.message ? true : undefined,
              title: isLocked ? LOCKED_HINT : undefined,
              "data-editable": kind && !isLocked ? "" : undefined,
              // The cell being edited takes the row's height, for the editor.
              className: `${here ? "self-stretch" : ""} group/cell focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-carbon/40`,
              onDoubleClick: kind
                ? (ev) => {
                    ev.stopPropagation();
                    if (!here) start(row, colId, null);
                  }
                : undefined,
              // The second click of a double-click is the cell's, not the
              // row's (which would toggle the preview it just opened); so is
              // any click inside an open editor.
              onClick: (ev) => {
                if (ev.detail > 1 || here) ev.stopPropagation();
              },
            };
          },
        }}
      />
      {/* The cells' one line: a refused value (the editor points at it), a
          locked row, or what was saved and undone. Always mounted at one
          height, so the table never moves. */}
      <p
        id={lineId}
        role="status"
        data-part="cell-line"
        className={`sticky start-0 w-fit max-w-full h-5 mt-1 text-xs truncate ${line?.error ? "text-seal-label" : "text-ink-tertiary"}`}
      >
        {line?.text ?? ""}
      </p>
    </div>
  );
}

/** The lane a wide List scrolls sideways in (`DataTable overflow="host"`). */
function sideScroller(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const x = getComputedStyle(p).overflowX;
    if ((x === "auto" || x === "scroll") && p.scrollWidth > p.clientWidth) return p;
  }
  return null;
}

/** Bring a focused cell out from under the sticky Title column, which the
 *  browser's own focus scroll does not see; the Title cell itself scrolls
 *  the lane back to its start. */
function revealCell(td: HTMLElement) {
  const lane = sideScroller(td);
  const first = td.closest("tr")?.querySelector<HTMLElement>('td[data-part="cell"]');
  if (!lane || !first) return;
  if (first === td) {
    lane.scrollLeft = 0;
    return;
  }
  const a = first.getBoundingClientRect();
  const b = td.getBoundingClientRect();
  if (getComputedStyle(td).direction === "rtl") {
    if (b.right > a.left) lane.scrollLeft += b.right - a.left;
  } else if (b.left < a.right) lane.scrollLeft -= a.right - b.left;
}

/** The open cell's input: the text lives here, so typing redraws only it. */
function CellEditor({
  initial,
  label,
  invalid,
  describedBy,
  listId,
  options,
  onKey,
  onBlur,
}: {
  initial: string;
  label: string;
  invalid: boolean;
  describedBy?: string;
  listId?: string;
  options: string[];
  onKey: (ev: KeyboardEvent<HTMLInputElement>, text: string) => void;
  onBlur: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  return (
    // Over the cell, at the row's own height: the cell keeps its value
    // (hidden) under it, so no row moves while a cell is edited.
    <div className={`absolute inset-0 z-[2] flex items-center rounded-sm bg-paper ${invalid ? CELL_FRAME_INVALID : CELL_FRAME}`}>
      <input
        ref={ref}
        data-part="cell-editor"
        value={text}
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        list={listId}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => onKey(e, text)}
        onBlur={() => onBlur(text)}
        onClick={(e) => e.stopPropagation()}
        className={`${CELL_INPUT} h-full px-2 text-sm text-ink`}
      />
      {listId && (
        <datalist id={listId}>
          {options.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      )}
    </div>
  );
}
