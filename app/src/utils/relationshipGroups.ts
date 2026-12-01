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
 *   1. the focused record's relationship fields, in template order, by label;
 *   2. "Listed as <field> in <template>": another template's field holds the
 *      focused record (its own template first, then template order);
 *   3. types no field declares: outgoing by the type's name, incoming as
 *      "<type> · from other records" (by name, outgoing first);
 *   4. "Listed together with": hubs whose centre cannot be resolved;
 *   5. "Without a relationship type".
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
}

export type OutlineGroupKind = "field" | "listed" | "type" | "together" | "untyped";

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
}

export interface OutlineSubGroup {
  templateId: string;
  label: string;
  rows: OutlineRow[];
}

export interface OutlineGroup {
  key: string;
  kind: OutlineGroupKind;
  /** "Offices held", "Listed as Succeeded", "Cites · from other records". */
  label: string;
  /** "in Person": the template of a "Listed as" group, printed quietly. */
  context?: string;
  rows: OutlineRow[];
  /** Every reference in the group (the header's evidence mix and span). */
  refs: Reference[];
  /** Connected records in the group: rows, a centreless hub's members. */
  count: number;
  /** Set when the group mixes templates and holds more than
   *  `SUBGROUP_THRESHOLD` rows. */
  subGroups?: OutlineSubGroup[];
  /** Another field that matched these references as well (the first in
   *  template order wins). */
  alsoMatched?: string[];
  /** References placed here only because the field matched the other way
   *  round (an incoming reference under the focused template's own field). */
  againstDirection: number;
  order: number[];
}

export interface OutlineResult {
  groups: OutlineGroup[];
  hubs: HubResolution[];
}

/** A group that mixes templates splits by template past this many rows. */
export const SUBGROUP_THRESHOLD = 12;

const FROM_OTHERS = " · from other records";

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
  order: number[];
  alsoMatched?: string[];
  againstDirection?: boolean;
}

/** Where one reference goes, from the focused record's side. */
function place(
  ref: { targetEntityId: string; relationType: string; direction?: "outgoing" | "incoming" },
  ctx: OutlineContext,
  tplIndex: Map<string, number>,
): Placement {
  const rt = ref.relationType;
  if (ctx.isUntyped(rt)) return { key: "untyped", kind: "untyped", label: "Without a relationship type", order: [4] };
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
      key: `listed:${t.id}:${theirs[0].name}`,
      kind: "listed",
      label: `Listed as ${theirs[0].label}`,
      context: `in ${t.name}`,
      // The focused record's own template first, then the collection's order.
      order: [1, t.id === fTpl ? -1 : (tplIndex.get(t.id) ?? 999), t.properties.indexOf(theirs[0])],
      ...(theirs.length > 1 ? { alsoMatched: theirs.slice(1).map((p) => p.label) } : {}),
      againstDirection: against,
    };
  };
  const incoming = ref.direction === "incoming";
  if (!incoming && own.length) return ownPlacement(false);
  if (incoming && theirs.length) return theirPlacement(false);
  // The stored direction disagrees with the field (CEJIL's hub collapse picks
  // a `from` per hub; v1 relationships have no direction).
  if (own.length) return ownPlacement(true);
  if (theirs.length) return theirPlacement(true);
  const name = capitalise(ctx.typeLabel(rt));
  return incoming
    ? { key: `type-in:${rt}`, kind: "type", label: `${name}${FROM_OTHERS}`, order: [2, 0, 1] }
    : { key: `type-out:${rt}`, kind: "type", label: name, order: [2, 0, 0] };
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

