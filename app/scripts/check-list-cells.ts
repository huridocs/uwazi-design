// node --test scripts/check-list-cells.ts
// The Library List's in-place cells (src/utils/listCellEdit.ts): which cells
// edit, the open-form lock, what a committed value means, the one field a
// commit saves, and its Undo against the undo stack's rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cellEditResult,
  cellValueOf,
  fillDownPlan,
  fillScope,
  fillSummary,
  latestFor,
  incompleteColumns,
  listCellKind,
  lockedEntityIds,
  markdownLine,
  metaColumnName,
  otherLanguagesNote,
  parseCell,
  parseSet,
  valueForOptions,
  type CellParseInput,
  type ListCellKind,
} from "../src/utils/listCellEdit.ts";
import { linkCellMessage, linkParts, linkValue } from "../src/utils/linkValue.ts";
import { undoConflicts, type UndoOp } from "../src/utils/undoStack.ts";
import type { CorpusOverlay, EntityRecord } from "../src/data/entityChanges.ts";

test("in the cell, in a popover, or in the form; built-ins read-only", () => {
  assert.equal(listCellKind("title"), "title");
  for (const type of ["text", "numeric", "date", "link"]) assert.equal(listCellKind("meta:field:x", { type }), type);
  for (const type of ["select", "multiselect"]) {
    assert.equal(listCellKind("meta:field:x", { type, content: "t1" }), type);
    // No thesaurus: no values to offer here.
    assert.equal(listCellKind("meta:field:x", { type }), "form", type);
  }
  assert.equal(listCellKind("meta:field:x", { type: "markdown" }), "markdown");
  assert.equal(listCellKind("meta:field:x", { type: "relationship", content: "person", held: true }), "relationship");
  // A relationship the form shows read-only stays read-only; one to any
  // template edits in the form.
  assert.equal(listCellKind("meta:field:x", { type: "relationship", content: "person", held: false }), null);
  assert.equal(listCellKind("meta:field:x", { type: "relationship", content: "", held: true }), "form");
  for (const type of ["geolocation", "daterange", "multidate", "multidaterange", "nested", "media", "image", "preview", "generatedid"])
    assert.equal(listCellKind("meta:field:x", { type }), "form", type);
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

test("a link cell reads label|url or the address alone", () => {
  const link = (t: string) => {
    const at = t.indexOf("|");
    return at < 0 ? { label: "", url: t.trim() } : { label: t.slice(0, at).trim(), url: t.slice(at + 1).trim() };
  };
  const o = { ...base, link };
  assert.deepEqual(parseCell("link", "CIDH | https://www.oas.org", o), { kind: "link", label: "CIDH", url: "https://www.oas.org" });
  const r = cellEditResult("link", { kind: "link", label: "CIDH", url: "https://www.oas.org" }, { lang: "EN", languages: LANGS, fieldIn: () => ({ id: "l", value: "" }) });
  assert.deepEqual(r.fieldsByLang.ES, [{ id: "l", value: "https://www.oas.org", link: { label: "CIDH", url: "https://www.oas.org" } }]);
});

test("a multiselect commit: ticks in any order are the same set; the new set in every language", () => {
  const o = { label: "Rights", templateName: "Court Case", required: false, labelOf: (id: string) => ({ r1: "Life", r2: "Liberty" })[id] ?? id };
  assert.deepEqual(parseSet("multiselect", ["r2", "r1"], ["r1", "r2"], o), { kind: "same" });
  const v = parseSet("multiselect", ["r1", "r2"], ["r1"], o);
  assert.deepEqual(v, { kind: "multi", ids: ["r1", "r2"], labels: ["Life", "Liberty"] });
  assert.deepEqual(parseSet("multiselect", [], ["r1"], { ...o, required: true }), { kind: "refused", message: "Rights is required by the Court Case template." });
  assert.deepEqual(parseSet("multiselect", [], ["r1"], o), { kind: "clear" });
  const es: Record<string, string> = { r1: "Vida", r2: "Libertad" };
  const r = cellEditResult("multiselect", v as never, {
    lang: "EN",
    languages: LANGS,
    fieldIn: (l) => ({ id: "rights", value: "", values: [], displayValues: [`${l}-old`] }),
    selectLabel: (l, id) => (l === "ES" ? es[id] : ""),
  });
  assert.deepEqual(r.fieldsByLang.EN, [{ id: "rights", value: "Life, Liberty", values: ["Life", "Liberty"], valueIds: ["r1", "r2"] }]);
  assert.deepEqual(r.fieldsByLang.ES, [{ id: "rights", value: "Vida, Libertad", values: ["Vida", "Libertad"], valueIds: ["r1", "r2"] }]);
});

test("a relationship commit writes the connection under every field that shares it", () => {
  const o = { label: "People involved", templateName: "Court Case", required: false };
  assert.deepEqual(parseSet("relationship", ["p1", "p2"], ["p1", "p2"], o), { kind: "same" });
  // The form keeps the order, so a new order is a change.
  assert.deepEqual(parseSet("relationship", ["p2", "p1"], ["p1", "p2"], o), { kind: "connections", ids: ["p2", "p1"] });
  assert.deepEqual(parseSet("relationship", [], ["p1"], o), { kind: "connections", ids: [] });
  const r = cellEditResult("relationship", { kind: "connections", ids: ["p1", "p3"] }, {
    lang: "EN",
    languages: LANGS,
    fieldIn: () => undefined,
    connectionFields: ["rel-people", "rel-role"],
  });
  assert.deepEqual(r, { titles: {}, fieldsByLang: { EN: [], ES: [] }, connections: { "rel-people": ["p1", "p3"], "rel-role": ["p1", "p3"] } });
  assert.deepEqual(cellValueOf("relationship", { connectedEntityIds: ["p1"] }), { kind: "connections", ids: ["p1"] });
});

test("fill down: one value into the rows that can take it, and a count of the rest", () => {
  const source = cellValueOf("select", { value: "Open", valueIds: ["s1"] });
  assert.deepEqual(source, { kind: "value", value: "Open", valueId: "s1" });
  const statusB = [{ id: "x9", label: "Abierto" }, { id: "x8", label: "open" }];
  const plan = fillDownPlan("select", source, [
    { id: "a", kind: "select", declared: true, locked: false },
    { id: "b", kind: "select", declared: true, locked: false, value: valueForOptions(source, statusB, (s) => s.toLowerCase()) },
    { id: "c", kind: null, declared: false, locked: false },
    { id: "d", kind: null, declared: false, locked: false },
    { id: "e", kind: "select", declared: true, locked: true },
    { id: "f", kind: "select", declared: true, locked: false, value: valueForOptions(source, [{ id: "z", label: "Closed" }]) },
  ]);
  // Another template's thesaurus holds the value under its own id.
  assert.deepEqual(plan.writes, [
    { id: "a", value: source },
    { id: "b", value: { kind: "value", value: "open", valueId: "x8" } },
  ]);
  assert.deepEqual(plan.skipped, { "no-property": 2, "read-only": 0, locked: 1, "other-target": 0, refused: 1 });
  assert.equal(
    fillSummary("Status", 6, plan),
    "Set Status on 2 of 6; 2 skipped: no Status property; 1 skipped: being edited in the form; 1 skipped: value not in their list",
  );
  assert.equal(fillSummary("Status", 12, { writes: Array(10).fill({}), skipped: { "no-property": 2, "read-only": 0, locked: 0, refused: 0 } } as never), "Set Status on 10 of 12; 2 skipped: no Status property");
});

test("fill down writes values only: no titles, no form-only types, never a clear", () => {
  const v = { kind: "value" as const, value: "x" };
  const t = (kind: ListCellKind) => ({ id: "t", kind, declared: true, locked: false });
  assert.equal(fillDownPlan("title", v, [t("title")]).skipped["read-only"], 1);
  assert.equal(fillDownPlan("form", v, [t("form")]).skipped["read-only"], 1);
  assert.equal(fillDownPlan("text", { kind: "clear" }, [t("text")]).skipped["read-only"], 1);
  // Another kind under the same name (a text column where one template has a date).
  assert.equal(fillDownPlan("text", v, [t("date")]).skipped["read-only"], 1);
  assert.equal(fillDownPlan("text", v, [t("text")]).writes.length, 1);
});

test("fill down with a selection: this page's selected rows, the rest said; one selected row is refused", () => {
  // No selection: the row above into this one.
  assert.deepEqual(fillScope(0, 0), { from: "above" });
  // 3 selected here, 12 in all: fills the 3, says 9 are left.
  assert.deepEqual(fillScope(3, 12), { from: "selection", offPage: 9 });
  assert.deepEqual(fillScope(5, 5), { from: "selection", offPage: 0 });
  // One selected row: refused with the reason, not filled from above.
  const one = fillScope(1, 1);
  assert.ok("refused" in one && /needs two or more selected rows; 1 is selected/.test(one.refused));
  // One of the selected rows on this page, the rest elsewhere: nothing to fill here.
  const elsewhere = fillScope(1, 10);
  assert.ok("refused" in elsewhere && /1 is here and 9 on other pages/.test(elsewhere.refused));
  const none = fillScope(0, 4);
  assert.ok("refused" in none && /0 are here and 4 on other pages/.test(none.refused));
  const v = { kind: "value" as const, value: "Open" };
  const plan = fillDownPlan("text", v, [{ id: "a", kind: "text", declared: true, locked: false }]);
  assert.equal(fillSummary("Status", 2, plan, 9), "Set Status on 1 of 2 on this page; 9 selected on other pages are not changed");
  assert.equal(fillSummary("Status", 2, plan, 1), "Set Status on 1 of 2 on this page; 1 selected on other pages is not changed");
});

test("fill down counts only the rows it changes", () => {
  const v = { kind: "value" as const, value: "Open" };
  const plan = fillDownPlan("text", v, [
    { id: "a", kind: "text", declared: true, locked: false, current: { kind: "value", value: "Open" } },
    { id: "b", kind: "text", declared: true, locked: false, current: { kind: "value", value: "Closed" } },
    { id: "c", kind: "text", declared: true, locked: false, current: { kind: "clear" } },
    { id: "d", kind: null, declared: false, locked: false },
  ]);
  assert.deepEqual(
    plan.writes.map((w) => w.id),
    ["b", "c"],
  );
  assert.equal(plan.held, 1);
  assert.equal(fillSummary("Status", 4, plan), "Set Status on 2 of 4; 1 already held it; 1 skipped: no Status property");
  // A select by id; a multiselect in any order.
  const sel = fillDownPlan("select", { kind: "value", value: "Open", valueId: "s1" }, [{ id: "a", kind: "select", declared: true, locked: false, current: { kind: "value", value: "open", valueId: "s1" } }]);
  assert.equal(sel.writes.length, 0);
  assert.equal(sel.held, 1);
  const multi = fillDownPlan("multiselect", { kind: "multi", ids: ["x", "y"], labels: ["X", "Y"] }, [
    { id: "a", kind: "multiselect", declared: true, locked: false, current: { kind: "multi", ids: ["y", "x"], labels: ["Y", "X"] } },
  ]);
  assert.equal(multi.held, 1);
});

test("fill down of a relationship: only rows whose property links to the same template", () => {
  const v = { kind: "connections" as const, ids: ["p1"] };
  const t = (id: string, linksTo: string) => ({ id, kind: "relationship" as const, declared: true, locked: false, linksTo });
  const plan = fillDownPlan("relationship", v, [t("a", "person"), t("b", "organization"), t("c", "person")], "person");
  assert.deepEqual(
    plan.writes.map((w) => w.id),
    ["a", "c"],
  );
  assert.equal(plan.skipped["other-target"], 1);
  assert.equal(fillSummary("Victims", 3, plan), "Set Victims on 2 of 3; 1 skipped: it links to another template there");
  // A property that links to any template takes only rows that link to any.
  assert.deepEqual(
    fillDownPlan("relationship", v, [t("a", ""), t("b", "person")], "").writes.map((w) => w.id),
    ["a"],
  );
});

test("Cmd/Ctrl+Z reaches only the collection shown", () => {
  const list = [
    { ref: "r1", corpus: "mock" },
    { ref: "r2", corpus: "cejil" },
    { ref: "r3", corpus: "mock" },
    { ref: "r4", corpus: "cejil" },
  ];
  const live = new Set(["r1", "r2", "r3", "r4"]);
  const alive = (x: { ref: string }) => live.has(x.ref);
  assert.equal(latestFor(list, "mock", alive)?.ref, "r3");
  assert.equal(latestFor(list, "cejil", alive)?.ref, "r4");
  // The newest of the collection already undone (a Beacon Undo): the one before.
  live.delete("r3");
  assert.equal(latestFor(list, "mock", alive)?.ref, "r1");
  // A collection with no change: nothing, never the other one's.
  assert.equal(latestFor(list, "nepal", alive), undefined);
});

test("a link cell: the check Batch entry and the List share (linkCellMessage)", () => {
  // scalarCellMessage (Batch entry) and ListGrid's `issue` both return this.
  const refused = (v: string) => `“${v}” is not a link; use label|https://… or the address alone.`;
  for (const v of ["https://example.org", "http://a.org", "Site|https://a.org", "|https://a.org", "example.org", "Site|a.org", "www.oas.org/en/iachr?x=1"])
    assert.equal(linkCellMessage(v), null, v);
  for (const v of ["not a url at all", "Label|", "mailto:x@y.org", "javascript:alert(1)", "x@y.org", "localhost", "a.org b"])
    assert.equal(linkCellMessage(v), refused(v), v);
  // The address alone is stored with its scheme; one with a scheme as typed.
  assert.deepEqual(linkValue("example.org"), { label: "", url: "https://example.org" });
  assert.deepEqual(linkValue("Site|a.org/x"), { label: "Site", url: "https://a.org/x" });
  assert.deepEqual(linkValue("CIDH|http://www.oas.org"), { label: "CIDH", url: "http://www.oas.org" });
  // The address follows the last "|": a label may hold one.
  assert.deepEqual(linkParts("A|B|https://a.org"), { label: "A|B", url: "https://a.org" });
  // Through the List's commit, with the functions ListGrid passes.
  const o = { ...base, label: "URL", before: "", issue: (t: string) => linkCellMessage(t), link: linkValue };
  assert.deepEqual(parseCell("link", "not a url at all", o), { kind: "refused", message: refused("not a url at all") });
  assert.deepEqual(parseCell("link", "example.org", o), { kind: "link", label: "", url: "https://example.org" });
});

test("a stored link's label edits in the cell, whatever its address", () => {
  // A stored address without a scheme, and a label holding "|", as the List
  // opens them (`label|url`): a commit that keeps the address is not checked.
  const stored = "old-site/page";
  assert.equal(linkCellMessage(`New label|${stored}`, stored), null);
  assert.equal(linkCellMessage(`A|B|https://a.org`, "https://a.org"), null);
  // A changed address is checked.
  assert.equal(linkCellMessage(`New label|other`, stored), "“New label|other” is not a link; use label|https://… or the address alone.");
  const o = { ...base, label: "URL", before: `Old|${stored}`, issue: (t: string) => linkCellMessage(t, stored), link: linkValue };
  assert.deepEqual(parseCell("link", `New|${stored}`, o), { kind: "link", label: "New", url: stored });
});

test("a markdown column prints its first line as plain text and edits in its popover", () => {
  assert.equal(listCellKind("meta:mock:bench", { type: "markdown" }), "markdown");
  assert.equal(markdownLine("## Judges\n\n- **Rafael** Nieto"), "Judges");
  assert.equal(markdownLine("\n\n> Article *4* of the [Convention](https://oas.org) and `art_5`"), "Article 4 of the Convention and art_5");
  assert.equal(markdownLine("![seal](x.png)\n---\n1. First_name stays"), "First_name stays");
  assert.equal(markdownLine("<p>Plain <b>text</b></p>"), "Plain text");
  assert.equal(markdownLine("  \n "), "");
  // A code fence's own line is skipped: the cell shows the code, not a backtick.
  assert.equal(markdownLine("```js\nconst a = 1;\n```"), "const a = 1;");
  assert.equal(markdownLine("~~~\n\nText"), "Text");
  // The popover commits the textarea: its line breaks stay.
  assert.deepEqual(parseCell("markdown", "Line one\n\nLine two\n", { ...base, before: "" }), { kind: "value", value: "Line one\n\nLine two" });
});

test("finishing incomplete rows: the columns of the missing required properties", () => {
  const offered = ["status", "country", "dateFiled", "victim"];
  // The shown rows' missing properties, in the order the List offers them;
  // Title is always a column.
  const first = incompleteColumns([], [["title", "victim"], ["status"], []], offered);
  assert.deepEqual(first, ["status", "victim"]);
  // A filled cell does not take its column away; the next page adds its own.
  const next = incompleteColumns(first, [["country"], []], offered);
  assert.deepEqual(next, ["status", "country", "victim"]);
  // Nothing new: the same array, so nothing redraws.
  assert.equal(incompleteColumns(next, [[], ["status"]], offered), next);
  // A property the List does not offer (not in the shown templates) adds nothing.
  assert.deepEqual(incompleteColumns([], [["mandate"]], offered), []);
});

test("a text cell's editor names the other languages it leaves alone", () => {
  assert.equal(otherLanguagesNote(0), null);
  assert.equal(otherLanguagesNote(1), "1 other language is not changed");
  assert.equal(otherLanguagesNote(3), "3 other languages are not changed");
});
