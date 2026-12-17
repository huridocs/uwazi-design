/** What a Library sort orders by, for wording its direction. */
export type SortKind = "date" | "number" | "text";
export type SortDir = "asc" | "desc";

/** The order in words: "newest first", "A to Z", "highest first". One
 *  wording for the toolbar's direction button, the Display menu and the
 *  card's sort box. */
export function orderWords(kind: SortKind, dir: SortDir): string {
  if (kind === "date") return dir === "desc" ? "newest first" : "oldest first";
  if (kind === "number") return dir === "desc" ? "highest first" : "lowest first";
  return dir === "asc" ? "A to Z" : "Z to A";
}

/** The same, capitalised for a control's label ("Newest first"). */
export const orderLabel = (kind: SortKind, dir: SortDir) => {
  const w = orderWords(kind, dir);
  return w.charAt(0).toUpperCase() + w.slice(1);
};

const DATE_TYPES = new Set(["date", "multidate", "daterange", "multidaterange"]);

/** The kind of a sort key. Relevance has no direction (best match first), so
 *  it returns null. A property sort (`prop:<name>`) reads the property's type
 *  from the collection's templates. */
export function sortKind(
  sort: string,
  templates: { properties: { name: string; type: string }[] }[],
): SortKind | null {
  if (sort === "relevance") return null;
  if (sort === "recent" || sort === "modified") return "date";
  if (sort === "connections") return "number";
  if (sort.startsWith("prop:")) {
    const name = sort.slice(5);
    for (const t of templates) {
      const p = t.properties.find((q) => q.name === name);
      if (p) return DATE_TYPES.has(p.type) ? "date" : p.type === "numeric" ? "number" : "text";
    }
  }
  return "text";
}
