import type { BatchRow, RelationPart } from "./batchGrid";

/** Batch entry's related rows (creation proposal step 6, option B).
 *
 *  A title a relationship cell names that matches no entity and no row of the
 *  batch becomes a row of its own on the target template's tab: title filled,
 *  marked new (`BatchRow.related`), reviewed like any row (its columns, its
 *  required marks, its "to fix"). One row per folded title, however many
 *  cells name it. Each naming row keeps a link per title to that row's key
 *  (`BatchRow.links`), so the dependency holds while the row is retitled or
 *  the rows move between tabs.
 *
 *  - Retitling the row re-points the cells that name it: their text follows.
 *  - Removing the row turns those cells to fix (`BatchRow.unmade`, "removed")
 *    until the reader uses an existing entity or adds the row back.
 *  - A cell that comes to name an existing entity (Use, a twin chosen) no
 *    longer names the row; a row nothing names goes, unless the reader put
 *    more than its title in it (then it stays as the reader's own row).
 *  - Related rows count toward the batch's rows: with no room left, the cell
 *    is to fix (`unmade`, "full") until there is.
 *
 *  Pure, and free of the app's modules, so `scripts/check-related-rows.ts`
 *  runs it under node: the grid hands in its resolver and its row maker. */

const TITLE = "title";

/** A batch row a relationship cell may name, as `GridLookups.rowTargets`
 *  lists them. */
export interface RowTarget {
  key: string;
  fold: string;
  n: number;
  related?: boolean;
}

/** The related row a title in a cell names: the one the naming row's link
 *  holds (by key, whatever its title is now), else the related row of the
 *  target template with that title. */
export function relatedRowFor(row: BatchRow, colId: string, fold: string, targets: readonly RowTarget[]): RowTarget | undefined {
  const linked = row.links?.[colId]?.[fold];
  return (linked ? targets.find((t) => t.key === linked && t.related) : undefined) ?? targets.find((t) => t.related && t.fold === fold && t.key !== row.key);
}

export interface RelatedSyncInput {
  rows: BatchRow[];
  tabs: string[];
  /** A template's relationship columns. */
  relationCols: (typeId: string) => { id: string; targetTypeId: string }[];
  /** A cell's titles as they resolve now (`relationParts`); undefined for a
   *  row with nothing in it. */
  parts: (row: BatchRow, colId: string) => RelationPart[] | undefined;
  /** The titles a cell holds (`relationTitles`). */
  titles: (row: BatchRow, colId: string) => string[];
  fold: (text: string) => string;
  /** How many rows a batch holds. */
  max: number;
  make: (typeId: string, title: string) => BatchRow;
}

export interface RelatedSync {
  rows: BatchRow[];
  tabs: string[];
}

type Links = Record<string, Record<string, string>>;
type Unmade = NonNullable<BatchRow["unmade"]>;

const holds = (r: BatchRow) => !!r.doc || !!r.files?.length || Object.values(r.cells).some((v) => v.trim());
/** Nothing in the row but its title: dropping it loses nothing typed. */
const titleOnly = (r: BatchRow) => !r.doc && !r.files?.length && Object.entries(r.cells).every(([k, v]) => k === TITLE || !v.trim());
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const without = <T>(m: Record<string, T>, k: string) => Object.fromEntries(Object.entries(m).filter(([x]) => x !== k));
const linkedKeys = (r: BatchRow) => Object.values(r.links ?? {}).flatMap((m) => Object.values(m));

/** One step toward the rows the cells name: re-point retitled rows first;
 *  else add the rows titles lack, set every naming row's links and marks,
 *  and drop rows nothing names. Null when the rows already agree; the grid
 *  runs it again after each change until then. */
