/** In-place editing in the Library List (creation proposal, area 5, phase 1):
 *  which cells edit, which are locked, and what a typed value means. Pure;
 *  `atoms/listCellEdit.ts` writes the value and `components/library/ListGrid`
 *  draws the cells. */

/** What a List cell edits in place. Other property types, inherited values,
 *  built-in columns (Template, Date added, Relationships, Country) and
 *  `listCells` columns are read-only in the List. */
export type ListCellKind = "title" | "text" | "numeric" | "date" | "select";

const IN_CELL: Record<string, Exclude<ListCellKind, "title">> = { text: "text", numeric: "numeric", date: "date", select: "select" };

/** The property a metadata column shows (`metaColumnId`), or null for a
 *  built-in column. */
export const metaColumnName = (columnId: string): string | null => /^meta:[^:]+:(.*)$/.exec(columnId)?.[1] ?? null;

/** How a cell of this column edits for an entity whose template declares
 *  `prop` under the column's name (absent: the template has no such
 *  property, and the cell is read-only). */
export function listCellKind(columnId: string, prop?: { type: string } | null): ListCellKind | null {
  if (columnId === "title") return "title";
  if (!metaColumnName(columnId) || !prop) return null;
  return IN_CELL[prop.type] ?? null;
}

/** The entities an open form edits: their cells are locked. */
export function lockedEntityIds(forms: readonly { entityId?: string }[]): ReadonlySet<string> {
  const out = new Set<string>();
  for (const f of forms) if (f.entityId) out.add(f.entityId);
  return out;
}

export const LOCKED_HINT = "Being edited in the form";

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
  /** Title, text and numeric: the type check (`scalarCellMessage`). */
  issue?: (text: string) => string | null;
}

export type CellParse =
  | { kind: "same" }
  | { kind: "clear" }
  | { kind: "value"; value: string; valueId?: string }
  | { kind: "refused"; message: string };

/** What committing `text` in a cell of this kind does. */
export function parseCell(kind: ListCellKind, text: string, o: CellParseInput): CellParse {
  const t = text.trim();
  if (t === o.before.trim()) return { kind: "same" };
  if (!t) return o.required ? { kind: "refused", message: `${o.label} is required by the ${o.templateName} template.` } : { kind: "clear" };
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
  return message ? { kind: "refused", message } : { kind: "value", value: t };
}

/** The one-field edit a committed cell saves: the title in the cell's
 *  language, or the field in each language it is written in. A text value
 *  is the cell's language's; a number, a date and a select's value are the
 *  same in every language, as the form writes them. Every other field is
 *  left out, so the save touches nothing else. */
export function cellEditResult<L extends string, F extends { value: string; valueIds?: string[] }>(
  kind: ListCellKind,
  parsed: Extract<CellParse, { kind: "value" } | { kind: "clear" }>,
  o: {
    lang: L;
    languages: readonly L[];
    /** The field as the entity holds it in a language. */
    fieldIn: (l: L) => F | undefined;
    /** A select value's label in a language. */
    selectLabel?: (l: L, valueId: string) => string;
  },
): { titles: Partial<Record<L, string>>; fieldsByLang: Record<L, F[]> } {
  const fieldsByLang = Object.fromEntries(o.languages.map((l) => [l, [] as F[]])) as Record<L, F[]>;
  if (kind === "title") return { titles: { [o.lang]: parsed.kind === "value" ? parsed.value : "" } as Partial<Record<L, string>>, fieldsByLang };
  for (const l of kind === "text" ? [o.lang] : o.languages) {
    const f = o.fieldIn(l);
    if (!f) continue;
    if (parsed.kind === "clear") {
      const out = { ...f, value: "" };
      delete out.valueIds;
      fieldsByLang[l] = [out];
    } else if (kind === "select" && parsed.valueId)
      fieldsByLang[l] = [{ ...f, value: o.selectLabel?.(l, parsed.valueId) || parsed.value, valueIds: [parsed.valueId] }];
    else fieldsByLang[l] = [{ ...f, value: parsed.value }];
  }
  return { titles: {}, fieldsByLang };
}
