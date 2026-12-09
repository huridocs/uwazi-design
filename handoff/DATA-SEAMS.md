# Uwazi 2026 — data seams: prototype shapes ↔ Uwazi's model

For devs porting the prototype's Relationships / Metadata surfaces, and its
entity creation paths (§10), into `huridocs/uwazi`. The prototype runs on mock data, but its **shapes are
deliberate**: they mirror the seams Uwazi keeps in its data layer, minus a
few documented simplifications. This file says which is which — what to treat
as spec, and what is demo scaffolding you should NOT reproduce.

Companion files: [`TOKENS-MAPPING.md`](./TOKENS-MAPPING.md) (styles),
`PATTERNS.md` (a11y/motion). Prototype sources of truth:
`app/src/data/references.ts`, `app/src/utils/relationships.ts`,
`app/src/data/metadata.ts`, `app/src/utils/{inheritance,chainTraversal}.ts`,
`app/src/data/templates/types.ts`, `app/src/utils/templateProjection.ts`.

## 1. The stored record and the two derived shapes

Source for this section: Research's reading of `huridocs/uwazi` `production`
at `ed6cb088` (2026-12-02). No instance was run.

**What production stores: v1 hubs.** Collection `connections`, one row per
member: `entity` (sharedId), `hub` (ObjectId), `template` (the relationship
type), `file`, `reference { selectionRectangles[{top,left,width,height,page}], text }`.
The schema allows nothing else (`additionalProperties: false`).

- A relationship is the set of rows sharing a `hub`. There is no hub record,
  no stored direction and no member limit. A hub left with fewer than two
  members is deleted.
- The type sits on each member row, not on the link; members of one hub can
  have different types. By convention, not enforced, the source row has
  `template: null` and the other rows carry the type.
- A text reference is a row with `file` and `reference`. Either end, both or
  neither can be anchored. A row whose file is not a document in the reader's
  language is left out of the response.
- Relationship types are `id` and `name`. No inverse label (issue 4407), no
  properties. Connections have no metadata: migration 200 removed both.
