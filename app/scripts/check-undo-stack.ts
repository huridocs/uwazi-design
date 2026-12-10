// node --test scripts/check-undo-stack.ts
// The undo stack's rules (src/utils/undoStack.ts) on small fixtures: every
// Undo stays live until used or until a later write touches its entities, and
// an older Undo never reverts a newer change.
import { test } from "node:test";
import assert from "node:assert/strict";
import { UNDO_DEPTH, dropUndo, nameAddUndo, pushUndo, shareHolds, undoConflicts, undoOpOf, unshare, type UndoOp, type UndoWorld } from "../src/utils/undoStack.ts";
import type { CorpusOverlay, EntityRecord } from "../src/data/entityChanges.ts";

const rec = (id: string, links: string[] = []): EntityRecord =>
  ({
    id,
    typeId: "person",
    metadata: links.length
      ? { EN: [{ id: "people", label: "People", type: "relationship", relationType: "r", targetTypeId: "person", connectedEntityIds: links }] }
      : {},
  }) as unknown as EntityRecord;
const layer = (over: Partial<CorpusOverlay> = {}): CorpusOverlay => ({ created: [], patched: {}, records: {}, deleted: [], ...over });
const world = (l: CorpusOverlay, references: UndoWorld["references"] = []): UndoWorld => ({ layer: l, references, access: {} });
const del = (ref: string): UndoOp => ({ ref, kind: "undelete", corpus: "mock", ids: ["x"] });

test("the stack keeps every op until the depth, newest last", () => {
  let stack: UndoOp[] = [];
  for (let i = 1; i <= UNDO_DEPTH + 3; i++) stack = pushUndo(stack, del(`u${i}`));
  assert.equal(stack.length, UNDO_DEPTH);
  assert.equal(stack[0].ref, "u4");
  assert.equal(stack.at(-1)!.ref, `u${UNDO_DEPTH + 3}`);
  assert.equal(undoOpOf(stack, "u3"), null);
  assert.equal(undoOpOf(stack, "u4")?.ref, "u4");
});

test("pushing a ref already on the stack replaces it and moves it on top", () => {
  const stack = pushUndo(pushUndo(pushUndo([], del("a")), del("b")), { ...del("a"), ids: ["y"] });
  assert.deepEqual(stack.map((o) => o.ref), ["b", "a"]);
  assert.deepEqual((stack[1] as Extract<UndoOp, { kind: "undelete" }>).ids, ["y"]);
});

test("dropping one op leaves the others, older and newer", () => {
  const stack = [del("a"), del("b"), del("c")];
  assert.deepEqual(dropUndo(stack, "b").map((o) => o.ref), ["a", "c"]);
  assert.equal(undoOpOf(stack, undefined), null);
});

test("two edits of different entities are both live", () => {
  const r1 = rec("x");
  const r2 = rec("y");
  const p1 = {};
  const p2 = {};
  const l = layer({ records: { x: r1, y: r2 }, patched: { x: p1, y: p2 } });
  const a: UndoOp = { ref: "a", kind: "restore", corpus: "mock", entries: [{ id: "x", wrote: r1, wrotePatch: p1 }] };
  const b: UndoOp = { ref: "b", kind: "restore", corpus: "mock", entries: [{ id: "y", wrote: r2, wrotePatch: p2 }] };
  assert.equal(undoConflicts(a, world(l)), 0);
  assert.equal(undoConflicts(b, world(l)), 0);
});

test("an older edit of an entity edited again is refused until the newer is undone", () => {
  const r0 = rec("x");
  const r1 = rec("x");
  const r2 = rec("x");
  const p1 = { title: "One" };
  const p2 = { title: "Two" };
  const a: UndoOp = { ref: "a", kind: "restore", corpus: "mock", entries: [{ id: "x", record: r0, wrote: r1, wrotePatch: p1 }] };
  const b: UndoOp = { ref: "b", kind: "restore", corpus: "mock", entries: [{ id: "x", record: r1, patch: p1, wrote: r2, wrotePatch: p2 }] };
  const after = layer({ records: { x: r2 }, patched: { x: p2 } });
  assert.equal(undoConflicts(a, world(after)), 1, "the older undo would revert the newer edit");
  assert.equal(undoConflicts(b, world(after)), 0);
  // Undo b as undoAtom does: its record back, its patch back as a NEW object.
  const undone = layer({ records: { x: r1 }, patched: { x: { ...p1 } } });
  assert.equal(undoConflicts(a, world(undone)), 0, "live again once the newer edit is undone");
});

