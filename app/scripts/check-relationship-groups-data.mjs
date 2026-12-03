import { chromium } from "playwright";
import { readFileSync } from "node:fs";
/** The outline's groups (src/utils/relationshipGroups.ts) on the collections'
 *  own data, read through the app's adapters in a running dev server:
 *  - Nepal, KP Sharma Oli: Member of, Offices held, Succeeded first, each
 *    holding what Metadata holds; Succeeded 2, "Succeeded by" 3 (the type's
 *    name from the other end, N1), "Involved in" 26.
 *  - Nepal, Police fire on protesters: "Casualties" 50; "Subject of" (Claim)
 *    and "Targeted by" (Official action) no longer share a word.
 *  - CEJIL, Rafael Nieto Navia: no other judge on any row (the Firmantes hubs
 *    resolve to their Sentencia or Resolución), and "Firmó" is one group with
 *    a sub-group per template (N2).
 *  - CEJIL, Corte IDH: the Mecanismo links of five templates are one group
 *    ("Documentos de este mecanismo", N2); the links whose role the import
 *    lost are last, "Role not recorded" (N4), 1,066 records no other group
 *    lists (R1). In the view, sub-groups past the first two open closed
 *    (R7) and Expand all opens them, a sub-group header prints its date
 *    range over the rows' date column, and on Argentina's second hop "+N"
 *    follows the last title (R5).
 *  - Sample, Case 11.137 (La Tablada): People involved, Rights invoked and
 *    Related cases hold exactly Metadata's records (N3), Role is no group of
 *    its own, and every field group is above every type group. Cites,
 *    Mentions, Refers to and Relates to are generic (R2): one group each,
 *    both ends, after every specific group, rows from the other end marked,
 *    never split by template; "No relationship type" follows them, generic
 *    too (iteration 4).
 *  - Vegas, Volley 5: "Captured in" one level, one row per recording (42)
 *    holding the 44 references. In the view, a row whose title carries its
 *    time prints no time (R4).
 *  - Phones, Nieto Navia: a long row title wraps to two lines (R6).
 *  - All six: no group is called "Listed as …", no two print one name, and
 *    "Role not recorded" lists no record another group lists (R1).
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
/** `inverse`: the Display menu's "Group names" (true: from the other end;
 *  omitted: the collection's default). */
async function outlineOf(page, corpus, title, { open = false, inverse = null } = {}) {
  return page.evaluate(
    async ({ corpus, title, open, inverse }) => {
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
      const { groups } = G.outlineGroups(refs, C.outlineContextFor(e.id, all, refs, inverse));
      const P = await imp("/src/data/entityProfiles.ts");
      const L = await imp("/src/atoms/language.ts");
      // Metadata's relationship fields: label → connected ids.
      const metadata = Object.fromEntries(
        P.getEntityProfile(e.id).metadata[store.get(L.languageAtom)]
          .filter((f) => f.type === "relationship")
          .map((f) => [f.label, f.connectedEntityIds]),
      );
      if (open) {
        const fe = await imp("/src/atoms/focusedEntity.ts");
        const f = await imp("/src/atoms/filters.ts");
        store.set(pv.entityTabRequestAtom, "relationships");
        store.set(fe.openEntityAtom, e.id);
        await new Promise((r) => setTimeout(r, 1000));
        store.set(f.relOutlineInverseNamesAtom, inverse);
        store.set(f.relViewAtom, "outline");
      }
      const out = groups.map((g) => ({
        label: g.label,
        context: g.context ?? "",
        kind: g.kind,
        refs: g.refs.length,
        sub: g.subGroups ? g.subGroups.map((x) => [x.label, x.rows.length]) : null,
        ids: g.rows.map((r) => r.entityId),
        rows: g.rows.map((r) => [E.getEntity(r.entityId)?.title ?? r.entityId, E.getEntity(r.entityId)?.typeId ?? "", !!r.hub && r.hub.rule === "none"]),
        generic: !!g.generic,
        marked: g.rows.filter((r) => r.direction).length,
      }));
      return { groups: out, metadata };
    },
    { corpus, title, open, inverse },
  );
}

