// node --test scripts/check-title-match.ts
// The one title matcher (src/utils/titleMatch.ts) that the relationship
// picker and Batch entry's relationship cells both read.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  flattenPastedList,
  foldLabel,
  homonymNotes,
  homonymText,
  isNameList,
  isNameListIn,
  nearLabels,
  parseNameList,
  rankByTitle,
  resolveTitle,
  sameTitles,
  searchTitles,
  titleKey,
  titleMatch,
  twinLabel,
} from "../src/utils/titleMatch.ts";

test("case and accents are folded", () => {
  assert.equal(foldLabel("  María Elena ALMEIDA "), "maria elena almeida");
  assert.equal(titleMatch(titleKey("Maria Elena Almeida"), titleKey("María Elena Almeida")), 0);
  assert.equal(titleMatch(titleKey("JOSÉ"), titleKey("José")), 0);
});

test("tiers: same words in another order, word starts, inside the title", () => {
  const title = titleKey("María Elena Almeida");
  assert.equal(titleMatch(titleKey("Almeida, Maria Elena"), title), 1);
  assert.equal(titleMatch(titleKey("alm mar"), title), 2);
  assert.equal(titleMatch(titleKey("lena"), title), 3);
  assert.equal(titleMatch(titleKey("na alm"), title), 3, "a word inside a word, not at its start");
  assert.equal(titleMatch(titleKey("Almeida Pérez"), title), null);
  assert.equal(titleMatch(titleKey("   "), title), null, "an empty query matches nothing");
});

test("ranking puts the exact title first and keeps each tier in order", () => {
  const titles = ["Elena Almeida de Souza", "Almeida, María Elena", "María Elena Almeida", "Marta Almeida"];
  const ranked = rankByTitle("Maria Elena Almeida", titles, titleKey);
  assert.deepEqual(ranked, ["María Elena Almeida", "Almeida, María Elena"]);
  assert.deepEqual(rankByTitle("almeida", titles, titleKey), titles, "one tier keeps the list's order");
});

test("edit distance only suggests", () => {
  const labels = ["Méritos", "Fondo", "Reparaciones"].map((label) => ({ label, fold: foldLabel(label) }));
  assert.deepEqual(nearLabels(labels, "Merito"), ["Méritos"]);
  assert.equal(titleMatch(titleKey("Merito"), titleKey("Méritos")), 2, "a word start is a match");
  assert.equal(titleMatch(titleKey("Meritso"), titleKey("Méritos")), null, "a typo is not");
});

test("homonyms: the card line first, then the created date, then a number", () => {
  const byCard = homonymNotes([
    { id: "a", detail: "Argentina · Petitioner", createdAt: "2026-11-30" },
    { id: "b", detail: "Ecuador · Victim", createdAt: "2026-11-30" },
  ]);
  assert.equal(homonymText(byCard.get("a")), "Argentina · Petitioner");
  assert.equal(homonymText(byCard.get("b")), "Ecuador · Victim");

  const byDate = homonymNotes([
    { id: "a", detail: "Argentina", createdAt: "2026-11-30" },
    { id: "b", detail: "Argentina", createdAt: "2026-12-09" },
    { id: "c", createdAt: "2026-12-01" },
  ]);
  assert.equal(homonymText(byDate.get("a")), "Argentina, created 2026-11-30");
  assert.equal(homonymText(byDate.get("b")), "Argentina, created 2026-12-09");
  assert.equal(homonymText(byDate.get("c")), "created 2026-12-01");

  const byNumber = homonymNotes([
    { id: "a", createdAt: "2026-12-09" },
    { id: "b", createdAt: "2026-12-09" },
    { id: "c" },
  ]);
  assert.equal(homonymText(byNumber.get("a")), "created 2026-12-09 (1)");
  assert.equal(homonymText(byNumber.get("b")), "created 2026-12-09 (2)");
  assert.equal(homonymText(byNumber.get("c")), "(1)");
});