test("a created entity's undo holds while untouched and ends when edited, deleted or linked", () => {
  const op: UndoOp = { ref: "c", kind: "uncreate", corpus: "mock", ids: ["n"], baseline: { n: undefined } };
  assert.equal(undoConflicts(op, world(layer({ records: { n: rec("n") } }))), 0);
  // An empty patch written back by another undo is no edit.
  assert.equal(undoConflicts(op, world(layer({ patched: { n: {} } }))), 0);
  assert.equal(undoConflicts(op, world(layer({ patched: { n: { title: "Renamed" } } }))), 1, "edited");
  assert.equal(undoConflicts(op, world(layer({ deleted: ["n"] }))), 1, "deleted after");
  assert.equal(undoConflicts(op, world(layer({ records: { other: rec("other", ["n"]) } }))), 1, "linked from a field");
  assert.equal(undoConflicts(op, world(layer(), [{ id: "r1", sourceEntityId: "e1", targetEntityId: "n" }])), 1, "linked by a reference");
  // The reference the creating flow wrote itself does not hold it back.
  assert.equal(undoConflicts({ ...op, ownRefIds: ["r1"] }, world(layer(), [{ id: "r1", sourceEntityId: "e1", targetEntityId: "n" }])), 0);
});

test("a restore of a deleted entity is refused", () => {
  const r1 = rec("x");
  const p1 = {};
  const op: UndoOp = { ref: "a", kind: "restore", corpus: "mock", entries: [{ id: "x", wrote: r1, wrotePatch: p1 }] };
  assert.equal(undoConflicts(op, world(layer({ records: { x: r1 }, patched: { x: p1 }, deleted: ["x"] }))), 1);
});

test("a delete's undo never conflicts", () => {
  assert.equal(undoConflicts(del("d"), world(layer({ deleted: ["x"], patched: { x: { title: "?" } } }))), 0);
});

test("an 'Add several' is one undo for the links and the creations", () => {
  const before = [del("earlier")];
  const op = nameAddUndo({ ref: "add", corpus: "mock", created: ["n1", "n2"], linked: ["e11", "n1", "p4", "n2"], editor: "ed-1" });
  const stack = pushUndo(before, op);
  assert.equal(stack.length, before.length + 1, "one entry for the whole add");
  const got = undoOpOf(stack, "add");
  assert.ok(got && got.kind === "uncreate");
  assert.deepEqual(got.ids, ["n1", "n2"], "undo removes the created");
  assert.deepEqual(got.fieldLinks, { editor: "ed-1", ids: ["e11", "n1", "p4", "n2"] }, "and the field lets go of everything it added");
  const l = layer({ records: { n1: rec("n1"), n2: rec("n2") } });
  assert.equal(undoConflicts(got, world(l)), 0, "live right after");
  // An existing entity it linked is edited later: not one of its creations.
  assert.equal(undoConflicts(got, world(layer({ ...l, patched: { e11: { title: "Renamed" } } }))), 0);
  // A created one is edited: the whole add's Undo is refused.
  assert.equal(undoConflicts(got, world(layer({ ...l, patched: { n2: { title: "Renamed" } } }))), 1);
  assert.equal(undoOpOf(dropUndo(stack, "add"), "earlier")?.ref, "earlier", "undoing it leaves the earlier one");
});

test("a creation's Undo is refused once the entity is edited, even when the edit's patch reads empty (Sample)", () => {
  const created = rec("x");
  const op: UndoOp = { ref: "c", kind: "uncreate", corpus: "mock", ids: ["x"], stored: { x: created } };
  assert.equal(undoConflicts(op, world(layer({ records: { x: created } }))), 0);
  // A List cell or a form Save on the Sample: a new record and the patch {}.
  const edited = rec("x");
  const afterEdit = layer({ records: { x: edited }, patched: { x: {} } });
  assert.equal(undoConflicts(op, world(afterEdit)), 1);
  // Undoing the edit puts the stored record back (and a new {} patch): the
  // creation's Undo is live again.
  assert.equal(undoConflicts(op, world(layer({ records: { x: created }, patched: { x: {} } }))), 0);
});

test("a share's Undo and its apply read published alone, by value", () => {
  const wrote = { published: true };
  const op: UndoOp = { ref: "s", kind: "share", corpus: "mock", entries: [{ id: "x", patch: undefined, wrotePatch: wrote }] };
  // A later Sample edit merges {} into the patch: a new object, same value.
  const merged = { ...wrote };
  assert.equal(undoConflicts(op, world(layer({ patched: { x: merged } }))), 0);
  assert.equal(shareHolds(merged, wrote), true);
  // The apply puts published back and keeps what the later write added.
  assert.deepEqual(unshare({ published: true, title: "Later" }, undefined), { title: "Later" });
  assert.deepEqual(unshare({ published: true }, { published: false }), { published: false });
  // Published changed again since: refused, on both sides.
  assert.equal(undoConflicts(op, world(layer({ patched: { x: { published: false } } }))), 1);
  assert.equal(shareHolds({ published: false }, wrote), false);
});
