// Times the Relationships outline on CEJIL's Corte IDH against a running dev
// server: PORT=5173 node scripts/time-outline.mjs
// INVERSE=1 names incoming groups from the other end, which merges CEJIL's
// documents into one group of 1,459.
import { chromium } from "playwright";
const URL_ = `http://localhost:${process.env.PORT || 5173}/`;
const b = await chromium.launch(process.env.PW_EXECUTABLE ? { executablePath: process.env.PW_EXECUTABLE } : {});
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await p.goto(URL_);
await p.waitForTimeout(2500);
const out = await p.evaluate(async (inverse) => {
  const urls = performance.getEntriesByType("resource").map((r) => r.name);
  const imp = (path) => import(urls.filter((n) => new URL(n).pathname === path).pop() ?? path);
  const { getDefaultStore } = await import(urls.find((n) => /\/deps\/jotai\.js/.test(n)));
  const store = getDefaultStore();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  store.set((await imp("/src/atoms/publishedView.ts")).entityDisplayModeAtom, "entity");
  store.set((await imp("/src/atoms/dataSource.ts")).dataSourceAtom, "cejil");
  const adapt = await imp("/src/data/cejil/adapt.ts");
  let list = [];
  for (let i = 0; i < 60 && !list.length; i++) { await wait(500); list = adapt.cejilLibraryEntities(); }
  const e = list.find((x) => x.title === "Corte Interamericana de Derechos Humanos");
  store.set((await imp("/src/atoms/publishedView.ts")).entityTabRequestAtom, "relationships");
  store.set((await imp("/src/atoms/focusedEntity.ts")).openEntityAtom, e.id);
  await wait(2500);
  const f = await imp("/src/atoms/filters.ts");
  const R = await imp("/src/atoms/references.ts");
  const C = await imp("/src/components/relationships/outlineContext.ts");
  const G = await imp("/src/utils/relationshipGroups.ts");
  const O = await imp("/src/components/relationships/OutlineView.tsx");
  store.set(f.relOutlineInverseNamesAtom, inverse);
  const all = store.get(R.referencesAtom);
  const refs = R.referencesFor(e.id, all);
  const time = (fn) => { const t = performance.now(); const v = fn(); return [Math.round((performance.now() - t) * 10) / 10, v]; };
  const derive = [], columns = [], toOutline = [], toTree = [];
  let groups;
  for (let i = 0; i < 5; i++) {
    const [d, g] = time(() => G.outlineGroups(refs, C.outlineContextFor(e.id, all, refs, inverse)));
    groups = g.groups;
    derive.push(d);
    columns.push(time(() => O.panelColumns(groups, "en"))[0]);
  }
  for (let i = 0; i < 5; i++) {
    store.set(f.relViewAtom, "tree"); await wait(700);
    let t = performance.now(); store.set(f.relViewAtom, "outline"); await frame(); toOutline.push(Math.round(performance.now() - t)); await wait(700);
    t = performance.now(); store.set(f.relViewAtom, "tree"); await frame(); toTree.push(Math.round(performance.now() - t));
  }
  store.set(f.relViewAtom, "outline"); await wait(800);
  const o = [...document.querySelectorAll("[data-part=outline]")].pop();
  const sizes = groups.map((g) => `${g.label}${g.context ?? ""}: ${g.count}`);
  // The largest group: close it, open it, show every row.
  const big = groups.reduce((a, g) => (g.count > a.count ? g : a));
  const item = [...o.querySelectorAll('[role=treeitem][aria-level="1"]')].find((li) => li.getAttribute("aria-label")?.startsWith(big.label));
  const toggle = () => item.querySelector("[data-line]").click();
  const open = [];
  for (let i = 0; i < 5; i++) {
    if (item.getAttribute("aria-expanded") === "true") { toggle(); await wait(300); }
    const t = performance.now(); toggle(); await frame(); open.push(Math.round(performance.now() - t)); await wait(300);
  }
  const rowsBefore = item.querySelectorAll("[data-part=row]").length;
  return { refs: refs.length, groups: sizes, derive, columns, toOutline, toTree, biggest: `${big.label}: ${big.count}`, open, rowsBefore };
}, process.env.INVERSE ? true : null);
console.log(JSON.stringify(out));
await b.close();
