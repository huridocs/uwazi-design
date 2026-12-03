/* The Relationships outline's groups (proposal 2026-11, C1, C6): one record's
 * references, grouped as its template and the other templates name them, one
 * row per connected record.
 *
 * Pure: type imports only, and everything it reads about the collection comes
 * in through `OutlineContext`, so `scripts/check-relationship-groups.ts` runs
 * it under plain Node. The wiring (templates, type registry, entity lookups)
 * is `components/relationships/outlineContext.ts`.
 *
 * Group order:
 *   1. the focused record's relationship fields, holding what Metadata holds
 *      (`fieldsOf`), each record with its references of the field's type;
 *   2. incoming: another template's field holds the focused record. Named by
 *      the type's name from the other end ("Succeeded by"), else by the source
 *      template with the field after it ("Casualty record · via Event"). Groups
 *      of one name merge, with template sub-groups (its own template first,
 *      then template order);
 *   3. references no field holds: outgoing by the type's name, incoming named
 *      as in 2 where the type has a name from the other end, else by the
 *      type with "· from other records" (by the type's name, outgoing first);
 *   4. the same for a generic type (`isGeneric`: "Cites", "Relacionado a"),
 *      both ends in one group under the type's name, rows from the other end
 *      marked (`OutlineRow.direction`), by reference count, never split by
 *      template; then "No relationship type", a generic group too;
 *   5. "Role not recorded": an untyped link whose type the import lost
 *      (`roleLost`), for records no other group lists;
 *   6. "Listed together with", last: hubs whose centre cannot be resolved,
 *      and a hub's other members, listed under its centre (no reference of
 *      the focused record reaches them).
 *
 * Hub centres: field ownership first (one member's template declares a
 * relationship field of the hub's type that reaches another member), then the
 * stored shape (every stored edge leaves one member, or reaches one member).
 * Nothing else is guessed: a hub neither rule settles is "Listed together
 * with". */
import type { Reference, Verification } from "../data/references";
import type { PropertyDef, TemplateDef } from "../data/templates/types";

export interface OutlineContext {
  /** The record the outline is about. */
  focusedId: string;
  /** The collection's templates, in their order. */
  templates: TemplateDef[];
  /** An entity's template id; undefined for an entity the collection lacks. */
  templateOf: (entityId: string) => string | undefined;
  titleOf: (entityId: string) => string;
  /** `Reference.relationType` (a registry id or a dump name) as its registry
   *  id; undefined when the registry does not know it. */
  typeIdOf: (relationType: string) => string | undefined;
  /** The type as the panel prints it. */
  typeLabel: (relationType: string) => string;
  /** No relationship type: `no_label`, or a corpus's stand-in for none. */
  isUntyped: (relationType: string) => boolean;
  /** Another record's references, from its side (`referencesFor`): how a
   *  hub's members are read. For the focused record, its unfiltered set. */
  referencesOf: (entityId: string) => Reference[];
  /** Something on the other side of a link (`isContested`). */
  isContested?: (ref: Reference) => boolean;
  /** A type's name from the other end ("Succeeded by"), if the registry has
   *  one. */
  inverseLabel?: (relationType: string) => string | undefined;
  /** The type's name says nothing about the role ("Cites"). */
  isGeneric?: (relationType: string) => boolean;
  /** Whether the collection has this record. Without it every record is
   *  taken as known. */
  knows?: (entityId: string) => boolean;
  /** A record's relationship fields as its Metadata holds them. Without it
   *  (or for a record it returns nothing for), a field holds the references
   *  its type matches. */
  fieldsOf?: (entityId: string) => OutlineField[] | undefined;
  /** An untyped reference whose type the collection's import lost. */
  roleLost?: (ref: Reference) => boolean;
  /** The tooltip of the group those go in. */
  roleLostNote?: string;
}