- A relationship field is not stored apart from connections. Its value is
  every row in the entity's hubs whose `template` equals the field's
  `relationType` (and whose entity template matches the field's target).
  Writing a field adds rows to one hub per type, or creates one with an
  untyped source row. A link made from the Relationships tab or from
  highlighted text therefore also fills the field.

**`relationships.v2` is not the model.** `Relationship { from, to, type }`
exists under `api/relationships.v2`, behind `settings.features.newRelationships`
(every route returns 404 without it), and its own code calls the module
deprecated. Issue 10110 "Start Relationships V2" (2026-12-01, empty body) may
start a new effort; it does not say what. Earlier versions of this file
treated `{from, to, type}` as the stored model; they were wrong.

**Which frontend.** PR 10119 made the V2 frontend the default. Its
Relationships tab already has List, Tree and Graph, eight group-by options
and density; it opens grouped by relationship type with every group closed.
The prototype's Outline would replace that UI, not the old one.

The prototype stores one record, `Reference`, and derives two shapes from it
at render time. CLAUDE.md's "References and relationships" section describes
the first two rows; hubs are the third:

| Layer | Prototype shape | Stored? | Uwazi equivalent |
|---|---|---|---|
| Record | `Reference` | yes (`data/references.ts`) | one pair of `connections` rows in a hub (the focused entity's row and the other member's) |
| Aggregate | `Relationship` | **no — derived** (`deriveRelationships(refs)`) | client-side grouping; nothing stored (V2 Tree: `relationshipsPanelAggregates.ts`) |
| N-ary container | `Hub` | **no — derived** (`deriveHubs(refs)`) | a `hub` id shared by three or more rows |

**The invariant to preserve when porting:** aggregates and hubs are *never*
persisted. Every UI surface derives them from the flat record list at render
time, through one shared filter pipeline (`useFilteredReferences`). If you
store an aggregate, the list/tree/graph counts will eventually disagree.

## 2. `Reference` — the stored record

```ts
interface Reference {
  id: string;
  sourceEntityId: string;        // Uwazi: the focused entity's row, `entity`
  targetEntityId: string;        // Uwazi: the other member's row, `entity`
  relationType: RelationType;    // Uwazi: `template` on a member row (see seam notes)
  direction?: Direction;         // "outgoing" | "incoming", default "outgoing"; not stored in Uwazi
  sourceSelection?: TextSelection; // Uwazi: `file` + `reference` on the focused row — ABSENT = entity link
  targetSelection?: TextSelection; // Uwazi: `file` + `reference` on the other row
  hubId?: string;                // Uwazi: `hub`
  createdAt: string;             // no Uwazi field
  // Optional, Nepal and Las Vegas only. No Uwazi field for any of them:
  // verification, period, mediaAnchor, sources, sourceQuotes, note, contest, succession
}

interface TextSelection {
  text: string;
  page: number;
  top: number; left: number; width: number; height: number; // 0-1, page-relative
}
```

Seam notes:

- **A row is "text-anchored" iff either endpoint has a selection.** Both
  optional — a manual entity link with no quote is representable (both
  anchors absent), as in Uwazi, where either row may carry `file` +
  `reference`.
- **`direction` is a prototype convenience with no Uwazi field.** Uwazi
  stores no direction. The V2 tab infers it from which row holds the type
  (the untyped row is the source) and from anchors
  (`formatters/relationships/types.ts`). When porting, compute it the same
  way: the focused entity's row untyped and the other row typed → `outgoing`;
  the focused row typed and the other untyped → `incoming`.
- **Which row's type.** Uwazi displays `source.template ?? target.template`;
  when both rows are typed only the focused entity's type shows. Field groups
  must key on the member row's own `template`, not on the displayed type,
  because that is what a relationship field reads (§1).
- **No metadata on the link.** `verification`, `period`, `mediaAnchor`,
  `sources`, `sourceQuotes` (quotes as evidence on an entity link), `note`,
  `contest` and `succession` have nowhere to live in a connection row. In
  Uwazi they would need to be modelled as entities (a Claim and its Sources)
  or wait for a new relationships model.
- `relationType` ids are free-form and user-extensible at runtime; deleting a
  type reassigns its orphans to `no_label`. Rows with `no_label` sort last in
  grouped views.
- `TextSelection` geometry is **page-relative 0–1 fractions**, not PDF units —
  chosen so highlight overlays survive zoom without recompute.

## 3. `Relationship` — the derived aggregate

`deriveRelationships(refs)` collapses by **`(targetEntityId, relationType)`**
— note: *direction is not part of the key*. An incoming and an outgoing edge
to the same target with the same type merge into one bidirectional row:

```ts
interface Relationship {
  id: string;                 // `${targetEntityId}::${relationType}`
  targetEntityId: string;
  relationType: RelationType;
  direction: Direction;       // first seen — only meaningful when directions.length === 1
  directions: Direction[];    // length 2 ⇒ bidirectional glyph
  evidenceCount: number;      // refIds.length
  firstPage?: number;         // min page over anchored refs; undefined if none anchored
  refIds: string[];           // the backing records
}
```

- Hub members (`hubId` set) are **skipped** by default; pass
  `{ includeHubMembers: true }` only when the consumer renders one node per
  member (the graph view does — it has no "hub container" node).
- `firstPage` is `undefined` when every backing ref is entity-level. UI treats
  that as "no page tag", not page 0.

## 4. `Hub` — the n-ary container

Refs sharing a `hubId` collapse into
`Hub { id, relationType, members: {entityId, refIds[]}[], firstPage?, refIds[] }`.

**Simplification vs real Uwazi:** in Uwazi each hub member row carries its
own `template` (type), and a hub may have no untyped centre; the prototype
uses **one shared label per hub** (taken from the first ref). When porting,
read each member's type from its own row; the UI shell
(`RelationshipRow kind="hub"`) already renders members individually and
won't need restructuring.

### 4a. Siblings in a hub (Uwazi; not confirmed on an instance)

Research read this from `react/V2/formatters/relationships/formatRelationships.ts`
and did not see it on a running instance. Confirm it there before designing
around it.

- The V2 tab draws one row per (hub, other member), so **every other member
  of a hub is listed, siblings included**. If a relationship field on A
  holds B and C, the field's writes put A, B and C in one hub; B's tab then
  lists A and also C, under the field's type, although B and C were never
  linked to each other.
- The prototype does not do this: a reference names one source and one
  target, and a hub id only groups references that already exist.
- Open call for the Outline: keep siblings, label them ("Listed together
  with"), or hide them.

### 4b. What the Relationships Outline needs per column

From Design's iteration 5 of the Outline preview (2026-12-02, playground
`dc167976`). A column is drawn only when the panel's references carry it and
the pane is wide enough.

| Column | Holds | Uwazi fills it from | Requests |
|---|---|---|---|
| Record | chevron, template dot, title | `summary` (`entityData.title`) | `summary` alone |
| Direction | ← or ↔ on a generic group's rows | `summary`: which row holds the type, and anchors | `summary` alone |
| Template | the connected record's template, in a group that mixes templates; a group whose header names its template gives this track to the title | `summary` (`entityData.template`) plus the templates | `summary` alone |
| Type | the row's types, in a group that mixes types | `summary` (`template` on each member row) | `summary` alone |
| References | the count ("3") where a record has more than one; the last column | `summary` | `summary` alone |
| Grouping (type, field, hub) | group and sub-group headers | `summary` plus the templates' field definitions | `summary` alone |
| Properties | up to three card properties | the connected entities | one entity request per record, or a batched search |
| When | the record's date; the link's period on Nepal | the date from the connected entities; the period has no field | as Properties; the period: none possible |
| Page / Time | first page tag; time tag | page: `/api/relationships/anchors` (first rectangle, one file) or `/resolved` (text and rectangles) | one more request; time anchors: none possible |
| Quote (opened row) | the passage | `/resolved` | one more request |
| Second hop (opened row) | "Its relationships" | `summary` for the opened record | one `summary` per opened row; knowing in advance whether a row has any needs one per row |
| Evidence | status chip | nothing: connections have no metadata | none possible |
| Sources | "12 sources" | nothing | none possible |
| Note | the researcher's note | nothing | none possible |

`summary` returns `_id, hub, entity, template, file?, entityData { title,
template }` per row; Research saw no paging. `anchors` needs a file. No
endpoint was found for the "Connect to…" paths.

## 5. Where each shape appears in the UI

| Surface | Consumes | Detail |
|---|---|---|
| List view rows | `Reference[]` | one row per evidence: snippet + page tag |
| Tree view leaves | `Relationship[]` | aggregate cards, inline-expand → backing refs |
| Graph nodes | `Relationship[]` | with `includeHubMembers: true` |
| Tab count | `references.length` | the Relationships tab is the only place this surface prints a number |
| Evidence badge | `relationship.evidenceCount` | |
| Target-side quote | `ref.targetSelection` | second warm/italic snippet ("target p.N") |

All views filter through **one hook** (`useFilteredReferences`:
cluster → facets → search → sort). Never re-implement filtering per view — a
facet that silently applies in one mode and not another is the failure mode
this guards against.

## 6. Relationship metadata & inheritance

The Metadata surface has its own seam: fields whose value comes from a
relationship (Uwazi's "relationship properties" + inherit).

```ts
interface RelationshipMetadataField {
  type: "relationship";
  relationType: RelationType;
  targetTypeId: string;
  connectedEntityIds: string[];     // ⚠ SIMPLIFICATION — see below
  connectionKey?: string;           // siblings sharing one connection = multi-inheritance
  // inheritance — ONE spec, two shapes:
  inheritProperty?: string;         // single-hop: native scalar on the connected entity (Uwazi's model)
  inheritPath?: ChainSegment[];     // multi-hop: traverse FROM each connected entity…
  inheritLeaf?: string;             // …and project this leaf prop (default "title")
  inheritLabel?: string;
  reduce?: "list"|"distinct"|"count"|"min"|"max"|"first"; // rollup chip (Notion/Airtable "calculation")
  entityLabel?: string;
  connectionProvenance?: Record<string, ProvenanceStep[]>; // "via …" trail per connected entity
  totalConnected?: number;          // when connectedEntityIds is a capped slice
  readOnly?: boolean;               // derived/graph fields: read card, not editor
}
```

Design decisions that ARE spec:

- **One resolver.** `resolveInherited(connectedEntityId, spec, lang, getProp)`
  handles both shapes; `inheritProperty` is the degenerate zero-segment case of
  `inheritPath`. Don't fork single-hop and multi-hop code paths.
- **Chain values resolve live at render, never pre-baked.** A pre-baked
  registry existed and was deliberately deleted — stored derived values go
  stale the moment an intermediate edge changes.
- **The graph is injected** (`registerInheritanceGraph(provider)`), so the
  resolver stays data-source-agnostic. In the real repo the provider wraps
  `/api/relationships/summary` (one request per hop) instead of the mock
  graph. Uwazi itself inherits one property per field and loads up to two
  hops (issues 2307, 8223); multi-hop `inheritPath` is prototype-only.
- **Provenance travels with the value.** Multi-hop values carry the
  intermediary nodes they were reached through (`steps`). The record does not
  draw them (issue 9891): the field's head names the relationship, the
  inherited properties are the columns, and each row is the entity and its
  values. The steps stay in the model for a surface that needs to say *why*.
- **`connectionKey` siblings edit as one connection** — several inherited
  columns off one entity picker, kept in sync.
- **`ChainSegment.toTypeId` is required in practice** for overloaded relation
  types — without pinning the far end's template, hops cross-contaminate
  (e.g. a `País` edge reachable from three templates). Traversal is bounded
  (`maxPaths`, default 500) and reports `truncated` so the UI says
  "showing first N" instead of implying completeness.

**The one big simplification (⚠ do not port as-is):** connections live as an
explicit `connectedEntityIds` array on the field, apart from references. In
Uwazi the field's values *are* connection rows: every row in the entity's
hubs whose `template` equals the field's `relationType` and whose entity's
template is the field's target (§1). So the Outline preview's cases "field
record with no reference", "reference of the type to a record not in the
field" and the "· not in the field" group cannot happen in Uwazi, except
through the target-template restriction or stale data. Porting plan: keep
the resolver and UI contracts, replace `connectedEntityIds` with that
selection over the `summary` rows.

## 7. Known gaps — intentional, don't paper over

| Gap | Status | If you need it |
|---|---|---|
| Inverse relation labels ("source rel type vs target rel type") | prototype only: a relationship type may carry an optional `inverseLabel`, "Name from the other end" in Settings › Relationship types (`atoms/relationTypes.ts`, seeds in `data/relationTypeInverses.ts`). The Relationships outline (preview) names a record's incoming groups with it ("Succeeded by"); without one, the source template and the field ("Casualty record · via Event"). Uwazi types have an id and a name only (issue 4407, open). Without an inverse label, incoming groups read "<Template> · via <Field>" (from the other template's field definitions and which row is typed) or "<type>, from other records" | needs Uwazi: a field on the relation type (`relationtypes` collection), its form in Settings, and the translation context for it |
| Generic relation types ("Cites", "Relacionado a") | prototype only: a relationship type may carry `generic: true`, "Generic: says nothing about the role" in Settings › Relationship types (seeds in `data/relationTypeInverses.ts`). The outline lists a generic type's links after every specific group, both ends in one group under the type's name, rows from the other end marked ← | needs Uwazi: a boolean on the relation type and its checkbox in Settings |
| `createdBy` / `sourceKind` (manual vs IX-suggested) / confidence | not on `Reference` | data layer grows first, then filters |
| Jump-to-target-passage navigation | target quotes render; navigation doesn't | open UX work |
| Grouping/filtering by target-side text | not implemented | open |
| Per-member hub types | single shared label per hub | Uwazi already types each member row: read `template` per row, do not add a field |
| Link metadata (verification, period, media anchor, sources, quotes as evidence, note, contest, supersedes) | prototype only, Nepal and Las Vegas | connections have no metadata since migration 200; model as entities or wait for a new relationships model |
| References that differ by language | every reference shows in every language | Uwazi leaves out a text reference whose file is not a document in the reader's language |
| Sibling members of a hub | not listed (§4a) | decide before porting |
| IX suggestions surface | built but unmounted (atoms/data/component live) | remount = 2 imports + 1 prop |

## 8. Library search — the snippets seam

The Library's Results tab mirrors v2's search response so the UI ports 1:1.
The prototype computes client-side what production gets from Elasticsearch —
every "replace with ES" row below is a deletion, not a rewrite.

**Shape** (`utils/librarySnippets.ts`, mirrors `SnippetsSearchResponse` from
`/api/search` — verified against a live instance):

```ts
EntitySnippets {
  count: number;                        // metadata groups + fullText hits
  metadata: { field, fieldKey, texts[] }[];  // per-field excerpts
  fullText: { page: number | null, text, hits }[];
}
```

Two fields carry decisions worth keeping.

**`fieldKey`** is what makes a hit clickable back to its source. A snippet's
display label is localized and therefore useless as an identity; the key is the
template property id where one exists (mock profiles) and a slugged label where
it doesn't (adapter fields). Porting to v2, this becomes the real property name
from the template — the click target for "open this entity's metadata, focused
on the field that matched".

**`page: null` is deliberate, not missing data.** Our mock corpus shares one
rendition across every doc-bearing entity, so a page number computed from it
points at a page of a *different* document. Those snippets return `page: null`
and render excerpt-only — no tag, no jump. Only the CEJIL corpus, which carries
genuine per-page text, claims a page. In production ES returns real page
offsets, so this collapses to "always a page" — but keep the null branch: an
entity whose file has no extracted text must degrade to excerpt-only rather than
print a tag pointing nowhere.

**One tokenizer, three consumers** (`utils/queryTokens.ts`): the filter
predicate, the snippet builder, and the `<mark>` highlighter all tokenize the
same way (quoted phrases as units, `AND/OR/NOT` as operators). This is the
invariant to preserve when porting: what matches, what snips, and what marks
must never drift — in v2 that means driving all three from the same ES query.

| Prototype piece | In the real repo |
|---|---|
| Client substring/token matcher | ES `simple_query_string` (free: `*` `?` `~N` booleans, stemming) |
| `buildSnippetsFor` excerpt windows | ES highlighter (`<b>` marks — sanitize, parse to nodes, never innerHTML) |
| Diacritic folding in the matcher | ES `asciifolding` analyzer |
| Relevance ranking | ES `_score` (the prototype fakes it; production gets it free) |
| Per-card full-text cap | lazy `/api/search_snippets?id=` per entity |
| `HighlightedText` re-marking plain text | keep — it renders API `<b>` output safely |

UI seams that carry over regardless of backend: results are a drawer tab
sibling to Filters (auto-switches with the query), hits group under
**Properties** (click → the entity's metadata, field focused) and **Document**
(click → the doc at that page), and the match mark is layout-neutral
(`px-0.5 -mx-0.5`, weight inherited) so highlighting never re-wraps a line.

### Both search surfaces use one snippet builder

The same snippet builder feeds both search surfaces. Keep it that way, so the
two can't disagree about what matched:

| Surface | Prototype | v2 counterpart |
|---|---|---|
| Library — where did this term hit across the corpus? | Results drawer tab (`components/library/ResultsSnippets/`) | library search + `/api/search` snippets |
| Entity — where does this term appear in *this* document? | drawer Search tab (`components/search/DocumentSearchBody.tsx`) | `V2/Routes/Entity/Components/search/*` |

Both render the same row treatment and page spine, differing only in scope, so
in the real repo they should call the same snippet component with a different
query scope — not grow two implementations. Note v2's `scopeResultsToDocument`
filters snippets by filename: an entity with several files searches across all
of them and narrows to the open one. Our entities also carry multiple files, so
that scoping decision has to be made explicitly rather than inherited by
accident.

**Still open here** (don't assume it works): jumping to a page does not yet
paint the matched term in the PDF. The viewer renders react-pdf's text layer, so
`customTextRenderer` is the intended route — mark hits inside the text layer
using the same `highlightTerms` tokens the snippet rows used, so page marks and
row marks can't disagree.

## 9. Templates are the schema

A template (`TemplateDef`, `app/src/data/templates/types.ts`) uses Uwazi's own
property types and flags. It is the one source for what an entity's form,
record, Library card, list columns, facets and sort offer. One store per
collection (`app/src/atoms/templates.ts`) holds the seed plus the session's
edits from Settings › Templates; code outside React reads the same value
through `data/templates/mirror.ts`.

```ts
interface PropertyDef {
  id: string;        // Uwazi's _id, or `${templateId}:${name}` where the data has none
  name: string;      // the key values are stored under; stable on rename (below)
  label: string;     // English; other languages are Translations' job
  type: PropertyType;            // Uwazi's 16 types (+ CEJIL's nested)
  required?, noLabel?, showInCard?, filter?, defaultfilter?, prioritySorting?,
  fullWidth?, style?, generatedId?;
  content?: string;              // select: thesaurus id; relationship: target template id
  relationType?: string;         // relationship: registry id
  inherit?: { property: string; type: PropertyType };  // by property id, as Uwazi
  x?: { inheritPath?, inheritLeaf?, reduce?, connectionKey?, entityLabel? };  // ⚠ prototype-only
  origin?: "uwazi" | "prototype";                                             // ⚠ prototype-only
}
```

How each surface reads it (`utils/templateProjection.ts` and the readers named):

| Surface | Reads | Rule |
|---|---|---|
| Edit form, Create entity, Change template, bulk edit | `blankFieldsFor`, `recordFieldsFor` | one field per property, in template order; editors switch on `propertyType` |
| Record | the profile's fields + `noLabel`, `fullWidth`, `style` | a connection with nothing connected is not drawn |
| Library card | `entityCardFields` | `showInCard` properties in template order; never image, preview or markdown |
| List columns | `propertyColumns` | one per property `name`; same name and compatible type across templates share a column |
| Facets | `libraryInheritedDefs` | Uwazi's rule: no Type selected → `defaultfilter` properties only; Types selected → what every selected template filters on |
| Sort | `prioritySorting` | the property most templates in view share; dates newest first |

Decisions that ARE spec:

- **Values are read through the template as it is now.** A record saved
  earlier is laid over the current template (`projectRecordFields`): the
  template gives fields, order and labels; the record gives values by `name`.
  A template edit reaches every entity at once.
- **Delete a template:** refused for the default one and for one in use (and
  while the collection's records are still loading, when "in use" is not
  known). Otherwise other templates lose their relationship properties that
  target it, unless something inherits one (refused, as a direct removal is).
- **Delete a property:** refused when another template inherits it, or a
  chain field ends on it. Save first states what is lost.
- **Same label across templates:** the type must match exactly (Uwazi's
  client rule), and the thesaurus, relationship type, target and inherit too.

Divergences from Uwazi (⚠ decide before porting):

| Prototype | Uwazi | Why |
|---|---|---|
| A rename changes the label only; `name` is kept | `name` is re-derived from the label and a job migrates every entity's values | the seeds are static; every key-based reader (records, columns, facets, translations) keeps working |
| Removing a property keeps its values in the records; re-adding the same label of the **same** type reads them again, of another type gets a new name (`status_2`) | the values are deleted by a job | soft removal makes Undo possible; the suffix stops old values being read through a new type |
| A property without an `_id` gets `${templateId}:${name}` | every property has an `_id` | CEJIL's dump dropped them; inheritance needs a stable id |

Value units (the record's `MetadataField`, not Uwazi's stored value):

| Type | Prototype field | Uwazi stores |
|---|---|---|
| date | `value` dd/mm/yyyy | epoch seconds |
| multidate | `dates[]` dd/mm/yyyy, `displayValues` | epoch seconds[] |
| daterange / multidaterange | `ranges[{from,to}]` dd/mm/yyyy | `{from,to}` epoch seconds |
| select / multiselect | `value`/`values` labels + `valueIds` | the thesaurus value id; label denormalized |
| link | `link {label, url}` | `{label, url}` |
| geolocation | `geo {lat, lon, label?}` | `{lat, lon, label}` |
| image | the file's id | the file's URL |
| generatedid | `value` string, drawn once per new entity | string |

Prototype-only, don't port as spec: the `x.*` fields and `origin` above; the
legacy `MetadataField.type` editor union (`text | multiline | date | …`),
which sits beside `propertyType` until the editors switch on the template
type alone; and `keyAliases` on CEJIL connection fields, which group
properties of one relation type so a judge is not listed twice.

## 10. Creating entities

Every way in ends in one of two places: the single form (one entity) or Batch
entry's grid (many). Upload of one file opens the form; Upload of several,
Import spreadsheet up to 1,000 rows, a paste and typed rows open the grid. Only
an import of more than 1,000 rows, or a ZIP, writes without the grid, as a
background job after the same checks. Prototype sources:
`app/src/utils/createRules.ts` (the one rule set), `app/src/utils/batchGrid.ts`
(what a row means), `app/src/atoms/batchEntry.ts` (draft, runs, records),
`app/src/utils/csvImport.ts` and `app/src/utils/csvParse.ts` (reading a file),
`app/src/atoms/csvImportRun.ts` (the job's work).

Uwazi today creates one entity per request (`POST /api/entities`, multipart with
`documents[i]` and `attachments[i]`), one per PDF (`POST
/api/entities/create-from-pdf`, default template, no template sent), and many
only through the CSV job (`api/csv.v2`). The design depends on the server
changes below; the prototype mocks each one.

### What the design needs from the server

| Need | Prototype | Uwazi today | What to build |
|---|---|---|---|
| Create many in one call | `createEntitiesAtom({ corpus, entries })` writes every row of a run at once; `commitRowsAtom` is the one write behind Create and each chunk of an import | one entity per request; batch creation is CSV only | an array create endpoint that takes rows (template, title, metadata, file references) and returns a result per row: the new id, or the reason that row was refused. A refused row must not undo the others |
| A batch id on the entity | `Entity.intake.batch = { id, size }` on every entity a run creates, related ones included; `batchRecordsAtom` keeps the run | none | a `batchId` stored on the entity, an Activity log entry per run (source, counts, rows not created), and a query by batch id (the Library's "Show them" filter) |
| Undo a run | the `uncreate` undo op with `batch`; refused once any entity in it is edited, published or linked (a reference at either end). Also removes the thesaurus values the run added, unless an entity outside the batch now holds one | bulk delete exists; no notion of a run | bulk delete by batch id, refused (or warned) once an entity has changed since creation. Thesaurus values the run added are removed only when no other entity uses them |
| Intake fields | `Entity.intake`: `createdBy`, an ISO `createdAt`, `batch`, `source` (`form`, `batch` row, `upload` filename, `import` filename and row, `reference` from entity). `FileEntry.sha256`, hashed in the browser | files keep their original name; no source row, batch or hash | the same fields stored read-only, written once at creation. The hash is SHA-256 hex of the file's bytes; computing it on the server is fine, the browser value is a convenience for large uploads |
| CSV dry run | the mapping step (`ImportMappingModal`, `analyseImport`) reads every row and reports per column before anything is written: values that are not dates, numbers, links or locations, unknown thesaurus values, unknown or ambiguous relationship titles, rows without a title, `id`s of another template | no preview or dry run; header errors are listed under "Failure details" (#9725) | a dry-run mode of the import that returns the same per-column counts and the first offending row and value, without writing |
| Explicit creation of thesaurus values | a value its thesaurus lacks is "to fix" until the reader chooses "Add … to <thesaurus>" (per cell in the grid; "Add the N to <thesaurus>" per column in the mapping). Only then does Create add it | preflight adds every unknown value (#9076) | a flag on the import (and on the array create) that allows adding values; without it an unknown value fails its row |
| Explicit creation of related entities | a relationship cell's title that matches no entity is counted as a new related entity and created by Create with a title only; one that is part of other titles, or the exact title of several entities, is "to fix" until the reader picks one | preflight creates an entity for every unknown title (#9220); an ambiguous title fails the row | the same flag for related entities. Ambiguity (several entities with the title) fails the row and names the candidates |
| A row that updates | an import's `id` column naming an entity of the row's template replaces that entity's values; its files stay; Undo leaves it with its new values | the CSV `id` column updates | as Uwazi. The array create needs the same per-row choice, or a separate bulk update |
| Failed rows | "Download failed rows" writes the file's own columns plus "Import row" and "Import problem" (`failedRowsFile`); "Fix N rows in the grid" opens them in Batch entry | a table of Row, Property, Message, and "Download failed rows" | keep the download in the file's own columns, with the row number and the reason as two more columns, so the file can be corrected and imported again |
| Non-PDF primary files | any file is a row; a non-PDF is a row with its kind chip and becomes the entity's supporting file | non-PDF primary documents go to supporting files without notice (#5409) | primary documents of any type (#5409). Until then the grid marks a non-PDF row as supporting only |
| Required properties on PDF create | rows from files or an import may be created Incomplete (`missingRequired`, derived, never stored); the Status facet finds them; typed rows and the single form block | create-from-pdf skips required properties (#8902) and they then block multi-edit (#7236) | create without them on file and import paths, and let multi-edit save entities that are still incomplete. Incomplete is derived from the template on read; nothing new is stored |
| Inverse label and generic flag on relationship types | see §7 | one `type`, no inverse, no generic | see §7. Batch entry does not need them; they belong to the same template and relationship-type work |

### How the grid reads a row

- One rule set for every path (`utils/createRules.ts`): Required is the
  template's Required flag plus Title. A value is checked by property type.
  Description is not required.
- A cell's text is read by type: dates as dd/mm/yyyy or ISO (day first with
  hyphens or dots too), numbers, links as `label|url` or the address alone,
  geolocation as `lat|lon` or `lat, lon`, date ranges as `from:to`. An
  import separates several values with `|` (a multiselect also with `;`); a
  typed cell with `;`. Thesaurus labels match
  case- and accent-blind, in any of the collection's languages, with
  `group::value` for a grouped value.
- A relationship cell names entities by title. A title that is another row of
  the same batch links to the entity that row becomes; the row waits for it (a
  row whose named row is not created in the run stays in the grid).
- Statuses: Ready, Incomplete (a row from a file or an import missing a
  required value), "N to fix", Updates, Not created. A run creates the Ready and
  Incomplete rows and leaves the rest in the grid.

### Created this session

The Library's Status facet has "Created this session", and the masthead readout
counts the records of that set which the search or the filters leave out ("1
new entity hidden · Show"). The prototype reads `Entity.intake.createdAt`
against the browser session's start (`app/src/utils/createdThisSession.ts`).
Uwazi has no session: there the value would be "Created in the last 24 hours",
from the entity's `creationDate`, and it needs the search to filter on a
`creationDate` range. "Date added" breaks same-day ties by the same timestamp;
Uwazi's `creationDate` is already to the millisecond, so its default sort needs
nothing. A "Created by me" value (the entity's `user`) is not designed.

### Divergences from Uwazi's CSV import (⚠ decide before porting)

| Prototype | Uwazi | Why |
|---|---|---|
| Up to 1,000 rows open in the grid; larger files and ZIPs run as the job | every import is a job | review before writing for the sizes a person can read |
| A ZIP with no `import.csv` at its root is refused before the job starts | the job registers and fails at "Extracting files" | the reason is known before anything is queued |
| A geolocation that is not a location is a value to fix | dropped silently | nothing typed is lost without a question |
| A column in another language (`victim__es`) is kept as that language's value, and is the grid's value when no column holds the session's language | per-language columns | as Uwazi, plus a fallback for a one-language file |
| `title__xx` columns for other languages are not kept | per-language titles | an entity has one title in the prototype |
| Properties without a grid column (multidate, media, read-only relationships) cannot be imported; their column is left out with the reason | imported | the grid has no editor for them yet |
| The mapping is remembered per template (localStorage) and can be dropped | headers must match property names | a repeated import of the same spreadsheet maps itself |
| Updated entities are not taken back by Undo | no Undo | Undo is one level and creation-only |
| The stop rules (500 failed, 25 in a row, 60% of the first 50) are implemented, but the mapping step does not warn that an import would stop | same rules, no warning | open |

Prototype-only, don't port as spec: the job's rows live in memory, so a
reload ends it as failed (a server job has no such limit); ZIP64 archives are
not read (`csvParse.ts` reads stored and deflated entries through
`DecompressionStream`); the drafts in sessionStorage and the staged uploads'
manifest in IndexedDB stand in for a server-side draft.

## 11. Porting checklist

1. Map `/api/relationships/summary` rows → `Reference` (one per other
   member of each of the focused entity's hubs; `direction` from which row
   is typed; selections from each row's `file` + `reference`).
2. Reimplement `deriveRelationships` / `deriveHubs` over that response —
   keep them pure functions over the flat list; keep the `(target, type)`
   key and the `directions[]` merge.
3. Port `useFilteredReferences` as the single filter pipeline; wire every view
   (list/tree/graph) through it.
4. Keep `resolveInherited` + `registerInheritanceGraph`; swap the provider to
   one backed by `summary`. Delete nothing else — provenance and reduce ride along.
5. Replace `connectedEntityIds` with a relationships query (§6 warning).
6. Counter parity check: header count must equal tree-leaf count in every
   filter state — it's the regression test for the whole seam.
7. Templates: read the form, record, cards, columns, facets and sort from the
   template (§9). Decide the two divergences in §9's table first: rename
   (keep `name` or migrate values) and soft removal.
8. Creating entities (§10): the array create endpoint, the batch id and the
   intake fields come first; Show them, Undo and the record's intake lines
   read them. Then the CSV dry run and the two creation flags, so the
   mapping step can report before anything is written. Decide the
   divergences in §10's table before porting the import.
