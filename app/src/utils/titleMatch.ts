/* ── Title matching ─────────────────────────────────────────────────────
   One rule for matching a typed title against entity titles, read by the
   relationship picker (`RelationshipFieldEditor`) and Batch entry's
   relationship cells (`batchGrid.ts`), so the two cannot disagree: case and
   accents are folded ("Maria Elena Almeida" is "María Elena Almeida"),
   words may come in any order, and edit distance only ever suggests. Two
   entities with the same title are told apart by `homonymNotes`. Pure, so
   `scripts/check-title-match.ts` runs it under node. */

/** Case- and accent-blind, trimmed: how a typed or pasted label is matched
 *  against a thesaurus value or an entity title. */
export const foldLabel = (s: string) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

/** A title folded once, with its words: what matching reads. */
export interface TitleKey {
  fold: string;
  words: string[];
}

const wordsOf = (fold: string) => fold.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export function titleKey(title: string): TitleKey {
  const fold = foldLabel(title);
  return { fold, words: wordsOf(fold) };
}

/** How well a typed query names a title, best first:
 *  0 the same title; 1 the same words in another order; 2 every typed word
 *  starts a word of the title; 3 every typed word is inside the title.
 *  null: no match. An empty query matches nothing. */
export type TitleTier = 0 | 1 | 2 | 3;
export function titleMatch(query: TitleKey, title: TitleKey): TitleTier | null {
  if (!query.fold) return null;
  if (query.fold === title.fold) return 0;
  if (!query.words.length) return title.fold.includes(query.fold) ? 3 : null;
  if (query.words.length === title.words.length && [...query.words].sort().join(" ") === [...title.words].sort().join(" ")) return 1;
  if (query.words.every((q) => title.words.some((w) => w.startsWith(q)))) return 2;
  if (query.words.every((q) => title.fold.includes(q))) return 3;
  return null;
}

/** The items whose title the query matches, best tier first, each tier in
 *  the items' own order. */
export function rankByTitle<T>(query: string | TitleKey, items: readonly T[], keyOf: (item: T) => TitleKey): T[] {
  const q = typeof query === "string" ? titleKey(query) : query;
  const tiers: T[][] = [[], [], [], []];
  for (const item of items) {
    const tier = titleMatch(q, keyOf(item));
    if (tier !== null) tiers[tier].push(item);
  }
  return tiers.flat();
}

/** Edit distance, capped: enough to rank "Merito" near "Méritos". */
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 4) return 99;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/** Up to three labels near `label`, nearest first: suggestions only, never a
 *  match. */
export function nearLabels(labels: readonly { label: string; fold: string }[], label: string): string[] {
  const q = foldLabel(label);
  return labels
    .map((v) => ({ label: v.label, score: v.fold.startsWith(q) || q.startsWith(v.fold) ? 0 : v.fold.includes(q) || q.includes(v.fold) ? 1 : distance(q, v.fold) }))
    .filter((x) => x.score <= 3)
    .sort((a, b) => a.score - b.score)
    .slice(0, 3)
    .map((x) => x.label);
}

/** What tells one entity apart from others with the same title. */
export interface HomonymNote {
  /** Its card line (the template's first `showInCard` values). */
  detail?: string;
  /** The day it was created, where the card line does not separate it. */
  created?: string;
  /** Its place among the twins, where nothing else separates it. */
  ordinal?: number;
}

/** A note per entity among several with the same title: the card line, then
 *  the created date where card lines repeat or are missing, then a number
 *  where both repeat. */
export function homonymNotes(twins: readonly { id: string; detail?: string; createdAt?: string }[]): Map<string, HomonymNote> {
  const count = (keys: string[]) => keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>());
  const details = count(twins.map((t) => t.detail ?? ""));
  const notes = twins.map((t) => {
    const note: HomonymNote = t.detail ? { detail: t.detail } : {};
    if ((!t.detail || details.get(t.detail)! > 1) && t.createdAt) note.created = t.createdAt;
    return note;
  });
  const keyOf = (n: HomonymNote) => `${n.detail ?? ""}|${n.created ?? ""}`;
  const keys = count(notes.map(keyOf));
  const seen = new Map<string, number>();
  const out = new Map<string, HomonymNote>();
  twins.forEach((t, i) => {
    const note = notes[i];
    const k = keyOf(note);
    if (keys.get(k)! > 1 || k === "|") {
      const n = (seen.get(k) ?? 0) + 1;
      seen.set(k, n);
      note.ordinal = n;
    }
    out.set(t.id, note);
  });
  return out;
}

/** A note as text: "Ecuador · Petitioner", "created 2026-11-30",
 *  "Ecuador · Petitioner, created 2026-11-30 (2)". */
export function homonymText(note: HomonymNote | undefined): string {
  if (!note) return "";
  const text = [note.detail, note.created && `created ${note.created}`].filter(Boolean).join(", ");
  return note.ordinal ? (text ? `${text} (${note.ordinal})` : `(${note.ordinal})`) : text;
}
