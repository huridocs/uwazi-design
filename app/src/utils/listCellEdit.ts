/** In-place editing in the Library List (creation proposal, area 5): which
 *  cells edit and how, which are locked, what a committed value means, and
 *  what a fill down writes. Pure; `saveCellEditsAtom` (atoms/entityChanges)
 *  writes the values and `components/library/ListGrid` draws the cells. */

/** How a List cell edits:
 *  - in the cell: title, text, numeric, date, select, link;
 *  - in a popover: multiselect (ticks), relationship (the form's picker),
 *    markdown (a textarea);
 *  - "form": the other property types edit in the drawer's form, on that
 *    field ("Edit in form").
 *  Null: not editable here (built-in columns, `listCells` columns, a
 *  property the row's template does not declare, a relationship field the
 *  form shows read-only). */
export type ListCellKind = "title" | "text" | "numeric" | "date" | "select" | "link" | "multiselect" | "relationship" | "markdown" | "form";

/** The kinds a popover edits. */
export const POPOVER_KINDS: ReadonlySet<ListCellKind> = new Set(["multiselect", "relationship", "markdown"]);

const BY_TYPE: Record<string, Exclude<ListCellKind, "title" | "form">> = {
  text: "text",
  numeric: "numeric",
  date: "date",
  select: "select",
  link: "link",
  multiselect: "multiselect",
  relationship: "relationship",
  markdown: "markdown",
};

/** The property a metadata column shows (`metaColumnId`), or null for a
 *  built-in column. */
export const metaColumnName = (columnId: string): string | null => /^meta:[^:]+:(.*)$/.exec(columnId)?.[1] ?? null;

/** What a cell needs to know about the property its row's template declares
 *  under the column's name. */
export interface CellProperty {
  type: string;
  /** select / multiselect: the thesaurus; relationship: the target template
   *  ("" = any template, which the picker cannot offer). */
  content?: string;
  /** relationship: the record holds the field and the form edits it. False:
   *  the form shows it read-only (CEJIL's projections), and so does the
   *  cell. A relationship that inherits still edits its connection: the List
   *  prints the connected titles, never the inherited values. */
  held?: boolean;
}

/** How a cell of this column edits for an entity whose template declares
 *  `prop` under the column's name (absent: the template has no such
 *  property, and the cell is read-only). */
export function listCellKind(columnId: string, prop?: CellProperty | null): ListCellKind | null {
  if (columnId === "title") return "title";
  if (!metaColumnName(columnId) || !prop) return null;
  const kind = BY_TYPE[prop.type];
  if (!kind) return "form";
  if (kind === "relationship" && prop.held === false) return null;
  // A select bound to no thesaurus has no values to choose from, and a
  // relationship to any template no picker here: the form edits them.
  if ((kind === "select" || kind === "multiselect" || kind === "relationship") && !prop.content) return "form";
  return kind;
}

/** The entities an open form edits: their cells are locked. */
export function lockedEntityIds(forms: readonly { entityId?: string }[]): ReadonlySet<string> {
  const out = new Set<string>();
  for (const f of forms) if (f.entityId) out.add(f.entityId);
  return out;
}

export const LOCKED_HINT = "Being edited in the form";

/** The kinds whose value is kept per language: a commit writes the reading
 *  language's alone. */
export const TRANSLATABLE_KINDS: ReadonlySet<ListCellKind> = new Set(["text", "markdown"]);

/** What a translatable cell's editor says when other languages hold a value
 *  (the commit leaves them as they are); null when none does. */
export function otherLanguagesNote(n: number): string | null {
  if (n <= 0) return null;
  return `${n.toLocaleString()} other ${n === 1 ? "language is" : "languages are"} not changed`;
}