/** One relationship field of a record, as its Metadata shows it. */
export interface OutlineField {
  /** Template property name. */
  name: string;
  /** Fields sharing a connection (`connectionKey`) are one group. */
  connectionKey?: string;
  label: string;
  /** Registry id of the field's type. */
  typeId?: string;
  /** The connected records, as Metadata lists them. */
  ids: string[];
  /** The field's stored labels, by id: what a record not in the collection
   *  is called. */
  labels?: Record<string, string>;
  /** `ids` is a capped slice of a larger set: the field's references of its
   *  type decide instead. */
  capped?: boolean;
  /** The template the field accepts, when it names one. */
  content?: string;
}

export type OutlineGroupKind = "field" | "listed" | "type" | "together" | "untyped" | "role-lost";

/** How a hub's centre was found, or `none`. */
export type HubRule = "field" | "stored-from" | "stored-to" | "none";

export interface HubResolution {
  id: string;
  /** Every record in the hub, the focused one included. */
  memberIds: string[];
  centreId?: string;
  rule: HubRule;
  /** Registry ids of the hub's edge types. */
  typeIds: string[];
}

export interface OutlineRow {
  key: string;
  /** The connected record. For a hub with no centre, its first member. */
  entityId: string;
  /** The focused record's references this row holds, from the filtered set. */
  refs: Reference[];
  /** The ones that reach `entityId` itself: what "N refs" counts. A hub's
   *  centre row also holds the references to its other members. */
  ownRefs: Reference[];
  verification?: Verification | "mixed";
  /** Sort weight: disputed 0, contested 1, the rest 2. */
  weight: number;
  /** Set when the row stands for a hub (a resolved centre the focused record
   *  is a member of, or a hub with no centre). */
  hub?: { id: string; rule: HubRule; centreId?: string; otherIds: string[] };
  /** Set when the record reaches the focused one only through hubs they are
   *  both members of: the centres of those hubs. It carries no reference. */
  via?: string[];
  /** In a generic group, which holds both ends: the row's links come from the
   *  other end (`incoming`) or run both ways. Unset when they all leave the
   *  focused record. */
  direction?: "incoming" | "both";
  /** A field's stored label for a record the collection does not have. */
  label?: string;
}

export interface OutlineSubGroup {
  templateId: string;
  label: string;
  rows: OutlineRow[];
}

export interface OutlineGroup {
  key: string;
  kind: OutlineGroupKind;
  /** "Offices held", "Succeeded by", "Casualty record". */
  label: string;
  /** Printed quietly after the label: "· via Event". */
  context?: string;
  /** The header's tooltip ("Role not recorded" says why). */
  note?: string;
  rows: OutlineRow[];
  /** Every reference in the group (the header's evidence mix and span). */
  refs: Reference[];
  /** Connected records in the group: rows, a centreless hub's members. */
  count: number;
  /** Set when the group merges incoming groups of several templates, or
   *  mixes templates and holds more than `SUBGROUP_THRESHOLD` rows. */
  subGroups?: OutlineSubGroup[];
  /** Another field that matched these references as well (the first in
   *  template order wins). Only without `fieldsOf`. */
  alsoMatched?: string[];
  /** References placed here only because the field matched the other way
   *  round. */
  againstDirection: number;
  /** A generic type's group (`isGeneric`): both ends, listed last. */
  generic?: boolean;
  /** A generic group's type read from the other end ("Cited by"), what its
   *  rows from the other end are. */
  inverse?: string;
  order: number[];
}

export interface OutlineResult {
  groups: OutlineGroup[];
  hubs: HubResolution[];
}

/** A group that mixes templates splits by template past this many rows. */
export const SUBGROUP_THRESHOLD = 12;

/** Generic types' groups sort after the specific types' ([2, …]) and before
 *  "Role not recorded" ([5]) and "Listed together with" ([6]). */
const GENERIC_ORDER = 2.5;

const FROM_OTHERS = "· from other records";
const NOT_IN_FIELD = "· not in the field";

const capitalise = (s: string) => (s ? s[0].toLocaleUpperCase() + s.slice(1) : s);

const relationshipFields = (t: TemplateDef | undefined): PropertyDef[] =>
  t ? t.properties.filter((p) => p.type === "relationship") : [];

/** A field accepts a record of `templateId` when it names no target template,
 *  or names that one. */
const accepts = (p: PropertyDef, templateId: string | undefined) => !p.content || p.content === templateId;

