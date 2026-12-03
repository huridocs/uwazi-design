// node --test scripts/check-relationship-groups.ts
// The outline's grouping rules (src/utils/relationshipGroups.ts) on small
// fixtures: group order, direction, hub centres. The same rules on the real
// collections (Oli, Nieto Navia, La Tablada, Volley 5) are checked through the
// app's own adapters by scripts/check-relationship-groups-data.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { outlineGroups, type OutlineContext, type OutlineField } from "../src/utils/relationshipGroups.ts";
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
  tpl("doc_a", "Resolution", [rel("mech", "Mechanism", "mechanism", "org")]),
  tpl("doc_b", "Judgment", [rel("mech", "Mechanism", "mechanism", "org")]),
  tpl("casualty", "Casualty record", [rel("event", "Event", "casualty_of", "event")]),
];
const templateOf: Record<string, string> = {
  oli: "person", dahal: "person", deuba: "person", uml: "org",
  ev1: "event", ev2: "event", karki: "person",
  r1: "ruling", j1: "person", j2: "person", j3: "person",
  k1: "claim", s1: "source", s2: "source", s3: "source",
  a: "org", b: "org", c: "org",
  d1: "doc_a", d2: "doc_a", d3: "doc_b", cas1: "casualty",
};

/** A stored edge, as `referencesFor` turns it for each end. */
type Edge = { from: string; to: string; type: string; hub?: string; v?: Reference["verification"] };
interface WorldOpts {
  /** Records the collection has; others are "not in this collection". */
  known?: string[];
  inverses?: Record<string, string>;
  fields?: Record<string, OutlineField[]>;
  roleLost?: boolean;
  generic?: string[];
}
function world(edges: Edge[], o: WorldOpts = {}) {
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
    ...(o.inverses ? { inverseLabel: (t: string) => o.inverses![t] } : {}),
    ...(o.fields ? { fieldsOf: (id: string) => o.fields![id] } : {}),
    ...(o.roleLost ? { roleLost: (r: Reference) => !!r.hubId, roleLostNote: "Not kept" } : {}),
    ...(o.generic ? { isGeneric: (t: string) => o.generic!.includes(t) } : {}),
    ...(o.known ? { knows: (id: string) => o.known!.includes(id) } : {}),
  });
  // `keep`: the panel's filters. The context still reads the unfiltered set.
  return (focusedId: string, keep: (r: Reference) => boolean = () => true) => outlineGroups(refsOf(focusedId).filter(keep), ctx(focusedId));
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
    // With no name from the other end: the source template, then the field.
    "Person · via Succeeded: karki",
    "Event · via Involved: ev1",
    "Mentions: a",
    // No field names it and the type has no name from the other end
    // (iteration 6): the type, "from other records".
    "Mentions · from other records: b",
    "No relationship type: c",
  ]);
});

test("an incoming group takes the type's name from the other end", () => {
  const outline = world(
    [
      { from: "karki", to: "oli", type: "succeeded" },
      { from: "b", to: "oli", type: "mentions" },
      { from: "oli", to: "a", type: "mentions" },
    ],
    { inverses: { succeeded: "succeeded by", mentions: "mentioned in" } },
  );
  assert.deepEqual(summary(outline("oli")), [
    "Succeeded by: karki",
    // The type's two directions sort together, by the type's own name.
    "Mentions: a",
    "Mentioned in: b",
  ]);
});

test("incoming groups of one name merge, with template sub-groups", () => {
  const edges: Edge[] = [
    { from: "d1", to: "a", type: "mechanism" },
    { from: "d2", to: "a", type: "mechanism" },
    { from: "d3", to: "a", type: "mechanism" },
  ];
  const named = world(edges, { inverses: { mechanism: "documents" } })("a");
  assert.equal(named.groups.length, 1);
  assert.equal(named.groups[0].label, "Documents");
  assert.deepEqual(named.groups[0].subGroups?.map((s) => [s.label, s.rows.length]), [["Resolution", 2], ["Judgment", 1]]);
  // Without a name from the other end, one group per template.
  assert.deepEqual(summary(world(edges)("a")), ["Resolution · via Mechanism: d1,d2", "Judgment · via Mechanism: d3"]);
});

