import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { Pencil, Search } from "lucide-react";
import { DataTable, type Column, type DataTableProps } from "../shared/DataTable";
import { CELL_FRAME, CELL_FRAME_INVALID, CELL_INPUT } from "../shared/cellEditor";
import { COMMIT_FILL } from "../shared/warmButton";
import { RelationshipFieldEditor } from "../metadata/RelationshipFieldEditor";
import { dataSourceAtom } from "../../atoms/dataSource";
import { formEntityIdsAtom } from "../../atoms/dirtyGuard";
import { saveCellEditsAtom, undoAtom, undoStatusAtom } from "../../atoms/entityChanges";
import { notificationsAtom } from "../../atoms/notifications";
import { labelsForKeys, thesauriAtom, thesaurusBindingsAtom } from "../../atoms/thesauri";
import { LANGUAGES, type Language } from "../../atoms/language";
import {
  libraryEditRequestAtom,
  libraryOpenEntityIdAtom,
  librarySelectionAtom,
  listActiveColumnAtom,
  requestMetadataFocusAtom,
  toggleSelectionAtom,
} from "../../atoms/library";
import { useDirtyGuard } from "../../hooks/useDirtyGuard";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { entityCorpusOf, getEntity, type Entity } from "../../data/entities";
import { getEntityProfile } from "../../data/entityProfiles";
import type { MetadataField, RelationshipMetadataField } from "../../data/metadata";
import { templateMirror } from "../../data/templates/mirror";
import { gridLookups } from "../../utils/batchGrid";
import { asRecordDate, linkParts, linkValue, scalarCellMessage } from "../../utils/cellValues";
import { linkCellMessage } from "../../utils/linkValue";
import { hasValue, requiredNames } from "../../utils/createRules";
import type { EditResult } from "../../utils/createEntity";
import { parseDateValue } from "../../utils/dateValue";
import { activeDatePattern, datePatternLabel, formatDateDisplay, parsePatternInput } from "../../utils/dateFormat";
import { relationLabel } from "../../utils/inheritance";
import {
  LOCKED_HINT,
  TRANSLATABLE_KINDS,
  otherLanguagesNote,
  POPOVER_KINDS,
  cellEditResult,
  cellValueOf,
  fillDownPlan,
  fillScope,
  fillSummary,
  latestFor,
  listCellKind,
  metaColumnName,
  parseCell,
  parseSet,
  valueForOptions,
  type CellParse,
  type CellValue,
  type FillTarget,
  type ListCellKind,
} from "../../utils/listCellEdit";
import { foldLabel } from "../../utils/titleMatch";

/** The Library List with its cells editable in place (creation proposal,
 *  area 5, phases 1 and 2; desktop only). The row keeps its meaning: one tab
 *  stop (the row's button; the select box is not a stop of its own), a click
 *  previews, modifier clicks select, and Space on the row toggles its
 *  selection while there is one (Shift+Space always). Cells are a second
 *  layer:
 *  - the inline-end arrow on a row enters its cells (roving, `tabIndex -1`);
 *    arrows move, Up and Down keep the column, Home and End go to the row's
 *    ends, Escape returns to the row;
 *  - Enter or F2 edits a cell, a typed character replaces its value, a
 *    double-click or the hover and focus pencil edits it;
 *  - title, text, numeric, date, select and link edit in the cell: Enter
 *    commits and moves down, Tab commits and moves right, Escape cancels, a
 *    blur commits a valid value and drops an invalid one;
 *  - multiselect (ticks), relationship (the form's picker) and markdown (a
 *    textarea) edit in a popover, which commits when it closes with changes
 *    (Done, Escape, a click outside) and gives the focus back to the cell;
 *  - every other type opens the drawer's edit form on that field ("Edit in
 *    form").
 *  Read-only cells are `aria-readonly`, and so is every cell of an entity
 *  whose form is open. Each commit writes one field (`saveCellEditsAtom`) as
 *  ONE undo with its Beacon line; Cmd/Ctrl+D fills the column down into the
 *  selected rows as one undo; Cmd/Ctrl+Z undoes the latest outside a text
 *  box. After a commit the rows keep their places until the focus leaves the
 *  List or the page or sort changes, so Enter goes to the row that was below. */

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
  /** While incomplete rows are being finished (Status › Incomplete): a row's
   *  missing required properties by name. Their empty cells say "required". */
  missingOf?: (e: Entity) => readonly string[];
}

interface Editing {
  rowId: string;
  colId: string;
  kind: ListCellKind;
  /** What the cell's editor opened with: the same text again is no change. */
  before: string;
  /** A typed character that replaced the value and opened the editor. */
  seed: string | null;
  message: string | null;
}

/** Every List's cell changes, newest last, by the grid that made them: a
 *  Cmd/Ctrl+Z with the focus on no control goes to the grid that made the
 *  newest one still on the undo stack (Split draws two Lists). */
