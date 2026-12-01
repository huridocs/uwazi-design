import { atom } from "jotai";
import {
  references as initialRefs,
  relationTypes as initialRelationTypes,
  Reference,
  RelationType,
  renameRelationType,
  restoreRelationType,
  unregisterRelationType,
} from "../data/references";
import { readSampleRegistry } from "../data/sampleRelationTypesStore";
import { RELATION_TYPE_GENERIC, RELATION_TYPE_INVERSES } from "../data/relationTypeInverses";
import { focusedEntityIdAtom } from "./focusedEntity";
import { isCejilEntity, cejilReferencesFor } from "../data/cejil/profile";
import { isTravesiaEntity, travesiaReferencesFor } from "../data/travesia/profile";
import { isNepalEntity, nepalReferencesFor } from "../data/nepal/profile";
import { isVegasEntity, vegasReferencesFor } from "../data/vegas/profile";

/* ── The Sample registry as saved in this visit ──────────────────────────
   Settings' relationship-type changes are kept in sessionStorage
   (`data/sampleRelationTypesStore.ts`). At load the saved list replaces the
   seed list, in the atom and in the static mirror, and references a delete
   moved carry their new type. The seed is kept for Reset demo data. */
const SAMPLE_INVERSES = RELATION_TYPE_INVERSES.mock ?? {};
const SAMPLE_GENERIC = new Set(RELATION_TYPE_GENERIC.mock ?? []);
const withSeedInverse = (t: { id: RelationType; label: string }): RelationTypeDef => ({
  ...t,
  ...(SAMPLE_INVERSES[t.id] ? { inverseLabel: SAMPLE_INVERSES[t.id] } : {}),
  ...(SAMPLE_GENERIC.has(t.id) ? { generic: true } : {}),
});
export const SEED_RELATION_TYPES: RelationTypeDef[] = initialRelationTypes.map(withSeedInverse);
export const SEED_REFERENCE_TYPES = new Map(initialRefs.map((r) => [r.id, r.relationType]));
const savedRegistry = (() => {
  const saved = readSampleRegistry();
  if (!saved?.seedIds) return saved;
  // Seed types added in a later build than the save are new, not deleted:
  // they join the saved list at their seed position.
  const known = new Set(saved.seedIds);
  // A save from before inverse labels (or the generic flag) existed has no
  // such key: the seed's applies. A cleared one is saved as "" (or false).
  const types: RelationTypeDef[] = saved.types.map((t) => {
    const seed = withSeedInverse(t);
    return {
      ...t,
      ...("inverseLabel" in t ? {} : seed.inverseLabel ? { inverseLabel: seed.inverseLabel } : {}),
      ...("generic" in t ? {} : seed.generic ? { generic: true } : {}),
    };
  });
  initialRelationTypes.forEach((t, i) => {
    if (!known.has(t.id) && !types.some((x) => x.id === t.id)) types.splice(Math.min(i, types.length), 0, withSeedInverse(t));
  });
  return { ...saved, types };
})();
if (savedRegistry) {
  const keep = new Set(savedRegistry.types.map((t) => t.id));
  for (const t of [...initialRelationTypes]) if (!keep.has(t.id)) unregisterRelationType(t.id);
  savedRegistry.types.forEach((t, i) => {
    if (initialRelationTypes.some((x) => x.id === t.id)) renameRelationType(t.id, t.label);
    else restoreRelationType(t, i);
  });
}
const startRefs = savedRegistry && Object.keys(savedRegistry.moved).length
  ? initialRefs.map((r) => (savedRegistry.moved[r.id] ? { ...r, relationType: savedRegistry.moved[r.id] } : r))
  : initialRefs;

export const referencesAtom = atom<Reference[]>(startRefs);

/** True if a reference touches the given entity on either endpoint. */
const involvesEntity = (r: Reference, id: string) =>
  r.sourceEntityId === id || r.targetEntityId === id;