test("a field holds what Metadata holds; the type's other references go to the type group", () => {
  const fields: Record<string, OutlineField[]> = {
    oli: [{ name: "member_of", label: "Member of", typeId: "member_of", ids: ["uml", "a"], content: "org" }],
  };
  const r = world(
    [
      { from: "oli", to: "uml", type: "member_of" },
      { from: "oli", to: "b", type: "member_of" },
      // Stored against the field's direction, still the field's record.
      { from: "uml", to: "oli", type: "member_of" },
    ],
    { fields },
  )("oli");
  assert.deepEqual(summary(r), [
    // `a` is in the field with no reference: it keeps its row.
    "Member of: uml,a",
    // Same name as the field: the type group says what it holds.
    "Member of · not in the field: b",
  ]);
  assert.equal(r.groups[0].rows[0].ownRefs.length, 2);
});

test("an incoming reference the other end's field names stays out of the field", () => {
  // Oli succeeded Dahal, and Dahal succeeded Oli.
  const fields: Record<string, OutlineField[]> = {
    oli: [{ name: "succeeded", label: "Succeeded", typeId: "succeeded", ids: ["dahal"], content: "person" }],
  };
  const r = world(
    [
      { from: "oli", to: "dahal", type: "succeeded" },
      { from: "dahal", to: "oli", type: "succeeded" },
    ],
    { fields, inverses: { succeeded: "succeeded by" } },
  )("oli");
  assert.deepEqual(summary(r), ["Succeeded: dahal", "Succeeded by: dahal"]);
});

test("an untyped link whose role the import lost goes last, under its own name", () => {
  const r = world(
    [
      { from: "oli", to: "a", type: "no_label", hub: "h1" },
      { from: "oli", to: "b", type: "no_label" },
      { from: "oli", to: "uml", type: "member_of" },
    ],
    { roleLost: true },
  )("oli");
  assert.deepEqual(summary(r), ["Member of: uml", "No relationship type: b", "Role not recorded: a"]);
  assert.equal(r.groups[2].note, "Not kept");
});

test("Role not recorded holds only records no other group lists, and is not drawn when empty", () => {
  const r = world(
    [
      { from: "oli", to: "a", type: "no_label", hub: "h1" },
      { from: "oli", to: "uml", type: "no_label", hub: "h2" },
      { from: "oli", to: "uml", type: "member_of" },
    ],
    { roleLost: true },
  )("oli");
  assert.deepEqual(summary(r), ["Member of: uml", "Role not recorded: a"]);
  const lost = r.groups[1];
  assert.equal(lost.count, 1);
  assert.equal(lost.refs.length, 1);
  const none = world(
    [
      { from: "oli", to: "uml", type: "no_label", hub: "h2" },
      { from: "oli", to: "uml", type: "member_of" },
    ],
    { roleLost: true },
  )("oli");
  assert.deepEqual(summary(none), ["Member of: uml"]);
});

test("a generic type's two ends are one group, after every specific group, rows from the other end marked", () => {
  const r = world(
    [
      { from: "oli", to: "a", type: "cites" },
      { from: "b", to: "oli", type: "cites" },
      { from: "oli", to: "c", type: "cites" },
      { from: "c", to: "oli", type: "cites" },
      { from: "ev1", to: "oli", type: "mentions" },
      { from: "oli", to: "uml", type: "zeal" },
      { from: "oli", to: "dahal", type: "no_label" },
    ],
    { generic: ["cites"], inverses: { cites: "cited by" } },
  )("oli");
  assert.deepEqual(summary(r), [
    // Specific types first, by name: Mentions, then Zeal.
    "Mentions · from other records: ev1",
    "Zeal: uml",
    "Cites: c,a,b",
    "No relationship type: dahal",
  ]);
  const cites = r.groups[2];
  assert.equal(cites.generic, true);
  assert.equal(cites.inverse, "Cited by");
  assert.deepEqual(
    cites.rows.map((row) => [row.entityId, row.direction ?? "outgoing"]),
    [["c", "both"], ["a", "outgoing"], ["b", "incoming"]],
  );
});

