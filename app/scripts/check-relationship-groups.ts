// node --test scripts/check-relationship-groups.ts
// The outline's grouping rules (src/utils/relationshipGroups.ts) on small
// fixtures: group order, direction, hub centres. The same rules on the real
// collections (Oli, Nieto Navia, La Tablada, Volley 5) are checked through the
// app's own adapters by scripts/check-relationship-groups-data.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { outlineGroups, type OutlineContext } from "../src/utils/relationshipGroups.ts";
import type { Reference } from "../src/data/references.ts";
import type { PropertyDef, TemplateDef } from "../src/data/templates/types.ts";

const rel = (name: string, label: string, relationType: string, content = ""): PropertyDef => ({
  id: name,
  name,
  label,
  type: "relationship",
  relationType,
  content,
});
const tpl = (id: string, name: string, properties: PropertyDef[]): TemplateDef => ({
  id,
  name,
  color: "#000",
  isDefault: false,
  commonProperties: [],
  properties,
});

const templates = [
  tpl("event", "Event", [rel("involved", "Involved", "involved")]),
  tpl("person", "Person", [rel("member_of", "Member of", "member_of", "org"), rel("succeeded", "Succeeded", "succeeded", "person")]),
  tpl("org", "Organisation", []),
  tpl("ruling", "Ruling", [rel("signed", "Signed by", "signed", "person")]),
  tpl("claim", "Claim", []),
  tpl("source", "Source", [rel("supports", "Supports", "supports", "claim")]),
];
const templateOf: Record<string, string> = {
  oli: "person", dahal: "person", deuba: "person", uml: "org",
  ev1: "event", ev2: "event", karki: "person",
  r1: "ruling", j1: "person", j2: "person", j3: "person",
  k1: "claim", s1: "source", s2: "source", s3: "source",
  a: "org", b: "org", c: "org",
};

/** A stored edge, as `referencesFor` turns it for each end. */
type Edge = { from: string; to: string; type: string; hub?: string; v?: Reference["verification"] };
function world(edges: Edge[]) {
  let n = 0;
  const ids = edges.map(() => `e${n++}`);
  const refsOf = (x: string): Reference[] =>
    edges.flatMap((e, i) =>
      e.from === x || e.to === x
        ? [
            {
              id: ids[i],
              sourceEntityId: x,
              targetEntityId: e.from === x ? e.to : e.from,
              relationType: e.type,
              direction: e.from === x ? ("outgoing" as const) : ("incoming" as const),
              ...(e.hub ? { hubId: e.hub } : {}),
              ...(e.v ? { verification: e.v } : {}),
              createdAt: "",
            },
          ]
        : [],
    );
  const ctx = (focusedId: string): OutlineContext => ({
    focusedId,
    templates,
    templateOf: (id) => templateOf[id],
    titleOf: (id) => id,
    typeIdOf: (t) => (t === "no_label" ? undefined : t),
    typeLabel: (t) => t.replace("_", " "),
    isUntyped: (t) => t === "no_label",
    referencesOf: refsOf,
  });
  return (focusedId: string) => outlineGroups(refsOf(focusedId), ctx(focusedId));
}

const summary = (r: ReturnType<ReturnType<typeof world>>) =>
  r.groups.map((g) => `${g.label}${g.context ? ` ${g.context}` : ""}: ${g.rows.map((row) => row.entityId).join(",")}`);

test("own fields in template order, then other templates' fields, then types, then untyped", () => {
  const outline = world([
    { from: "oli", to: "dahal", type: "succeeded" },
    { from: "oli", to: "uml", type: "member_of" },
    { from: "karki", to: "oli", type: "succeeded" },
    { from: "ev1", to: "oli", type: "involved" },
    { from: "oli", to: "a", type: "mentions" },
    { from: "b", to: "oli", type: "mentions" },
    { from: "oli", to: "c", type: "no_label" },
  ]);
  assert.deepEqual(summary(outline("oli")), [
    "Member of: uml",
    "Succeeded: dahal",
    // Its own template's field read from the other end comes before others'.
    "Listed as Succeeded in Person: karki",
    "Listed as Involved in Event: ev1",
    "Mentions: a",
    "Mentions · from other records: b",
    "Without a relationship type: c",
  ]);
});

