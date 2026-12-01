import { chromium } from "playwright";
import { readFileSync } from "node:fs";
/** The outline's groups (src/utils/relationshipGroups.ts) on the collections'
 *  own data, read through the app's adapters in a running dev server:
 *  - Nepal, KP Sharma Oli: Member of, Offices held, Succeeded first; Succeeded
 *    2, "Listed as Succeeded in Person" 3, "Listed as Involved in Event" 26.
 *  - CEJIL, Rafael Nieto Navia: no other judge on any row (the Firmantes hubs
 *    resolve to their Sentencia or Resolución).
 *  - Sample, Case 11.137 (La Tablada): every field group above every
 *    text-reference type group.
 *  - Vegas, Volley 5: "Listed as Captures in Recording" one level, one row per
 *    recording (42) holding the 44 references.
 *  Then the view itself on Oli: the outline renders as a tree, arrow keys
 *  move through it, and axe finds no violation in it with two rows open.
 *  Usage: PORT=1435 node scripts/check-relationship-groups-data.mjs
 *  PW_EXECUTABLE: a Chromium already on the machine, when this Playwright's
 *  own build is not installed. */
const BASE = `http://localhost:${process.env.PORT || 5173}/`;
const AXE = readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const b = await chromium.launch(process.env.PW_EXECUTABLE ? { executablePath: process.env.PW_EXECUTABLE } : {});
let fails = 0;
const check = (where, ok, what) => {
  if (!ok) fails++;
  console.log(`${ok ? "ok  " : "FAIL"} ${where}: ${what}`);
};

/** Open the app, switch to `corpus`, find `title`, and return its outline
 *  (group label, context, rows as [title, template], reference count). */
async function outlineOf(page, corpus, title, { open = false } = {}) {
  return page.evaluate(
    async ({ corpus, title, open }) => {
      const urls = performance.getEntriesByType("resource").map((r) => r.name);
      // The app's own module instance (after an edit Vite serves it as `?t=…`).
      const imp = (path) => import(urls.filter((n) => new URL(n).pathname === path).pop() ?? path);
      const { getDefaultStore } = await import(urls.find((n) => /\/deps\/jotai\.js/.test(n)));
      const store = getDefaultStore();
      const ds = await imp("/src/atoms/dataSource.ts");
      const pv = await imp("/src/atoms/publishedView.ts");
      store.set(pv.entityDisplayModeAtom, "entity");
      store.set(ds.dataSourceAtom, corpus);
      const E = await imp("/src/data/entities.ts");
      const lists = {
        nepal: async () => (await imp("/src/data/nepal/adapt.ts")).nepalLibraryEntities(),
        vegas: async () => (await imp("/src/data/vegas/adapt.ts")).vegasLibraryEntities(),
        cejil: async () => (await imp("/src/data/cejil/adapt.ts")).cejilLibraryEntities(),
        mock: async () => E.entities,
      };
      let list = [];
      for (let i = 0; i < 60 && !list.length; i++) {
        await new Promise((r) => setTimeout(r, 500));
        list = await lists[corpus]();
      }
      const e = list.find((x) => x.title === title);
      if (!e) return null;
      const R = await imp("/src/atoms/references.ts");
      const C = await imp("/src/components/relationships/outlineContext.ts");
      const G = await imp("/src/utils/relationshipGroups.ts");
      const all = store.get(R.referencesAtom);
      const refs = R.referencesFor(e.id, all);
      const { groups } = G.outlineGroups(refs, C.outlineContextFor(e.id, all, refs));
      if (open) {
        const fe = await imp("/src/atoms/focusedEntity.ts");
        const f = await imp("/src/atoms/filters.ts");
        store.set(pv.entityTabRequestAtom, "relationships");
        store.set(fe.openEntityAtom, e.id);
        await new Promise((r) => setTimeout(r, 1000));
        store.set(f.relViewAtom, "outline");
      }
      return groups.map((g) => ({
        label: g.label,
        context: g.context ?? "",
        kind: g.kind,
        refs: g.refs.length,
        sub: !!g.subGroups,
        rows: g.rows.map((r) => [E.getEntity(r.entityId)?.title ?? r.entityId, E.getEntity(r.entityId)?.typeId ?? "", !!r.hub && r.hub.rule === "none"]),
      }));
    },
    { corpus, title, open },
  );
}