/**
 * Re-express a reference *from the focal entity's point of view*: the focal
 * entity becomes the source and the OTHER endpoint becomes the target, so the
 * derivation (which keys on `targetEntityId`) renders the connected entity
 * rather than the focal entity pointing at itself. The text anchor
 * (`sourceSelection`) is preserved as the evidence snippet; direction flips when
 * the focal entity was originally the target. The whole corpus is currently
 * sourced from e3, so for any other focal entity this flips e3↔focal.
 */
function fromPerspective(r: Reference, id: string): Reference {
  if (r.sourceEntityId === id) return r; // focal already the source — correct as-is
  const origDir = r.direction ?? "outgoing";
  return {
    ...r,
    sourceEntityId: id,
    targetEntityId: r.sourceEntityId,
    direction: origDir === "outgoing" ? "incoming" : "outgoing",
  };
}

/**
 * The focused entity's slice of the corpus. Every entity-scoped surface
 * (Relationships panel/tree/graph, EntityDrawer, the document highlights, the
 * Metadata drawer count) reads THIS so navigating into an entity shows its own
 * connections — not e3's whole corpus. Every entity, the main one
 * (`MAIN_ENTITY_ID`) included, sees its refs re-expressed from its own
 * perspective (see {@link fromPerspective}).
 *
 * Reads are filtered + perspective-normalized; **writes reconcile against the
 * full corpus by ref id** so deletes drop the right corpus rows and brand-new
 * refs are appended verbatim (never the normalized projection). Library-level
 * surfaces (LibraryView, EntityDrawerPreview, EntityPreviewSlideOver, ManageRelationTypes)
 * deliberately keep reading `referencesAtom`.
 */
/** Pure per-entity slice — the same derivation `scopedReferencesAtom` applies
 *  to the focused entity, reusable for ANY id (e.g. Bert grounding replies on
 *  an entity attached to its context chain). */
export function referencesFor(id: string, all: Reference[]): Reference[] {
  // The imported collections derive their connections from their own dumps;
  // references made in this session (`all`, see `writeReferencesFor`) join
  // them.
  const imported = importedReferencesFor(id);
  if (imported) {
    const session = scopedSession(id, all);
    return session.length ? [...imported, ...session] : imported;
  }
  // The main entity goes through the same projection: the corpus is mostly
  // sourced from it, but the cross-entity rows (`ref-xs-*`) point AT it, and
  // returned unchanged they rendered it related to itself. A ref whose two
  // endpoints are this entity has no other side to show.
  return scopedSession(id, all);
}

/** `all`'s references by the records at either end, built once per corpus
 *  array: an outline reads hundreds of records' references in one pass. */
const byEntity = new WeakMap<Reference[], Map<string, Reference[]>>();
function endsIndex(all: Reference[]): Map<string, Reference[]> {
  let index = byEntity.get(all);
  if (!index) {
    index = new Map();
    for (const r of all)
      for (const id of r.sourceEntityId === r.targetEntityId ? [r.sourceEntityId] : [r.sourceEntityId, r.targetEntityId]) {
        const list = index.get(id);
        if (list) list.push(r);
        else index.set(id, [r]);
      }
    byEntity.set(all, index);
  }
  return index;
}

/** `id`'s references in `all`, from its side. */
function scopedSession(id: string, all: Reference[]): Reference[] {
  return (endsIndex(all).get(id) ?? [])
    .filter((r) => !(r.sourceEntityId === id && r.targetEntityId === id))
    .map((r) => fromPerspective(r, id));
}

/** An imported collection's own references of `id` (read-only), or
 *  undefined for a Sample entity. */
function importedReferencesFor(id: string): Reference[] | undefined {
  if (isCejilEntity(id)) return cejilReferencesFor(id);
  if (isTravesiaEntity(id)) return travesiaReferencesFor(id);
  if (isNepalEntity(id)) return nepalReferencesFor(id);
  if (isVegasEntity(id)) return vegasReferencesFor(id);
  return undefined;
}

