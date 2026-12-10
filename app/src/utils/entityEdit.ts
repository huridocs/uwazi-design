import type { Language } from "../atoms/language";
import type { CardField, Entity } from "../data/entities";
import { chosenLabels, type AnyMetadataField, type MetadataField } from "../data/metadata";
import { kindOfFieldType, kindOfUwaziType } from "./propertyKind";

/** Writing an edited record back — the pieces a single edit's Save and the
 *  bulk form's Apply share. Pure: the atoms in `atoms/entityChanges.ts` call
 *  these and write the result through the overlay. */

const LANGS: Language[] = ["EN", "ES", "FR", "AR"];

/** A record's field list with `edited` scalar values over it. Relationship
 *  fields are kept where they are: the form edits scalars, and a record
 *  replaces the entity's WHOLE metadata (see `profileFromRecord`), so leaving
 *  them out would delete every connection the entity has. A field the base
 *  never held is appended when it now holds something. */
export function mergeScalars(base: AnyMetadataField[], edited: MetadataField[]): AnyMetadataField[] {
  const byId = new Map(edited.map((f) => [f.id, f]));
  const out: AnyMetadataField[] = base.map((f) => (f.type === "relationship" ? f : byId.get(f.id) ?? f));
  const present = new Set(base.map((f) => f.id));
  for (const f of edited) if (!present.has(f.id) && (f.value?.trim() || f.values?.length)) out.push(f);
  return out;
}

export function mergeScalarsByLang(
  base: Record<Language, AnyMetadataField[]>,
  edited: Record<Language, MetadataField[]>,
): Record<Language, AnyMetadataField[]> {
  return Object.fromEntries(LANGS.map((l) => [l, mergeScalars(base[l] ?? [], edited[l] ?? [])])) as Record<
    Language,
    AnyMetadataField[]
  >;
}

/** `metadata` with the form's connections (by relationship field id) written
 *  into its relationship fields. A field the record does not hold yet (a new
 *  record holds scalars only) is taken from `shown`, the fields as the form
 *  showed them, and added. */
export function withConnections(
  metadata: Record<Language, AnyMetadataField[]>,
  shown: Record<Language, AnyMetadataField[]>,
  connections: Record<string, string[]> | undefined,
): Record<Language, AnyMetadataField[]> {
  if (!connections || !Object.keys(connections).length) return metadata;
  return Object.fromEntries(
    LANGS.map((l) => {
      const list = metadata[l] ?? [];
      const out: AnyMetadataField[] = list.map((f) =>
        f.type === "relationship" && connections[f.id] ? { ...f, connectedEntityIds: connections[f.id] } : f,
      );
      const present = new Set(list.map((f) => f.id));
      for (const f of shown[l] ?? [])
        if (f.type === "relationship" && connections[f.id] && !present.has(f.id))
          out.push({ ...f, connectedEntityIds: connections[f.id] });
      return [l, out];
    }),
  ) as Record<Language, AnyMetadataField[]>;
}

/** The relationship fields whose connections differ between two lists. */
export function changedConnectionIds(before: AnyMetadataField[], after: AnyMetadataField[]): Set<string> {
  const was = new Map(before.flatMap((f) => (f.type === "relationship" ? [[f.id, f.connectedEntityIds.join("|")] as const] : [])));
  const out = new Set<string>();
  for (const f of after) if (f.type === "relationship" && was.get(f.id) !== f.connectedEntityIds.join("|")) out.add(f.id);
  return out;
}

