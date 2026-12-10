import type { Entity } from "../data/entities";
import type { Corpus, CorpusOverlay, EntityRecord } from "../data/entityChanges";
import type { Reference } from "../data/references";
import type { AccessMember } from "../atoms/entityChanges";

/* ── Undo stack ─────────────────────────────────────────────────────────
   Undo is the INVERSE of the one operation it names, never a snapshot of the
   whole overlay: writing an old overlay back also erased every upload,
   created entity and saved edit that landed after it. A delete records the
   ids IT removed (not ones already deleted), and undoing it takes exactly
   those back out of `deleted`; whatever else has changed since stays.

   The operations are a stack keyed by ref (newest last, `UNDO_DEPTH` deep):
   each notification's Undo stays live until it is used or one of its
   entities is changed after it. An older operation never undoes a newer one:
   a newer write to the same entity is a conflict (`undoConflicts`), and the
   older Undo is refused until that write is undone too. Pure, so
   `scripts/check-undo-stack.ts` runs it under node. */

/** How many operations stay undoable. The oldest falls off past this. */
export const UNDO_DEPTH = 20;

export type UndoOp =
  | { ref: string; kind: "undelete"; corpus: Corpus; ids: string[] }
  /** Entities just created (Batch entry, the relationship picker's New
   *  entity): undo takes them back out, until one is edited, linked,
   *  published or deleted. */
  | {
      ref: string;
      kind: "uncreate";
      corpus: Corpus;
      ids: string[];
      /** Each entity's patch as its creation left it (a saved draft's attached
       *  PDF writes `preview`). A patch that differs is a later edit. Absent:
       *  the creation wrote none. */
      baseline?: Record<string, Partial<Entity> | undefined>;
      /** Each entity's record as its creation stored it (filled when the op
       *  is pushed). Any later write stores a new record, even one whose
       *  patch reads the same (a Sample edit writes `{}`), so a record that
       *  is no longer this one is a later edit. */
      stored?: Record<string, EntityRecord | undefined>;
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
      /** The entities an open form's relationship field took in the same
       *  step (the picker's "Add several": the existing ones it linked and
       *  the ones it created), by the field editor's id. Undo asks that
       *  editor to let go of them; a form already closed holds nothing. */
      fieldLinks?: { editor: string; ids: string[] };
    }
  | {
      ref: string;
      kind: "restore";
      corpus: Corpus;
      /** Per entity: what its record and patch were before the change, and
       *  the record the change wrote. Undo restores an entity only while that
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
       *  wrote, each restored only while it is still the one there. */
      entries: {
        id: string;
        patch?: Partial<Entity>;
        wrotePatch?: Partial<Entity>;
        members?: AccessMember[];
        wroteMembers?: AccessMember[];
      }[];
    };

/** The stack with `op` on top. An op already there under the same ref is
 *  replaced (a claimed reference, a joined batch run), and the oldest falls
 *  off past `UNDO_DEPTH`. */
export function pushUndo(stack: readonly UndoOp[], op: UndoOp): UndoOp[] {
  return [...stack.filter((o) => o.ref !== op.ref), op].slice(-UNDO_DEPTH);
}

/** The op a notification's Undo names, while it is still on the stack. */
export const undoOpOf = (stack: readonly UndoOp[], ref: string | undefined): UndoOp | null =>
  (ref && stack.find((o) => o.ref === ref)) || null;

/** The stack without the op `ref` names. */
export const dropUndo = (stack: readonly UndoOp[], ref: string): UndoOp[] => stack.filter((o) => o.ref !== ref);

/** Two patches hold the same values. Undo writes a patch back as a NEW object
 *  (the cards are memoised on the entity), so identity alone read an undone
 *  later edit as still there and kept the older Undo refused forever. An
 *  absent patch and an empty one are the same. */
export function samePatch(a: Partial<Entity> | undefined, b: Partial<Entity> | undefined): boolean {
  if (a === b) return true;
  const ka = Object.keys(a ?? {}) as (keyof Entity)[];
  const kb = Object.keys(b ?? {});
  return ka.length === kb.length && ka.every((k) => Object.is(a?.[k], b?.[k]));
}