/** The hubs among `refs` with three or more members, each with its centre. */
export function resolveHubs(refs: Reference[], ctx: OutlineContext): Map<string, HubResolution> {
  const out = new Map<string, HubResolution>();
  const F = ctx.focusedId;
  const own = ctx.referencesOf(F);
  const targetsByHub = new Map<string, Set<string>>();
  for (const r of refs) {
    if (!r.hubId) continue;
    let set = targetsByHub.get(r.hubId);
    if (!set) targetsByHub.set(r.hubId, (set = new Set()));
    set.add(r.targetEntityId);
  }
  const tplById = new Map(ctx.templates.map((t) => [t.id, t]));
  for (const [hubId, targets] of targetsByHub) {
    // The hub's stored edges: the focused record's, and its targets'. Every
    // stored hub is a star (one record on every edge), so one hop out from
    // the focused record reaches all of it.
    const edges = new Map<string, { from: string; to: string; type: string }>();
    const read = (x: string, list: Reference[]) => {
      for (const r of list) {
        if (r.hubId !== hubId) continue;
        const from = r.direction === "incoming" ? r.targetEntityId : x;
        const to = r.direction === "incoming" ? x : r.targetEntityId;
        edges.set(`${from}>${to}>${r.relationType}`, { from, to, type: r.relationType });
      }
    };
    read(F, own);
    for (const t of targets) read(t, ctx.referencesOf(t));
    const members = new Set<string>();
    for (const e of edges.values()) {
      members.add(e.from);
      members.add(e.to);
    }
    if (members.size < 3) continue;
    const typeIds = [...new Set([...edges.values()].map((e) => ctx.typeIdOf(e.type)).filter((t): t is string => !!t))];
    const memberIds = [...members];
    // 1. Field ownership: the one member whose template declares a field of
    //    the hub's type that reaches another member.
    const owners = memberIds.filter((m) =>
      relationshipFields(tplById.get(ctx.templateOf(m) ?? "")).some(
        (p) =>
          !!p.relationType &&
          typeIds.includes(p.relationType) &&
          memberIds.some((n) => n !== m && accepts(p, ctx.templateOf(n))),
      ),
    );
    let centreId: string | undefined;
    let rule: HubRule = "none";
    if (owners.length === 1) {
      centreId = owners[0];
      rule = "field";
    } else {
      // 2. The stored shape: one record every edge leaves, or reaches.
      const all = [...edges.values()];
      const froms = new Set(all.map((e) => e.from));
      const tos = new Set(all.map((e) => e.to));
      if (froms.size === 1) {
        centreId = all[0].from;
        rule = "stored-from";
      } else if (tos.size === 1) {
        centreId = all[0].to;
        rule = "stored-to";
      }
    }
    out.set(hubId, { id: hubId, memberIds, centreId, rule, typeIds });
  }
  return out;
}

interface Placement {
  key: string;
  kind: OutlineGroupKind;
  label: string;
  context?: string;
  note?: string;
  order: number[];
  /** Type groups: the type's own name, so a type's outgoing and incoming
   *  groups sort together whatever the incoming one is called. */
  sortName?: string;
  alsoMatched?: string[];
  againstDirection?: boolean;
}

/** An incoming group: the field's (or the type's) name from the other end,
 *  else the source template with the field after it. Keyed by the name, so
 *  groups of one name merge across templates. */
function incomingPlacement(
  ctx: OutlineContext,
  rt: string,
  source: TemplateDef | undefined,
  via: string,
  order: number[],
  kind: OutlineGroupKind,
  sortName?: string,
): Placement {
  const inverse = ctx.inverseLabel?.(rt);
  const label = inverse ? capitalise(inverse) : (source?.name ?? capitalise(ctx.typeLabel(rt)));
  const context = inverse ? undefined : source ? `· via ${via}` : FROM_OTHERS;
  return { key: `in:${label}|${context ?? ""}`, kind, label, ...(context ? { context } : {}), order, ...(sortName ? { sortName } : {}) };
}

/** Where one reference goes, from the focused record's side. `ownFields`:
 *  the focused record's fields come from `fieldsOf`, so a reference its
 *  fields did not take is not placed under its template's field. */