const changes: { grid: object; ref: string; corpus: string }[] = [];

export function ListGrid({ columns, data, labels, total, rowOffset, language, missingOf, ...table }: ListGridProps) {
  const store = useStore();
  const locked = useAtomValue(formEntityIdsAtom);
  const saveCells = useSetAtom(saveCellEditsAtom);
  const setNotifications = useSetAtom(notificationsAtom);
  const toggleSelection = useSetAtom(toggleSelectionAtom);
  const setActiveColumn = useSetAtom(listActiveColumnAtom);
  const setPreview = useSetAtom(libraryOpenEntityIdAtom);
  const requestFocus = useSetAtom(requestMetadataFocusAtom);
  const guard = useDirtyGuard();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [line, setLine] = useState<{ text: string; error: boolean } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const lineId = useId();
  const optionsId = useId();
  const self = useRef({});
  /** The changes this List made, newest last: what Cmd/Ctrl+Z undoes. */
  const undoRefs = useRef<{ ref: string; rowId: string; colId: string; label: string; count: number; corpus: string }[]>([]);
  /** Set by a key handler before the editor closes, so the blur that follows
   *  does not commit a second time. */
  const closing = useRef(false);
  /** The cell to focus once the table has drawn: by row, else the row now at
   *  that place on the page (a commit can filter its row out). */
  const pendingFocus = useRef<{ rowId: string; colId: string; index: number } | null>(null);
  /** A Space the row's button handled (selection): its keyup must not click. */
  const spaceTaken = useRef(false);

  /* ── Row order: held after a commit ── The rows as they stood when a cell
     was committed, for this page and sort, so a commit that re-sorts or
     filters its row out moves nothing while the reader is in the cells. */
  const viewKey = `${rowOffset}|${table.sort?.key ?? ""}|${table.sort?.dir ?? ""}`;
  const [held, setHeld] = useState<{ key: string; ids: string[] } | null>(null);
  const rows = useMemo(() => {
    if (!held || held.key !== viewKey) return data;
    const byId = new Map(data.map((e) => [e.id, e]));
    return held.ids.map((id) => byId.get(id) ?? getEntity(id)).filter((e): e is Entity => !!e);
  }, [held, viewKey, data]);
  const holdRows = () => setHeld((h) => (h && h.key === viewKey ? h : { key: viewKey, ids: rows.map((e) => e.id) }));

  const colIds = columns.map((c) => c.id);
  const rowIndex = (rowId: string) => rows.findIndex((e) => e.id === rowId);
  const cellEl = (rowId: string, colId: string) =>
    wrapRef.current?.querySelector<HTMLElement>(`tr[data-row-id="${CSS.escape(rowId)}"] td[data-column="${CSS.escape(colId)}"]`) ?? null;
  useLayoutEffect(() => {
    const p = pendingFocus.current;
    if (!p) return;
    pendingFocus.current = null;
    const row = rowIndex(p.rowId) >= 0 ? p.rowId : rows[Math.min(p.index, rows.length - 1)]?.id;
    const td = row ? cellEl(row, p.colId) : null;
    td?.focus();
    if (td) revealCell(td);
  });
  // The selection bar's "Set <property> for N selected…" follows the List:
  // gone with it, and gone when its column is hidden (Display).
  useEffect(() => () => setActiveColumn(null), [setActiveColumn]);
  const colKey = colIds.join("|");
  useEffect(() => {
    setActiveColumn((c) => (c && !colIds.some((id) => metaColumnName(id) === c.name) ? null : c));
  }, [colKey]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── What a cell edits ── */
  const cellLang = (e: Entity): Language => (entityCorpusOf(e.id) === "cejil" ? "ES" : language);
  const propOf = (e: Entity, name: string) => templateMirror(entityCorpusOf(e.id), e.typeId)?.properties.find((p) => p.name === name);
  const relFieldOf = (e: Entity, name: string) =>
    (getEntityProfile(e.id).metadata[cellLang(e)] ?? []).find((f) => f.id === name && f.type === "relationship") as RelationshipMetadataField | undefined;
  const kindOf = (e: Entity, colId: string): ListCellKind | null => {
    if (colId === "title") return "title";
    const name = metaColumnName(colId);
    if (!name) return null;
    const prop = propOf(e, name);
    if (!prop) return null;
    const rel = prop.type === "relationship" ? relFieldOf(e, name) : undefined;
    return listCellKind(colId, { type: prop.type, content: prop.content, ...(prop.type === "relationship" ? { held: !!rel && !rel.readOnly } : {}) });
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
  /** A select or multiselect's values in the cell's language. */
  const optionsOf = (e: Entity, name: string) => {
    const f = fieldOf(e, name, cellLang(e));
    return f ? lookups(e).options(e.typeId, f) : [];
  };
  /** A multiselect's ticked values, by thesaurus id (a value stored without
   *  its id is found by its label). */
  const tickedOf = (e: Entity, name: string) => {
    const v = valueForOptions(cellValueOf("multiselect", fieldOf(e, name, cellLang(e))), optionsOf(e, name), foldLabel);
    return v?.kind === "multi" ? v.ids : [];
  };
  /** The record's field ids a relationship's connection is stored under. */
  const connectionFieldsOf = (e: Entity, rel: RelationshipMetadataField) =>
    rel.connectionKey
      ? (getEntityProfile(e.id).metadata[cellLang(e)] ?? [])
          .filter((f): f is RelationshipMetadataField => f.type === "relationship" && f.connectionKey === rel.connectionKey)
          .map((f) => f.id)
      : [rel.id];
  const openText = (e: Entity, colId: string, kind: ListCellKind) => {
    if (kind === "title") return e.title;
    const f = fieldOf(e, metaColumnName(colId)!, cellLang(e));
    if (!f) return "";
    if (kind === "date") return formatDateDisplay(f.value);
    if (kind === "link" && f.link) return f.link.label ? `${f.link.label}|${f.link.url}` : f.link.url;
    return f.value;
  };

  /** Open the drawer's edit form on the property ("Edit in form"). */
  const editInForm = (e: Entity, colId: string) => {
    const fieldKey = metaColumnName(colId);
    if (!fieldKey) return;
    guard(() => {
      store.set(libraryEditRequestAtom, e.id);
      setPreview(e.id);
      requestFocus({ entityId: e.id, fieldKey, edit: true });
    });
  };

  const start = (e: Entity, colId: string, seed: string | null) => {
    if (locked.has(e.id)) {
      setLine({ text: `${e.title}: ${LOCKED_HINT}.`, error: false });
      return;
    }
    const kind = kindOf(e, colId);
    if (!kind) return;
    if (kind === "form") return editInForm(e, colId);
    closing.current = false;
    // A popover opens on the value as it is; a typed character is the cell's.
    setEditing({ rowId: e.id, colId, kind, before: openText(e, colId, kind), seed: POPOVER_KINDS.has(kind) ? null : seed, message: null });
    // A text cell writes the reading language alone: the line says so when
    // other languages hold a value (no Auto-translate here).
    const note = TRANSLATABLE_KINDS.has(kind) ? otherLanguagesNote(othersHolding(e, colId)) : null;
    setLine(note ? { text: note, error: false } : null);
  };
  /** The other languages whose record holds a value for this cell's property. */
  const othersHolding = (e: Entity, colId: string) => {
    const name = metaColumnName(colId);
    if (!name) return 0;
    const here = cellLang(e);
    const md = getEntityProfile(e.id).metadata;
    return LANGUAGES.filter((l) => l !== here && (md[l] ?? []).some((f) => f.id === name && f.type !== "relationship" && hasValue(f))).length;
  };

  /** One commit's edit: the field (or title, or connection) alone. */
  const editOf = (e: Entity, colId: string, kind: ListCellKind, v: CellValue): EditResult => {
    const corpus = entityCorpusOf(e.id);
    const name = kind === "title" ? "title" : metaColumnName(colId)!;
    const lang = cellLang(e);
    const f = kind === "select" || kind === "multiselect" ? fieldOf(e, name, lang) : undefined;
    const t = f ? lookups(e).thesaurus(e.typeId, f) : null;
    const rel = kind === "relationship" ? relFieldOf(e, name) : undefined;
    const edit = cellEditResult(kind, v, {
      lang,
      languages: LANGUAGES,
      fieldIn: (l) => fieldOf(e, name, l),
      selectLabel: (l, id) => labelsForKeys([id], t ? t.values : null, corpus).byLang[l][0] ?? "",
      connectionFields: rel ? connectionFieldsOf(e, rel) : undefined,
    });
    return { titles: edit.titles as Record<Language, string>, fieldsByLang: edit.fieldsByLang, ...(edit.connections ? { connections: edit.connections } : {}) };
  };

  /** Write committed values as one undo, with its Beacon line. */
  const write = (items: { e: Entity; kind: ListCellKind; value: CellValue }[], colId: string, label: string, said: string, focusRow: string) => {
    const { ref } = saveCells(items.map(({ e, kind, value }) => ({ id: e.id, result: editOf(e, colId, kind, value), language: cellLang(e) })));
    if (!ref) return false;
    holdRows();
    setNotifications((prev) => [
      {
        id: `n-cell-${Date.now()}`,
        kind: "success",
        title: said,
        detail: `Undo restores the previous ${items.length === 1 ? "value" : "values"} until ${items.length === 1 ? "the entity is" : "one of them is"} changed again.`,
        time: Date.now(),
        read: false,
        action: { label: "Undo", kind: "undo" as const, ref },
      },
      ...prev,
    ]);
    // Keyed on the collection: Cmd/Ctrl+Z after a switch never reaches back.
    const corpus = store.get(dataSourceAtom);
    undoRefs.current.push({ ref, rowId: focusRow, colId, label, count: items.length, corpus });
    changes.push({ grid: self.current, ref, corpus });
    return true;
  };

  /** Commit what the open editor parsed. False when the value is refused:
   *  the editor stays, with the problem on the line under the table. */
  const settle = (parsed: CellParse): boolean => {
    if (!editing) return true;
    const e = rows.find((x) => x.id === editing.rowId) ?? getEntity(editing.rowId);
    if (!e) return true;
    const label = labels[editing.colId] ?? editing.colId;
    if (parsed.kind === "refused") {
      setEditing({ ...editing, message: parsed.message });
      setLine({ text: `${e.title}, ${label}: ${parsed.message}`, error: true });
      return false;
    }
    setEditing(null);
    // The editor's own note (other languages) goes with it.
    setLine(null);
    if (parsed.kind === "same") return true;
    const title = getEntity(e.id)?.title ?? e.title;
    if (write([{ e, kind: editing.kind, value: parsed }], editing.colId, label, `${label} changed on ${title}`, e.id)) setLine({ text: `${label} saved`, error: false });
    return true;
  };

  const requiredHere = (e: Entity, name: string) => {
    const template = templateMirror(entityCorpusOf(e.id), e.typeId);
    return { required: requiredNames(template).has(name), templateName: template?.name ?? "its" };
  };

  /** Commit `text` in the open in-cell editor. */
  const commit = (text: string): boolean => {
    if (!editing) return true;
    const e = rows.find((x) => x.id === editing.rowId) ?? getEntity(editing.rowId);
    const kind = editing.kind;
    if (!e) return true;
    const name = kind === "title" ? "title" : metaColumnName(editing.colId)!;
    const label = labels[editing.colId] ?? name;
    const field = kind === "title" ? undefined : fieldOf(e, name, cellLang(e));
    return settle(
      parseCell(kind, text, {
        label,
        ...requiredHere(e, name),
        before: editing.before,
        options: kind === "select" ? optionsOf(e, name) : undefined,
        fold: foldLabel,
        // The collection's format first, then what Batch entry reads
        // (dd/mm/yyyy, ISO, a named month).
        date: (t) => {
          const iso = parsePatternInput(t);
          const d = iso ? new Date(`${iso}T00:00:00Z`) : parseDateValue(t);
          return d && !Number.isNaN(d.getTime()) ? asRecordDate(d) : null;
        },
        datePattern: datePatternLabel(activeDatePattern()),
        // Batch entry's checks. A link is checked also on a record with no
        // link yet; a label edit that keeps the stored address is not.
        issue: (t) =>
          kind === "link"
            ? linkCellMessage(t, field?.value ? (field.link?.url ?? linkParts(field.value).url) : undefined)
            : field
              ? scalarCellMessage(field, t)
              : null,
        link: linkValue,
      }),
    );
  };

  /** A popover closed: commit what it holds when it changed. Done and
   *  Escape give the focus back to its cell; a click outside leaves it on
   *  what was clicked, unless it fell to the page. */
  const closePopover = (result: { ids: string[] } | { text: string } | null, outside = false) => {
    if (!editing) return;
    const { rowId, colId, kind } = editing;
    setLine(null);
    const e = rows.find((x) => x.id === rowId) ?? getEntity(rowId);
    const name = metaColumnName(colId)!;
    const label = labels[colId] ?? name;
    if (!outside) pendingFocus.current = { rowId, colId, index: rowIndex(rowId) };
    // Again once the popover's focus trap has let go (it gives the focus back
    // to what opened it, after this List's layout effect).
    window.requestAnimationFrame(() => {
      const td = cellEl(rowId, colId);
      const lost = !document.activeElement || document.activeElement === document.body;
      if (td && (outside ? lost : !td.contains(document.activeElement))) td.focus({ preventScroll: true });
    });
    if (!e || !result) {
      setEditing(null);
      return;
    }
    const o = { label, ...requiredHere(e, name) };
    let parsed: CellParse;
    if ("text" in result) parsed = parseCell("markdown", result.text, { ...o, before: editing.before });
    else if (kind === "relationship") parsed = parseSet("relationship", result.ids, relFieldOf(e, name)?.connectedEntityIds ?? [], o);
    else {
      const options = optionsOf(e, name);
      parsed = parseSet("multiselect", result.ids, tickedOf(e, name), { ...o, labelOf: (id) => options.find((x) => x.id === id)?.label ?? id });
    }
    // A refused set keeps nothing open: the line says why.
    if (parsed.kind === "refused") {
      setEditing(null);
      setLine({ text: `${e.title}, ${label}: ${parsed.message}`, error: true });
      return;
    }
    settle(parsed);
  };

  /* ── Fill down: Cmd/Ctrl+D ── The first selected row's value into the
     other selected rows, or, with no selection, the cell above into this
     one. One undo for all; the line counts what was skipped and why. */
  const fillDown = (rowId: string, colId: string) => {
    const label = labels[colId] ?? colId;
    const name = metaColumnName(colId);
    const say = (text: string) => setLine({ text, error: true });
    if (!name) return say(colId === "title" ? "Fill down does not set titles." : `${label} cannot be edited here.`);
    // The selection counts across pages; only this page's rows are filled.
    const chosen = store.get(librarySelectionAtom);
    const selected = rows.filter((r) => chosen.has(r.id));
    const scope = fillScope(selected.length, chosen.size);
    if ("refused" in scope) return say(scope.refused);
    const at = rowIndex(rowId);
    const [source, targets] = scope.from === "selection" ? [selected[0], selected.slice(1)] : [rows[at - 1], rows[at] ? [rows[at]] : []];
    const offPage = scope.from === "selection" ? scope.offPage : 0;
    if (!source) return say("No row above to fill down from.");
    const kind = kindOf(source, colId);
    if (!kind || kind === "form") return say(`${label} on ${source.title} cannot be filled down from the List.`);
    const valueOf = (e: Entity, k: ListCellKind) => (k === "relationship" ? cellValueOf(k, relFieldOf(e, name)) : cellValueOf(k, fieldOf(e, name, cellLang(e)), linkParts));
    const value = valueOf(source, kind);
    if (value.kind === "clear") return say(`${source.title} has no ${label} to fill down.`);
    const plan = fillDownPlan(
      kind,
      value,
      targets.map((t): FillTarget => {
        const k = kindOf(t, colId);
        const mapped = k === kind && (k === "select" || k === "multiselect") ? valueForOptions(value, optionsOf(t, name), foldLabel) : undefined;
        return {
          id: t.id,
          kind: k,
          declared: !!propOf(t, name),
          locked: locked.has(t.id),
          ...(mapped !== undefined ? { value: mapped } : {}),
          ...(k === kind ? { current: valueOf(t, k) } : {}),
          ...(k === "relationship" ? { linksTo: propOf(t, name)?.content ?? "" } : {}),
        };
      }),
      // A relationship fills only rows whose property links to the same
      // template (`content`; empty: any template).
      kind === "relationship" ? (propOf(source, name)?.content ?? "") : undefined,
    );
    const summary = fillSummary(label, targets.length, plan, offPage);
    const byId = new Map(targets.map((t) => [t.id, t]));
    const items = plan.writes.map((w) => ({ e: byId.get(w.id)!, kind, value: w.value }));
    // Every row that could take the value holds it already: nothing to undo.
    if (!items.length && plan.held && plan.held === targets.length)
      return setLine({ text: plan.held === 1 ? `That row already holds this ${label}.` : `The ${plan.held.toLocaleString()} rows already hold this ${label}.`, error: false });
    if (!items.length) return say(summary);
    write(items, colId, label, summary, rowId);
    setLine({ text: summary, error: false });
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
      const corpus = store.get(dataSourceAtom);
      const live = (x: { ref: string }) => !!store.get(undoStatusAtom(x.ref)).op;
      while (changes.length && !live(changes[changes.length - 1])) changes.pop();
      if (!inside && (latestFor(changes, corpus, live)?.grid !== self.current || (t && t !== document.body))) return;
      // The newest change of this collection still on the undo stack (a
      // Beacon Undo may have taken some already).
      // A refused one stays the latest: the next Cmd/Ctrl+Z says so again
      // rather than undoing an older change.
      while (undoRefs.current.length && !live(undoRefs.current[undoRefs.current.length - 1])) undoRefs.current.pop();
      const last = latestFor(undoRefs.current, corpus, live);
      if (!last) return;
      ev.preventDefault();
      const title = getEntity(last.rowId)?.title ?? "the entity";
      if (store.set(undoAtom, last.ref)) {
        undoRefs.current.splice(undoRefs.current.indexOf(last), 1);
        const at = changes.findIndex((c) => c.ref === last.ref);
        if (at >= 0) changes.splice(at, 1);
        setLine({ text: last.count > 1 ? `${last.label} restored on ${last.count} entities` : `${last.label} restored on ${title}`, error: false });
        const index = rowIndex(last.rowId);
        if (index >= 0) pendingFocus.current = { rowId: last.rowId, colId: last.colId, index };
      } else setLine({ text: `${title} was changed again after this edit, so its Undo is refused.`, error: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  // A List that goes (a view or pane switch) takes its changes' keys with it.
  useEffect(() => {
    const me = self.current;
    return () => {
      for (let i = changes.length - 1; i >= 0; i--) if (changes[i].grid === me) changes.splice(i, 1);
    };
  }, []);

  /* ── Moving ── */
  const focusCell = (rowId: string, colId: string) => {
    const td = cellEl(rowId, colId);
    if (!td) return;
    td.focus();
    revealCell(td);
  };
  const neighbour = (rowId: string, colId: string, dRow: number, dCol: number) => {
    const r = Math.max(0, Math.min(rows.length - 1, rowIndex(rowId) + dRow));
    const c = Math.max(0, Math.min(colIds.length - 1, colIds.indexOf(colId) + dCol));
    return { rowId: rows[r]?.id ?? rowId, colId: colIds[c] ?? colId, index: r };
  };

  const onGridKeyDown = (ev: KeyboardEvent<HTMLDivElement>) => {
    if (ev.defaultPrevented || ev.altKey) return;
    const t = ev.target as HTMLElement;
    const rowId = t.closest("tr")?.getAttribute("data-row-id");
    if (!rowId) return;
    if ((ev.metaKey || ev.ctrlKey) && !ev.shiftKey && ev.key.toLowerCase() === "d" && t.tagName === "TD") {
      ev.preventDefault();
      fillDown(rowId, t.getAttribute("data-column") ?? "");
      return;
    }
    if (ev.metaKey || ev.ctrlKey) return;
    const rtl = getComputedStyle(t).direction === "rtl";
    const fwd = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    if (t.getAttribute("data-part") === "primary-action") {
      if (ev.key === fwd && colIds.length) {
        ev.preventDefault();
        focusCell(rowId, colIds[0]);
      } else if (ev.key === " " && (ev.shiftKey || store.get(librarySelectionAtom).size > 0)) {
        // Space toggles the row while selecting (Shift+Space always), as
        // the select box did when it was a stop of its own.
        ev.preventDefault();
        spaceTaken.current = true;
        toggleSelection(rowId);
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
    const e = rows.find((x) => x.id === rowId);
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
    // A typed character replaces the value and starts editing an in-cell
    // editor; it opens a popover as it is.
    const kind = e ? kindOf(e, colId) : null;
    if (e && ev.key.length === 1 && ev.key !== " " && kind && kind !== "form") {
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
  const popoverOf = (row: Entity, colId: string): ReactNode => {
    if (!editing || !POPOVER_KINDS.has(editing.kind)) return null;
    const anchor = cellEl(row.id, colId);
    const label = labels[colId] ?? colId;
    const name = metaColumnName(colId)!;
    const title = `${label}, ${row.title}`;
    if (editing.kind === "markdown")
      return <TextPopover anchor={anchor} title={title} initial={editing.before} note={otherLanguagesNote(othersHolding(row, colId))} onClose={closePopover} />;
    if (editing.kind === "multiselect")
      return <TicksPopover anchor={anchor} title={title} options={optionsOf(row, name)} initial={tickedOf(row, name)} onClose={closePopover} />;
    const rel = relFieldOf(row, name);
    if (!rel) return null;
    return <ConnectionPopover anchor={anchor} title={title} subjectId={row.id} field={rel} onClose={closePopover} />;
  };
  /* An empty required cell, while incomplete rows are being finished: the
     word and the seal tint, as Batch entry marks one. */
  const missingByRow = useMemo(() => (missingOf ? new Map(rows.map((r) => [r.id, missingOf(r)])) : null), [rows, missingOf]);
  const required = (row: Entity, colId: string) => {
    const name = metaColumnName(colId);
    return !!name && !!missingByRow?.get(row.id)?.includes(name);
  };
  const wrapped: Column<Entity>[] = columns.map((col) => ({
    ...col,
    cell: (row, i) => {
      const cellOf = () =>
        required(row, col.id) ? (
          <span data-part="required" className="text-xs text-seal-label">
            required
          </span>
        ) : (
          col.cell(row, i)
        );
      const here = editing?.rowId === row.id && editing.colId === col.id;
      if (here && editing && !POPOVER_KINDS.has(editing.kind)) {
        const options = editing.kind === "select" ? optionsOf(row, metaColumnName(col.id)!) : [];
        return (
          <>
            <span aria-hidden className="invisible flex min-w-0">
              {cellOf()}
            </span>
            <CellEditor
              key={`${row.id}:${col.id}`}
              initial={editing.seed ?? editing.before}
              label={`${labels[col.id] ?? col.id}, ${row.title}`}
              invalid={!!editing.message}
              describedBy={editing.message || line ? lineId : undefined}
              listId={options.length ? optionsId : undefined}
              options={options.map((o) => o.label)}
              onKey={onEditorKey}
              onBlur={onEditorBlur}
            />
          </>
        );
      }
      const content = cellOf();
      if (here)
        return (
          <>
            {content}
            {popoverOf(row, col.id)}
          </>
        );
      if (!editable(row, col.id)) return content;
      const inForm = kindOf(row, col.id) === "form";
      const label = labels[col.id] ?? col.id;
      return (
        <>
          {content}
          <button
            type="button"
            tabIndex={-1}
            data-part="edit-cell"
            aria-label={inForm ? `Edit ${label} in the form, ${row.title}` : `Edit ${label}, ${row.title}`}
            title={inForm ? "Edit in form" : "Edit"}
            onClick={(ev: MouseEvent) => {
              ev.stopPropagation();
              start(row, col.id, null);
            }}
            className={`shrink-0 ms-auto h-6 inline-flex items-center justify-center gap-1 rounded-md text-ink-tertiary hover:text-ink hover:bg-warm cursor-pointer
              opacity-0 group-hover/cell:opacity-100 group-focus/cell:opacity-100 ${inForm ? "absolute end-1 top-1/2 -translate-y-1/2 px-1.5 bg-paper text-meta font-medium" : "w-6"}`}
          >
            <Pencil size={12} aria-hidden />
            {inForm && "Edit in form"}
          </button>
        </>
      );
    },
  }));

  return (
    <div
      ref={wrapRef}
      data-component="ListGrid"
      onKeyDown={onGridKeyDown}
      onKeyUp={(ev) => {
        if (ev.key !== " " || !spaceTaken.current) return;
        spaceTaken.current = false;
        ev.preventDefault();
      }}
      onBlur={() => {
        // The rows take their order again once the focus has left the List
        // (a popover is part of it; a committed editor hands the focus on).
        window.setTimeout(() => {
          const a = document.activeElement;
          if (a && (wrapRef.current?.contains(a) || a.closest('[data-part="cell-popover"]'))) return;
          setHeld(null);
        }, 0);
      }}
    >
      <DataTable
        {...table}
        columns={wrapped}
        data={rows}
        grid={{
          rowCount: total,
          rowIndexOffset: rowOffset,
          cellProps: (row, colId) => {
            const kind = kindOf(row, colId);
            const isLocked = !!kind && locked.has(row.id);
            const here = editing?.rowId === row.id && editing.colId === colId;
            const name = metaColumnName(colId);
            return {
              tabIndex: -1,
              "aria-readonly": !kind || isLocked ? true : undefined,
              "aria-invalid": here && editing?.message ? true : undefined,
              title: isLocked ? LOCKED_HINT : undefined,
              "data-editable": kind && !isLocked ? (kind === "form" ? "form" : "") : undefined,
              // The cell being edited takes the row's height, for the editor.
              className: `${here ? "self-stretch" : ""} ${required(row, colId) && !here ? "self-stretch px-2 rounded-sm bg-seal-tint" : ""} group/cell focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-carbon/40`,
              // Title and read-only cells name no property: the bar's "Set …"
              // goes with them.
              onFocus: () => setActiveColumn(name && kind ? { name, label: labels[colId] ?? name } : null),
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

/* ── Popovers ──────────────────────────────────────────────────────────────
   Drawn on the page (a portal), under the cell or above it where the room is,
   so the List's sideways lane does not clip them. Each closes with what it
   holds (Done, Escape, a click outside); the grid commits it if it changed.
   Escape that a control inside claims (`preventDefault`) is the control's. */

function CellPopover({
  anchor,
  title,
  onDismiss,
  footer,
  children,
}: {
  anchor: HTMLElement | null;
  title: string;
  /** Escape (`outside` false) or a click outside (true). */
  onDismiss: (outside: boolean) => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  const trap = useFocusTrap<HTMLDivElement>(true);
  // Placed in its first render: the trap focuses the first control as it
  // mounts, and a hidden popover cannot take the focus.
  const [at, setAt] = useState(() => placeBy(anchor));
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  useLayoutEffect(() => {
    if (!anchor) return;
    const place = () => setAt(placeBy(anchor));
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor]);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      dismiss.current(false);
    };
    const onDown = (e: PointerEvent) => {
      if (trap.current && !trap.current.contains(e.target as Node)) dismiss.current(true);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [trap]);
  return createPortal(
    <div
      ref={trap}
      role="dialog"
      aria-label={title}
      data-part="cell-popover"
      style={at ? { top: at.top, bottom: at.bottom, left: at.left, width: at.width } : { visibility: "hidden" }}
      className="fixed z-50 flex flex-col max-h-[24rem] rounded-lg bg-paper border border-border shadow-lg"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
      <div className="flex items-center justify-end gap-2 h-10 px-2 shrink-0">{footer}</div>
    </div>,
    document.body,
  );
}

/** Under the cell, or above it where there is more room; at least 18rem wide
 *  and inside the window. */
function placeBy(anchor: HTMLElement | null): { top?: number; bottom?: number; left: number; width: number } | null {
  if (!anchor) return null;
  const r = anchor.getBoundingClientRect();
  const width = Math.max(r.width, 18 * 16);
  const left = Math.min(Math.max(8, r.left), window.innerWidth - width - 8);
  const below = window.innerHeight - r.bottom;
  return below >= 20 * 16 || below >= r.top ? { top: r.bottom + 4, left, width } : { bottom: window.innerHeight - r.top + 4, left, width };
}

const DONE = `h-7 px-3 text-xs font-medium rounded-md ${COMMIT_FILL}`;

/** A multiselect: its thesaurus's values, ticked, with a search. */
function TicksPopover({
  anchor,
  title,
  options,
  initial,
  onClose,
}: {
  anchor: HTMLElement | null;
  title: string;
  options: readonly { id: string; label: string }[];
  initial: string[];
  onClose: (r: { ids: string[] } | null, outside?: boolean) => void;
}) {
  const [ids, setIds] = useState(initial);
  const [query, setQuery] = useState("");
  const q = foldLabel(query.trim());
  const shown = q ? options.filter((o) => foldLabel(o.label).includes(q)) : options;
  const toggle = (id: string) => setIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const done = (outside = false) => onClose({ ids }, outside);
  return (
    <CellPopover
      anchor={anchor}
      title={title}
      onDismiss={done}
      footer={
        <>
          <span className="me-auto text-xs text-ink-tertiary tabular-nums">{ids.length.toLocaleString()} selected</span>
          <button type="button" onClick={() => done()} className={DONE}>
            Done
          </button>
        </>
      }
    >
      <div className="relative">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // Enter ticks the only value left by the search.
            if (e.key === "Enter" && shown.length === 1) {
              e.preventDefault();
              toggle(shown[0].id);
              setQuery("");
            }
          }}
          placeholder="Search values…"
          aria-label={`Search ${title}`}
          className="w-full h-8 ps-3 pe-8 text-xs bg-paper border-b border-border placeholder:text-ink-muted focus:outline-none"
        />
        <Search size={14} aria-hidden className="absolute end-3 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none" />
      </div>
      <ul className="py-1">
        {shown.map((o) => (
          <li key={o.id}>
            <label className="flex items-center gap-2 min-h-8 px-3 text-sm text-ink hover:bg-warm cursor-pointer">
              <input type="checkbox" checked={ids.includes(o.id)} onChange={() => toggle(o.id)} className="w-3.5 h-3.5 accent-ink" />
              <span className="min-w-0 truncate">{o.label}</span>
            </label>
          </li>
        ))}
        {!shown.length && <li className="px-3 py-2 text-xs text-ink-tertiary">No value matches.</li>}
      </ul>
    </CellPopover>
  );
}

/** A markdown value: a textarea; Cmd/Ctrl+Enter is Done. */
function TextPopover({
  anchor,
  title,
  initial,
  note,
  onClose,
}: {
  anchor: HTMLElement | null;
  title: string;
  initial: string;
  /** Other languages that hold a value, which the commit leaves alone. */
  note: string | null;
  onClose: (r: { text: string } | null, outside?: boolean) => void;
}) {
  const [text, setText] = useState(initial);
  const noteId = useId();
  const done = (outside = false) => onClose({ text }, outside);
  return (
    <CellPopover
      anchor={anchor}
      title={title}
      onDismiss={done}
      footer={
        <>
          {note && (
            <span id={noteId} className="me-auto text-xs text-ink-tertiary truncate">
              {note}
            </span>
          )}
          <button type="button" onClick={() => done()} className={DONE}>
            Done
          </button>
        </>
      }
    >
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            done();
          }
        }}
        rows={8}
        aria-label={title}
        aria-describedby={note ? noteId : undefined}
        className="block w-full p-3 text-sm text-ink bg-paper resize-none focus:outline-none"
      />
    </CellPopover>
  );
}

/** A relationship field: the form's picker on the connection. */
function ConnectionPopover({
  anchor,
  title,
  subjectId,
  field,
  onClose,
}: {
  anchor: HTMLElement | null;
  title: string;
  subjectId: string;
  field: RelationshipMetadataField;
  onClose: (r: { ids: string[] } | null, outside?: boolean) => void;
}) {
  const [ids, setIds] = useState(field.connectedEntityIds);
  const done = (outside = false) => onClose({ ids }, outside);
  return (
    <CellPopover
      anchor={anchor}
      title={title}
      onDismiss={done}
      footer={
        <button type="button" onClick={() => done()} className={DONE}>
          Done
        </button>
      }
    >
      <div className="p-2">
        <RelationshipFieldEditor
          title={field.label}
          relationLabel={relationLabel(field.relationType)}
          targetTypeId={field.targetTypeId}
          columns={[]}
          entityIds={ids}
          onChange={setIds}
          subjectId={subjectId}
          compact
        />
      </div>
    </CellPopover>
  );
}