test("a reference against the field's direction still lands in the field, and is counted", () => {
  // Stored org → person, but only Person declares member_of.
  const r = world([{ from: "uml", to: "oli", type: "member_of" }])("oli");
  assert.equal(r.groups[0].label, "Member of");
  assert.equal(r.groups[0].againstDirection, 1);
});

test("one row per connected record; disputed first, then most references, then title", () => {
  const r = world([
    { from: "ev1", to: "oli", type: "involved", v: "confirmed" },
    { from: "ev2", to: "oli", type: "involved", v: "disputed" },
    { from: "ev1", to: "oli", type: "involved", v: "confirmed" },
  ])("oli");
  const g = r.groups[0];
  assert.deepEqual(g.rows.map((row) => [row.entityId, row.ownRefs.length]), [["ev2", 1], ["ev1", 2]]);
  assert.equal(g.count, 2);
});

test("hub centre by field ownership: a member never lists its peers", () => {
  // CEJIL's shape: the stored `from` is a judge, the ruling owns the field.
  const outline = world([
    { from: "j1", to: "j2", type: "signed", hub: "h" },
    { from: "j1", to: "j3", type: "signed", hub: "h" },
    { from: "j1", to: "r1", type: "no_label", hub: "h" },
  ]);
  const fromJ2 = outline("j2");
  assert.deepEqual(summary(fromJ2), ["Listed as Signed by in Ruling: r1"]);
  assert.deepEqual(fromJ2.groups[0].rows[0].hub?.otherIds.sort(), ["j1", "j3"]);
  assert.equal(fromJ2.hubs[0].rule, "field");
  // From the centre, the members are its rows.
  const fromR1 = outline("r1");
  assert.equal(fromR1.hubs[0].centreId, "r1");
});

test("hub centre by the stored shape when several members own the field", () => {
  // Sources → claim: every source owns Supports; every edge reaches the claim.
  const outline = world([
    { from: "s1", to: "k1", type: "supports", hub: "h" },
    { from: "s2", to: "k1", type: "supports", hub: "h" },
    { from: "s3", to: "k1", type: "supports", hub: "h" },
  ]);
  const fromClaim = outline("k1");
  assert.equal(fromClaim.hubs[0].rule, "stored-to");
  assert.deepEqual(summary(fromClaim), ["Listed as Supports in Source: s1,s2,s3"]);
});

test("a hub neither rule settles is listed together, and nothing is guessed", () => {
  const outline = world([
    { from: "a", to: "b", type: "partner", hub: "h" },
    { from: "b", to: "c", type: "partner", hub: "h" },
    { from: "c", to: "a", type: "partner", hub: "h" },
  ]);
  const r = outline("a");
  assert.equal(r.hubs[0].rule, "none");
  assert.equal(r.groups.length, 1);
  assert.equal(r.groups[0].label, "Listed together with");
  assert.deepEqual(r.groups[0].rows[0].hub?.otherIds.sort(), ["b", "c"]);
  assert.equal(r.groups[0].count, 2);
});

test("a group mixing templates splits by template past twelve rows", () => {
  const edges: Edge[] = [];
  for (let i = 0; i < 7; i++) edges.push({ from: "oli", to: `p${i}`, type: "mentions" });
  for (let i = 0; i < 7; i++) edges.push({ from: "oli", to: `o${i}`, type: "mentions" });
  for (let i = 0; i < 7; i++) templateOf[`p${i}`] = "person";
  for (let i = 0; i < 7; i++) templateOf[`o${i}`] = "org";
  const g = world(edges)("oli").groups[0];
  assert.deepEqual(g.subGroups?.map((s) => [s.label, s.rows.length]), [["Person", 7], ["Organisation", 7]]);
});
