// node --test scripts/check-related-rows.ts
// Batch entry's related rows (src/utils/relatedRows.ts): a title a
// relationship cell names that matches nothing gets a row of its own, one
// per folded title; retitling it re-points the cells, removing it turns them
// to fix, a cell that comes to name an existing entity lets it go, and the
// run writes related rows first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cellsNaming, relatedFirst, relatedRowFor, removeBatchRows, syncRelatedRows, type RowTarget } from "../src/utils/relatedRows.ts";
import { foldLabel } from "../src/utils/titleMatch.ts";
import type { BatchRow, RelationPart } from "../src/utils/batchGrid.ts";

const COL = "firmantes";
/** Case rows name Persons in COL; "Carla" is an existing Person. */
const EXISTING = new Set(["carla"]);
const cols = (typeId: string) => (typeId === "case" ? [{ id: COL, targetTypeId: "person" }] : []);
const split = (v: string) =>
  v
    .split(";")
    .map((x) => x.trim())
    .filter(Boolean);
const titlesOf = (row: BatchRow, colId: string) => {
  const kept = row.titles?.[colId];
  const v = row.cells[colId] ?? "";
  return kept && kept.join("; ") === v.trim() ? kept : split(v);
};
let seq = 0;
const make = (typeId: string, title: string): BatchRow => ({ key: `g${++seq}`, typeId, origin: "typed", cells: { title } });
const row = (key: string, typeId: string, cells: Record<string, string>, more: Partial<BatchRow> = {}): BatchRow => ({ key, typeId, origin: "typed", cells, ...more });

/** `relationParts`' order, on the rows as they are: a typed row of the
 *  batch, an existing entity, the related row (link, then title), new. */
function partsFor(rows: BatchRow[]) {
  const targets = (typeId: string): RowTarget[] =>
    rows
      .filter((r) => r.typeId === typeId)
      .map((r, i) => ({ key: r.key, fold: foldLabel(r.cells.title ?? ""), n: i + 1, ...(r.related ? { related: true } : {}) }))
      .filter((t) => t.fold || t.related);
  return (r: BatchRow, colId: string): RelationPart[] | undefined => {
    if (!Object.values(r.cells).some((v) => v.trim())) return undefined;
    const tgt = cols(r.typeId).find((c) => c.id === colId)!.targetTypeId;
    const list = targets(tgt);
    return titlesOf(r, colId).map((text) => {
      const q = foldLabel(text);
      const own = list.find((t) => t.fold === q && t.key !== r.key && !t.related);
      if (own) return { text, rowKey: own.key, rowN: own.n };
      if (EXISTING.has(q)) return { text, id: `e-${q}` };
      const made = relatedRowFor(r, colId, q, list);
      if (made) return { text, rowKey: made.key, rowN: made.n, made: true };
      return { text, isNew: true };
    });
  };
}

/** Sync until the rows agree, as the grid's effect does. */
function settle(rows: BatchRow[], tabs = ["case"], max = 1000) {
  for (let i = 0; i < 10; i++) {
    const next = syncRelatedRows({ rows, tabs, relationCols: cols, parts: partsFor(rows), titles: titlesOf, fold: foldLabel, max, make });
    if (!next) return { rows, tabs };
    rows = next.rows;
    tabs = next.tabs;
  }
  throw new Error("related rows did not settle");
}
const related = (rows: BatchRow[]) => rows.filter((r) => r.related);

test("a title that matches nothing gets a related row on its template's tab", () => {
  const { rows, tabs } = settle([row("c1", "case", { title: "Case 1", [COL]: "Ana; Carla; Bo" })]);
  assert.deepEqual(
    related(rows).map((r) => [r.typeId, r.cells.title]),
    [
      ["person", "Ana"],
      ["person", "Bo"],
    ],
  );
  assert.deepEqual(tabs, ["case", "person"]);
  const c1 = rows.find((r) => r.key === "c1")!;
  assert.deepEqual(Object.keys(c1.links![COL]).sort(), ["ana", "bo"]);
  // Carla exists: no row, no link.
  assert.equal(c1.links![COL].carla, undefined);
});