export interface CellParseInput {
  /** The column's label, as messages name it. */
  label: string;
  /** The template requires the property: the cell cannot be emptied. */
  required: boolean;
  templateName: string;
  /** What the editor opened with. The same text again is no change. */
  before: string;
  /** A select's values in the reading language, and the fold they are
   *  matched with (case- and accent-blind). */
  options?: readonly { id: string; label: string }[];
  fold?: (s: string) => string;
  /** A date typed in the collection's format, as the record writes dates,
   *  or null; `datePattern` names the format in the message. */
  date?: (text: string) => string | null;
  datePattern?: string;
  /** Title, text, numeric and link: the type check (`scalarCellMessage`). */
  issue?: (text: string) => string | null;
  /** A link: the typed text as label and address (`linkParts`). */
  link?: (text: string) => { label: string; url: string };
}

/** A value a cell commits. */
export type CellValue =
  | { kind: "value"; value: string; valueId?: string }
  | { kind: "link"; label: string; url: string }
  | { kind: "multi"; ids: string[]; labels: string[] }
  | { kind: "connections"; ids: string[] }
  | { kind: "clear" };

export type CellParse = CellValue | { kind: "same" } | { kind: "refused"; message: string };

const requiredMessage = (o: { label: string; templateName: string }) => `${o.label} is required by the ${o.templateName} template.`;

/** A markdown value as one line of plain text, for its List cell: the first
 *  line that holds text, without the markup (heading, quote and list marks,
 *  emphasis, code ticks, HTML tags; a link prints its text, an image
 *  nothing). */