/** The ids of the scalar fields whose value differs between two lists. */
export function changedFieldIds(before: AnyMetadataField[], after: AnyMetadataField[]): Set<string> {
  const was = new Map(before.filter((f) => f.type !== "relationship").map((f) => [f.id, f as MetadataField]));
  const out = new Set<string>();
  for (const f of after) {
    if (f.type === "relationship") continue;
    const old = was.get(f.id);
    // A link's label is not in its value (the address): a new label alone
    // is a change too. A field without `link` is its value, unlabelled.
    const linkOf = (x?: MetadataField) => `${x?.link?.label ?? ""}\u0000${x?.link?.url ?? x?.value ?? ""}`;
    const linkMoved = f.type === "link" && linkOf(old) !== linkOf(f);
    if (!old || old.value !== f.value || (old.values ?? []).join("\u0000") !== (f.values ?? []).join("\u0000") || linkMoved)
      out.add(f.id);
  }
  return out;
}

/** A card line holding `f`, the way the CEJIL adapter builds one: the first
 *  value, the next few as `values`, the rest counted in `more`. */
function cardLine(line: CardField, f: MetadataField): CardField {
  if (f.type === "select" || f.type === "multiselect") {
    const labels = chosenLabels(f);
    return { ...line, value: labels[0] ?? "", more: Math.max(0, labels.length - 1), values: labels.slice(0, 4) };
  }
  return { ...line, value: f.value, more: 0, values: undefined };
}

/** The entity-level patch an ADAPTER corpus needs after its record changed.
 *  Those corpora carry their card lines (`fields`), their search text
 *  (`searchFields`) and their descriptor facet (`descriptors`) on the entity,
 *  computed once from the seed, so a changed record alone would leave the card,
 *  the search and the facet saying the old value. The Sample corpus reads its
 *  record for all three and needs none of this. */
export function adapterPatch(entity: Entity, fields: AnyMetadataField[], changed: Set<string>): Partial<Entity> {
  if (changed.size === 0) return {};
  const byId = new Map(
    fields.filter((f): f is MetadataField => f.type !== "relationship").map((f) => [f.id, f]),
  );
  const patch: Partial<Entity> = {};
  // Lines tagged with their property hold EVERY property that has a value (the
  // List reads them), so a property that gains one gets its line, in template
  // order; before, an empty property filled in kept no line and its List cell
  // stayed empty.
  const tagged = !!entity.fields?.some((c) => c.prop);
  const onCard = new Set(entity.fields?.map((c) => c.prop ?? c.key));
  const gained = tagged
    ? [...changed].filter((id) => !onCard.has(id) && (byId.get(id)?.value?.trim() || byId.get(id)?.valueIds?.length))
    : [];
  if (entity.fields?.some((c) => c.key && changed.has(c.key)) || gained.length) {
    const lines = entity.fields!.map((c) => {
      const f = c.key && changed.has(c.key) ? byId.get(c.key) : undefined;
      return f ? cardLine(c, f) : c;
    });
    const order = fields.map((f) => f.id);
    for (const id of gained) {
      const f = byId.get(id)!;
      const line = cardLine({ key: id, prop: id, kind: (f.propertyType && kindOfUwaziType(f.propertyType)) || kindOfFieldType(f.type), label: f.label, value: "" }, f);
      const at = lines.findIndex((c) => order.indexOf(c.prop ?? c.key ?? "") > order.indexOf(id));
      lines.splice(at < 0 ? lines.length : at, 0, line);
    }
    patch.fields = lines.filter((c) => c.value);
  }
  if (entity.searchFields) {
    const next = entity.searchFields
      .map((s) => {
        const f = s.key && changed.has(s.key) ? byId.get(s.key) : undefined;
        return f ? { ...s, value: f.value } : s;
      })
      .filter((s) => s.value);
    const had = new Set(entity.searchFields.map((s) => s.key));
    for (const id of changed) {
      const f = byId.get(id);
      if (f && !had.has(id) && f.value && id !== "descriptores") next.push({ key: id, label: f.label, value: f.value });
    }
    patch.searchFields = next;
  }
  // CEJIL's descriptor facet is the `descriptores` property, hoisted.
  if (changed.has("descriptores")) {
    const f = byId.get("descriptores");
    patch.descriptors = f ? chosenLabels(f) : [];
  }
  return patch;
}
