import type { LibraryMatch } from "./libraryFilter";

/** Create from a filtered Library: which of the Library's facets fill which
 *  of the new entity's fields. Pure; `atoms/draftPrefill.ts` reads the facets
 *  and the thesauri and hands them here.
 *
 *  A facet fills a field only when exactly one value is ticked, its Match is
 *  "any", it is not a member of an OR or NOT group that changes the result,
 *  the template has a property of the facet's name, and the value is one of
 *  that property's (a thesaurus value, or for a relationship the one entity
 *  of the field's target template with that title). Anything else fills
 *  nothing: several values, "all", "none", "missing". The date brush, the
 *  search text, Status and the Content card are not facets of a property and
 *  never reach here. */

/** One value facet as the Library holds it. */
export interface FacetPick {
  /** The facet's key in the filter state: "country", "descriptor" or
   *  `inh:<propId>` (`inheritedKey`). */
  key: string;
  /** The template property the facet's values are values of. */
  property: string;
  mode: LibraryMatch;
  /** The ticked values, as the facet lists them (labels, or titles for a
   *  relationship). */
  ticked: string[];
  /** A member of an OR or NOT group that changes the result. */
  grouped?: boolean;
}

/** A property of the template being created, as the mapping needs it. */
export interface PrefillProperty {
  name: string;
  type: string;
  /** A select's thesaurus id, a relationship's target template. */
  content?: string;
  /** A relationship field the form shows but does not edit (the adapter
   *  corpora's): nothing is filled into it. */
  readOnly?: boolean;
}

export interface PrefillLookups {
  /** The value of `property`'s thesaurus a label names, case- and
   *  accent-blind, or null. */
  option: (property: PrefillProperty, label: string) => { id: string; label: string } | null;
  /** The one entity of template `typeId` with this title, or null when there
   *  is none or more than one. */
  entity: (typeId: string, title: string) => { id: string; title: string } | null;
}

export type FilterFill =
  | { property: string; kind: "select" | "multiselect"; valueId: string; text: string }
  | { property: string; kind: "relationship"; entityId: string; text: string };

/** Can this facet fill anything, whatever the template? */
export const pickUsable = (p: FacetPick) => p.mode === "any" && p.ticked.length === 1 && !p.grouped;

/** The fields the picks fill on a template with these properties, in pick
 *  order. A property filled once is not filled again by a later facet. */
export function filterFills(
  picks: readonly FacetPick[],
  properties: readonly PrefillProperty[],
  lookups: PrefillLookups,
): FilterFill[] {
  const out: FilterFill[] = [];
  const filled = new Set<string>();
  for (const p of picks) {
    if (!pickUsable(p)) continue;
    const prop = properties.find((x) => x.name === p.property);
    if (!prop || filled.has(prop.name)) continue;
    const label = p.ticked[0];
    if (prop.type === "select" || prop.type === "multiselect") {
      const v = lookups.option(prop, label);
      if (!v) continue;
      out.push({ property: prop.name, kind: prop.type, valueId: v.id, text: v.label });
    } else if (prop.type === "relationship") {
      if (prop.readOnly || !prop.content) continue;
      const e = lookups.entity(prop.content, label);
      if (!e) continue;
      out.push({ property: prop.name, kind: "relationship", entityId: e.id, text: e.title });
    } else continue;
    filled.add(prop.name);
  }
  return out;
}

/** Does the form's field still hold what the filter put there? The chip
 *  shows only while it does. */
export function fillHeld(
  fill: FilterFill,
  field: { valueIds?: string[]; value?: string; values?: string[] } | undefined,
  connected: readonly string[] | undefined,
): boolean {
  if (fill.kind === "relationship") return !!connected?.includes(fill.entityId);
  if (!field) return false;
  if (field.valueIds?.length) return field.valueIds.includes(fill.valueId);
  return fill.kind === "multiselect" ? !!field.values?.includes(fill.text) : field.value === fill.text;
}

/** The field with a fill's value taken out (its chip's ×). A select empties;
 *  a multiselect drops that one value, by id or else by its label in the
 *  field's language, and keeps the values the reader added. */
export function withoutFill<F extends { type: string; value: string; valueIds?: string[]; values?: string[] }>(
  field: F,
  fill: FilterFill & { kind: "select" | "multiselect" },
  label: string,
): F {
  if (field.type !== "multiselect") {
    const out = { ...field, value: "" };
    delete out.valueIds;
    return out;
  }
  const values = field.values ?? [];
  const ids = field.valueIds;
  const at = ids?.length ? ids.indexOf(fill.valueId) : values.indexOf(label);
  if (at < 0) return field;
  const nextValues = values.filter((_, i) => i !== at);
  const out = { ...field, values: nextValues, value: nextValues.join(", ") };
  if (ids?.length) out.valueIds = ids.filter((_, i) => i !== at);
  return out;
}