/** Every entity a record's relationship fields connect to, in any language. */
export function connectionsOf(rec: EntityRecord): string[] {
  const out = new Set<string>();
  for (const fields of Object.values(rec.metadata ?? {}))
    for (const f of fields ?? []) if (f.type === "relationship") for (const id of f.connectedEntityIds) out.add(id);
  return [...out];
}

/** What a conflict check reads: the op's corpus overlay, the references and
 *  the member lists as they are now. */
export interface UndoWorld {
  layer: CorpusOverlay;
  references: readonly Pick<Reference, "id" | "sourceEntityId" | "targetEntityId">[];
  access: Record<string, AccessMember[]>;
}

/** How many of the op's entities a LATER write has touched. A single-entity
 *  Save, Share or publish writes no undo of its own, and a newer undoable
 *  operation may touch the same entities; undoing over either would silently
 *  revert it. While this is above 0 the Undo is refused, and its button says
 *  why. Records and member lists are compared by identity (every write stores
 *  new objects; an undo puts the old object back), patches by value. */
export function undoConflicts(op: UndoOp, { layer: o, references, access }: UndoWorld): number {
  const deleted = new Set(o.deleted);
  if (op.kind === "undelete") return 0;
  if (op.kind === "uncreate") {
    // Edited, published or deleted since (a patch now exists that the
    // creation didn't write), or linked: a reference now has it at either
    // end, and taking the entity out would leave that reference pointing at
    // nothing.
    const ids = new Set(op.ids);
    const linked = new Set<string>();
    const own = new Set(op.ownRefIds ?? []);
    for (const r of references) {
      if (own.has(r.id)) continue;
      if (ids.has(r.sourceEntityId)) linked.add(r.sourceEntityId);
      if (ids.has(r.targetEntityId)) linked.add(r.targetEntityId);
    }
    // A relationship field of an entity outside the run that connects to
    // one of its entities, other than the connections the run itself wrote.
    for (const [id, rec] of Object.entries(o.records)) {
      if (ids.has(id) || deleted.has(id)) continue;
      const wrote = new Set(op.links?.[id] ?? []);
      for (const to of connectionsOf(rec)) if (ids.has(to) && !wrote.has(to)) linked.add(to);
    }
    return op.ids.filter(
      (id) =>
        deleted.has(id) ||
        !samePatch(o.patched[id], op.baseline?.[id]) ||
        (op.stored && id in op.stored && o.records[id] !== op.stored[id]) ||
        linked.has(id),
    ).length;
  }
  if (op.kind === "restore")
    return op.entries.filter((e) => deleted.has(e.id) || o.records[e.id] !== e.wrote || !samePatch(o.patched[e.id], e.wrotePatch)).length;
  return op.entries.filter(
    (e) =>
      deleted.has(e.id) ||
      (e.wrotePatch && !shareHolds(o.patched[e.id], e.wrotePatch)) ||
      (e.wroteMembers && access[e.id] !== e.wroteMembers),
  ).length;
}

/** A share writes `published` and nothing else, and a later write may merge
 *  other keys into the same patch (a Sample edit merges `{}`). Its Undo holds
 *  while `published` is still what it wrote; it puts back that key alone
 *  (`unshare`). The conflict check and the apply use this one test. */
export const shareHolds = (current: Partial<Entity> | undefined, wrote: Partial<Entity>) => current?.published === wrote.published;

/** The patch with a share undone: `published` as it was before, every other
 *  key as it is now. */
export function unshare(current: Partial<Entity> | undefined, before: Partial<Entity> | undefined): Partial<Entity> {
  const next = { ...(current ?? {}) };
  if (before && "published" in before) next.published = before.published;
  else delete next.published;
  return next;
}

/** The ONE undo of a picker's "Add several": the entities it created (each
 *  against the patch its creation left, `baseline`) and every entity it put
 *  in the field, created or existing. */
export function nameAddUndo({
  ref,
  corpus,
  created,
  linked,
  editor,
  baseline = {},
}: {
  ref: string;
  corpus: Corpus;
  created: string[];
  /** In the field's order: existing and created. */
  linked: string[];
  editor: string;
  baseline?: Record<string, Partial<Entity> | undefined>;
}): UndoOp {
  return { ref, kind: "uncreate", corpus, ids: created, baseline: Object.fromEntries(created.map((id) => [id, baseline[id]])), fieldLinks: { editor, ids: linked } };
}