export function syncRelatedRows({ rows, tabs, relationCols, parts, titles, fold, max, make }: RelatedSyncInput): RelatedSync | null {
  // 1. A related row retitled: the cells that name it follow, and accept
  //    the new title as new (it was typed for a row the reader knows is new).
  const byKey = new Map(rows.map((r) => [r.key, r]));
  let moved = false;
  const repointed = rows.map((r) => {
    let next = r;
    for (const [colId, m] of Object.entries(r.links ?? {}))
      for (const [f, key] of Object.entries(m)) {
        const t = byKey.get(key);
        const title = (t?.cells[TITLE] ?? "").trim();
        const tf = fold(title);
        if (!t?.related || !tf || tf === f) continue;
        const list = titles(next, colId);
        if (!list.some((x) => fold(x) === f)) continue;
        const out = list.map((x) => (fold(x) === f ? title : x));
        next = {
          ...next,
          cells: { ...next.cells, [colId]: out.join("; ") },
          links: { ...next.links, [colId]: { ...without(next.links?.[colId] ?? {}, f), [tf]: key } },
          asNew: { ...next.asNew, [colId]: [...new Set([...(next.asNew?.[colId] ?? []), tf])] },
          ...(next.titles?.[colId] ? { titles: { ...next.titles, [colId]: out } } : {}),
        };
      }
    if (next !== r) moved = true;
    return next;
  });
  if (moved) return { rows: repointed, tabs };

  // 2. What every cell names.
  const named = new Set<string>();
  const linksOf = new Map<string, Links>();
  const link = (rowKey: string, colId: string, f: string, to: string) => {
    const l = linksOf.get(rowKey) ?? {};
    l[colId] = { ...l[colId], [f]: to };
    linksOf.set(rowKey, l);
  };
  const wants = new Map<string, { typeId: string; title: string; namers: { key: string; colId: string; f: string }[] }>();
  for (const r of rows)
    for (const c of relationCols(r.typeId)) {
      for (const p of parts(r, c.id) ?? []) {
        const f = fold(p.text);
        if (!f) continue;
        if (p.rowKey && p.made) {
          named.add(p.rowKey);
          link(r.key, c.id, f, p.rowKey);
        } else if (p.isNew && r.unmade?.[c.id]?.[f] !== "removed") {
          const k = `${c.targetTypeId}|${f}`;
          const w = wants.get(k) ?? { typeId: c.targetTypeId, title: p.text.trim(), namers: [] };
          w.namers.push({ key: r.key, colId: c.id, f });
          wants.set(k, w);
        }
      }
    }

  // 3. A row per title that lacks one, after its tab's last row that holds
  //    anything. Empty rows give way when the batch is full.
  let out = rows.slice();
  let nextTabs = tabs;
  const full = new Map<string, Unmade>();
  for (const w of wants.values()) {
    if (out.length >= max) {
      let at = -1;
      for (let i = out.length - 1; i >= 0 && at < 0; i--) if (!out[i].related && !holds(out[i])) at = i;
      if (at >= 0) out.splice(at, 1);
    }
    if (out.length >= max) {
      for (const n of w.namers) {
        const u = full.get(n.key) ?? {};
        u[n.colId] = { ...u[n.colId], [n.f]: "full" };
        full.set(n.key, u);
      }
      continue;
    }
    const row: BatchRow = { ...make(w.typeId, w.title), related: true };
    let last = -1;
    out.forEach((r, i) => {
      if (r.typeId === w.typeId && holds(r)) last = i;
    });
    if (last < 0) out.push(row);
    else out.splice(last + 1, 0, row);
    named.add(row.key);
    for (const n of w.namers) link(n.key, n.colId, n.f, row.key);
    if (!nextTabs.includes(w.typeId)) nextTabs = [...nextTabs, w.typeId];
  }

  // 4. Each row's links and marks; a related row nothing names goes.
  let changed = out.length !== rows.length || nextTabs !== tabs;
  out = out.flatMap((r) => {
    if (r.related && !named.has(r.key)) {
      changed = true;
      if (titleOnly(r)) return [];
      const kept = { ...r };
      delete kept.related;
      return [kept];
    }
    const links = linksOf.get(r.key);
    let unmade: Unmade | undefined;
    for (const [colId, m] of Object.entries(r.unmade ?? {})) {
      const have = new Set(titles(r, colId).map(fold));
      for (const [f, why] of Object.entries(m))
        if (why === "removed" && have.has(f)) {
          unmade ??= {};
          unmade[colId] = { ...unmade[colId], [f]: why };
        }
    }
    for (const [colId, m] of Object.entries(full.get(r.key) ?? {})) {
      unmade ??= {};
      unmade[colId] = { ...unmade[colId], ...m };
    }
    if (same(links, r.links) && same(unmade, r.unmade)) return [r];
    changed = true;
    const next = { ...r };
    if (links) next.links = links;
    else delete next.links;
    if (unmade) next.unmade = unmade;
    else delete next.unmade;
    return [next];
  });
  return changed ? { rows: out, tabs: nextTabs } : null;
}

/** Remove rows. A related row removed turns the cells that named it to fix:
 *  each naming row marks the title "removed", which only Undo (the grid's
 *  history), "Add its row back" or another title clears. */
export function removeBatchRows(rows: BatchRow[], keys: ReadonlySet<string>): BatchRow[] {
  const gone = new Set(rows.filter((r) => keys.has(r.key) && r.related).map((r) => r.key));
  return rows
    .filter((r) => !keys.has(r.key))
    .map((r) => {
      if (!gone.size || !linkedKeys(r).some((k) => gone.has(k))) return r;
      const links: Links = {};
      const unmade: Unmade = { ...r.unmade };
      for (const [colId, m] of Object.entries(r.links ?? {}))
        for (const [f, k] of Object.entries(m)) {
          if (gone.has(k)) unmade[colId] = { ...unmade[colId], [f]: "removed" };
          else links[colId] = { ...links[colId], [f]: k };
        }
      const next = { ...r, unmade };
      if (Object.keys(links).length) next.links = links;
      else delete next.links;
      return next;
    });
}

/** How many cells a removal turns to fix: the naming rows' titles that
 *  linked to a related row among `keys`. */
export function cellsNaming(rows: BatchRow[], keys: ReadonlySet<string>): number {
  const gone = new Set(rows.filter((r) => keys.has(r.key) && r.related).map((r) => r.key));
  if (!gone.size) return 0;
  return rows.filter((r) => !keys.has(r.key)).reduce((n, r) => n + Object.values(r.links ?? {}).filter((m) => Object.values(m).some((k) => gone.has(k))).length, 0);
}

/** The order rows are written in: related rows first (one a related row
 *  names before that one), then the rest in the grid's order. */
export function relatedFirst<T extends { row: BatchRow }>(go: T[]): T[] {
  const rel = go.filter((g) => g.row.related);
  const byKey = new Map(rel.map((g) => [g.row.key, g]));
  const placed = new Set<string>();
  const ordered: T[] = [];
  const visit = (g: T, path: Set<string>) => {
    if (placed.has(g.row.key) || path.has(g.row.key)) return;
    path.add(g.row.key);
    for (const k of linkedKeys(g.row)) {
      const dep = byKey.get(k);
      if (dep) visit(dep, path);
    }
    placed.add(g.row.key);
    ordered.push(g);
  };
  for (const g of rel) visit(g, new Set());
  return [...ordered, ...go.filter((g) => !g.row.related)];
}
