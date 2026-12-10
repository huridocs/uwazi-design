// node --test scripts/check-list-cells.ts
// The Library List's in-place cells (src/utils/listCellEdit.ts): which cells
// edit, the open-form lock, what a committed value means, the one field a
// commit saves, and its Undo against the undo stack's rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cellEditResult, listCellKind, lockedEntityIds, metaColumnName, parseCell, type CellParseInput } from "../src/utils/listCellEdit.ts";
import { undoConflicts, type UndoOp } from "../src/utils/undoStack.ts";
import type { CorpusOverlay, EntityRecord } from "../src/data/entityChanges.ts";

test("title, text, numeric, date and select cells edit; the rest are read-only", () => {
  assert.equal(listCellKind("title"), "title");
  for (const type of ["text", "numeric", "date", "select"]) assert.equal(listCellKind("meta:field:x", { type }), type);
  for (const type of ["multiselect", "relationship", "link", "geolocation", "markdown", "daterange"])
    assert.equal(listCellKind("meta:field:x", { type }), null, type);
  // A built-in column, and a property the row's template does not declare.
  for (const id of ["type", "date", "connections", "country", "match", "placeOrPublisher"]) assert.equal(listCellKind(id, { type: "text" }), null, id);
  assert.equal(listCellKind("meta:field:x", null), null);
  assert.equal(metaColumnName("meta:field:case_number"), "case_number");
  assert.equal(metaColumnName("title"), null);
});

test("an open form locks its entity's cells until it closes", () => {
  const forms = [
    { id: "edit-a", entityId: "a" },
    { id: "draft-b", entityId: "b" },
    // Bulk edit registers no entity: it saves only the fields it changed.
    { id: "bulk-edit" },
  ];
  const locked = lockedEntityIds(forms);
  assert.deepEqual([...locked].sort(), ["a", "b"]);
  // Save, Cancel or Discard unregisters the form: its entity unlocks.
  assert.deepEqual([...lockedEntityIds(forms.filter((f) => f.id !== "edit-a"))], ["b"]);
  assert.equal(lockedEntityIds([]).size, 0);
});

const base: CellParseInput = { label: "Case number", required: false, templateName: "Case", before: "11.137" };

test("a commit of the opening text is no change", () => {
  assert.deepEqual(parseCell("text", " 11.137 ", base), { kind: "same" });
});

test("a required cell cannot be emptied; an optional one clears", () => {
  assert.deepEqual(parseCell("text", "  ", { ...base, required: true }), {
    kind: "refused",
    message: "Case number is required by the Case template.",
  });
  assert.deepEqual(parseCell("text", "", base), { kind: "clear" });
});