async function page(phone = false) {
  const ctx = await b.newContext(
    phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } },
  );
  const p = await ctx.newPage();
  await p.goto(BASE);
  await p.waitForTimeout(2500);
  return p;
}

/** Checks every record shares: N1's naming, one name per group. */
function common(where, g) {
  const listed = g.filter((x) => x.label.startsWith("Listed as"));
  check(where, listed.length === 0, listed.length ? `"Listed as" groups: ${listed.map((x) => x.label).join(", ")}` : `no "Listed as" group`);
  const names = g.map((x) => `${x.label} ${x.context}`.trim().toLowerCase());
  const dup = names.filter((n, i) => names.indexOf(n) !== i);
  check(where, dup.length === 0, dup.length ? `two groups named ${dup.join(", ")}` : "every group name is unique");
  const lost = g.find((x) => x.kind === "role-lost");
  const elsewhere = new Set(g.filter((x) => x !== lost).flatMap((x) => x.ids));
  const twice = lost ? lost.ids.filter((id) => elsewhere.has(id)) : [];
  check(where, twice.length === 0 && (!lost || lost.ids.length > 0), lost ? `Role not recorded: ${lost.ids.length} records, ${twice.length} listed elsewhere too` : "no Role not recorded group");
}
/** N3: the group holds exactly the records Metadata's field holds. */
function parity(where, g, metadata, label) {
  const group = g.find((x) => x.kind === "field" && x.label === label);
  const want = [...new Set(metadata[label] ?? [])].sort().join(",");
  const got = [...(group?.ids ?? [])].sort().join(",");
  check(where, !!group && got === want, `${label}: ${group?.ids.length ?? 0} rows, Metadata ${metadata[label]?.length ?? 0}${got === want ? "" : ` (differs: ${got} vs ${want})`}`);
}

