// node --test scripts/check-title-match.ts
// The one title matcher (src/utils/titleMatch.ts) that the relationship
// picker and Batch entry's relationship cells both read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { foldLabel, homonymNotes, homonymText, nearLabels, rankByTitle, titleKey, titleMatch } from "../src/utils/titleMatch.ts";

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