test("a pasted list: line breaks and ';', bullets and numbers dropped, repeats kept once", () => {
  const pasted = "- María Elena Almeida\r\n• Zoraida  Quispe Mamani\n\n3. maria elena almeida\n2) Juan Pérez; Ana Ministerio;";
  assert.deepEqual(parseNameList(pasted), ["María Elena Almeida", "Zoraida Quispe Mamani", "Juan Pérez", "Ana Ministerio"]);
  assert.equal(isNameList(pasted), true);
  assert.equal(isNameList("María;"), false, "one name and a separator is one name");
  assert.equal(isNameList("María; maria"), false, "two spellings of one name are one name");
  assert.equal(isNameList("María Elena Almeida"), false);
  assert.equal(flattenPastedList("Ana\nJuan\r\nZoraida\n"), "Ana; Juan; Zoraida");
});

test("one name against a template's entities: existing, twins, close, new", () => {
  const t = (id: string, title: string, createdAt?: string) => ({ id, title, createdAt, ...titleKey(title) });
  const people = [t("e11", "María Elena Almeida"), t("p2", "Juan Pérez"), t("p3", "Juan Pérez", "2026-12-09"), t("p4", "Ana Ministerio")];
  const one = resolveTitle("maria elena almeida", people);
  assert.equal(one.kind === "existing" && one.target.id, "e11");
  const twins = resolveTitle("Juan Perez", people);
  assert.deepEqual(twins.kind === "twins" && twins.twins.map((x) => x.id), ["p2", "p3"]);
  const close = resolveTitle("Almeida", people);
  assert.deepEqual(close.kind === "close" && close.close.map((x) => x.id), ["e11"]);
  assert.deepEqual(resolveTitle("Ana Ministerioo", people), { kind: "new", text: "Ana Ministerioo", near: "Ana Ministerio" });
  assert.deepEqual(resolveTitle("Zoraida Quispe", people), { kind: "new", text: "Zoraida Quispe" });
  assert.equal(twinLabel("Person", { detail: "Ecuador · Petitioner" }), "Use the Person: Ecuador · Petitioner");
  assert.equal(twinLabel("Person", { created: "2026-11-30" }), "Use the Person created 2026-11-30");
});

test("a search box: everything while empty, ranked matches otherwise", () => {
  const items = [{ title: "Elena Almeida de Souza" }, { title: "María Elena Almeida" }, { title: "Juan Pérez" }];
  assert.equal(searchTitles("  ", items, (x) => x.title).length, 3);
  assert.deepEqual(searchTitles("maria elena almeida", items, (x) => x.title).map((x) => x.title), ["María Elena Almeida"]);
  assert.deepEqual(searchTitles("perez", items, (x) => x.title).map((x) => x.title), ["Juan Pérez"]);
});

test("sameTitles: the same title folded or reordered, after three characters", () => {
  const items = [
    { id: "a", title: "Caso La Tablada" },
    { id: "b", title: "La Tablada, caso" },
    { id: "c", title: "Caso La Tablada (Argentina)" },
    { id: "d", title: "caso la tablada" },
  ];
  const ids = (q: string) => sameTitles(q, items, (x) => x.title).map((x) => x.id);
  // Exact (folded) first, then the same words in another order; a longer
  // title that holds the words is not the same title.
  assert.deepEqual(ids("CASO LA TABLADA"), ["a", "d", "b"]);
  assert.deepEqual(ids("Ca"), [], "under three characters nothing is looked for");
  assert.deepEqual(ids("Tablada"), []);
  assert.deepEqual(ids("  "), []);
});

test("a ';' alone is not a list when the whole text is a title", () => {
  const titles = ["Pérez; hermanos", "Ana Ruiz"];
  const isTitle = (t: string) => sameTitles(t, titles, (x) => x).length > 0;
  assert.equal(isNameListIn("Pérez; hermanos", isTitle), false);
  assert.equal(isNameListIn("hermanos; Pérez", isTitle), false);
  assert.equal(isNameListIn("Ana Ruiz; Luis Gómez", isTitle), true);
  // A line break always makes a list.
  assert.equal(isNameListIn("Pérez\nhermanos", isTitle), true);
});