test("one row per folded title, however many cells name it", () => {
  const { rows } = settle([row("c1", "case", { title: "Case 1", [COL]: "Ana" }), row("c2", "case", { title: "Case 2", [COL]: "ANA ; Bo" }), row("c3", "case", { title: "Case 3", [COL]: "ána" })]);
  assert.equal(related(rows).filter((r) => foldLabel(r.cells.title) === "ana").length, 1);
  const ana = related(rows).find((r) => r.cells.title === "Ana")!;
  for (const k of ["c1", "c2", "c3"]) assert.equal(rows.find((r) => r.key === k)!.links![COL].ana, ana.key);
  // Settled rows stay as they are.
  assert.equal(syncRelatedRows({ rows, tabs: ["case", "person"], relationCols: cols, parts: partsFor(rows), titles: titlesOf, fold: foldLabel, max: 1000, make }), null);
});

test("a typed row of the batch with the title is linked, not duplicated", () => {
  const { rows } = settle([row("p1", "person", { title: "Ana" }), row("c1", "case", { title: "Case 1", [COL]: "Ana" })], ["case", "person"]);
  assert.equal(related(rows).length, 0);
});

test("retitling the row re-points the cells that named it", () => {
  let { rows } = settle([row("c1", "case", { title: "Case 1", [COL]: "Ana; Bo" }), row("c2", "case", { title: "Case 2", [COL]: "Ana" })]);
  const ana = related(rows).find((r) => r.cells.title === "Ana")!;
  rows = rows.map((r) => (r.key === ana.key ? { ...r, cells: { ...r.cells, title: "Ana María" } } : r));
  ({ rows } = settle(rows, ["case", "person"]));
  const c1 = rows.find((r) => r.key === "c1")!;
  const c2 = rows.find((r) => r.key === "c2")!;
  assert.equal(c1.cells[COL], "Ana María; Bo");
  assert.equal(c2.cells[COL], "Ana María");
  assert.equal(c1.links![COL]["ana maria"], ana.key);
  assert.equal(c1.links![COL].ana, undefined);
  assert.ok(c1.asNew![COL].includes("ana maria"));
  // The same row, not a new one.
  assert.equal(related(rows).length, 2);
  assert.ok(rows.some((r) => r.key === ana.key && r.related));
});

test("a cleared title keeps the link: the cells still name that row", () => {
  let { rows } = settle([row("c1", "case", { title: "Case 1", [COL]: "Ana" })]);
  const ana = related(rows)[0];
  rows = rows.map((r) => (r.key === ana.key ? { ...r, cells: { title: "" } } : r));
  ({ rows } = settle(rows, ["case", "person"]));
  assert.ok(rows.some((r) => r.key === ana.key && r.related));
  assert.equal(rows.find((r) => r.key === "c1")!.cells[COL], "Ana");
});

test("removing the row turns the cells to fix until the row is added back", () => {
  let { rows } = settle([row("c1", "case", { title: "Case 1", [COL]: "Ana; Bo" }), row("c2", "case", { title: "Case 2", [COL]: "Ana" })]);
  const ana = related(rows).find((r) => r.cells.title === "Ana")!;
  assert.equal(cellsNaming(rows, new Set([ana.key])), 2);
  rows = removeBatchRows(rows, new Set([ana.key]));
  assert.ok(!rows.some((r) => r.key === ana.key));
  assert.equal(rows.find((r) => r.key === "c1")!.unmade![COL].ana, "removed");
  assert.equal(rows.find((r) => r.key === "c2")!.unmade![COL].ana, "removed");
  ({ rows } = settle(rows, ["case", "person"]));
  // Not made again behind the reader's back; Bo keeps its row.
  assert.deepEqual(
    related(rows).map((r) => r.cells.title),
    ["Bo"],
  );
  // Another title in the cell clears the mark.
  rows = rows.map((r) => (r.key === "c2" ? { ...r, cells: { ...r.cells, [COL]: "Dora" } } : r));
  ({ rows } = settle(rows, ["case", "person"]));
  assert.equal(rows.find((r) => r.key === "c2")!.unmade, undefined);
  assert.ok(related(rows).some((r) => r.cells.title === "Dora"));
  // Removing a row nothing names, or a typed row, marks nothing.
  assert.equal(cellsNaming(rows, new Set(["c1"])), 0);
});