test("a select takes one of its values, case- and accent-blind, and stores its label", () => {
  const o = { ...base, label: "Status", before: "Open", options: [{ id: "s1", label: "Open" }, { id: "s2", label: "Décidé" }], fold: (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase() };
  assert.deepEqual(parseCell("select", "decide", o), { kind: "value", value: "Décidé", valueId: "s2" });
  assert.deepEqual(parseCell("select", "OPEN", o), { kind: "same" });
  assert.deepEqual(parseCell("select", "Closed", o), { kind: "refused", message: "“Closed” is not a value of Status." });
});

test("a date is read in the collection's format and written as the record writes dates", () => {
  const o = { ...base, label: "Filed", before: "", date: (t: string) => (t === "02/03/2001" ? "02/03/2001" : null), datePattern: "dd/mm/yyyy" };
  assert.deepEqual(parseCell("date", "02/03/2001", o), { kind: "value", value: "02/03/2001" });
  assert.deepEqual(parseCell("date", "soon", o), { kind: "refused", message: "“soon” is not a date; use dd/mm/yyyy." });
});

test("a number cell refuses what is not a number", () => {
  const o = { ...base, label: "Victims", before: "3", issue: (t: string) => (Number.isFinite(Number(t)) ? null : `“${t}” is not a number.`) };
  assert.deepEqual(parseCell("numeric", "4", o), { kind: "value", value: "4" });
  assert.deepEqual(parseCell("numeric", "four", o), { kind: "refused", message: "“four” is not a number." });
});

type F = { id: string; value: string; valueIds?: string[] };
const LANGS = ["EN", "ES"] as const;
const held: Record<(typeof LANGS)[number], F> = { EN: { id: "status", value: "Open", valueIds: ["s1"] }, ES: { id: "status", value: "Abierto", valueIds: ["s1"] } };

test("a commit saves one field: text in the cell's language only", () => {
  const r = cellEditResult("text", { kind: "value", value: "12.045" }, { lang: "ES", languages: LANGS, fieldIn: (l) => ({ id: "n", value: `${l}-old` }) });
  assert.deepEqual(r.fieldsByLang, { EN: [], ES: [{ id: "n", value: "12.045" }] });
  assert.deepEqual(r.titles, {});
});

test("a select commit writes the value in every language, each in its own label", () => {
  const labels: Record<string, string> = { EN: "Decided", ES: "Decidido" };
  const r = cellEditResult("select", { kind: "value", value: "Decided", valueId: "s2" }, { lang: "EN", languages: LANGS, fieldIn: (l) => held[l], selectLabel: (l) => labels[l] });
  assert.deepEqual(r.fieldsByLang.EN, [{ id: "status", value: "Decided", valueIds: ["s2"] }]);
  assert.deepEqual(r.fieldsByLang.ES, [{ id: "status", value: "Decidido", valueIds: ["s2"] }]);
  const cleared = cellEditResult("select", { kind: "clear" }, { lang: "EN", languages: LANGS, fieldIn: (l) => held[l] });
  assert.deepEqual(cleared.fieldsByLang.ES, [{ id: "status", value: "" }]);
});

test("a title commit carries the title alone", () => {
  const r = cellEditResult("title", { kind: "value", value: "Case 11.137 bis" }, { lang: "EN", languages: LANGS, fieldIn: () => undefined });
  assert.deepEqual(r, { titles: { EN: "Case 11.137 bis" }, fieldsByLang: { EN: [], ES: [] } });
});

// A cell commit's Undo is one `restore` op (saveCellEditAtom): the record and
// patch before, and the objects the commit stored.
const rec = (id: string, value: string): EntityRecord => ({ id, typeId: "case", metadata: { EN: [{ id: "n", label: "N", type: "text", value }] } }) as unknown as EntityRecord;
const layer = (over: Partial<CorpusOverlay>): CorpusOverlay => ({ created: [], patched: {}, records: {}, deleted: [], ...over });
const world = (l: CorpusOverlay) => ({ layer: l, references: [], access: {} });

test("each cell commit is its own Undo; a newer commit to the same entity holds the older back", () => {
  const r1 = rec("a", "one");
  const p1 = {};
  const first: UndoOp = { ref: "c1", kind: "restore", corpus: "mock", entries: [{ id: "a", wrote: r1, wrotePatch: p1 }] };
  assert.equal(undoConflicts(first, world(layer({ records: { a: r1 }, patched: { a: p1 } }))), 0);
  // A second cell of the same row committed after it.
  const r2 = rec("a", "two");
  const p2 = { title: "x" };
  const second: UndoOp = { ref: "c2", kind: "restore", corpus: "mock", entries: [{ id: "a", record: r1, patch: p1, wrote: r2, wrotePatch: p2 }] };
  const now = layer({ records: { a: r2 }, patched: { a: p2 } });
  assert.equal(undoConflicts(second, world(now)), 0);
  assert.equal(undoConflicts(first, world(now)), 1);
  // Undoing the second puts r1 back: the first is live again.
  assert.equal(undoConflicts(first, world(layer({ records: { a: r1 }, patched: { a: {} } }))), 0);
  // A commit on another row does not touch it.
  const other = layer({ records: { a: r1, b: rec("b", "z") }, patched: { a: p1, b: {} } });
  assert.equal(undoConflicts(first, world(other)), 0);
});