/** The outline: `refs` (the panel's filtered set) in ordered groups. */
export function outlineGroups(
  refs: Reference[],
  ctx: OutlineContext,
  opts: { sort?: "status" | "asc" | "desc" } = {},
): OutlineResult {
  const F = ctx.focusedId;
  const tplIndex = new Map(ctx.templates.map((t, i) => [t.id, i]));
  const hubs = resolveHubs(refs, ctx);
  type Acc = Omit<Placement, "againstDirection"> & { rows: Map<string, OutlineRow>; refs: Reference[]; againstDirection: number };
  const groups = new Map<string, Acc>();
  const rowIn = (p: Placement, rowKey: string, entityId: string, hub?: OutlineRow["hub"]): OutlineRow => {
    let g = groups.get(p.key);
    if (!g) {
      const { againstDirection: _against, ...rest } = p;
      groups.set(p.key, (g = { ...rest, rows: new Map(), refs: [], againstDirection: 0 }));
    }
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

  // The group a hub's centre row goes in: the typed reference to the centre
  // where the focused record has one, else the centre's own field for the
  // focused record's template (CEJIL stores a judge's link to the Sentencia
  // with no type and the Firmantes type on the judges), else the direct
  // reference however it is typed, else the hub's type read as incoming.
  const centrePlacement = (hub: HubResolution, viaRefs: Reference[]): Placement => {
    const direct = viaRefs.find((r) => r.targetEntityId === hub.centreId);
    const directPlacement = direct ? place(direct, ctx, tplIndex) : undefined;
    if (directPlacement && directPlacement.kind !== "untyped") return directPlacement;
    const cTpl = ctx.templates.find((t) => t.id === ctx.templateOf(hub.centreId!));
    const fTpl = ctx.templateOf(F);
    const field = relationshipFields(cTpl).find((p) => !!p.relationType && hub.typeIds.includes(p.relationType) && accepts(p, fTpl));
    if (cTpl && field)
      return {
        key: `listed:${cTpl.id}:${field.name}`,
        kind: "listed",
        label: `Listed as ${field.label}`,
        context: `in ${cTpl.name}`,
        order: [1, cTpl.id === fTpl ? -1 : (tplIndex.get(cTpl.id) ?? 999), cTpl.properties.indexOf(field)],
      };
    if (directPlacement) return directPlacement;
    return place({ targetEntityId: hub.centreId!, relationType: viaRefs[0].relationType, direction: "incoming" }, ctx, tplIndex);
  };

  const byHub = new Map<string, Reference[]>();
  for (const r of refs) {
    const hub = r.hubId ? hubs.get(r.hubId) : undefined;
    if (hub && hub.centreId !== F) {
      let list = byHub.get(hub.id);
      if (!list) byHub.set(hub.id, (list = []));
      list.push(r);
      continue;
    }
    const p = place(r, ctx, tplIndex);
    add(p, rowIn(p, `${p.key}|${r.targetEntityId}`, r.targetEntityId), r);
  }
  for (const [hubId, list] of byHub) {
    const hub = hubs.get(hubId)!;
    const others = hub.memberIds.filter((m) => m !== F && m !== hub.centreId);
    if (hub.centreId) {
      const p = centrePlacement(hub, list);
      const row = rowIn(p, `${p.key}|${hub.centreId}`, hub.centreId, { id: hubId, rule: hub.rule, centreId: hub.centreId, otherIds: others });
      for (const r of list) add(p, row, r);
    } else {
      const p: Placement = { key: "together", kind: "together", label: "Listed together with", order: [3] };
      const row = rowIn(p, `together|${hubId}`, others[0], { id: hubId, rule: "none", otherIds: others });
      for (const r of list) add(p, row, r);
    }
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

  const out: OutlineGroup[] = [...groups.values()].map((g) => {
    const rows = sortRows([...g.rows.values()]);
    const count = g.kind === "together" ? new Set(rows.flatMap((r) => r.hub?.otherIds ?? [r.entityId])).size : rows.length;
    const tpls = new Set(rows.map((r) => ctx.templateOf(r.entityId) ?? ""));
    let subGroups: OutlineSubGroup[] | undefined;
    if (g.kind !== "together" && tpls.size > 1 && rows.length > SUBGROUP_THRESHOLD) {
      const by = new Map<string, OutlineRow[]>();
      for (const r of rows) {
        const t = ctx.templateOf(r.entityId) ?? "";
        let list = by.get(t);
        if (!list) by.set(t, (list = []));
        list.push(r);
      }
      subGroups = [...by.entries()]
        .sort(([a], [b]) => (tplIndex.get(a) ?? 999) - (tplIndex.get(b) ?? 999))
        .map(([templateId, list]) => ({
          templateId,
          label: ctx.templates.find((t) => t.id === templateId)?.name ?? "Not in this collection",
          rows: list,
        }));
    }
    return {
      key: g.key,
      kind: g.kind,
      label: g.label,
      ...(g.context ? { context: g.context } : {}),
      rows,
      refs: g.refs,
      count,
      ...(subGroups ? { subGroups } : {}),
      ...(g.alsoMatched ? { alsoMatched: g.alsoMatched } : {}),
      againstDirection: g.againstDirection,
      order: g.order,
    };
  });
  // Types by name, each outgoing group before its incoming one.
  const baseName = (g: OutlineGroup) => g.label.replace(FROM_OTHERS, "");
  out.sort((a, b) =>
    a.kind === "type" && b.kind === "type"
      ? baseName(a).localeCompare(baseName(b)) || a.order[2] - b.order[2]
      : cmp(a.order, b.order),
  );
  return { groups: out, hubs: [...hubs.values()] };
}
