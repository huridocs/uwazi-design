import { atom, type Getter, type Setter } from "jotai";
import { entityCorpusOf, getEntity, type Entity, type EntityIntake, type IntakeSource } from "../data/entities";
import { seedGroups, seedUsers } from "../data/settings";
import { registerSettingsReset } from "./settingsReset";
import { signedInUserAtom } from "./users";
import { libraryPaneSideAtom } from "./paneSide";
import { referencesAtom } from "./references";
import { getEntityProfile } from "../data/entityProfiles";
import { adapterPatch, changedConnectionIds, changedFieldIds, mergeScalarsByLang, withConnections } from "../utils/entityEdit";
import {
  overlayMirror,
  setDraftMirror,
  setOverlayMirror,
  overlayCreated,
  type DraftEntry,
  overlayRecord,
  type Corpus,
  type CorpusOverlay,
  type ChangeLayer,
  type EntityRecord,
} from "../data/entityChanges";
import {
  adapterFieldsOf,
  buildRecord,
  templateFields,
  localDay,
  today,
  type AttachedFile,
  type DraftFile,
  type EditResult,
} from "../utils/createEntity";
import type { Language } from "./language";
import { templateMirror } from "../data/templates/mirror";
import { generatedId } from "../utils/templateProjection";
import type { MetadataField } from "../data/metadata";

/** The session's changes to the library — see `data/entityChanges.ts` for the
 *  shape and why it is kept apart from the corpora.
 *
 *  ONE write path: every setter below goes through `libraryEntityOverlayAtom`'s
 *  write, which updates the mirror the plain resolvers read (`getEntity`,
 *  `getEntityProfile`) in the same step as the atom, so React and the
 *  resolvers never disagree about what an entity is. Undo is a write of an
 *  earlier value: `set(libraryEntityOverlayAtom, snapshot)`. */
// Seeded from the mirror, not EMPTY: a hot reload of this module recreates the
// atom, and starting empty while the mirror kept the old value left getEntity
// resolving entities the list no longer had (dev only).
const overlayValueAtom = atom<ChangeLayer>(overlayMirror());

export const libraryEntityOverlayAtom = atom(
  (get) => get(overlayValueAtom),
  (get, set, next: ChangeLayer | ((prev: ChangeLayer) => ChangeLayer)) => {
    const value = typeof next === "function" ? next(get(overlayValueAtom)) : next;
    setOverlayMirror(value);
    set(overlayValueAtom, value);
  },
);

/* ── Undo ───────────────────────────────────────────────────────────────
   Undo is the INVERSE of the one operation it names, never a snapshot of the
   whole overlay: writing an old overlay back also erased every upload,
   created entity and saved edit that landed after it. A delete records the
   ids IT removed (not ones already deleted), and undoing it takes exactly
   those back out of `deleted` — whatever else has changed since stays.

   ONE level: the next undoable operation replaces this one, and the older
   notification's Undo goes disabled, saying why. */
export type UndoOp =
  | { ref: string; kind: "undelete"; corpus: Corpus; ids: string[] }
  /** Entities just created (Batch entry, the relationship picker's New
   *  entity): undo takes them back out, until one is edited, linked or
   *  published. */
  | {
      ref: string;
      kind: "uncreate";
      corpus: Corpus;
      ids: string[];
      /** Each entity's patch as its creation left it (a saved draft's attached
       *  PDF writes `preview`). A patch that differs is a later edit. Absent:
       *  the creation wrote none. */
      baseline?: Record<string, Partial<Entity> | undefined>;
      /** A Batch entry run (`atoms/batchEntry.ts`): undoing it also takes
       *  back the thesaurus values the run added and returns its rows to the
       *  draft. */
      batch?: string;
      /** References the creating flow itself wrote (the picker's link from
       *  the record it was opened on): they do not count as linking the
       *  entity, and undo takes them out with it. */
      ownRefIds?: string[];
      /** Entities the run updated rather than created (an import's `id`
       *  column), with the entities their relationship fields connected to
       *  as the run wrote them. Undo keeps them and their values but takes
       *  out their connections to the entities it removes; a connection to
       *  one of those made later, anywhere else, holds the Undo back. */
      links?: Record<string, string[]>;
    }
  | {
      ref: string;
      kind: "restore";
      corpus: Corpus;
      /** Per entity: what its record and patch were before the change, and
       *  the record the change wrote — undo restores an entity only while that
       *  record is still the one there, so a later edit is never clobbered. */
      entries: {
        id: string;
        record?: EntityRecord;
        patch?: Partial<Entity>;
        /** The record and patch objects as STORED after the write. */
        wrote: EntityRecord;
        wrotePatch?: Partial<Entity>;
      }[];
    }
  | {
      ref: string;
      kind: "share";
      corpus: Corpus;
      /** Per entity: its patch and member list before, and what the change
       *  wrote — each restored only while it is still the one there. */
      entries: {
        id: string;
        patch?: Partial<Entity>;
        wrotePatch?: Partial<Entity>;
        members?: AccessMember[];
        wroteMembers?: AccessMember[];
      }[];
    };
export const undoOpAtom = atom<UndoOp | null>(null);
/** The refs whose undo has run, so a notification's dimmed Undo can say
 *  "Already undone" and not "replaced". */
export const undoneRefsAtom = atom<string[]>([]);
let unlinkNonce = 0;

let undoSeq = 0;

/** Delete `ids` from the library AND record the inverse. Returns the ref its
 *  notification's Undo names. */
export const deleteWithUndoAtom = atom(
  null,
  (get, set, { corpus, ids }: { corpus: Corpus; ids: string[] }): string => {
    const already = new Set(get(overlayValueAtom)[corpus].deleted);
    const removed = ids.filter((id) => !already.has(id));
    undoSeq += 1;
    const ref = `undo-${Date.now().toString(36)}-${undoSeq}`;
    set(deleteEntitiesAtom, { corpus, ids });
    set(undoOpAtom, { ref, kind: "undelete", corpus, ids: removed });
    return ref;
  },
);

/** A reference the flow that created the current undo's entities wrote
 *  itself (see `ownRefIds`). Ignored when `ref` is no longer the current
 *  undo. */
export const claimRefForUndoAtom = atom(null, (get, set, { ref, refId }: { ref: string; refId: string }) => {
  const op = get(undoOpAtom);
  if (op?.ref !== ref || op.kind !== "uncreate") return;
  set(undoOpAtom, { ...op, ownRefIds: [...(op.ownRefIds ?? []), refId] });
});

