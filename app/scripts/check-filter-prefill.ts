// node --test scripts/check-filter-prefill.ts
// Create from a filtered Library: which facets fill which fields of the new
// entity (src/utils/filterPrefill.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fillHeld, filterFills, pickUsable, withoutFill, type FacetPick, type PrefillLookups, type PrefillProperty } from "../src/utils/filterPrefill.ts";

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

const thesauri: Record<string, { id: string; label: string }[]> = {
  countries: [
    { id: "hn", label: "Honduras" },
    { id: "pe", label: "Perú" },
  ],
  status: [
    { id: "open", label: "Open" },
    { id: "decided", label: "Decided" },
  ],
  instruments: [{ id: "cadh", label: "American Convention" }],
};
const entities = [
  { id: "p1", typeId: "person", title: "María Elena Almeida" },
  { id: "p2", typeId: "person", title: "Juan Prueba" },
  { id: "p3", typeId: "person", title: "Juan Prueba" },
  { id: "c1", typeId: "country", title: "Honduras" },
];
const lookups: PrefillLookups = {
  option: (prop, label) => thesauri[prop.content ?? ""]?.find((v) => fold(v.label) === fold(label)) ?? null,
  entity: (typeId, title) => {
    const hits = entities.filter((e) => e.typeId === typeId && fold(e.title) === fold(title));
    return hits.length === 1 ? hits[0] : null;
  },
};
const courtCase: PrefillProperty[] = [
  { name: "country", type: "select", content: "countries" },
  { name: "status", type: "select", content: "status" },
  { name: "instrument", type: "multiselect", content: "instruments" },
  { name: "rel-people", type: "relationship", content: "person" },
  { name: "summary", type: "text" },
];
const pick = (p: Partial<FacetPick> & { property: string; ticked: string[] }): FacetPick => ({ key: p.property, mode: "any", ...p });

test("one ticked value, Match any, a property of that name: the field is filled", () => {
  const fills = filterFills(
    [pick({ key: "country", property: "country", ticked: ["honduras"] }), pick({ key: "inh:status", property: "status", ticked: ["Decided"] })],
    courtCase,
    lookups,
  );
  assert.deepEqual(fills, [
    { property: "country", kind: "select", valueId: "hn", text: "Honduras" },
    { property: "status", kind: "select", valueId: "decided", text: "Decided" },
  ]);
});

test("several values, all, none and missing fill nothing", () => {
  for (const p of [
    pick({ property: "country", ticked: ["Honduras", "Perú"] }),
    pick({ property: "country", ticked: ["Honduras"], mode: "all" }),
    pick({ property: "country", ticked: ["Honduras"], mode: "none" }),
    pick({ property: "country", ticked: [], mode: "missing" }),
    pick({ property: "country", ticked: [] }),
  ]) {
    assert.equal(pickUsable(p), false);
    assert.deepEqual(filterFills([p], courtCase, lookups), []);
  }
});

test("a facet inside an OR or NOT group that changes the result fills nothing", () => {
  assert.deepEqual(filterFills([pick({ property: "country", ticked: ["Honduras"], grouped: true })], courtCase, lookups), []);
});

test("no property of that name, or a value its thesaurus lacks: nothing", () => {
  assert.deepEqual(filterFills([pick({ property: "region", ticked: ["Andes"] })], courtCase, lookups), []);
  assert.deepEqual(filterFills([pick({ property: "country", ticked: ["Atlantis"] })], courtCase, lookups), []);
  // A property of another kind (text) is not filled from a facet.
  assert.deepEqual(filterFills([pick({ property: "summary", ticked: ["x"] })], courtCase, lookups), []);
});

test("a multiselect takes the one value", () => {
  assert.deepEqual(filterFills([pick({ property: "instrument", ticked: ["American Convention"] })], courtCase, lookups), [
    { property: "instrument", kind: "multiselect", valueId: "cadh", text: "American Convention" },
  ]);
});

test("a relationship facet fills the connection with the one entity of the target template", () => {
  assert.deepEqual(filterFills([pick({ property: "rel-people", ticked: ["Maria Elena Almeida"] })], courtCase, lookups), [
    { property: "rel-people", kind: "relationship", entityId: "p1", text: "María Elena Almeida" },
  ]);
  // Two entities with the title: which one is the reader's choice, not the filter's.
  assert.deepEqual(filterFills([pick({ property: "rel-people", ticked: ["Juan Prueba"] })], courtCase, lookups), []);
  // An entity of another template than the field's target.
  assert.deepEqual(filterFills([pick({ property: "rel-people", ticked: ["Honduras"] })], courtCase, lookups), []);
  // A field the form does not edit.
  const readOnly = courtCase.map((p) => (p.type === "relationship" ? { ...p, readOnly: true } : p));
  assert.deepEqual(filterFills([pick({ property: "rel-people", ticked: ["María Elena Almeida"] })], readOnly, lookups), []);
});

test("a property is filled once, by the first facet that names it", () => {
  const fills = filterFills(
    [pick({ key: "country", property: "country", ticked: ["Honduras"] }), pick({ key: "inh:country", property: "country", ticked: ["Perú"] })],
    courtCase,
    lookups,
  );
  assert.deepEqual(fills.map((f) => f.kind !== "relationship" && f.valueId), ["hn"]);
});

test("the chip shows while the field still holds the value", () => {
  const select = { property: "country", kind: "select" as const, valueId: "hn", text: "Honduras" };
  assert.equal(fillHeld(select, { value: "Honduras", valueIds: ["hn"] }, undefined), true);
  assert.equal(fillHeld(select, { value: "Perú", valueIds: ["pe"] }, undefined), false);
  assert.equal(fillHeld(select, { value: "" }, undefined), false);
  assert.equal(fillHeld(select, undefined, undefined), false);
  const rel = { property: "rel-people", kind: "relationship" as const, entityId: "p1", text: "María Elena Almeida" };
  assert.equal(fillHeld(rel, undefined, ["p1", "p2"]), true);
  assert.equal(fillHeld(rel, undefined, ["p2"]), false);
});

test("a multiselect chip's × takes out the filter's value only", () => {
  const fill = { property: "descriptores", kind: "multiselect" as const, valueId: "t1", text: "Tortura" };
  const field = { type: "multiselect", value: "Tortura, Desaparición forzada", values: ["Tortura", "Desaparición forzada"], valueIds: ["t1", "d2"] };
  assert.deepEqual(withoutFill(field, fill, "Tortura"), { type: "multiselect", value: "Desaparición forzada", values: ["Desaparición forzada"], valueIds: ["d2"] });
  // No ids: by the label in the field's language.
  const byLabel = { type: "multiselect", value: "Torture, Other", values: ["Torture", "Other"] };
  assert.deepEqual(withoutFill(byLabel, fill, "Torture"), { type: "multiselect", value: "Other", values: ["Other"] });
  // A select empties.
  assert.deepEqual(withoutFill({ type: "select", value: "Honduras", valueIds: ["h"] }, { ...fill, kind: "select" }, "Honduras"), { type: "select", value: "" });
});