function place(
  ref: Pick<Reference, "targetEntityId" | "relationType" | "direction" | "hubId">,
  ctx: OutlineContext,
  tplIndex: Map<string, number>,
  ownFields: boolean,
): Placement {
  const rt = ref.relationType;
  if (ctx.isUntyped(rt)) {
    if (ctx.roleLost?.(ref as Reference))
      return { key: "role-lost", kind: "role-lost", label: "Role not recorded", ...(ctx.roleLostNote ? { note: ctx.roleLostNote } : {}), order: [5] };
    // As a generic type's group: it says nothing about the role either.
    return { key: "untyped", kind: "untyped", label: "No relationship type", order: [GENERIC_ORDER, 1] };
  }
  const typeId = ctx.typeIdOf(rt);
  const fTpl = ctx.templateOf(ctx.focusedId);
  const tTpl = ctx.templateOf(ref.targetEntityId);
  const byId = (id: string | undefined) => ctx.templates.find((t) => t.id === id);
  const matching = (owner: string | undefined, other: string | undefined) =>
    typeId ? relationshipFields(byId(owner)).filter((p) => p.relationType === typeId && accepts(p, other)) : [];
  const own = matching(fTpl, tTpl);
  const theirs = matching(tTpl, fTpl);
  const ownPlacement = (against: boolean): Placement => {
    const fields = byId(fTpl)!.properties;
    return {
      key: `field:${own[0].name}`,
      kind: "field",
      label: own[0].label,
      order: [0, fields.indexOf(own[0])],
      ...(own.length > 1 ? { alsoMatched: own.slice(1).map((p) => p.label) } : {}),
      againstDirection: against,
    };
  };
  const theirPlacement = (against: boolean): Placement => {
    const t = byId(tTpl)!;
    return {
      ...incomingPlacement(ctx, rt, t, theirs[0].label, [1, t.id === fTpl ? -1 : (tplIndex.get(t.id) ?? 999), t.properties.indexOf(theirs[0])], "listed"),
      ...(theirs.length > 1 ? { alsoMatched: theirs.slice(1).map((p) => p.label) } : {}),
      againstDirection: against,
    };
  };
  const incoming = ref.direction === "incoming";
  const name = capitalise(ctx.typeLabel(rt));
  // A generic type: both ends in one group, after every specific one.
  const generic: Placement = { key: `generic:${rt}`, kind: "type", label: name, order: [GENERIC_ORDER, 0], sortName: name };
  const typeOut: Placement = { key: `type-out:${rt}`, kind: "type", label: name, order: [2, 0], sortName: name };
  if (ownFields) {
    if (incoming && theirs.length) return theirPlacement(false);
    // Stored the other way round (CEJIL's hub collapse picks a `from` per
    // hub; v1 relationships have no direction): the other end's field, unless
    // the focused template declares one of the type, whose holdings decide.
    if (!incoming && !own.length && theirs.length) return theirPlacement(true);
  } else {
    if (!incoming && own.length) return ownPlacement(false);
    if (incoming && theirs.length) return theirPlacement(false);
    if (own.length) return ownPlacement(true);
    if (theirs.length) return theirPlacement(true);
  }
  if (ctx.isGeneric?.(rt)) return generic;
  if (!incoming) return typeOut;
  // No field names it. With a name from the other end, that name; without
  // one, the type itself, "from other records", whatever their template.
  return incomingPlacement(ctx, rt, ctx.inverseLabel?.(rt) ? byId(tTpl) : undefined, name, [2, 1], "type", name);
}

function statusOf(refs: Reference[]): Verification | "mixed" | undefined {
  const rated = refs.filter((r) => r.verification);
  if (!rated.length) return undefined;
  return rated.every((r) => r.verification === rated[0].verification) ? rated[0].verification : "mixed";
}

/** Disputed first, then contested, then the rest alike (C2). */
function weightOf(refs: Reference[], ctx: OutlineContext): number {
  if (refs.some((r) => r.verification === "disputed")) return 0;
  if (ctx.isContested && refs.some(ctx.isContested)) return 1;
  return 2;
}

const cmp = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
};