/** Pure counterpart of `referencesFor` for WRITES: fold an update expressed in
 *  one entity's scope back into the full corpus. Shared with
 *  `useScopedReferences`, which applies it for an entity the app hasn't focused
 *  (the entity preview panel).
 *
 *  An imported collection's own references are read-only: the update sees
 *  them, and dropping one changes nothing. A reference created in its scope
 *  is kept in the session's corpus with the Sample's, which `referencesFor`
 *  adds to the collection's own, so it can be created and deleted. */
export function writeReferencesFor(
  id: string,
  all: Reference[],
  update: Reference[] | ((prev: Reference[]) => Reference[]),
): Reference[] {
  const imported = importedReferencesFor(id) ?? [];
  const origInScope = all.filter((r) => involvesEntity(r, id));
  const outOfScope = all.filter((r) => !involvesEntity(r, id));
  const prevScoped = [...imported, ...origInScope.map((r) => fromPerspective(r, id))];
  const nextScoped = typeof update === "function" ? update(prevScoped) : update;
  const importedIds = new Set(imported.map((r) => r.id));
  // Reconcile by id: surviving originals stay un-normalized; ids not already
  // in scope are brand-new refs (e.g. a freshly created relationship) kept
  // verbatim. This makes deletes precise and never writes the flipped view back.
  const nextIds = new Set(nextScoped.map((r) => r.id));
  const origIds = new Set(origInScope.map((r) => r.id));
  const survivors = origInScope.filter((r) => nextIds.has(r.id));
  const created = nextScoped.filter((r) => !origIds.has(r.id) && !importedIds.has(r.id));
  return [...outOfScope, ...survivors, ...created];
}

export const scopedReferencesAtom = atom(
  (get): Reference[] => referencesFor(get(focusedEntityIdAtom), get(referencesAtom)),
  (get, set, update: Reference[] | ((prev: Reference[]) => Reference[])) => {
    set(referencesAtom, writeReferencesFor(get(focusedEntityIdAtom), get(referencesAtom), update));
  },
);

/** Writable atom over the relation-type registry. Mirrors `entitiesAtom`'s
 *  pattern so the Manage Types modal can add / delete types at runtime.
 *  Seeded from data/references.ts but free to grow. */
export interface RelationTypeDef {
  id: RelationType;
  label: string;
  /** The name from the other end ("Succeeded by" for "Succeeded"): what an
   *  incoming group is called. Prototype only; Uwazi stores one `type`. */
  inverseLabel?: string;
  /** The name says nothing about the role ("Cites", "Relacionado a"): the
   *  outline lists these links last, both ends in one group. Prototype only. */
  generic?: boolean;
}
export const relationTypesAtom = atom<RelationTypeDef[]>(
  savedRegistry ? savedRegistry.types.map((t) => ({ ...t })) : SEED_RELATION_TYPES.map((t) => ({ ...t })),
);

/** Open-state for the Manage Relationship Types modal. */
export const manageRelationTypesOpenAtom = atom(false);

export const activeRefIdAtom = atom<string | null>(null);

/** ID of a reference that was just clicked in the panel — viewer should scroll to it */
export const scrollToHighlightAtom = atom<string | null>(null);

/** ID of a reference whose highlight was just clicked — panel should scroll to it */
export const scrollToRefAtom = atom<string | null>(null);

/** One-shot signal: expand the group containing this ref ID, then clear */
export const expandGroupForRefAtom = atom<string | null>(null);

/** The specific aggregate-row id the user just clicked. Tracked separately
 *  from `previewEntityIdAtom` because multiple aggregates can target the
 *  same entity (one per relation type) — without this, opening the overlay
 *  highlighted every sibling row pointing at that entity. Cleared when the
 *  overlay closes. */
export const activeAggregateIdAtom = atom<string | null>(null);