/** How many of the current undo's entities a LATER write has touched — a
 *  single-entity Save, Share or publish writes no undo of its own, so it does
 *  not replace this one, but undoing over it would silently revert it. While
 *  this is above 0 the Undo is refused, and its button says why. Identity is
 *  the test: every write stores new record / patch / member objects. */
export const undoConflictsAtom = atom((get) => {
  const op = get(undoOpAtom);
  if (!op || op.kind === "undelete") return 0;
  if (op.kind === "uncreate") {
    // Edited or published since (a patch now exists that the creation didn't
    // write), or linked: a reference now has it at either end, and taking
    // the entity out would leave that reference pointing at nothing.
    const o = get(overlayValueAtom)[op.corpus];
    const ids = new Set(op.ids);
    const linked = new Set<string>();
    const own = new Set(op.ownRefIds ?? []);
    for (const r of get(referencesAtom)) {
      if (own.has(r.id)) continue;
      if (ids.has(r.sourceEntityId)) linked.add(r.sourceEntityId);
      if (ids.has(r.targetEntityId)) linked.add(r.targetEntityId);
    }
    // A relationship field of an entity outside the run that connects to
    // one of its entities, other than the connections the run itself wrote.
    for (const [id, rec] of Object.entries(o.records)) {
      if (ids.has(id)) continue;
      const wrote = new Set(op.links?.[id] ?? []);
      for (const to of connectionsOf(rec)) if (ids.has(to) && !wrote.has(to)) linked.add(to);
    }
    return op.ids.filter((id) => o.patched[id] !== op.baseline?.[id] || linked.has(id)).length;
  }
  const o = get(overlayValueAtom)[op.corpus];
  if (op.kind === "restore")
    return op.entries.filter((e) => o.records[e.id] !== e.wrote || o.patched[e.id] !== e.wrotePatch).length;
  const access = get(entityAccessAtom);
  return op.entries.filter(
    (e) =>
      (e.wrotePatch && o.patched[e.id] !== e.wrotePatch) || (e.wroteMembers && access[e.id] !== e.wroteMembers),
  ).length;
});

/** Every entity a record's relationship fields connect to, in any language. */
function connectionsOf(rec: EntityRecord): string[] {
  const out = new Set<string>();
  for (const fields of Object.values(rec.metadata ?? {})) for (const f of fields ?? []) if (f.type === "relationship") for (const id of f.connectedEntityIds) out.add(id);
  return [...out];
}
/** The record with its relationship fields' connections to `gone` taken out. */
function withoutConnections(rec: EntityRecord, gone: ReadonlySet<string>): EntityRecord {
  const metadata = Object.fromEntries(
    Object.entries(rec.metadata).map(([lang, fields]) => [
      lang,
      (fields ?? []).map((f) => (f.type === "relationship" && f.connectedEntityIds.some((id) => gone.has(id)) ? { ...f, connectedEntityIds: f.connectedEntityIds.filter((id) => !gone.has(id)) } : f)),
    ]),
  ) as EntityRecord["metadata"];
  return { ...rec, metadata };
}

/** Undo the operation `ref` names — only while it is still the latest, and
 *  only while nothing written since touches the same entities. */
export const undoAtom = atom(null, (get, set, ref: string): boolean => {
  const op = get(undoOpAtom);
  if (!op || op.ref !== ref) return false;
  if (get(undoConflictsAtom) > 0) return false;
  set(undoneRefsAtom, (prev) => [...prev, ref]);
  if (op.kind === "share") {
    const current = get(overlayValueAtom)[op.corpus].patched;
    const patchBack = op.entries.filter((e) => e.wrotePatch && current[e.id] === e.wrotePatch);
    if (patchBack.length)
      set(libraryEntityOverlayAtom, (prev) =>
        updateCorpus(prev, op.corpus, (o) => ({
          ...o,
          patched: { ...o.patched, ...Object.fromEntries(patchBack.map((e) => [e.id, { ...(e.patch ?? {}) }])) },
        })),
      );
    set(entityAccessAtom, (prev) => {
      const next = { ...prev };
      for (const e of op.entries) {
        if (!e.wroteMembers || next[e.id] !== e.wroteMembers) continue;
        if (e.members) next[e.id] = e.members;
        else delete next[e.id];
      }
      return next;
    });
  } else if (op.kind === "uncreate") {
    const gone = new Set(op.ids);
    // A form that links one of them without having saved it: a draft put
    // aside for a child drops it here, a mounted form on the request.
    set(draftParentsAtom, (prev) =>
      prev.some((p) => p.entry && connectionsOf(p.entry.record).some((to) => gone.has(to)))
        ? prev.map((p) => (p.entry ? { ...p, entry: { ...p.entry, record: withoutConnections(p.entry.record, gone) } } : p))
        : prev,
    );
    set(draftUnlinkRequestAtom, { ids: op.ids, nonce: ++unlinkNonce });
    set(draftSavedChildrenAtom, (prev) =>
      Object.fromEntries(Object.entries(prev).map(([k, list]) => [k, list.filter((c) => !gone.has(c.id))])),
    );
    if (op.ownRefIds?.length) {
      const own = new Set(op.ownRefIds);
      set(referencesAtom, (prev) => prev.filter((r) => !own.has(r.id)));
    }
    set(libraryEntityOverlayAtom, (prev) =>
      updateCorpus(prev, op.corpus, (o) => {
        const records = { ...o.records };
        for (const id of op.ids) delete records[id];
        // The entities the run updated keep their values, less their
        // connections to the entities removed here.
        for (const id of Object.keys(op.links ?? {})) {
          const rec = records[id];
          if (rec && connectionsOf(rec).some((to) => gone.has(to))) records[id] = withoutConnections(rec, gone);
        }
        return { ...o, created: o.created.filter((e) => !gone.has(e.id)), records };
      }),
    );
  } else if (op.kind === "undelete") {
    const back = new Set(op.ids);
    set(libraryEntityOverlayAtom, (prev) =>
      updateCorpus(prev, op.corpus, (o) => ({ ...o, deleted: o.deleted.filter((id) => !back.has(id)) })),
    );
  } else {
    set(libraryEntityOverlayAtom, (prev) =>
      updateCorpus(prev, op.corpus, (o) => {
        const records = { ...o.records };
        const patched = { ...o.patched };
        for (const e of op.entries) {
          if (e.record) records[e.id] = e.record;
          else delete records[e.id];
          // A new object even when restoring the same patch: the cards are
          // memoised on the entity, and the record under it just changed back.
          patched[e.id] = { ...(e.patch ?? {}) };
        }
        return { ...o, records, patched };
      }),
    );
  }
  set(undoOpAtom, null);
  return true;
});