/** The outline: `refs` (the panel's filtered set) in ordered groups.
 *  `fieldRows`: a field's records with no reference in `refs` still get their
 *  row (on when nothing is filtered out, so the field reads as in Metadata). */
export function outlineGroups(
  refs: Reference[],
  ctx: OutlineContext,
  opts: { sort?: "status" | "asc" | "desc"; fieldRows?: boolean } = {},
): OutlineResult {
  const F = ctx.focusedId;
  const tplIndex = new Map(ctx.templates.map((t, i) => [t.id, i]));
  const hubs = resolveHubs(refs, ctx);
  type Acc = Omit<Placement, "againstDirection"> & {
    rows: Map<string, OutlineRow>;
    refs: Reference[];
    againstDirection: number;
    /** Incoming placements merged in, by source template. */
    sources: Set<string>;
  };
  const groups = new Map<string, Acc>();
  const groupFor = (p: Placement): Acc => {
    let g = groups.get(p.key);
    if (!g) {
      const { againstDirection: _against, ...rest } = p;
      groups.set(p.key, (g = { ...rest, rows: new Map(), refs: [], againstDirection: 0, sources: new Set() }));
    } else if (cmp(p.order, g.order) < 0) {
      // One name from several fields and types: the first in order leads.
      g.order = p.order;
      g.kind = p.kind;
    }
    return g;
  };
  const rowIn = (p: Placement, rowKey: string, entityId: string, hub?: OutlineRow["hub"]): OutlineRow => {
    const g = groupFor(p);
    if (p.kind === "listed" || p.key.startsWith("in:")) g.sources.add(ctx.templateOf(entityId) ?? "");
    let row = g.rows.get(rowKey);
    if (!row) g.rows.set(rowKey, (row = { key: rowKey, entityId, refs: [], ownRefs: [], weight: 2, ...(hub ? { hub } : {}) }));
    return row;
  };
  const add = (p: Placement, row: OutlineRow, ref: Reference) => {
    const g = groups.get(p.key)!;
    g.refs.push(ref);
    if (p.againstDirection) g.againstDirection += 1;
    if (p.alsoMatched) g.alsoMatched = p.alsoMatched;
    row.refs.push(ref);
    if (ref.targetEntityId === row.entityId) row.ownRefs.push(ref);
  };

  // The focused record's fields as Metadata holds them: one group per
  // connection, its records first, then the references of its type to them.
  const fields = ctx.fieldsOf?.(F);
  const ownFields = !!fields;
  const fieldGroups: { p: Placement; typeIds: Set<string>; ids: Set<string>; capped: boolean; content: Set<string> }[] = [];
  const storedLabels = new Map<string, string>();
  if (fields) {
    const byKey = new Map<string, (typeof fieldGroups)[number]>();
    fields.forEach((f, i) => {
      const key = f.connectionKey ?? f.name;
      let fg = byKey.get(key);
      if (!fg) {
        fg = { p: { key: `field:${key}`, kind: "field", label: f.label, order: [0, i] }, typeIds: new Set(), ids: new Set(), capped: false, content: new Set() };
        byKey.set(key, fg);
        fieldGroups.push(fg);
      }
      if (f.typeId) fg.typeIds.add(f.typeId);
      for (const id of f.ids) fg.ids.add(id);
      for (const [id, l] of Object.entries(f.labels ?? {})) storedLabels.set(id, l);
      if (f.capped) fg.capped = true;
      fg.content.add(f.content ?? "");
    });
    if (opts.fieldRows !== false)
      for (const fg of fieldGroups) for (const id of fg.ids) rowIn(fg.p, `${fg.p.key}|${id}`, id);
  }
  const tplById = new Map(ctx.templates.map((t) => [t.id, t]));
  const fieldOf = (r: Reference) => {
    if (!fieldGroups.length || ctx.isUntyped(r.relationType)) return undefined;
    const typeId = ctx.typeIdOf(r.relationType);
    if (!typeId) return undefined;
    // An incoming reference the other end's field names is that field's
    // ("Succeeded by"), even to a record this field holds too: Oli succeeded
    // Deuba, and Deuba succeeded Oli.
    if (
      r.direction === "incoming" &&
      relationshipFields(tplById.get(ctx.templateOf(r.targetEntityId) ?? "")).some(
        (p) => p.relationType === typeId && accepts(p, ctx.templateOf(F)),
      )
    )
      return undefined;
    return fieldGroups.find(
      (fg) =>
        fg.typeIds.has(typeId) &&
        (fg.ids.has(r.targetEntityId) ||
          // A capped slice: the type and the accepted template decide.
          (fg.capped && [...fg.content].some((c) => !c || c === ctx.templateOf(r.targetEntityId)))),
    );
  };

  // The group a hub's centre row goes in: the typed reference to the centre
  // where the focused record has one, else the centre's own field for the
  // focused record's template (CEJIL stores a judge's link to the Sentencia
  // with no type and the Firmantes type on the judges), else the direct
  // reference however it is typed, else the hub's type read as incoming.
  const centrePlacement = (hub: HubResolution, viaRefs: Reference[]): Placement => {
    const direct = viaRefs.find((r) => r.targetEntityId === hub.centreId);
    const directPlacement = direct ? place(direct, ctx, tplIndex, ownFields) : undefined;
    if (directPlacement && directPlacement.kind !== "untyped" && directPlacement.kind !== "role-lost") return directPlacement;
    const cTpl = ctx.templates.find((t) => t.id === ctx.templateOf(hub.centreId!));
    const fTpl = ctx.templateOf(F);
    const field = relationshipFields(cTpl).find((p) => !!p.relationType && hub.typeIds.includes(p.relationType) && accepts(p, fTpl));
    if (cTpl && field) {
      // The field's type as the references name it (CEJIL: the dump name).
      const rt = viaRefs.find((r) => ctx.typeIdOf(r.relationType) === field.relationType)?.relationType ?? field.relationType!;
      return incomingPlacement(ctx, rt, cTpl, field.label, [1, cTpl.id === fTpl ? -1 : (tplIndex.get(cTpl.id) ?? 999), cTpl.properties.indexOf(field)], "listed");
    }
    if (directPlacement) return directPlacement;
    return place({ targetEntityId: hub.centreId!, relationType: viaRefs[0].relationType, direction: "incoming" }, ctx, tplIndex, ownFields);
  };

  const byHub = new Map<string, Reference[]>();
  /** Members of hubs the focused record is in, by the hubs' centres. Only a
   *  hub the centre's row holds a reference of in `refs` lists them: a
   *  sibling has no reference of its own, so the panel's filters and search
   *  reach it through that row's. */
  const siblings = new Map<string, string[]>();
  const listTogether = (hub: HubResolution) => {
    for (const s of hub.memberIds) {
      if (s === F || s === hub.centreId) continue;
      let via = siblings.get(s);
      if (!via) siblings.set(s, (via = []));
      if (!via.includes(hub.centreId!)) via.push(hub.centreId!);
    }
  };
  for (const r of refs) {
    const fg = fieldOf(r);
    const hub = r.hubId ? hubs.get(r.hubId) : undefined;
    if (fg) {
      add(fg.p, rowIn(fg.p, `${fg.p.key}|${r.targetEntityId}`, r.targetEntityId), r);
      // Its own field reaches the hub's centre (a recording's Captures):
      // the hub's other members are still listed with it.
      if (hub?.centreId && hub.centreId !== F) listTogether(hub);
      continue;
    }
    if (hub && hub.centreId !== F) {
      let list = byHub.get(hub.id);
      if (!list) byHub.set(hub.id, (list = []));
      list.push(r);
      continue;
    }
    const p = place(r, ctx, tplIndex, ownFields);
    add(p, rowIn(p, `${p.key}|${r.targetEntityId}`, r.targetEntityId), r);
  }
  for (const [hubId, list] of byHub) {
    const hub = hubs.get(hubId)!;
    const others = hub.memberIds.filter((m) => m !== F && m !== hub.centreId);
    if (hub.centreId) {
      const p = centrePlacement(hub, list);
      const row = rowIn(p, `${p.key}|${hub.centreId}`, hub.centreId, { id: hubId, rule: hub.rule, centreId: hub.centreId, otherIds: others });
      for (const r of list) add(p, row, r);
      listTogether(hub);
    } else {
      const p: Placement = { key: "together", kind: "together", label: "Listed together with", order: [6] };
      const row = rowIn(p, `together|${hubId}`, others[0], { id: hubId, rule: "none", otherIds: others });
      for (const r of list) add(p, row, r);
    }
  }

  // A hub's other members are listed with the focused record under the
  // hub's centre, as Uwazi lists them (every member of a hub shows in the
  // others' lists). The ones no reference reaches get a row saying so. A
  // record with a row of its own in the unfiltered outline (a link, a field's
  // record, a hub's centre) is never listed this way, whether the filters
  // show its row or hide it.
  if (siblings.size) {
    const own = ctx.referencesOf(F);
    // `refs` is a subset of the focused record's set: the same length is the
    // same set, and its hubs are resolved already.
    const allHubs = own.length === refs.length ? hubs : resolveHubs(own, ctx);
    const linked = new Set<string>();
    for (const fg of fieldGroups) for (const id of fg.ids) linked.add(id);
    for (const r of own) {
      // As the loop above places it: a hub's reference is its centre's row.
      const hub = !fieldOf(r) && r.hubId ? allHubs.get(r.hubId) : undefined;
      linked.add(hub?.centreId && hub.centreId !== F ? hub.centreId : r.targetEntityId);
    }
    const p: Placement = { key: "together", kind: "together", label: "Listed together with", order: [6] };
    for (const [s, via] of siblings) if (!linked.has(s)) rowIn(p, `sibling|${s}`, s).via = via;
  }

  // "Role not recorded" holds only the records no other group lists: the
  // rest are already named by a role elsewhere (CEJIL's documents are the
  // mechanism's documents as well).
  const lost = groups.get("role-lost");
  if (lost) {
    const elsewhere = new Set<string>();
    for (const g of groups.values())
      if (g !== lost)
        for (const row of g.rows.values()) {
          elsewhere.add(row.entityId);
          if (row.hub?.rule === "none") for (const id of row.hub.otherIds) elsewhere.add(id);
        }
    for (const [k, row] of lost.rows) if (elsewhere.has(row.entityId)) lost.rows.delete(k);
    if (lost.rows.size) lost.refs = [...lost.rows.values()].flatMap((r) => r.refs);
    else groups.delete("role-lost");
  }

  const titleCmp = (a: OutlineRow, b: OutlineRow) => ctx.titleOf(a.entityId).localeCompare(ctx.titleOf(b.entityId));
  const sortRows = (rows: OutlineRow[]) => {
    for (const row of rows) {
      row.verification = statusOf(row.refs);
      row.weight = weightOf(row.refs, ctx);
    }
    if (opts.sort === "asc") return rows.sort(titleCmp);
    if (opts.sort === "desc") return rows.sort((a, b) => titleCmp(b, a));
    return rows.sort((a, b) => a.weight - b.weight || b.ownRefs.length - a.ownRefs.length || titleCmp(a, b));
  };
  const fTpl = ctx.templateOf(F);
  const tplName = (id: string) => ctx.templates.find((t) => t.id === id)?.name ?? "Not in this collection";

  const out: (OutlineGroup & { sortName?: string; template?: string })[] = [...groups.values()].map((g) => {
    const isGeneric = g.key.startsWith("generic:") || g.key === "untyped";
    // A generic group reads by how much links each record, then its title.
    const rows = isGeneric && !opts.sort ? [...g.rows.values()] : sortRows([...g.rows.values()]);
    if (isGeneric && !opts.sort) {
      for (const row of rows) {
        row.verification = statusOf(row.refs);
        row.weight = weightOf(row.refs, ctx);
      }
      rows.sort((a, b) => b.ownRefs.length - a.ownRefs.length || titleCmp(a, b));
    } else if (isGeneric && opts.sort === "status") rows.sort((a, b) => b.ownRefs.length - a.ownRefs.length || titleCmp(a, b));
    const generic = isGeneric;
    const inverse = g.key.startsWith("generic:") ? ctx.inverseLabel?.(g.key.slice("generic:".length)) : undefined;
    for (const row of rows) if (ctx.knows && !ctx.knows(row.entityId) && storedLabels.has(row.entityId)) row.label = storedLabels.get(row.entityId);
    if (generic)
      for (const row of rows) {
        const ins = row.refs.filter((r) => r.direction === "incoming").length;
        if (ins) row.direction = ins === row.refs.length ? "incoming" : "both";
      }
    const count = g.kind === "together" ? new Set(rows.flatMap((r) => r.hub?.otherIds ?? [r.entityId])).size : rows.length;
    const tpls = new Set(rows.map((r) => ctx.templateOf(r.entityId) ?? ""));
    let subGroups: OutlineSubGroup[] | undefined;
    const merged = g.sources.size > 1;
    // A generic group is never split by template: it is one list to scan.
    if (!isGeneric && g.kind !== "together" && tpls.size > 1 && (merged || rows.length > SUBGROUP_THRESHOLD)) {
      const by = new Map<string, OutlineRow[]>();
      for (const r of rows) {
        const t = ctx.templateOf(r.entityId) ?? "";
        let list = by.get(t);
        if (!list) by.set(t, (list = []));
        list.push(r);
      }
      subGroups = [...by.entries()]
        .sort(([a], [b]) => (a === fTpl ? -1 : (tplIndex.get(a) ?? 999)) - (b === fTpl ? -1 : (tplIndex.get(b) ?? 999)))
        .map(([templateId, list]) => ({ templateId, label: tplName(templateId), rows: list }));
    }
    // The template a group is about, for telling two of one name apart: the
    // source of an incoming group, the focused record's for its own.
    const template = g.key.startsWith("in:") ? (g.sources.size === 1 ? [...g.sources][0] : undefined) : fTpl;
    return {
      key: g.key,
      kind: g.kind,
      label: g.label,
      ...(g.context ? { context: g.context } : {}),
      ...(g.note ? { note: g.note } : {}),
      rows,
      refs: g.refs,
      count,
      ...(subGroups ? { subGroups } : {}),
      ...(g.alsoMatched ? { alsoMatched: g.alsoMatched } : {}),
      againstDirection: g.againstDirection,
      ...(generic ? { generic } : {}),
      ...(inverse ? { inverse: capitalise(inverse) } : {}),
      order: g.order,
      ...(g.sortName ? { sortName: g.sortName } : {}),
      ...(template !== undefined ? { template } : {}),
    };
  });

  // Two groups of one name: a type group beside the field of that name holds
  // the references the field does not; any other pair gets its template.
  const fold = (x: string) => x.trim().toLocaleLowerCase();
  const fieldNames = new Set(out.filter((g) => g.kind === "field").map((g) => fold(g.label)));
  for (const g of out)
    if ((g.key.startsWith("type-out:") || g.key.startsWith("generic:")) && fieldNames.has(fold(g.label))) g.context = NOT_IN_FIELD;
  const nameOf = (g: OutlineGroup) => fold(`${g.label} ${g.context ?? ""}`);
  const seen = new Map<string, number>();
  for (const g of out) seen.set(nameOf(g), (seen.get(nameOf(g)) ?? 0) + 1);
  for (const g of out)
    if ((seen.get(nameOf(g)) ?? 0) > 1 && g.template !== undefined)
      g.context = `${g.context ? `${g.context} ` : ""}· ${tplName(g.template)}`;

  // Types by their own name, each outgoing group before its incoming one;
  // generic types the same, after them.
  // "No relationship type" after the generic types.
  out.sort((a, b) =>
    a.order[0] === 2 && b.order[0] === 2
      ? (a.sortName ?? a.label).localeCompare(b.sortName ?? b.label) || a.order[1] - b.order[1]
      : a.order[0] === GENERIC_ORDER && b.order[0] === GENERIC_ORDER
        ? a.order[1] - b.order[1] || (a.sortName ?? a.label).localeCompare(b.sortName ?? b.label)
        : cmp(a.order, b.order),
  );
  return {
    groups: out.map(({ sortName: _s, template: _t, ...g }) => g),
    hubs: [...hubs.values()],
  };
}