{
  const p = await page();
  const { groups: g, metadata } = await outlineOf(p, "nepal", "KP Sharma Oli", { open: true });
  const by = (label, context = "") => g.find((x) => x.label === label && x.context === context);
  common("Oli", g);
  check("Oli", g.slice(0, 3).map((x) => x.label).join(", ") === "Member of, Offices held, Succeeded", `first groups ${g.slice(0, 3).map((x) => x.label).join(", ")}`);
  for (const f of ["Member of", "Offices held", "Succeeded"]) parity("Oli", g, metadata, f);
  check("Oli", by("Succeeded")?.rows.length === 2, `Succeeded ${by("Succeeded")?.rows.length}`);
  check("Oli", by("Succeeded by")?.rows.length === 3, `Succeeded by ${by("Succeeded by")?.rows.length}`);
  check("Oli", by("Involved in")?.rows.length === 26, `Involved in ${by("Involved in")?.rows.length}`);
  // The view: a tree, groups as level-1 items, no axe violation.
  await p.waitForSelector('[data-component="OutlineView"][role="tree"]');
  const level1 = await p.locator('[data-component="OutlineView"] > [role="treeitem"][aria-level="1"]').count();
  check("Oli view", level1 === g.length, `${level1} level-1 items for ${g.length} groups`);
  await p.locator('[data-component="OutlineView"] [role="treeitem"]').first().focus();
  await p.keyboard.press("ArrowDown");
  const second = await p.evaluate(() => document.activeElement?.getAttribute("aria-level"));
  check("Oli keys", second === "2", `ArrowDown from the first group lands on level ${second}`);
  // Iteration 5: at 1440 the main tab's pane is wide enough for columns, and
  // every row's cells start where the header's do.
  const cols = await p.locator("[data-part=outline]").getAttribute("data-columns");
  // Iteration 6: the columns that fit, by priority. At 53rem Nepal keeps
  // its properties and sources and has no room for the template.
  check("Oli columns", cols === "props when refs status sources", `columns: ${cols}`);
  // The header row stays at the scroller's top.
  const stuck = await p.evaluate(async () => {
    const o = document.querySelector("[data-part=outline]");
    let s = o.parentElement;
    while (s && !/auto|scroll/.test(getComputedStyle(s).overflowY)) s = s.parentElement;
    s.scrollTop = 900;
    await new Promise((r) => requestAnimationFrame(() => r()));
    const d = Math.round(o.querySelector("[data-part=columns]").getBoundingClientRect().top - s.getBoundingClientRect().top);
    s.scrollTop = 0;
    return d;
  });
  check("Oli columns", stuck === 0, `scrolled 900 px, the column header sits ${stuck} px from the scroller's top`);
  // Hub siblings: the last group, closed until opened; listed together
  // under the hub's centre, with no cells.
  const together = await p.evaluate(() => {
    const groups = [...document.querySelectorAll('[data-part=outline] [role=treeitem][aria-level="1"]')];
    const i = groups.findIndex((li) => li.getAttribute("aria-label")?.startsWith("Listed together with"));
    return { last: i === groups.length - 1, closed: groups[i]?.getAttribute("aria-expanded") === "false" };
  });
  check("Oli hub siblings", together.last && together.closed, `"Listed together with" is ${together.last ? "" : "not "}the last group and opens ${together.closed ? "closed" : "open"}`);
  await p.evaluate(() => {
    const g = [...document.querySelectorAll('[data-part=outline] [role=treeitem][aria-level="1"]')].find((li) => li.getAttribute("aria-label")?.startsWith("Listed together with"));
    g?.querySelector(":scope > [data-part=group-header]")?.click();
  });
  await p.waitForTimeout(300);
  const sib = await p.evaluate(() => {
    const g = [...document.querySelectorAll('[data-part=outline] [role=treeitem][aria-level="1"]')].find((li) => li.getAttribute("aria-label")?.startsWith("Listed together with"));
    const rows = g ? [...g.querySelectorAll("[data-part=row]")] : [];
    return { rows: rows.length, via: rows.filter((r) => /^under /.test(r.querySelector("[data-part=row-via]")?.textContent ?? "")).length, status: rows.filter((r) => r.querySelector("[data-status]")).length };
  });
  check("Oli hub siblings", sib.rows > 0 && sib.via === sib.rows && sib.status === 0, `${sib.rows} rows, ${sib.via} say "under <centre>", ${sib.status} carry a status`);
  const lefts = await p.evaluate(() => {
    const of = (el) => [...el.querySelectorAll("[data-col=status]")].filter((c) => c.getBoundingClientRect().width > 0).map((c) => Math.round(c.getBoundingClientRect().left));
    const out = new Set(of(document.querySelector("[data-part=outline]")));
    return [...out];
  });
  check("Oli columns", lefts.length === 1, `the Evidence cells start at ${lefts.join(", ")} px`);
  // A mixed status says its mix, in a cell of one width.
  const mixed = await p.locator('[data-part="row"]:has([data-part="row-title"]:has-text("Office of the Prime Minister")) [data-status="mixed"]').first().innerText();
  check("Oli columns", /2 single/.test(mixed) && /1 disputed/.test(mixed) && !/Mixed/.test(mixed), `mixed status reads "${mixed.replace(/\s+/g, " ")}"`);
  // Axe with a row open: its references, hub members and second hop.
  await p.locator('[data-part="row"]:has([data-part="row-title"]:has-text("Office of the Prime Minister")) [data-toggle-for]').click();
  await p.locator('[data-part="row"]:has([data-part="row-title"]:has-text("Cabinet meeting")) [data-toggle-for]').first().click();
  await p.waitForSelector('[data-part="opened"]');
  // The opened row: references beside the record's own relationships.
  const sides = await p.evaluate(() => {
    const o = document.querySelector('[data-part="opened"][data-layout="two"]');
    const a = o?.querySelector("[data-part=opened-references]")?.getBoundingClientRect();
    const b = o?.querySelector("[data-part=opened-relationships]")?.getBoundingClientRect();
    return a && b ? [Math.round(a.right), Math.round(b.left), Math.round(a.top), Math.round(b.top)] : null;
  });
  check("Oli opened row", !!sides && sides[1] >= sides[0] && sides[2] === sides[3], `references end at ${sides?.[0]}, its relationships start at ${sides?.[1]}, tops ${sides?.[2]} and ${sides?.[3]}`);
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
  const { groups: g } = await outlineOf(p, "nepal", "Police fire on protesters at Parliament and New Baneshwar");
  const by = (label) => g.find((x) => x.label === label && !x.context);
  common("Nepal event", g);
  check("Nepal event", by("Casualties")?.rows.length === 50, `Casualties ${by("Casualties")?.rows.length}`);
  check("Nepal event", !!by("Subject of") && !!by("Targeted by"), `Subject of ${by("Subject of")?.rows.length}, Targeted by ${by("Targeted by")?.rows.length}`);
  await p.context().close();
}
{
  const p = await page();
  // CEJIL's default reads as Uwazi's data can (iteration 6); the merged
  // groups with template sub-groups are the "From the other end" names.
  const { groups: g } = await outlineOf(p, "cejil", "Rafael Nieto Navia", { inverse: true });
  const JUEZ = "58b2f3a35d59f31e1345b4b6";
  common("Nieto Navia", g);
  // Iteration 6: the judges he signed with are rows of "Listed together
  // with" only, never of a group that reads as a link.
  const peers = g.flatMap((x) => (x.label === "Listed together with" ? [] : x.rows.filter(([, tpl]) => tpl === JUEZ).map(([t]) => `${x.label}: ${t}`)));
  check("Nieto Navia", peers.length === 0, peers.length ? `judges on rows: ${peers.join("; ")}` : "no judge peers outside Listed together with");
  const listed = g.find((x) => x.label === "Listed together with");
  check("Nieto Navia", (listed?.rows.length ?? 0) > 0 && listed.rows.every(([, tpl]) => tpl === JUEZ), `Listed together with: ${listed?.rows.length} judges`);
  const plain = (await outlineOf(p, "cejil", "Rafael Nieto Navia")).groups.map((x) => `${x.label}${x.context}`);
  check("Nieto Navia", plain.some((l) => /· via Firmantes$/.test(l)) && !plain.includes("Firmó"), `as Uwazi stores them: ${plain.join(" | ")}`);
  const signed = g.find((x) => x.label === "Firmó");
  check("Nieto Navia", (signed?.sub?.length ?? 0) === 2, `Firmó: ${signed?.rows.length} rows in ${signed?.sub?.map(([l, n]) => `${l} ${n}`).join(", ")}`);
  await p.context().close();
}
{
  const p = await page();
  const { groups: g } = await outlineOf(p, "cejil", "Corte Interamericana de Derechos Humanos", { inverse: true });
  common("Corte IDH", g);
  const docs = g.find((x) => x.label === "Documentos de este mecanismo");
  check("Corte IDH", (docs?.sub?.length ?? 0) === 5, `Documentos de este mecanismo: ${docs?.rows.length} rows, ${docs?.sub?.map(([l, n]) => `${l} ${n}`).join(", ")}`);
  const last = g[g.length - 1];
  check("Corte IDH", last?.kind === "role-lost" && last.label === "Role not recorded" && last.rows.length === 1066, `last group ${last?.label} with ${last?.rows.length} records`);
  await outlineOf(p, "cejil", "Corte Interamericana de Derechos Humanos", { open: true, inverse: true });
  await p.waitForSelector('[data-component="OutlineView"]');
  // R7: a group past 100 rows opens its first two template sub-groups.
  const subs = await p.locator('[data-part="rows"] > [role="treeitem"][aria-level="2"]:has(> [data-part="subgroup-header"])').evaluateAll((els) =>
    els.map((el) => [el.querySelector("[data-part=subgroup-header] .truncate")?.textContent, el.getAttribute("aria-expanded"), el.querySelector("[data-part=subgroup-span]")?.textContent ?? ""]),
  );
  const docSubs = subs.slice(0, 5);
  check("Corte IDH view", docSubs.map(([, e]) => e).join(",") === "true,true,false,false,false", `sub-groups open: ${docSubs.map(([l, e]) => `${l} ${e}`).join(", ")}`);
  check("Corte IDH view", docSubs[0]?.[2] === "1988–2021", `Resolución de la CorteIDH spans ${docSubs[0]?.[2]}`);
  // The range's end lines up with the rows' dates under it.
  const edges = await p.evaluate(() => {
    const span = document.querySelector("[data-part=subgroup-span]");
    const sub = span?.closest("[role=treeitem]");
    // Iteration 5: both sit in the When column, so they start together.
    const date = sub?.querySelector("[data-part=row] [data-col=when] > span");
    return span && date ? [Math.round(span.getBoundingClientRect().left), Math.round(date.getBoundingClientRect().left)] : null;
  });
  check("Corte IDH view", !!edges && Math.abs(edges[0] - edges[1]) <= 2, `range starts at ${edges?.[0]}, the rows' date at ${edges?.[1]}`);
  await p.getByText("Expand all", { exact: true }).click();
  await p.waitForTimeout(400);
  const openAll = await p.locator('[data-part="rows"] > [role="treeitem"][aria-level="2"]:has(> [data-part="subgroup-header"])').evaluateAll((els) => els.slice(0, 5).map((el) => el.getAttribute("aria-expanded")));
  check("Corte IDH view", openAll.every((x) => x === "true"), `after Expand all: ${openAll.join(",")}`);
  // R5: on Argentina's second hop, "+N" follows the last title.
  await p.locator('[data-part="row"]:has-text("Argentina") [data-toggle-for]').first().click();
  await p.waitForSelector('[data-part="opened"]');
  const gaps = await p.locator('[data-part="opened"] [data-line]:has(button[aria-label^="Show "])').evaluateAll((lines) =>
    lines.map((line) => {
      const more = line.querySelector('button[aria-label^="Show "]').getBoundingClientRect();
      const titles = [...line.querySelectorAll('button[aria-label^="Open "]')].map((t) => t.getBoundingClientRect());
      return Math.round(more.left - titles[titles.length - 1].right);
    }),
  );
  check("Corte IDH view", gaps.length > 0 && gaps.every((x) => x >= 0 && x <= 8), `"+N" sits ${gaps.join(", ")} px after the last title`);
  // Collapse all closes every group, sub-groups with them.
  await p.getByText("Collapse all", { exact: true }).click();
  await p.waitForTimeout(400);
  const shut = await p.evaluate(() => ({
    open: document.querySelectorAll('[data-component="OutlineView"] [role="treeitem"][aria-expanded="true"]').length,
    subs: document.querySelectorAll('[data-part="subgroup-header"]').length,
  }));
  check("Corte IDH view", shut.open === 0 && shut.subs === 0, `after Collapse all: ${shut.open} open items, ${shut.subs} sub-groups drawn`);
  // Back to the collection's default names.
  await p.evaluate(async () => {
    const urls = performance.getEntriesByType("resource").map((r) => r.name);
    const { getDefaultStore } = await import(urls.find((n) => /\/deps\/jotai\.js/.test(n)));
    const f = await import(urls.filter((n) => new URL(n).pathname === "/src/atoms/filters.ts").pop());
    getDefaultStore().set(f.relOutlineInverseNamesAtom, null);
  });
  await p.waitForTimeout(600);
  // Iteration 5: CEJIL links carry no status or sources, so neither column
  // is drawn; the record's template and card properties are.
  const cejilCols = await p.locator("[data-part=outline]").getAttribute("data-columns");
  // Iteration 6: every group there is of one template, so the header says
  // it once and no Template column is drawn.
  check("Corte IDH view", cejilCols === "props when", `columns: ${cejilCols}`);
  const heads = await p.evaluate(() => ({
    paises: document.querySelector('[data-part=outline] [role=treeitem][aria-level="1"] [data-part=group-template]')?.textContent,
    names: [...document.querySelectorAll("[data-part=outline] [data-part=group-name]")].map((n) => n.textContent),
  }));
  check("Corte IDH view", heads.paises === "País", `the first group's header names its template: ${heads.paises}`);
  // Incoming groups read as Uwazi's data can: the template, then the field.
  check("Corte IDH view", heads.names.filter((n) => / · via Mecanismo$/.test(n)).length >= 5, `groups: ${heads.names.join(" | ")}`);
  await p.context().close();
}
{
  const p = await page();
  const { groups: g, metadata } = await outlineOf(p, "mock", "Case 11.137 (La Tablada)");
  common("La Tablada", g);
  for (const f of ["People involved", "Rights invoked", "Related cases"]) parity("La Tablada", g, metadata, f);
  check("La Tablada", !g.some((x) => x.label === "Role"), "Role is a column of People involved, not a group");
  const lastField = g.map((x) => x.kind).lastIndexOf("field");
  const firstType = g.findIndex((x) => x.kind === "type");
  check("La Tablada", lastField >= 0 && firstType > lastField, `fields end at ${lastField}, types start at ${firstType}`);
  const generic = g.filter((x) => x.generic).map((x) => x.label);
  check("La Tablada", generic.join(", ") === "Cites, Mentions, Refers to, Relates to, No relationship type", `generic groups: ${generic.join(", ")}`);
  check("La Tablada", g.filter((x) => x.generic).every((x) => !x.sub), "no generic group is split by template");
  const firstGeneric = g.findIndex((x) => x.generic);
  const lastSpecific = g.map((x) => !x.generic && (x.kind === "field" || x.kind === "listed" || x.kind === "type")).lastIndexOf(true);
  check("La Tablada", firstGeneric > lastSpecific, `specific groups end at ${lastSpecific}, generic start at ${firstGeneric}`);
  const inverses = g.filter((x) => ["Mentioned in", "Related to", "Referred to by"].includes(x.label));
  check("La Tablada", inverses.length === 0 && g.filter((x) => x.generic).every((x) => x.marked > 0), `generic inverses merged; marked rows ${g.filter((x) => x.generic).map((x) => x.marked).join(", ")}`);
  await p.context().close();
}
{
  const p = await page();
  const { groups: g } = await outlineOf(p, "vegas", "Volley 5 · 22:09:47");
  common("Volley 5", g);
  const cap = g.find((x) => x.label === "Captured in" && !x.context);
  check("Volley 5", !!cap && cap.rows.length === 42 && cap.refs === 44 && !cap.sub && !cap.rows.some(([, , hub]) => hub), `captured in ${cap?.rows.length} rows, ${cap?.refs} references`);
  check("Volley 5", !!g.find((x) => x.label === "Preceded by"), "Followed by read from the other end: Preceded by");
  await outlineOf(p, "vegas", "Volley 5 · 22:09:47", { open: true });
  await p.waitForSelector('[data-component="OutlineView"]');
  const facts = await p.locator('[data-part="row"]:has-text("Taxi dash video") [data-part="facts"]').first().innerText();
  check("Volley 5 view", !facts.includes("22:09:50"), `Taxi dash video · 22:09:50 prints "${facts.replace(/\n/g, " ")}"`);
  await p.context().close();
}
{
  const p = await page(true);
  await outlineOf(p, "cejil", "Rafael Nieto Navia", { open: true });
  await p.waitForSelector('[data-component="OutlineView"]');
  const lines = await p.locator('[data-part="row-title"]').evaluateAll((els) =>
    els.map((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))),
  );
  check("Nieto Navia phone", lines.some((n) => n === 2) && lines.every((n) => n <= 2), `row titles take ${[...new Set(lines)].join(" or ")} lines`);
  await p.context().close();
}

await b.close();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