test("two groups that still share a name get their template", () => {
  // Incoming groups of one name merge; an own field and an incoming group
  // of one name do not.
  const r = world(
    [
      { from: "oli", to: "uml", type: "member_of" },
      { from: "ev1", to: "oli", type: "involved" },
    ],
    { inverses: { involved: "member of" } },
  )("oli");
  assert.deepEqual(summary(r), ["Member of · Person: uml", "Member of · Event: ev1"]);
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

test("hub centre by field ownership: a member lists its peers as listed together, never as links", () => {
  // CEJIL's shape: the stored `from` is a judge, the ruling owns the field.
  const outline = world([
    { from: "j1", to: "j2", type: "signed", hub: "h" },
    { from: "j1", to: "j3", type: "signed", hub: "h" },
    { from: "j1", to: "r1", type: "no_label", hub: "h" },
  ]);
  const fromJ2 = outline("j2");
  // Iteration 6: the peers are rows of "Listed together with", as Uwazi
  // lists every member of a hub, each naming the centre and no reference.
  assert.deepEqual(summary(fromJ2), ["Ruling · via Signed by: r1", "Listed together with: j1,j3"]);
  const peers = fromJ2.groups[1].rows;
  assert.deepEqual(peers.map((r) => r.via), [["r1"], ["r1"]]);
  assert.ok(peers.every((r) => r.refs.length === 0));
  assert.deepEqual(fromJ2.groups[0].rows[0].hub?.otherIds.sort(), ["j1", "j3"]);
  assert.equal(fromJ2.hubs[0].rule, "field");
  // From the centre, the members are its rows.
  const fromR1 = outline("r1");
  assert.equal(fromR1.hubs[0].centreId, "r1");
});

test("hub siblings follow the centre's row through the filters, never re-list a direct link, and come last", () => {
  const outline = world(
    [
      { from: "ev1", to: "oli", type: "involved", hub: "h", v: "confirmed" },
      { from: "ev1", to: "uml", type: "involved", hub: "h" },
      { from: "ev1", to: "dahal", type: "involved", hub: "h" },
      { from: "oli", to: "uml", type: "member_of", v: "single-source" },
      { from: "oli", to: "c", type: "no_label", hub: "h2" },
    ],
    { roleLost: true },
  );
  assert.deepEqual(summary(outline("oli")), ["Member of: uml", "Event · via Involved: ev1", "Role not recorded: c", "Listed together with: dahal"]);
  // Confirmed only: the link to UML is hidden, and UML does not come back
  // as a sibling of the event.
  assert.deepEqual(summary(outline("oli", (r) => r.verification === "confirmed")), ["Event · via Involved: ev1", "Listed together with: dahal"]);
  // Single source only: the centre's row is hidden, and its siblings with it.
  assert.deepEqual(summary(outline("oli", (r) => r.verification === "single-source")), ["Member of: uml"]);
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
  assert.deepEqual(summary(fromClaim), ["Source · via Supports: s1,s2,s3"]);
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

test("a generic group is one list by reference count, and No relationship type is generic, after the generic types", () => {
  const edges: Edge[] = [];
  for (let i = 0; i < 7; i++) edges.push({ from: "oli", to: `p${i}`, type: "cites" });
  for (let i = 0; i < 7; i++) edges.push({ from: "oli", to: `o${i}`, type: "cites" });
  edges.push({ from: "oli", to: "o3", type: "cites" }, { from: "o3", to: "oli", type: "cites" });
  edges.push({ from: "oli", to: "b", type: "no_label" }, { from: "oli", to: "uml", type: "zeal" });
  for (let i = 0; i < 7; i++) templateOf[`p${i}`] = "person";
  for (let i = 0; i < 7; i++) templateOf[`o${i}`] = "org";
  const r = world(edges, { generic: ["cites"] })("oli");
  assert.deepEqual(r.groups.map((g) => g.label), ["Zeal", "Cites", "No relationship type"]);
  const cites = r.groups[1];
  // 14 rows over two templates: not split.
  assert.equal(cites.subGroups, undefined);
  assert.equal(cites.rows[0].entityId, "o3");
  assert.equal(r.groups[2].generic, true);
});

test("a field record the collection does not have carries the field's stored label", () => {
  const fields: Record<string, OutlineField[]> = {
    oli: [{ name: "member_of", label: "Member of", typeId: "member_of", ids: ["uml", "ghost"], labels: { ghost: "Old party" }, content: "org" }],
  };
  const r = world([{ from: "oli", to: "uml", type: "member_of" }], { fields, known: ["oli", "uml"] })("oli");
  const rows = r.groups[0].rows;
  assert.equal(rows.find((x) => x.entityId === "ghost")?.label, "Old party");
  assert.equal(rows.find((x) => x.entityId === "uml")?.label, undefined);
});