test("a cell that comes to name an existing entity lets the row go", () => {
  let { rows } = settle([row("c1", "case", { title: "Case 1", [COL]: "Ana" }), row("c2", "case", { title: "Case 2", [COL]: "Bo" })]);
  // "Use “Carla”" on c1: nothing else names Ana.
  rows = rows.map((r) => (r.key === "c1" ? { ...r, cells: { ...r.cells, [COL]: "Carla" } } : r));
  ({ rows } = settle(rows, ["case", "person"]));
  assert.deepEqual(
    related(rows).map((r) => r.cells.title),
    ["Bo"],
  );
  assert.equal(rows.find((r) => r.key === "c1")!.links, undefined);
  // Still named elsewhere: it stays.
  ({ rows } = settle([row("c1", "case", { title: "Case 1", [COL]: "Ana" }), row("c2", "case", { title: "Case 2", [COL]: "Ana" })]));
  rows = rows.map((r) => (r.key === "c1" ? { ...r, cells: { ...r.cells, [COL]: "Carla" } } : r));
  ({ rows } = settle(rows, ["case", "person"]));
  assert.equal(related(rows).length, 1);
});

test("a row the reader filled in stays, as the reader's own", () => {
  let { rows } = settle([row("c1", "case", { title: "Case 1", [COL]: "Ana" })]);
  const ana = related(rows)[0];
  rows = rows.map((r) => (r.key === ana.key ? { ...r, cells: { ...r.cells, born: "1970" } } : r.key === "c1" ? { ...r, cells: { ...r.cells, [COL]: "" } } : r));
  ({ rows } = settle(rows, ["case", "person"]));
  const kept = rows.find((r) => r.key === ana.key)!;
  assert.ok(kept);
  assert.equal(kept.related, undefined);
});

test("related rows count toward the batch's rows: empty rows give way, then the cell waits", () => {
  // Two rows of room: the empty one gives way to Ana; Bo has none.
  const start = [row("c1", "case", { title: "Case 1", [COL]: "Ana; Bo" }), row("e1", "case", {})];
  let { rows } = settle(start, ["case"], 2);
  assert.equal(rows.length, 2);
  assert.ok(!rows.some((r) => r.key === "e1"));
  assert.deepEqual(
    related(rows).map((r) => r.cells.title),
    ["Ana"],
  );
  const c1 = rows.find((r) => r.key === "c1")!;
  assert.equal(c1.unmade![COL].bo, "full");
  // Room again: Bo gets its row and the mark goes.
  ({ rows } = settle(rows, ["case", "person"], 3));
  assert.ok(related(rows).some((r) => r.cells.title === "Bo"));
  assert.equal(rows.find((r) => r.key === "c1")!.unmade, undefined);
});

test("rows are placed after their tab's last row that holds anything", () => {
  const { rows } = settle([row("p1", "person", { title: "Zed" }), row("pe", "person", {}), row("c1", "case", { title: "Case 1", [COL]: "Ana" })], ["case", "person"]);
  assert.deepEqual(
    rows.filter((r) => r.typeId === "person").map((r) => r.cells.title ?? ""),
    ["Zed", "Ana", ""],
  );
});

test("Create writes related rows first, one a related row names before it", () => {
  const go = [
    { row: row("c1", "case", { title: "Case 1" }, { links: { [COL]: { ana: "g-a" } } }) },
    { row: row("g-b", "person", { title: "Bo" }, { related: true, links: { rel: { ana: "g-a" } } }) },
    { row: row("c2", "case", { title: "Case 2" }) },
    { row: row("g-a", "person", { title: "Ana" }, { related: true }) },
  ];
  assert.deepEqual(
    relatedFirst(go).map((g) => g.row.key),
    ["g-a", "g-b", "c1", "c2"],
  );
  // A loop does not hang.
  const loop = [
    { row: row("x", "person", { title: "X" }, { related: true, links: { rel: { y: "y" } } }) },
    { row: row("y", "person", { title: "Y" }, { related: true, links: { rel: { x: "x" } } }) },
  ];
  assert.equal(relatedFirst(loop).length, 2);
});
