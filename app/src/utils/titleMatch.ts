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

/* ── One title against a template's entities ───────────────────────────── */

/** What a typed title names among a template's entities, as Batch entry's
 *  relationship cells and the picker's "Add several" resolve it:
 *  - `existing`: exactly one entity has the title (folded);
 *  - `twins`: several have it, and the reader chooses (never in silence);
 *  - `close`: none has it, but titles match it (`titleMatch`), best first;
 *  - `new`: nothing matches; `near` is an edit-distance suggestion. */
export type TitleResolution<T extends { id: string; title: string }> =
  | { kind: "existing"; text: string; target: T }
  | { kind: "twins"; text: string; twins: T[] }
  | { kind: "close"; text: string; close: T[] }
  | { kind: "new"; text: string; near?: string };

export function resolveTitle<T extends { id: string; title: string } & TitleKey>(
  text: string,
  targets: readonly T[],
  /** The targets with exactly this folded title, when the caller has them
   *  indexed (an import checks thousands of cells). */
  exact?: readonly T[],
  suggest = true,
): TitleResolution<T> {
  const key = titleKey(text);
  const same = exact ?? targets.filter((t) => t.fold === key.fold);
  if (same.length === 1) return { kind: "existing", text, target: same[0] };
  if (same.length > 1) return { kind: "twins", text, twins: [...same] };
  const close = rankByTitle(key, targets, (t) => t);
  if (close.length) return { kind: "close", text, close };
  const near = suggest ? nearLabels(targets.map((t) => ({ label: t.title, fold: t.fold })), text)[0] : undefined;
  return near ? { kind: "new", text, near } : { kind: "new", text };
}

/* The wording both surfaces print, so a reader meets the same sentence in
   the grid and in the picker. `target` is the template's name ("Person"). */

/** "2 Person are titled “María Elena Almeida”: choose one." */
export const twinsMessage = (count: number, target: string, text: string) => `${count.toLocaleString()} ${target} are titled “${text}”: choose one.`;
/** "“Almeida” is part of one Person's title. Use it, or create a new one." */
export const closeMessage = (count: number, target: string, text: string) =>
  count === 1 ? `“${text}” is part of one ${target}'s title. Use it, or create a new one.` : `“${text}” matches ${count.toLocaleString()} ${target}: choose one.`;
/** "Use the Person: Ecuador · Petitioner", "Use the Person created 2026-11-30". */
export function twinLabel(target: string, note: HomonymNote | undefined): string {
  const text = homonymText(note);
  return `Use the ${target}${!text ? "" : note?.detail ? `: ${text}` : ` ${text}`}`;
}
/** "Use “María Elena Almeida”". */
export const useLabel = (title: string) => `Use “${title}”`;
/** "Create “Almeida” as a new Person". */
export const asNewLabel = (text: string, target: string) => `Create “${text}” as a new ${target}`;

/* ── A pasted or typed list of names ───────────────────────────────────── */

/** The separators of a list of names: a line break or ";". */
export const NAME_LIST_SEPARATOR = /\r?\n|\r|;/;

/** The names in a typed or pasted list, in order: split on line breaks and
 *  ";", trimmed, list bullets and numbers dropped ("- ", "• ", "3. ", "3) "),
 *  inner spaces collapsed, and names that fold to the same title kept once
 *  (the first spelling wins). */
export function parseNameList(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(NAME_LIST_SEPARATOR)) {
    const name = raw
      .replace(/^\s*(?:[-*•·–—]|\d+[.)])\s+/u, "")
      .replace(/\s+/g, " ")
      .trim();
    const fold = foldLabel(name);
    if (!fold || seen.has(fold)) continue;
    seen.add(fold);
    out.push(name);
  }
  return out;
}

/** Text that holds a list: a separator and at least two different names.
 *  "María;" is one name, searched as one. */
export const isNameList = (text: string) => NAME_LIST_SEPARATOR.test(text) && parseNameList(text).length > 1;

/** A list in a search box, unless a ";" is its only separator and the whole
 *  text is an entity's title (`isTitle`: the same title or the same words):
 *  "Pérez; hermanos" is then that title, searched and created as one. */
export const isNameListIn = (text: string, isTitle: (text: string) => boolean) =>
  isNameList(text) && !(!/[\r\n]/.test(text) && isTitle(text));

/** Pasted text for a one-line search box: its line breaks become "; ", so
 *  the list survives (an `<input>` drops line breaks). */
export const flattenPastedList = (text: string) => text.replace(/\s*(?:\r?\n|\r)+\s*/g, "; ").replace(/^;\s*|;\s*$/g, "");

/* ── Search boxes ──────────────────────────────────────────────────────── */

// A title's key, kept: a search box ranks the whole collection on every
// keystroke, and titles repeat across renders.
const keyCache = new Map<string, TitleKey>();
const cachedKey = (title: string) => {
  let k = keyCache.get(title);
  if (!k) keyCache.set(title, (k = titleKey(title)));
  return k;
};

/** A search box over titles: every item while the query is empty, else the
 *  items the query matches (`titleMatch`), best first. */
export function searchTitles<T>(query: string, items: readonly T[], titleOf: (item: T) => string): T[] {
  return query.trim() ? rankByTitle(query, items, (x) => cachedKey(titleOf(x))) : [...items];
}

/** Typed characters (folded) before Create looks for the same title. */
export const SAME_TITLE_MIN = 3;

/** The items titled as `text` is: the same title folded (tier 0) or the same
 *  words in another order (tier 1), exact ones first. Nothing under
 *  `SAME_TITLE_MIN` folded characters. Create's "Already in the library". */
export function sameTitles<T>(text: string, items: readonly T[], titleOf: (item: T) => string): T[] {
  const q = titleKey(text);
  if (q.fold.length < SAME_TITLE_MIN) return [];
  const tiers: T[][] = [[], []];
  for (const item of items) {
    const tier = titleMatch(q, cachedKey(titleOf(item)));
    if (tier === 0 || tier === 1) tiers[tier].push(item);
  }
  return tiers.flat();
}