async function page() {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(BASE);
  await p.waitForTimeout(2500);
  return p;
}

{
  const p = await page();
  const g = await outlineOf(p, "nepal", "KP Sharma Oli", { open: true });
  const by = (label, context = "") => g.find((x) => x.label === label && x.context === context);
  check("Oli", g.slice(0, 3).map((x) => x.label).join(", ") === "Member of, Offices held, Succeeded", `first groups ${g.slice(0, 3).map((x) => x.label).join(", ")}`);
  check("Oli", by("Succeeded")?.rows.length === 2, `Succeeded ${by("Succeeded")?.rows.length}`);
  check("Oli", by("Listed as Succeeded", "in Person")?.rows.length === 3, `Listed as Succeeded in Person ${by("Listed as Succeeded", "in Person")?.rows.length}`);
  check("Oli", by("Listed as Involved", "in Event")?.rows.length === 26, `Listed as Involved in Event ${by("Listed as Involved", "in Event")?.rows.length}`);
  // The view: a tree, groups as level-1 items, no axe violation.
  await p.waitForSelector('[data-component="OutlineView"][role="tree"]');
  const level1 = await p.locator('[data-component="OutlineView"] > [role="treeitem"][aria-level="1"]').count();
  check("Oli view", level1 === g.length, `${level1} level-1 items for ${g.length} groups`);
  await p.locator('[data-component="OutlineView"] [role="treeitem"]').first().focus();
  await p.keyboard.press("ArrowDown");
  const second = await p.evaluate(() => document.activeElement?.getAttribute("aria-level"));
  check("Oli keys", second === "2", `ArrowDown from the first group lands on level ${second}`);
  // Axe with a row open: its references, hub members and second hop.
  await p.locator('[data-part="row"]:has-text("Office of the Prime Minister") [data-toggle-for]').click();
  await p.locator('[data-part="row"]:has-text("Cabinet meeting") [data-toggle-for]').click();
  await p.waitForSelector('[data-part="opened"]');
  await p.addScriptTag({ content: AXE });
  const violations = await p.evaluate(async () => {
    const r = await window.axe.run('[data-component="OutlineView"]');
    return r.violations.map((v) => `${v.id} (${v.nodes.length})`);
  });
  check("Oli axe", violations.length === 0, violations.join(", ") || "no violations");
  await p.context().close();
}
{
  const p = await page();
  const g = await outlineOf(p, "cejil", "Rafael Nieto Navia");
  const JUEZ = "58b2f3a35d59f31e1345b4b6";
  const peers = g.flatMap((x) => x.rows.filter(([, tpl]) => tpl === JUEZ).map(([t]) => `${x.label}: ${t}`));
  check("Nieto Navia", peers.length === 0, peers.length ? `judges on rows: ${peers.join("; ")}` : "no judge peers");
  await p.context().close();
}
{
  const p = await page();
  const g = await outlineOf(p, "mock", "Case 11.137 (La Tablada)");
  const lastField = g.map((x) => x.kind).lastIndexOf("field");
  const firstType = g.findIndex((x) => x.kind === "type");
  check("La Tablada", lastField >= 0 && firstType > lastField, `fields end at ${lastField}, types start at ${firstType}`);
  await p.context().close();
}
{
  const p = await page();
  const g = await outlineOf(p, "vegas", "Volley 5 · 22:09:47");
  const cap = g.find((x) => x.label === "Listed as Captures" && x.context === "in Recording");
  check("Volley 5", !!cap && cap.rows.length === 42 && cap.refs === 44 && !cap.sub && !cap.rows.some(([, , hub]) => hub), `captures ${cap?.rows.length} rows, ${cap?.refs} references`);
  await p.context().close();
}

await b.close();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