/* ── Access (Share / Permissions) ─────────────────────────────────────────
   Who can see or edit each entity, beside the rest of the session's changes.
   Visibility is not here: it IS the entity's `published`, patched through the
   overlay, so the Status facet, the Restricted lock and the counts follow. An
   entity with no entry has its seed members (`seedMembersOf`). */
export type AccessLevel = "read" | "write";
export interface AccessMember {
  id: string;
  label: string;
  level: AccessLevel;
}
/** Who the seed shares records with: the editors and collaborators, and the
 *  groups that are not Administrators (admins see every record anyway). An
 *  editor or a group gets write by default, a collaborator read; one in four
 *  takes the other level. */
const SEED_POOL: { id: string; label: string; level: AccessLevel }[] = [
  ...seedUsers
    .filter((u) => u.role !== "admin" && !u.locked)
    .map((u) => ({ id: u.id, label: u.username, level: (u.role === "editor" ? "write" : "read") as AccessLevel })),
  ...seedGroups
    .filter((g) => g.id !== "g1")
    .map((g) => ({ id: g.id, label: g.name, level: "write" as AccessLevel })),
];

/** FNV-1a: a stable number per record id, so the seed is the same on every load. */
function idHash(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const seedCache = new Map<string, AccessMember[]>();
/** A record's members before any Share in this session. Four in ten records
 *  are shared with no one, the rest with one to three users or groups. Uwazi
 *  stores these on the entity (`permissions`); the prototype derives them. */
export function seedMembersOf(id: string): AccessMember[] {
  const hit = seedCache.get(id);
  if (hit) return hit;
  const h = idHash(id);
  const roll = h % 100;
  const n = roll < 40 ? 0 : roll < 70 ? 1 : roll < 90 ? 2 : 3;
  const out: AccessMember[] = [];
  for (let i = 0; i < n; i++) {
    const m = SEED_POOL[(Math.floor(h / 100) + i * 5) % SEED_POOL.length];
    if (out.some((x) => x.id === m.id)) continue;
    const flip = ((h >>> (8 + i * 2)) & 3) === 0;
    out.push({ ...m, level: flip ? (m.level === "write" ? "read" : "write") : m.level });
  }
  seedCache.set(id, out);
  return out;
}

const NO_REMOVED: ReadonlySet<string> = new Set();
/** A record's members: the session's Share changes, else the seed less any
 *  user or group deleted in this session. */
export const membersOf = (
  access: Record<string, AccessMember[]>,
  id: string,
  removed: ReadonlySet<string> = NO_REMOVED,
): AccessMember[] => {
  const own = access[id];
  if (own) return own;
  const seed = seedMembersOf(id);
  return removed.size && seed.some((m) => removed.has(m.id)) ? seed.filter((m) => !removed.has(m.id)) : seed;
};

/** Users and groups deleted in this session: the seed's shares with them go
 *  too, as Uwazi removes a deleted member from every entity's permissions. */
export const removedAccessMembersAtom = atom<ReadonlySet<string>>(NO_REMOVED);
// Reset demo data brings the users and groups back, so their seed shares too.
registerSettingsReset((set) => set(removedAccessMembersAtom, NO_REMOVED));

export const entityAccessAtom = atom<Record<string, AccessMember[]>>({});

/** `membersOf` bound to the session's state, for components and atoms. */
export const entityMembersAtom = atom((get) => {
  const access = get(entityAccessAtom);
  const removed = get(removedAccessMembersAtom);
  return (id: string) => membersOf(access, id, removed);
});

/** Take a deleted user or group off every entity it was shared with. */
export const removeAccessMemberAtom = atom(null, (get, set, memberId: string) => {
  const access = get(entityAccessAtom);
  const next: Record<string, AccessMember[]> = {};
  for (const [id, list] of Object.entries(access))
    next[id] = list.some((m) => m.id === memberId) ? list.filter((m) => m.id !== memberId) : list;
  set(entityAccessAtom, next);
  set(removedAccessMembersAtom, new Set([...get(removedAccessMembersAtom), memberId]));
});

/** One member's change across a set: given a level (added where missing,
 *  set where present) or removed from every entity that has them. Members
 *  with no change are not written. */
export type MemberChange = { kind: "set"; label: string; level: AccessLevel } | { kind: "remove" };

/** Write a sharing change to `ids` and, with `undoable`, record its exact
 *  inverse. Returns the undo ref (or null). */
export const applyShareAtom = atom(
  null,
  (
    get,
    set,
    {
      corpus,
      ids,
      visibility,
      members: changes,
      undoable = true,
    }: {
      corpus: Corpus;
      ids: string[];
      visibility: "private" | "published" | null;
      members: Record<string, MemberChange>;
      undoable?: boolean;
    },
  ): string | null => {
    const access = get(entityAccessAtom);
    const before = get(overlayValueAtom)[corpus].patched;
    const patches: Record<string, Partial<Entity>> = {};
    const nextMembers: Record<string, AccessMember[]> = {};
    for (const id of ids) {
      const e = getEntity(id);
      if (!e) continue;
      if (visibility && !!e.published !== (visibility === "published"))
        patches[id] = { published: visibility === "published" };
      if (Object.keys(changes).length) {
        let list = [...membersOf(access, id, get(removedAccessMembersAtom))];
        for (const [mid, c] of Object.entries(changes)) {
          if (c.kind === "remove") list = list.filter((m) => m.id !== mid);
          else if (list.some((m) => m.id === mid))
            list = list.map((m) => (m.id === mid ? { ...m, level: c.level } : m));
          else list.push({ id: mid, label: c.label, level: c.level });
        }
        nextMembers[id] = list;
      }
    }
    if (Object.keys(patches).length) set(patchEntitiesAtom, { corpus, patches });
    if (Object.keys(nextMembers).length) set(entityAccessAtom, (prev) => ({ ...prev, ...nextMembers }));
    if (!undoable) return null;
    const after = get(overlayValueAtom)[corpus].patched;
    const entries = ids
      .filter((id) => patches[id] || nextMembers[id])
      .map((id) => ({
        id,
        patch: before[id],
        wrotePatch: patches[id] ? after[id] : undefined,
        members: access[id],
        wroteMembers: nextMembers[id],
      }));
    undoSeq += 1;
    const ref = `undo-${Date.now().toString(36)}-${undoSeq}`;
    set(undoOpAtom, { ref, kind: "share", corpus, entries });
    return ref;
  },
);

/** Change one corpus's overlay, leaving the others as they are. */
function updateCorpus(
  prev: ChangeLayer,
  corpus: Corpus,
  change: (o: CorpusOverlay) => CorpusOverlay,
): ChangeLayer {
  return { ...prev, [corpus]: change(prev[corpus]) };
}

/** Add entities that did not exist, with their records. */
export const createEntitiesAtom = atom(
  null,
  (_get, set, { corpus, entries }: { corpus: Corpus; entries: { entity: Entity; record: EntityRecord }[] }) => {
    set(libraryEntityOverlayAtom, (prev) =>
      updateCorpus(prev, corpus, (o) => ({
        ...o,
        created: [...entries.map((x) => x.entity), ...o.created],
        records: { ...o.records, ...Object.fromEntries(entries.map((x) => [x.entity.id, x.record])) },
      })),
    );
  },
);

/** Change existing entities: entity-level fields (`patches`) and/or their
 *  records (`records`). The one write bulk edit, template change and publish
 *  will all go through. A patch merges over any earlier patch. */
export const patchEntitiesAtom = atom(
  null,
  (
    _get,
    set,
    {
      corpus,
      patches = {},
      records = {},
    }: { corpus: Corpus; patches?: Record<string, Partial<Entity>>; records?: Record<string, EntityRecord> },
  ) => {
    set(libraryEntityOverlayAtom, (prev) =>
      updateCorpus(prev, corpus, (o) => ({
        ...o,
        patched: {
          ...o.patched,
          ...Object.fromEntries(Object.entries(patches).map(([id, p]) => [id, { ...o.patched[id], ...p }])),
        },
        // MERGED over the stored record: a writer replaces the keys it
        // gives and cannot drop the ones it doesn't. An uploaded entity's
        // PDF lives only on its record (`documentGroups`, `files`), and a
        // bulk write that rebuilt `{ typeId, metadata }` deleted it.
        records: {
          ...o.records,
          ...Object.fromEntries(Object.entries(records).map(([id, r]) => [id, { ...o.records[id], ...r }])),
        },
      })),
    );
  },
);

type RestoreEntry = Extract<UndoOp, { kind: "restore" }>["entries"][number];

/** Write one batch of a bulk change's records and patches, and return the
 *  inverse entries for them. No undo is recorded: a change applied in chunks
 *  collects every chunk's entries and records ONE undo at the end
 *  (`recordRestoreUndoAtom`). */
export const writeBulkChunkAtom = atom(
  null,
  (
    get,
    set,
    {
      corpus,
      records,
      patches,
    }: { corpus: Corpus; records: Record<string, EntityRecord>; patches: Record<string, Partial<Entity>> },
  ): RestoreEntry[] => {
    const before = get(overlayValueAtom)[corpus];
    // Every edited entity gets a patch, empty or not — see `saveEntityEditAtom`.
    const allPatches = Object.fromEntries(Object.keys(records).map((id) => [id, patches[id] ?? {}]));
    set(patchEntitiesAtom, { corpus, patches: allPatches, records });
    // What is stored now (merged, so not the objects passed in) — the
    // identities Undo checks.
    const after = get(overlayValueAtom)[corpus];
    return Object.keys(records).map((id) => ({
      id,
      record: before.records[id],
      patch: before.patched[id],
      wrote: after.records[id],
      wrotePatch: after.patched[id],
    }));
  },
);

/** Record the exact inverse of a change as THE undo. Returns its ref. */
export const recordRestoreUndoAtom = atom(
  null,
  (_get, set, { corpus, entries }: { corpus: Corpus; entries: RestoreEntry[] }): string => {
    undoSeq += 1;
    const ref = `undo-${Date.now().toString(36)}-${undoSeq}`;
    set(undoOpAtom, { ref, kind: "restore", corpus, entries });
    return ref;
  },
);

/** Write a bulk change at once AND record its exact inverse. Returns the ref
 *  its notification's Undo names. */
export const applyBulkEditAtom = atom(
  null,
  (
    _get,
    set,
    args: { corpus: Corpus; records: Record<string, EntityRecord>; patches: Record<string, Partial<Entity>> },
  ): string => set(recordRestoreUndoAtom, { corpus: args.corpus, entries: set(writeBulkChunkAtom, args) }),
);

/** Save a single edit of an EXISTING entity: the form's scalar values become
 *  its record (over the corpus profile, connections kept), and an adapter
 *  corpus's card, search text and descriptor facet follow. Until this, Save on
 *  an existing entity only closed the form — the edit went nowhere. */
export const saveEntityEditAtom = atom(
  null,
  (_get, set, { id, result, language }: { id: string; result: EditResult; language: Language }) => {
    const entity = getEntity(id);
    if (!entity) return;
    const corpus = entityCorpusOf(id);
    const profile = getEntityProfile(id);
    const metadata = withConnections(mergeScalarsByLang(profile.metadata, result.fieldsByLang), profile.metadata, result.connections);
    // An adapter card is built from ONE language's record — CEJIL's from the
    // Spanish one, the corpus's own — so it is patched from that slice.
    const cardLang: Language = corpus === "cejil" ? "ES" : language;
    const changed = changedFieldIds(profile.metadata[cardLang] ?? [], metadata[cardLang]);
    const patch: Partial<Entity> = corpus === "mock" ? {} : adapterPatch(entity, metadata[cardLang], changed);
    // The form opens its title on the DOCUMENT's title where there is one
    // (MetadataEditBody's `initialTitles`), so a title is a change only when it
    // differs from THAT — comparing with the entity's title renamed every
    // entity whose document is called something else.
    // The entity keeps ONE title (the prototype has no per-language titles
    // off the document), so the one to keep is the one the user changed: the
    // Save language's if it moved, else the first other language that did —
    // edited in the FR row while reading in EN was dropped without a word.
    const openedIn = (l: Language) => (profile.document?.[l]?.title ?? entity.title).trim();
    const changedIn = [language, ...(Object.keys(result.titles) as Language[]).filter((l) => l !== language)].find(
      (l) => result.titles[l]?.trim() && result.titles[l].trim() !== openedIn(l),
    );
    if (changedIn) patch.title = result.titles[changedIn].trim();
    // Nothing moved: write nothing, so an untouched Save leaves no record
    // behind (a record is a new object, and every per-entity cache keys on it).
    const touched = (Object.keys(metadata) as Language[]).some(
      (l) =>
        changedFieldIds(profile.metadata[l] ?? [], metadata[l]).size > 0 ||
        changedConnectionIds(profile.metadata[l] ?? [], metadata[l]).size > 0,
    );
    if (!touched && !patch.title) return;
    set(patchEntitiesAtom, {
      corpus,
      // A patch even when empty: it is what gives the entity a NEW object, and
      // the cards are memoised on that identity — a Sample card, which reads
      // the record, otherwise kept printing the old value.
      patches: { [id]: patch },
      records: { [id]: { ...overlayRecord(id), typeId: profile.typeId, metadata } },
    });
  },
);

/** Remove entities from the library. They stay resolvable by id (an undo, a
 *  stale link), and leave every list. */
export const deleteEntitiesAtom = atom(null, (_get, set, { corpus, ids }: { corpus: Corpus; ids: string[] }) => {
  set(libraryEntityOverlayAtom, (prev) =>
    updateCorpus(prev, corpus, (o) => ({ ...o, deleted: [...new Set([...o.deleted, ...ids])] })),
  );
});

/* ── Create entity ──────────────────────────────────────────────────────── */

let seq = 0;
/** A new id, disjoint from every corpus's ids (none starts with `new-`). */
export function newEntityId(): string {
  seq += 1;
  return `new-${Date.now().toString(36)}-${seq}`;
}

/** The entity being created — resolvable while its form is open, in the
 *  library only once saved. `App` mounts the Create entity modal while this
 *  is set, on this id's form. */
export const draftEntityIdAtom = atom<string | null>(null);
/** Bumped when the open draft is rewritten in place (its template changed),
 *  so the panel re-reads it: the draft lives in the mirror, not in an atom. */
export const draftVersionAtom = atom(0);
/** The titles a retyped draft's form held, per language — so the form that
 *  remounts on the new template re-seeds each language's title as it was,
 *  instead of copying the one the entity carries into all four. */
export const draftTitlesAtom = atom<{ id: string; titles: Record<Language, string> } | null>(null);
/** The files chosen on the open draft's form. Held here, not in the form,
 *  so a retyped draft's form remounts with them; uploaded only after Save. */
export const draftFilesAtom = atom<{
  id: string;
  files: DraftFile[];
  /** The file (its `key`) whose name the title was proposed from, while the
   *  title is still that proposal. */
  titleFrom?: string;
} | null>(null);
/** A draft whose form held changes when it last unmounted (onto another
 *  template, or put aside for a child draft). The form that mounts next
 *  seeds itself from those values, so it could not tell them from an empty
 *  draft; this keeps it dirty. */
export const draftTouchedAtom = atom<string | null>(null);
/* ── Stacked drafts ─────────────────────────────────────────────────────────
   A relationship field's "New <template> “title”" opens a child draft over
   the form it was asked from, in the same Create entity modal. There is
   still one draft in the mirror: the top one. A draft that waits for a child
   is written into `draftParentsAtom` as it stood (its record with the form's
   values and connections, its titles, its files) and put back when the child
   is saved or cancelled. A child asked from an existing entity's edit form
   has that form as its parent: it stays mounted under the modal and holds
   its own state. */

/** A form waiting for the child draft opened from one of its relationship
 *  fields. */
export interface DraftParent {
  /** `draft`: a new entity, kept here while the child is open. `entity`: an
   *  existing entity's edit form, still mounted under the modal. */
  kind: "draft" | "entity";
  id: string;
  typeId: string;
  /** Its title as typed; empty when none. */
  title: string;
  /** The relationship field the child will be linked into, and the edit
   *  session that owns it. */
  waiting: { key: string; label: string; sessionId: string; /** The template the field takes. */ typeId: string };
  /** Required values: how many the template asks for, how many are filled. */
  required: { total: number; filled: number };
  /** A draft as it stood. */
  entry?: DraftEntry;
  titles?: Record<Language, string>;
  files?: { id: string; files: DraftFile[]; titleFrom?: string } | null;
  /** It held changes: it stays dirty when its form mounts again. */
  touched?: boolean;
  /** What its form knew beyond the values (see `DraftMarks`). */
  marks?: DraftMarks;
  /** What discarding it loses, for the guard that closes every layer. */
  discardMessage?: string;
}

/** What a draft's form knows that its record does not: which values a
 *  machine wrote (auto-translate) and no person has touched, and which
 *  thesaurus labels were created from this form (tagged "New"). */
export interface DraftMarks {
  machineTitles: Partial<Record<Language, boolean>>;
  machineFields: Record<string, Partial<Record<Language, boolean>>>;
  freshLabels: string[];
}
/** The marks of a draft that was put aside for a child, for the form that
 *  mounts again when the child ends: it seeds itself from them, alongside
 *  the values, connections, titles and files. */
export const draftMarksAtom = atom<({ id: string } & DraftMarks) | null>(null);

/** The entities saved from each open draft's relationship fields, by draft
 *  id: discarding that draft leaves them in the collection unlinked, and
 *  its discard question says so. An Undo of one takes it out. */
export const draftSavedChildrenAtom = atom<Record<string, { id: string; title: string }[]>>({});

/** The open draft's title as its form holds it now (the mirror's entity
 *  keeps the title the draft opened with): the Create entity modal names the
 *  layer by it. Written by the form, a beat after typing stops. */
export const draftLiveTitleAtom = atom<{ id: string; title: string } | null>(null);

/** The forms under the open draft, outermost first. */
export const draftParentsAtom = atom<DraftParent[]>([]);

/** The Split pane the open draft was started from: its form registers as
 *  that pane's, and its Save opens the entity there. */
export const draftOriginPaneAtom = atom<"left" | "right">("left");

/** Entities that stopped existing (an Undo of their creation): an open form
 *  that holds one in a relationship field, saved or not, takes it out. A
 *  value read once per form, as `draftLinkRequestAtom`. */
export const draftUnlinkRequestAtom = atom<{ ids: string[]; nonce: number } | null>(null);

/** A child draft ended: the parent's field takes the focus and, when the
 *  child was saved, the new entity. A value the parent's form reads once
 *  (as `fillRequestAtom`), never a callback. */
export const draftLinkRequestAtom = atom<{
  sessionId: string;
  parentId: string;
  key: string;
  /** The saved child; null when it was cancelled. */
  entityId: string | null;
  nonce: number;
} | null>(null);

/** Ask the open draft's form to cancel, as its own Cancel does: it asks
 *  first when it holds anything. The modal's Escape, its breadcrumb and its
 *  rail send this. */
export const draftCancelRequestAtom = atom<{ id: string; nonce: number } | null>(null);

let stackNonce = 0;

/** Open a child draft of `child.typeId`, titled `child.title`, from a
 *  relationship field of `parent`. A parent that is itself a draft passes
 *  `held`, what its form holds, and is put aside. Returns the child's id. */
export const openChildDraftAtom = atom(
  null,
  (
    get,
    set,
    {
      parent,
      held,
      child,
    }: {
      parent: Omit<DraftParent, "entry" | "titles" | "files" | "touched">;
      held?: {
        fieldsByLang: Record<Language, MetadataField[]>;
        titles: Record<Language, string>;
        connections: Record<string, string[]>;
        dirty: boolean;
        marks?: DraftMarks;
      };
      child: { typeId: string; title: string; corpus: Corpus };
    },
  ): string | null => {
    let entry: DraftParent = parent;
    if (parent.kind === "draft") {
      const hit = overlayCreated(parent.id);
      if (!hit || !held || get(draftEntityIdAtom) !== parent.id) return null;
      // Read while the parent is still the mirror's: its connection fields.
      const metadata = withConnections(held.fieldsByLang, getEntityProfile(parent.id).metadata, held.connections);
      entry = {
        ...parent,
        entry: {
          entity: { ...hit.entity, title: parent.title },
          corpus: hit.corpus,
          record: { ...buildRecord({ id: parent.id, typeId: parent.typeId, fieldsByLang: held.fieldsByLang }), metadata },
        },
        titles: held.titles,
        files: get(draftFilesAtom)?.id === parent.id ? get(draftFilesAtom) : null,
        touched: held.dirty || get(draftTouchedAtom) === parent.id,
        ...(held.marks ? { marks: held.marks } : {}),
      };
    } else if (get(draftEntityIdAtom)) return null;
    // Asked from an existing entity's form: that form's pane is the origin.
    else set(draftOriginPaneAtom, get(libraryPaneSideAtom));
    const id = newEntityId();
    const title = child.title.trim();
    const entity: Entity = { id, title, typeId: child.typeId, createdAt: today(), published: false };
    setDraftMirror({
      entity,
      corpus: child.corpus,
      record: buildRecord({ id, typeId: child.typeId, fieldsByLang: templateFields(child.typeId, child.corpus, { newEntity: true }) }),
    });
    set(draftParentsAtom, (prev) => [...prev, entry]);
    set(draftFilesAtom, null);
    set(draftTitlesAtom, { id, titles: { EN: title, ES: title, FR: title, AR: title } });
    set(draftTouchedAtom, null);
    set(draftEntityIdAtom, id);
    set(draftVersionAtom, (v) => v + 1);
    return id;
  },
);

/** The top draft is gone (saved, or cancelled): its parent is the open form
 *  again. A draft parent returns to the mirror as it stood. `linked` is the
 *  entity the child became. Without a parent this only clears the draft. */
export const closeChildDraftAtom = atom(null, (get, set, { linked = null }: { linked?: string | null } = {}) => {
  const parents = get(draftParentsAtom);
  const parent = parents[parents.length - 1];
  set(draftParentsAtom, parents.slice(0, -1));
  if (parent?.kind === "draft" && parent.entry) {
    setDraftMirror(parent.entry);
    set(draftEntityIdAtom, parent.id);
    set(draftFilesAtom, parent.files ?? null);
    set(draftTitlesAtom, parent.titles ? { id: parent.id, titles: parent.titles } : null);
    set(draftTouchedAtom, parent.touched ? parent.id : null);
    set(draftMarksAtom, parent.marks ? { id: parent.id, ...parent.marks } : null);
    // The layer's name, at once: the form publishes it only after a beat.
    set(draftLiveTitleAtom, { id: parent.id, title: (parent.entry.entity.title ?? "").trim() });
  } else {
    setDraftMirror(null);
    set(draftEntityIdAtom, null);
    set(draftFilesAtom, null);
    set(draftTouchedAtom, null);
  }
  set(draftVersionAtom, (v) => v + 1);
  if (parent?.kind === "draft" && linked)
    set(draftSavedChildrenAtom, (prev) => ({
      ...prev,
      [parent.id]: [...(prev[parent.id] ?? []), { id: linked, title: getEntity(linked)?.title ?? "" }],
    }));
  // With no draft left, nothing can be discarded over what was saved.
  if (parent?.kind !== "draft") set(draftSavedChildrenAtom, {});
  if (parent)
    set(draftLinkRequestAtom, {
      sessionId: parent.waiting.sessionId,
      parentId: parent.id,
      key: parent.waiting.key,
      entityId: linked,
      nonce: ++stackNonce,
    });
});

/** Close the modal with every layer: the open draft and the drafts waiting
 *  under it are dropped. An existing entity's edit form under them stays. */
export const discardDraftStackAtom = atom(null, (_get, set) => {
  setDraftMirror(null);
  set(draftParentsAtom, []);
  set(draftEntityIdAtom, null);
  set(draftFilesAtom, null);
  set(draftTitlesAtom, null);
  set(draftTouchedAtom, null);
  set(draftMarksAtom, null);
  set(draftSavedChildrenAtom, {});
  set(draftVersionAtom, (v) => v + 1);
});

/** The open draft's template changed on its form: it becomes an entity of
 *  `typeId`, holding `fieldsByLang` — the new template's properties with the
 *  values the form carried over — and the title typed so far. Nothing is
 *  saved; the draft is still only a draft. */
export const retypeDraftAtom = atom(
  null,
  (
    get,
    set,
    {
      id,
      typeId,
      fieldsByLang,
      title,
      titles,
    }: {
      id: string;
      typeId: string;
      fieldsByLang: Record<Language, MetadataField[]>;
      /** The header's title: the form's current language. */
      title: string;
      /** Every language's title, as the form held them. */
      titles: Record<Language, string>;
    },
  ) => {
    const hit = overlayCreated(id);
    if (!hit || get(draftEntityIdAtom) !== id) return;
    setDraftMirror({
      entity: { ...hit.entity, typeId, title },
      corpus: hit.corpus,
      record: buildRecord({ id, typeId, fieldsByLang }),
    });
    set(draftTitlesAtom, { id, titles });
    set(draftVersionAtom, (v) => v + 1);
  },
);

/** `into`'s fields, with the values of `from` written onto every field of
 *  the same id AND type (a text value is not a date), in every language —
 *  optionally only the ids in `only`. The one carry rule behind "Save and
 *  create another" (pinned properties) and Duplicate (all of them). */
export function carryValues(
  into: Record<Language, MetadataField[]>,
  from: Partial<Record<Language, MetadataField[]>>,
  only?: ReadonlySet<string>,
): Record<Language, MetadataField[]> {
  return Object.fromEntries(
    (Object.keys(into) as Language[]).map((l) => {
      const had = new Map((from[l] ?? []).map((f) => [f.id, f]));
      return [
        l,
        into[l].map((f) => {
          const h = had.get(f.id);
          if (!h || h.type !== f.type || (only && !only.has(f.id))) return f;
          return {
            ...f,
            value: h.value,
            ...(h.values ? { values: h.values } : {}),
            ...(h.valueIds ? { valueIds: h.valueIds } : {}),
          };
        }),
      ];
    }),
  ) as Record<Language, MetadataField[]>;
}

/** Begin creating an entity of `typeId` in `corpus`: an empty record of that
 *  template, held as the draft. Returns its id for the caller to open.
 *  `carry` pre-fills it (see `carryValues`); `only` limits which ids carry. */
export const startDraftAtom = atom(
  null,
  (
    get,
    set,
    {
      typeId,
      corpus,
      carry,
      only,
    }: {
      typeId: string;
      corpus: Corpus;
      carry?: Partial<Record<Language, MetadataField[]>>;
      only?: ReadonlySet<string>;
    },
  ): string => {
    const id = newEntityId();
    // A template whose Title has "Generated ID" starts its entities with one,
    // editable (Uwazi: "A generated ID will be the default title").
    const generated = templateMirror(corpus, typeId)?.commonProperties.some((p) => p.name === "title" && p.generatedId);
    const entity: Entity = { id, title: generated ? generatedId() : "", typeId, createdAt: today(), published: false };
    const empty = templateFields(typeId, corpus, { newEntity: true });
    const fieldsByLang = carry ? carryValues(empty, carry, only) : empty;
    setDraftMirror({ entity, corpus, record: buildRecord({ id, typeId, fieldsByLang }) });
    set(draftOriginPaneAtom, get(libraryPaneSideAtom));
    set(draftEntityIdAtom, id);
    return id;
  },
);

/** The templates this session created entities in, per corpus, newest first
 *  (three kept). Create entity presets the newest; the Create menu lists
 *  them. Session memory only — a new visit starts at the corpus default. */
export const recentTemplatesAtom = atom<Partial<Record<Corpus, string[]>>>({});

/** Pinned properties, per corpus and template (`corpus:typeId` → field ids).
 *  A pinned property's value carries into the next draft when the reader
 *  saves with "Save and create another". Session memory, like the recents. */
export const draftPinsAtom = atom<Record<string, string[]>>({});
export const pinKey = (corpus: Corpus, typeId: string) => `${corpus}:${typeId}`;

/** The intake facts of an entity created now by the signed-in user. Also
 *  read by the upload queue, which writes them when a file is queued. */
export function intakeNow(get: Getter, source: IntakeSource, batch?: EntityIntake["batch"]): EntityIntake {
  return {
    createdBy: get(signedInUserAtom)?.username ?? "unknown",
    createdAt: new Date().toISOString().slice(0, 19) + "Z",
    ...(batch ? { batch } : {}),
    source,
  };
}

/** A new id for a run that creates several entities at once. */
export const newBatchId = () => `batch-${Date.now().toString(36)}-${++seq}`;

/** The template just used leads the corpus's recents. */
export function leadRecents(set: Setter, corpus: Corpus, typeId: string) {
  set(recentTemplatesAtom, (prev) => ({
    ...prev,
    [corpus]: [typeId, ...(prev[corpus] ?? []).filter((t) => t !== typeId)].slice(0, 3),
  }));
}

/** Save the draft: the form's values become its record, and it joins its
 *  corpus's library. `language` is the language the form was saved in — the
 *  title and the card fields are read from it. */
export const commitDraftAtom = atom(
  null,
  (
    get,
    set,
    {
      id,
      result,
      language,
      source = { kind: "form" },
    }: { id: string; result: EditResult; language: Language; /** A child draft: the entity whose field asked for it. */ source?: IntakeSource },
  ) => {
    const hit = overlayCreated(id);
    const record = overlayRecord(id);
    if (!hit || !record || get(draftEntityIdAtom) !== id) return;
    const title =
      result.titles[language]?.trim() ||
      Object.values(result.titles).find((t) => t.trim())?.trim() ||
      "Untitled";
    const entity: Entity = { ...hit.entity, title, intake: intakeNow(get, source) };
    // Adapter corpora carry their card and search text on the entity; the
    // Sample corpus reads its record.
    if (hit.corpus !== "mock") {
      const fields = adapterFieldsOf(result.fieldsByLang[language] ?? []);
      entity.fields = fields;
      entity.searchFields = fields;
    }
    // Read while the draft is still the mirror's: the connection fields as
    // the form showed them.
    const metadata = withConnections(result.fieldsByLang, getEntityProfile(id).metadata, result.connections);
    setDraftMirror(null);
    set(draftEntityIdAtom, null);
    set(draftFilesAtom, null);
    set(draftTouchedAtom, null);
    set(createEntitiesAtom, {
      corpus: hit.corpus,
      entries: [
        {
          entity,
          record: { ...record, metadata },
        },
      ],
    });
    leadRecents(set, hit.corpus, entity.typeId);
  },
);

/** Batch entry: many entities of one template at once, from the grid. Each row
 *  is a title (in every language) and the template's fields with the row's
 *  values. The entities join the library the way a saved draft does, and the
 *  template leads the corpus's recents. Returns the new ids and the undo ref
 *  their notification's Undo names (one level, like every other undo). */
export const createBatchAtom = atom(
  null,
  (
    get,
    set,
    {
      corpus,
      typeId,
      rows,
      language,
    }: {
      corpus: Corpus;
      typeId: string;
      /** `row`: the row's number in the grid, kept as its intake source. */
      rows: { title: string; fieldsByLang: Record<Language, MetadataField[]>; row: number }[];
      language: Language;
    },
  ): { ids: string[]; ref: string | null } => {
    const batch = { id: newBatchId(), size: rows.length };
    const entries = rows.map((row) => {
      const id = newEntityId();
      const entity: Entity = {
        id,
        title: row.title,
        typeId,
        createdAt: today(),
        published: false,
        intake: intakeNow(get, { kind: "batch", row: row.row }, batch),
      };
      if (corpus !== "mock") {
        const fields = adapterFieldsOf(row.fieldsByLang[language] ?? []);
        entity.fields = fields;
        entity.searchFields = fields;
      }
      return { entity, record: buildRecord({ id, typeId, fieldsByLang: row.fieldsByLang }) };
    });
    if (!entries.length) return { ids: [], ref: null };
    set(createEntitiesAtom, { corpus, entries });
    const ids = entries.map((e) => e.entity.id);
    undoSeq += 1;
    const ref = `undo-${Date.now().toString(36)}-${undoSeq}`;
    set(undoOpAtom, { ref, kind: "uncreate", corpus, ids });
    leadRecents(set, corpus, typeId);
    return { ids, ref };
  },
);

/** One entity made outside the form, from a title and a template (the
 *  relationship picker's "New entity"): its template's empty record, its
 *  intake facts, the corpus's recents, and an Undo, as every other way in.
 *  Returns its id and the undo ref. */
export const createEntityAtom = atom(
  null,
  (
    get,
    set,
    {
      corpus,
      typeId,
      title,
      source,
      batch,
      id = newEntityId(),
    }: {
      corpus: Corpus;
      typeId: string;
      title: string;
      source: IntakeSource;
      /** The run it was created in. */
      batch?: EntityIntake["batch"];
      /** An id other entities already link to (an import's row). */
      id?: string;
    },
  ): { id: string; ref: string } => {
    const entity: Entity = { id, title, typeId, createdAt: today(), published: false, intake: intakeNow(get, source, batch) };
    if (corpus !== "mock") {
      entity.fields = [];
      entity.searchFields = [];
    }
    const record = buildRecord({ id, typeId, fieldsByLang: templateFields(typeId, corpus, { newEntity: true }) });
    set(createEntitiesAtom, { corpus, entries: [{ entity, record }] });
    leadRecents(set, corpus, typeId);
    // Inside a Batch entry run the run's Undo owns it (`recordCreatedUndoAtom`
    // joins on the batch): an Undo of its own would replace the run's, and a
    // second run would no longer find the first to join.
    if (batch) return { id, ref: "" };
    undoSeq += 1;
    const ref = `undo-${Date.now().toString(36)}-${undoSeq}`;
    set(undoOpAtom, { ref, kind: "uncreate", corpus, ids: [id] });
    return { id, ref };
  },
);

/** Make the entities just created undoable, as one operation: the Undo of a
 *  saved draft's "Created …" notification. Called after the draft's files
 *  are attached, so the patch that attaching wrote is the baseline and not
 *  read as an edit. Returns the ref the notification's Undo names. */
export const recordCreatedUndoAtom = atom(
  null,
  (
    get,
    set,
    {
      corpus,
      ids,
      batch,
      updated = [],
    }: { corpus: Corpus; ids: string[]; /** A Batch entry run's id. */ batch?: string; /** Entities the run updated (see `links`). */ updated?: string[] },
  ): string => {
    undoSeq += 1;
    const ref = `undo-${Date.now().toString(36)}-${undoSeq}`;
    const { patched, records } = get(overlayValueAtom)[corpus];
    const baseline = Object.fromEntries(ids.map((id) => [id, patched[id]]));
    const links = Object.fromEntries(updated.map((id) => [id, records[id] ? connectionsOf(records[id]) : []]));
    // A second run of the same batch joins the first: one Undo for both,
    // each entity against the baseline its own run left.
    const was = get(undoOpAtom);
    const joins = batch && was?.kind === "uncreate" && was.batch === batch && was.corpus === corpus ? was : null;
    set(undoOpAtom, {
      ref,
      kind: "uncreate",
      corpus,
      ids: joins ? [...joins.ids, ...ids] : ids,
      baseline: joins ? { ...joins.baseline, ...baseline } : baseline,
      ...(batch ? { batch } : {}),
      ...(updated.length || joins?.links ? { links: { ...joins?.links, ...links } } : {}),
    });
    return ref;
  },
);

/* ── Upload ─────────────────────────────────────────────────────────────── */

/** Uploaded files: one entity of `typeId` per file, created the moment the
 *  upload is queued (`atoms/fileUploads.ts` marks it while its file is on its
 *  way), with no form in between. A PDF is its primary document; any other
 *  file is its first supporting file. `id` is given, so the upload can find
 *  its entity again after a reload. */
export const addUploadedDocumentsAtom = atom(
  null,
  (
    _get,
    set,
    {
      corpus,
      typeId,
      uploads,
    }: {
      corpus: Corpus;
      typeId: string;
      /** `intake`: written when the file was queued, so an entity rebuilt
       *  after a reload keeps who created it and when. */
      uploads: { id: string; title: string; file: AttachedFile; intake?: EntityIntake }[];
    },
  ): string[] => {
    const entries = uploads.map(({ id, title, file, intake }) => {
      const document = (file.kind ?? "pdf") === "pdf" && file.primary !== false;
      const entity: Entity = {
        id,
        title,
        typeId,
        createdAt: intake ? localDay(new Date(intake.createdAt)) : today(),
        published: false,
        ...(intake ? { intake } : {}),
        ...(document ? { preview: "document" as const } : {}),
      };
      return { entity, record: buildRecord({ id, typeId, fieldsByLang: templateFields(typeId, corpus, { newEntity: true }), file }) };
    });
    // Newest first in the library, so the batch is reversed on the way in and
    // reads in the order it was picked.
    set(createEntitiesAtom, { corpus, entries: [...entries].reverse() });
    // The template chosen for the upload is the collection's last used, as
    // for every other way of creating (`templateChoiceAtom` reads it).
    if (entries.length) leadRecents(set, corpus, typeId);
    return entries.map((x) => x.entity.id);
  },
);