export function markdownLine(md: string): string {
  for (const raw of md.split("\n")) {
    const line = raw
      .replace(/<[^>]+>/g, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/^\s*(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)+/, "")
      .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
      .replace(/(^|[^\w*])[*_](\S(?:.*?\S)?)[*_](?=[^\w*]|$)/g, "$1$2")
      .replace(/`([^`]*)`/g, "$1")
      .trim();
    if (line && !/^[-*_=]{3,}$/.test(line)) return line;
  }
  return "";
}

/** The field a typed value is checked against with Batch entry's checks
 *  (`scalarCellMessage`). A link cell on a record that holds no value yet
 *  has no field to read; a stand-in link field takes its place, so the link
 *  is checked there too. Other kinds without a field are not checked. */
export function checkedField<F extends { type: string; label: string }>(
  kind: ListCellKind,
  field: F | undefined,
  label: string,
): F | { type: "link"; label: string } | undefined {
  return field ?? (kind === "link" ? { type: "link", label } : undefined);
}

/** What committing `text` in a cell edited in place does. Markdown is text
 *  here: its popover commits the textarea's text. */
export function parseCell(kind: ListCellKind, text: string, o: CellParseInput): CellParse {
  // A markdown value keeps its own line breaks and inner spaces.
  const t = kind === "markdown" ? text.replace(/\s+$/, "").replace(/^\s*\n/, "") : text.trim();
  if (t === o.before.trim()) return { kind: "same" };
  if (!t.trim()) return o.required ? { kind: "refused", message: requiredMessage(o) } : { kind: "clear" };
  if (kind === "select") {
    const fold = o.fold ?? ((s: string) => s.toLowerCase());
    const hit = o.options?.find((v) => fold(v.label) === fold(t));
    if (!hit) return { kind: "refused", message: `“${t}” is not a value of ${o.label}.` };
    return hit.label === o.before ? { kind: "same" } : { kind: "value", value: hit.label, valueId: hit.id };
  }
  if (kind === "date") {
    const day = o.date?.(t) ?? null;
    return day ? { kind: "value", value: day } : { kind: "refused", message: `“${t}” is not a date; use ${o.datePattern ?? "dd/mm/yyyy"}.` };
  }
  const message = o.issue?.(t) ?? null;
  if (message) return { kind: "refused", message };
  if (kind === "link") {
    const parts = o.link?.(t) ?? { label: "", url: t };
    return { kind: "link", ...parts };
  }
  return { kind: "value", value: t };
}

/** A set a popover commits (multiselect ticks, a relationship's entities):
 *  the same set is no change; an empty set of a required property is
 *  refused. Order counts for a relationship (the form keeps it). */
export function parseSet(
  kind: "multiselect" | "relationship",
  ids: readonly string[],
  before: readonly string[],
  o: { label: string; templateName: string; required: boolean; labelOf?: (id: string) => string },
): CellParse {
  const same = kind === "multiselect" ? ids.length === before.length && ids.every((id) => before.includes(id)) : ids.join("|") === before.join("|");
  if (same) return { kind: "same" };
  if (!ids.length) return o.required ? { kind: "refused", message: requiredMessage(o) } : kind === "relationship" ? { kind: "connections", ids: [] } : { kind: "clear" };
  return kind === "relationship" ? { kind: "connections", ids: [...ids] } : { kind: "multi", ids: [...ids], labels: ids.map((id) => o.labelOf?.(id) ?? id) };
}

/** The field shape the result writes. */
interface CellField {
  id: string;
  value: string;
  valueIds?: string[];
  values?: string[];
  displayValues?: string[];
  link?: { label: string; url: string };
}

/** The one-field edit a committed cell saves: the title in the cell's
 *  language, the field in each language it is written in, or a
 *  relationship's connections. Text and markdown are the cell's language's
 *  (translatable); a number, a date, a link and a select's values are the
 *  same in every language, as the form writes them. Every other field is left
 *  out, so the save touches nothing else. A plain write drops the field's
 *  listed values (`displayValues`), as the form's does. */
export function cellEditResult<L extends string, F extends CellField>(
  kind: ListCellKind,
  v: CellValue,
  o: {
    lang: L;
    languages: readonly L[];
    /** The field as the entity holds it in a language. */
    fieldIn: (l: L) => F | undefined;
    /** A select value's label in a language. */
    selectLabel?: (l: L, valueId: string) => string;
    /** A relationship: the record's field ids its connection is stored under
     *  (the field, or every field sharing its `connectionKey`). */
    connectionFields?: readonly string[];
  },
): { titles: Partial<Record<L, string>>; fieldsByLang: Record<L, F[]>; connections?: Record<string, string[]> } {
  const fieldsByLang = Object.fromEntries(o.languages.map((l) => [l, [] as F[]])) as Record<L, F[]>;
  if (kind === "title") return { titles: { [o.lang]: v.kind === "value" ? v.value : "" } as Partial<Record<L, string>>, fieldsByLang };
  if (kind === "relationship") {
    const ids = v.kind === "connections" ? v.ids : [];
    return { titles: {}, fieldsByLang, connections: Object.fromEntries((o.connectionFields ?? []).map((id) => [id, ids])) };
  }
  const translatable = kind === "text" || kind === "markdown";
  for (const l of translatable ? [o.lang] : o.languages) {
    const f = o.fieldIn(l);
    if (!f) continue;
    const out: F = { ...f };
    delete out.displayValues;
    if (v.kind === "clear") {
      out.value = "";
      delete out.valueIds;
      delete out.values;
      delete out.link;
    } else if (v.kind === "link") {
      out.link = { label: v.label, url: v.url };
      out.value = v.url;
    } else if (v.kind === "multi") {
      const labels = v.ids.map((id, i) => o.selectLabel?.(l, id) || v.labels[i]);
      out.values = labels;
      out.value = labels.join(", ");
      out.valueIds = [...v.ids];
    } else if (v.kind === "value") {
      out.value = kind === "select" && v.valueId ? o.selectLabel?.(l, v.valueId) || v.value : v.value;
      if (kind === "select" && v.valueId) out.valueIds = [v.valueId];
    }
    fieldsByLang[l] = [out];
  }
  return { titles: {}, fieldsByLang };
}

/* ── Fill down ─────────────────────────────────────────────────────────── */

/** A cell's value as a commit would write it: the source of a fill down. */
export function cellValueOf(
  kind: ListCellKind,
  f: { value?: string; valueIds?: string[]; values?: string[]; link?: { label: string; url: string }; connectedEntityIds?: string[] } | undefined,
  link?: (text: string) => { label: string; url: string },
): CellValue {
  if (kind === "relationship") return f?.connectedEntityIds?.length ? { kind: "connections", ids: [...f.connectedEntityIds] } : { kind: "clear" };
  if (!f || f.value === undefined) return { kind: "clear" };
  if (kind === "multiselect") {
    const labels = f.values?.length ? f.values : f.value ? f.value.split(/,\s*/) : [];
    return labels.length ? { kind: "multi", ids: f.valueIds?.length === labels.length ? [...f.valueIds] : labels, labels: [...labels] } : { kind: "clear" };
  }
  if (!f.value.trim()) return { kind: "clear" };
  if (kind === "link") return { kind: "link", ...(f.link ?? link?.(f.value) ?? { label: "", url: f.value }) };
  if (kind === "select") return { kind: "value", value: f.value, ...(f.valueIds?.[0] ? { valueId: f.valueIds[0] } : {}) };
  return { kind: "value", value: f.value };
}

/** A select or multiselect value as another row's thesaurus holds it: by id,
 *  else by its label (case- and accent-blind). Null when one of the values is
 *  not there; any other value is returned as is. */
export function valueForOptions(
  v: CellValue,
  options: readonly { id: string; label: string }[],
  fold: (s: string) => string = (s) => s.toLowerCase(),
): CellValue | null {
  const find = (id: string | undefined, label: string) => options.find((o) => o.id === id) ?? options.find((o) => fold(o.label) === fold(label));
  if (v.kind === "value") {
    const hit = find(v.valueId, v.value);
    return hit ? { kind: "value", value: hit.label, valueId: hit.id } : null;
  }
  if (v.kind === "multi") {
    const hits = v.ids.map((id, i) => find(id, v.labels[i]));
    return hits.every(Boolean) ? { kind: "multi", ids: hits.map((h) => h!.id), labels: hits.map((h) => h!.label) } : null;
  }
  return v;
}

/** Which rows Cmd/Ctrl+D fills. With no selection, the cell above into
 *  this one. With a selection, the selected rows on this page (the first
 *  into the rest), and the line says how many selected rows on other pages
 *  are left as they are. One selected row, or one on this page, is refused
 *  with the reason: filling the focused row instead would not be what the
 *  selection says. */
export function fillScope(onPage: number, selected: number): { from: "above" } | { from: "selection"; offPage: number } | { refused: string } {
  if (selected === 0) return { from: "above" };
  if (selected === 1) return { refused: "Fill down needs two or more selected rows; 1 is selected. Clear the selection to fill from the row above." };
  const offPage = selected - onPage;
  if (onPage < 2)
    return {
      refused: `Fill down works on the selected rows on this page: ${onPage.toLocaleString()} ${onPage === 1 ? "is" : "are"} here and ${offPage.toLocaleString()} on other pages.`,
    };
  return { from: "selection", offPage };
}

/** Whether a target already holds the value a fill writes. */
export function sameCellValue(a: CellValue, b: CellValue): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "value" && b.kind === "value") return a.valueId && b.valueId ? a.valueId === b.valueId : a.value === b.value;
  if (a.kind === "link" && b.kind === "link") return a.label === b.label && a.url === b.url;
  if (a.kind === "multi" && b.kind === "multi") return a.ids.length === b.ids.length && a.ids.every((id) => b.ids.includes(id));
  if (a.kind === "connections" && b.kind === "connections") return a.ids.join("|") === b.ids.join("|");
  return a.kind === "clear";
}

/** Why a row of a fill down is left as it is. */
export type FillSkip = "no-property" | "read-only" | "locked" | "other-target" | "refused";

export interface FillTarget {
  id: string;
  /** How the row's cell of the column edits; null: its template lacks the
   *  property or the cell is read-only (`listCellKind`). */
  kind: ListCellKind | null;
  /** The template declares the property (a read-only cell of a declared
   *  property is "read-only", not "no property"). */
  declared: boolean;
  locked: boolean;
  /** The source's value as this row can hold it, or null when it cannot (a
   *  select value its thesaurus does not hold). Absent: the source's value
   *  as is. */
  value?: CellValue | null;
  /** The row's value now: a row that holds the value already is not
   *  counted as set. */
  current?: CellValue;
  /** A relationship property: the template it links to. */
  linksTo?: string;
}

/** What Cmd/Ctrl+D writes: the source value into each target that can take
 *  it, and why the rest are skipped. Fill down writes values; it does not set
 *  titles, edit in the form, or clear a column (an empty source writes
 *  nothing, as Uwazi's multi-edit). */
export function fillDownPlan(
  sourceKind: ListCellKind,
  source: CellValue,
  targets: readonly FillTarget[],
  /** A relationship source: the template it links to. A row whose property
   *  of that name links to another template is left as it is. */
  sourceLinksTo?: string,
): { writes: { id: string; value: CellValue }[]; skipped: Record<FillSkip, number>; held: number } {
  const skipped: Record<FillSkip, number> = { "no-property": 0, "read-only": 0, locked: 0, "other-target": 0, refused: 0 };
  const writes: { id: string; value: CellValue }[] = [];
  let held = 0;
  for (const t of targets) {
    if (!t.declared) skipped["no-property"]++;
    else if (t.locked) skipped.locked++;
    else if (t.kind !== sourceKind || t.kind === "title" || t.kind === "form" || source.kind === "clear") skipped["read-only"]++;
    else if (sourceKind === "relationship" && sourceLinksTo !== undefined && t.linksTo !== sourceLinksTo) skipped["other-target"]++;
    else if (t.value === null) skipped.refused++;
    else {
      const value = t.value ?? source;
      if (t.current && sameCellValue(t.current, value)) held++;
      else writes.push({ id: t.id, value });
    }
  }
  return { writes, skipped, held };
}

const SKIP_TEXT: Record<FillSkip, (label: string) => string> = {
  "no-property": (label) => `no ${label} property`,
  "read-only": () => "read-only",
  locked: () => "being edited in the form",
  "other-target": () => "it links to another template there",
  refused: () => "value not in their list",
};

/** The fill's one line: "Set Status on 7 of 12; 4 already held it; 1
 *  skipped: no Status property". Counts only the rows it changes. With
 *  `offPage`, the selected rows on other pages, which it leaves as they are:
 *  "Set Status on 3 of 3 on this page; 9 selected on other pages are not
 *  changed". */
export function fillSummary(label: string, total: number, plan: ReturnType<typeof fillDownPlan>, offPage = 0): string {
  const parts = (Object.keys(plan.skipped) as FillSkip[])
    .filter((k) => plan.skipped[k] > 0)
    .map((k) => `${plan.skipped[k]} skipped: ${SKIP_TEXT[k](label)}`);
  return [
    `Set ${label} on ${plan.writes.length} of ${total}${offPage ? " on this page" : ""}`,
    ...(plan.held ? [`${plan.held} already held it`] : []),
    ...parts,
    ...(offPage ? [`${offPage.toLocaleString()} selected on other pages ${offPage === 1 ? "is" : "are"} not changed`] : []),
  ].join("; ");
}

/* ── Cmd/Ctrl+Z ─────────────────────────────────────────────────────────── */

/** The newest change of this collection still undoable (`live`): a List
 *  that stays mounted across a collection switch never undoes the other
 *  collection's edit. A refused change stays live, so it stays the newest. */
export function latestFor<T extends { corpus: string }>(list: readonly T[], corpus: string, live: (x: T) => boolean): T | undefined {
  for (let i = list.length - 1; i >= 0; i--) if (list[i].corpus === corpus && live(list[i])) return list[i];
  return undefined;
}

/* ── Finishing incomplete rows ─────────────────────────────────────────── */

/** The property columns the List adds while Status › Incomplete is ticked:
 *  the required properties the shown rows leave empty, kept once added (a
 *  filled cell does not take its column away, so the header does not move)
 *  and in the order the List offers them. Title is always a column. The same
 *  array when nothing is new. */
export function incompleteColumns(
  prev: readonly string[],
  missing: readonly (readonly string[])[],
  offered: readonly string[],
): readonly string[] {
  const want = new Set(prev);
  for (const names of missing) for (const n of names) if (n !== "title") want.add(n);
  const next = offered.filter((n) => want.has(n));
  return next.length === prev.length && next.every((n, i) => n === prev[i]) ? prev : next;
}
