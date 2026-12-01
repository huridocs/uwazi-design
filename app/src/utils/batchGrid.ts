import { LANGUAGES, type Language } from "../atoms/language";
import { bindingKey, labelsForKeys, localizeValues, type ThesaurusRecord } from "../atoms/thesauri";
import type { StagedState } from "../atoms/fileUploads";
import type { Corpus } from "../data/entityChanges";
import type { Entity } from "../data/entities";
import type { FileKind } from "../data/files";
import type { AnyMetadataField, MetadataField } from "../data/metadata";
import type { ThesaurusValue } from "../data/settings";
import type { PropertyDef } from "../data/templates/types";
import { templateMirror } from "../data/templates/mirror";
import { templateFields } from "./createEntity";
import { fieldIssue, foldLabel, requiredNames, valueKindOf } from "./createRules";
import { parseDateValue } from "./dateValue";
import { blankRelationship } from "./templateProjection";
import { withGeo, withLink, withRanges } from "./typedValues";

/** Batch entry's rules, apart from its drawing: what a template's grid holds,
 *  what each cell's value means, each row's status, and the fields a row
 *  becomes. The grid, the phone list sheet and the run that creates the
 *  entities read the same functions, so they cannot disagree about a row. */

/* ── Rows ───────────────────────────────────────────────────────────────── */

/** Where a row came from. A typed row blocks on a missing required value; a
 *  row from a file or an import may be created Incomplete (decision 5). */
export type BatchOrigin = "typed" | "file" | "import";

/** A file on a row: its upload item's key (`atoms/fileUploads.ts`, staged)
 *  and what the cell prints without asking the queue. */
export interface BatchFileRef {
  key: string;
  name: string;
  size: number;
  kind: FileKind;
}

export interface BatchRow {
  key: string;
  typeId: string;
  origin: BatchOrigin;
  /** Cell text by column id (`title`, then property names). */
  cells: Record<string, string>;
  /** The Document cell's file. Not a PDF: it becomes a supporting file. */
  doc?: BatchFileRef;
  files?: BatchFileRef[];
  /** Per column, the folded labels the reader accepted as new: a thesaurus
   *  value to add, or a related entity to create although a title is close. */
  asNew?: Record<string, string[]>;
  /** Per relationship column, folded title → the entity the reader chose
   *  where several entities have that exact title. */
  picks?: Record<string, Record<string, string>>;
  /** The reason a run refused this row; cleared by the next edit. */
  refused?: string;
  /** Files an import's row named that its ZIP did not hold: the Document and
   *  Supporting files cells ask for them until one is attached or the
   *  reader goes on without it. */
  wanted?: { doc?: string; files?: string[] };
  /** Per relationship column, the titles an import gave as a list, kept
   *  because a title may hold ";": the cell shows them joined with "; ",
   *  and they are read as a list while the cell still reads so
   *  (`relationTitles`). */
  titles?: Record<string, string[]>;
  /** An imported row's place in its file, kept for the entity's intake facts
   *  and for the import's failed rows. `row` counts the header as row 1. */
  src?: { name: string; row: number };
}

/** A row handed to the grid from outside (Upload with several files, an
 *  import's parsed rows): Phase 4 feeds these to `openBatchAtom`. */
export interface BatchSeedRow {
  /** Default: the batch's template. */
  typeId?: string;
  title?: string;
  /** Property values by property name, as text ("a; b" for several). */
  cells?: Record<string, string>;
  origin?: BatchOrigin;
}

export const TITLE = "title";
export const DOC = "__doc";
export const FILES = "__files";
/** A cell no column shows: the id of the entity an imported row updates
 *  (Uwazi's `id` column). */
export const UPDATE_ID = "__id";
/** A value an import carries for another language than the grid's: the cell
 *  `fecha__ES` beside `fecha` (Uwazi's `property__lang` columns). */
export const langCell = (colId: string, lang: Language) => `${colId}__${lang}`;

/* ── Columns ────────────────────────────────────────────────────────────── */

/** The property types a text cell can hold. A country picker, media,
 *  geolocation and list-valued dates do not fit in one; they are named above
 *  the grid, to be added from each entity's form afterwards. */
const CELL_TYPES = new Set<MetadataField["type"]>(["text", "multiline", "date", "link", "select", "multiselect"]);

interface ColumnBase {
  id: string;
  label: string;
  required: boolean;
  /** A literal width class: the table is `table-fixed`. */
  width: string;
}
export type BatchColumn = ColumnBase &
  (
    | { kind: "title" }
    | { kind: "doc" }
    | { kind: "files" }
    | { kind: "field"; field: MetadataField }
    | { kind: "relation"; prop: PropertyDef; targetTypeId: string }
  );

const WIDTH: Partial<Record<MetadataField["type"], string>> = {
  date: "w-[7.5rem]",
  link: "w-[12rem]",
  select: "w-[11rem]",
  multiselect: "w-[13rem]",
};

export interface TemplateGrid {
  typeId: string;
  /** Title, Document, the template's properties in template order, then
   *  Supporting files. */
  columns: BatchColumn[];
  /** Labels of the properties no cell holds. */
  left: string[];
  /** Those of them the template requires: such an entity is created
   *  Incomplete whatever the row holds. */
  requiredLeft: string[];
}

/** A template's grid. Relationship fields get a column where the form can
 *  edit connections (the Sample); the imported corpora keep theirs read-only,
 *  so there the property is named with the ones left out. */
export function templateGrid(corpus: Corpus, typeId: string, language: Language): TemplateGrid {
  const template = templateMirror(corpus, typeId);
  const required = requiredNames(template);
  const fields = (templateFields(typeId, corpus)[language] ?? []).filter((f) => f.id !== "description");
  const byName = new Map(fields.map((f) => [f.id, f]));
  const columns: BatchColumn[] = [
    { id: TITLE, kind: "title", label: "Title", required: true, width: "w-[14rem]" },
    { id: DOC, kind: "doc", label: "Document", required: false, width: "w-[12.5rem]" },
  ];
  const left: string[] = [];
  const requiredLeft: string[] = [];
  const seen = new Set<string>();
  const connections = new Set<string>();
  const leave = (label: string, name: string) => {
    left.push(label);
    if (required.has(name)) requiredLeft.push(label);
  };
  for (const p of template?.properties ?? []) {
    seen.add(p.name);
    if (p.type === "relationship") {
      // Properties that share a connection are one field with several
      // inherited columns (`connectionKey`): the first names the entities,
      // the rest are read from them.
      const group = p.x?.connectionKey;
      if (group && connections.has(group)) continue;
      if (group) connections.add(group);
      const blank = blankRelationship(corpus, p, language);
      if (p.content && !blank.readOnly)
        columns.push({ id: p.name, kind: "relation", label: blank.label, required: required.has(p.name), width: "w-[10.5rem]", prop: p, targetTypeId: p.content });
      else leave(blank.label, p.name);
      continue;
    }
    const f = byName.get(p.name);
    if (!f) continue;
    if (CELL_TYPES.has(f.type) && !f.list)
      columns.push({ id: f.id, kind: "field", label: f.label, required: required.has(f.id), width: WIDTH[f.type] ?? "w-[12rem]", field: f });
    else leave(f.label, f.id);
  }
  // Fields the template's property list does not describe keep their place
  // at the end, as the form draws them.
  for (const f of fields) {
    if (seen.has(f.id)) continue;
    if (CELL_TYPES.has(f.type) && !f.list)
      columns.push({ id: f.id, kind: "field", label: f.label, required: required.has(f.id), width: WIDTH[f.type] ?? "w-[12rem]", field: f });
    else leave(f.label, f.id);
  }
  columns.push({ id: FILES, kind: "files", label: "Supporting files", required: false, width: "w-[10.5rem]" });
  return { typeId, columns, left, requiredLeft };
}

/** The ids of the columns a pasted block or a template move can carry. */
export const valueColumns = (grid: TemplateGrid) => grid.columns.filter((c) => c.kind === "title" || c.kind === "field" || c.kind === "relation");

/* ── Lookups ────────────────────────────────────────────────────────────── */

export interface GridLookups {
  corpus: Corpus;
  language: Language;
  typeName: (typeId: string) => string;
  /** A select's values, groups flattened, in the grid's language. */
  options: (typeId: string, field: MetadataField) => ThesaurusValue[];
  thesaurus: (typeId: string, field: MetadataField) => ThesaurusRecord | null;
  /** The value of a select a label names, matched case- and accent-blind.
   *  "Group::value" names the value inside that group, where the same label
   *  is in several groups. */
  option: (typeId: string, field: MetadataField, label: string) => ThesaurusValue | null;
  /** The entities a relationship field may link to, by folded title. */
  targets: (typeId: string) => GridTarget[];
  /** Those whose title is exactly this, folded: more than one is a choice
   *  for the reader. */
  titled: (typeId: string, fold: string) => GridTarget[];
  /** The batch's own titled rows of a template, numbered as their tab shows
   *  them: a relationship cell naming one links to the entity that row
   *  becomes. */
  rowTargets: (typeId: string) => { key: string; fold: string; n: number }[];
  entity: (id: string) => Entity | undefined;
  file: (key: string) => StagedState | undefined;
}

export interface GridTarget {
  id: string;
  title: string;
  fold: string;
  createdAt?: string;
}

export function gridLookups({
  corpus,
  language,
  thesauri,
  bindings,
  entities,
  staged,
  typeName,
  rows = [],
}: {
  corpus: Corpus;
  language: Language;
  thesauri: ThesaurusRecord[];
  bindings: Record<string, string>;
  entities: Entity[];
  staged: Map<string, StagedState>;
  typeName: (typeId: string) => string;
  /** The batch's rows (their titles): see `rowTargets`. A function reads
   *  them when asked, so the lookups need not change with every title typed. */
  rows?: BatchRow[] | (() => BatchRow[]);
}): GridLookups {
  const optionCache = new Map<string, ThesaurusValue[]>();
  const targetCache = new Map<string, GridTarget[]>();
  const rowCache = new Map<string, { key: string; fold: string; n: number }[]>();
  let rowsSeen: BatchRow[] | null = null;
  // An import checks thousands of cells: labels and titles are folded once.
  const optionIndex = new Map<string, Map<string, ThesaurusValue>>();
  const targetIndex = new Map<string, Map<string, GridTarget[]>>();
  let byId: Map<string, Entity> | null = null;
  const thesaurus = (typeId: string, f: MetadataField) => {
    const id = bindings[bindingKey(typeId, f.id)] ?? f.thesaurus;
    return thesauri.find((x) => x.id === id) ?? null;
  };
  const options = (typeId: string, f: MetadataField) => {
    const key = `${typeId}:${f.id}`;
    let hit = optionCache.get(key);
    if (!hit) {
      const t = thesaurus(typeId, f);
      hit = t ? localizeValues(t.values, corpus, language).flatMap((v) => (v.values ? v.values : [v])) : [];
      optionCache.set(key, hit);
    }
    return hit;
  };
  const targets = (typeId: string) => {
    let hit = targetCache.get(typeId);
    if (!hit) {
      hit = entities
        .filter((e) => e.typeId === typeId)
        .map((e) => ({ id: e.id, title: e.title, fold: foldLabel(e.title), ...(e.createdAt ? { createdAt: e.createdAt } : {}) }));
      targetCache.set(typeId, hit);
    }
    return hit;
  };
  return {
    corpus,
    language,
    typeName,
    thesaurus,
    options,
    option: (typeId, f, label) => {
      const key = `${typeId}:${f.id}`;
      let index = optionIndex.get(key);
      if (!index) {
        index = new Map();
        const mine = options(typeId, f);
        for (const v of mine) if (!index.has(foldLabel(v.label))) index.set(foldLabel(v.label), v);
        // A label in another of the collection's languages names the same
        // value: a Spanish spreadsheet imports in an English session.
        const t = thesaurus(typeId, f);
        const byId = new Map(mine.map((v) => [v.id, v]));
        if (t)
          for (const l of LANGUAGES) {
            if (l === language) continue;
            for (const v of localizeValues(t.values, corpus, l).flatMap((x) => (x.values ? x.values : [x]))) {
              const own = byId.get(v.id);
              if (own && !index.has(foldLabel(v.label))) index.set(foldLabel(v.label), own);
            }
          }
        optionIndex.set(key, index);
      }
      const at = label.indexOf("::");
      if (at >= 0) {
        const group = foldLabel(label.slice(0, at));
        const leaf = foldLabel(label.slice(at + 2));
        const t = thesaurus(typeId, f);
        const inGroup = t
          ? localizeValues(t.values, corpus, language)
              .find((g) => g.values && foldLabel(g.label) === group)
              ?.values?.find((v) => foldLabel(v.label) === leaf)
          : undefined;
        return inGroup ?? index.get(leaf) ?? null;
      }
      return index.get(foldLabel(label)) ?? null;
    },
    targets,
    titled: (typeId, fold) => {
      let index = targetIndex.get(typeId);
      if (!index) {
        index = new Map();
        for (const t of targets(typeId)) {
          const same = index.get(t.fold);
          if (same) same.push(t);
          else index.set(t.fold, [t]);
        }
        targetIndex.set(typeId, index);
      }
      return index.get(fold) ?? [];
    },
    rowTargets: (typeId) => {
      const list = typeof rows === "function" ? rows() : rows;
      if (list !== rowsSeen) {
        rowsSeen = list;
        rowCache.clear();
      }
      let hit = rowCache.get(typeId);
      if (!hit) {
        hit = list
          .filter((r) => r.typeId === typeId)
          .map((r, i) => ({ key: r.key, fold: foldLabel(r.cells[TITLE] ?? ""), n: i + 1 }))
          .filter((r) => r.fold);
        rowCache.set(typeId, hit);
      }
      return hit;
    },
    entity: (id) => (byId ??= new Map(entities.map((e) => [e.id, e]))).get(id),
    file: (key) => staged.get(key),
  };
}

/* ── Values ─────────────────────────────────────────────────────────────── */

/** "a; b" → ["a", "b"]. */
export const splitValues = (v: string) =>
  v
    .split(";")
    .map((x) => x.trim())
    .filter(Boolean);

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

/** Up to three labels near `label`, nearest first. */
function near(labels: { label: string; fold: string }[], label: string): string[] {
  const q = foldLabel(label);
  return labels
    .map((v) => ({ label: v.label, score: v.fold.startsWith(q) || q.startsWith(v.fold) ? 0 : v.fold.includes(q) || q.includes(v.fold) ? 1 : distance(q, v.fold) }))
    .filter((x) => x.score <= 3)
    .sort((a, b) => a.score - b.score)
    .slice(0, 3)
    .map((x) => x.label);
}

const accepted = (row: BatchRow, colId: string, label: string) => !!row.asNew?.[colId]?.includes(foldLabel(label));

/** One title typed in a relationship cell, resolved: an existing entity, a
 *  new one the run will create, or a title close to several that the reader
 *  has to settle. */
export interface RelationPart {
  text: string;
  id?: string;
  isNew?: boolean;
  /** Entities whose title contains the text, when none is the text. */
  close?: string[];
  closeCount?: number;
  near?: string[];
  /** A row of this batch with the text as its title: the part links to the
   *  entity that row becomes. */
  rowKey?: string;
  rowN?: number;
  /** Several entities with the text as their exact title, none chosen yet. */
  twins?: GridTarget[];
}

/** The titles a relationship cell names: the import's list while the cell
 *  still reads as it joins, else the text split on ";". */
export function relationTitles(row: BatchRow, colId: string, value: string): string[] {
  const kept = row.titles?.[colId];
  return kept && kept.join("; ") === value.trim() ? kept : splitValues(value);
}

export function relationParts(row: BatchRow, col: BatchColumn & { kind: "relation" }, value: string, L: GridLookups, suggest = true): RelationPart[] {
  return relationTitles(row, col.id, value).map((text) => {
    const q = foldLabel(text);
    // The batch's own row first: creating it as a related entity as well
    // would make it twice.
    const own = L.rowTargets(col.targetTypeId).find((r) => r.fold === q && r.key !== row.key);
    if (own) return { text, rowKey: own.key, rowN: own.n };
    const exact = L.titled(col.targetTypeId, q);
    if (exact.length === 1) return { text, id: exact[0].id };
    if (exact.length > 1) {
      // Never picked in silence: the reader chooses which one.
      const picked = row.picks?.[col.id]?.[q];
      return picked && exact.some((t) => t.id === picked) ? { text, id: picked } : { text, twins: exact };
    }
    if (accepted(row, col.id, text)) return { text, isNew: true };
    const targets = L.targets(col.targetTypeId);
    const close = targets.filter((t) => t.fold.includes(q));
    if (close.length) return { text, close: close.slice(0, 3).map((t) => t.title), closeCount: close.length };
    return { text, isNew: true, near: suggest ? near(targets.map((t) => ({ label: t.title, fold: t.fold })), text).slice(0, 1) : [] };
  });
}

/* ── Typed text ─────────────────────────────────────────────────────────── */

/** A link cell: a URL, or Uwazi's "label|url". */
export function linkParts(v: string): { label: string; url: string } {
  const at = v.indexOf("|");
  return at < 0 ? { label: "", url: v.trim() } : { label: v.slice(0, at).trim(), url: v.slice(at + 1).trim() };
}

/** A geolocation cell: Uwazi's "lat|lon", or "lat, lon". Null when the text
 *  is not two numbers on the globe. */
export function geoParts(v: string): { lat: number; lon: number } | null {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[|,;]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(v);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

const pad = (n: number) => String(n).padStart(2, "0");
const asRecordDate = (d: Date) => `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;

/** A date range cell: Uwazi's "from:to" (either end may be empty), or
 *  "from – to". Each end as the record writes dates; null when an end is not
 *  a date or both are empty. */
export function rangeParts(v: string): { from: string; to: string } | null {
  const sep = v.includes(":") ? ":" : v.includes("–") ? "–" : v.includes(" - ") ? " - " : null;
  const [a, b] = sep ? [v.slice(0, v.indexOf(sep)), v.slice(v.indexOf(sep) + sep.length)] : [v, ""];
  const from = a.trim() ? parseDateValue(a) : null;
  const to = b.trim() ? parseDateValue(b) : null;
  if ((a.trim() && !from) || (b.trim() && !to) || (!from && !to)) return null;
  return { from: from ? asRecordDate(from) : "", to: to ? asRecordDate(to) : "" };
}

/* ── Cells ──────────────────────────────────────────────────────────────── */

/** What the focused cell's line offers. The grid runs it by `kind`. */
export interface CellAction {
  kind: "use" | "as-new" | "pick" | "retry" | "remove-file" | "add-again" | "choose" | "remove-files" | "clear-id" | "drop-wanted";
  label: string;
  /** `use`: the text to replace and what replaces it. `as-new`: the label. */
  from?: string;
  to?: string;
  /** `pick`: the entity chosen for the title in `to`. */
  id?: string;
  /** Carbon text: the action adds something (a thesaurus value, an entity). */
  adds?: boolean;
}

/** Something the run will create that is not a row. */
export interface NewItem {
  kind: "entity" | "value";
  label: string;
  /** The target template's id, or the thesaurus's. */
  groupId: string;
  groupName: string;
}

export interface CellInfo {
  /** `warn`: the value blocks its row. `fail`: something failed. */
  tint: "" | "warn" | "fail";
  /** Counts in the row's "N to fix". */
  blocks: boolean;
  /** Required and empty, on a row that may be created without it. */
  missing: boolean;
  /** "required", in an empty required cell. */
  placeholder?: string;
  /** The focused cell's line, after "Row N, Column: ". */
  message?: string;
  actions?: CellAction[];
  news?: NewItem[];
}

const OK: CellInfo = { tint: "", blocks: false, missing: false };
const KIND_WORD: Record<FileKind, string> = { pdf: "PDF", image: "image", audio: "audio file", video: "video", document: "file", link: "link" };
/** The chip a non-PDF shows in place of the document icon. */
export const KIND_LABEL: Record<FileKind, string> = { pdf: "PDF", image: "Image", audio: "Audio", video: "Video", document: "File", link: "Link" };

function fileInfo(ref: BatchFileRef, L: GridLookups): CellInfo {
  const s = L.file(ref.key);
  if (!s || s.state === "missing")
    return {
      tint: "fail",
      blocks: true,
      missing: false,
      message: `the browser no longer has ${ref.name}. Add it again or remove it.`,
      actions: [
        { kind: "add-again", label: "Add again" },
        { kind: "remove-file", label: "Remove file" },
      ],
    };
  if (s.state === "failed")
    return {
      tint: "fail",
      blocks: true,
      missing: false,
      message: `${ref.name} did not upload${s.error ? ` (${s.error.replace(/\.$/, "")})` : ""}.`,
      actions: [...(s.retry ? [{ kind: "retry" as const, label: "Retry" }] : []), { kind: "remove-file", label: "Remove file" }],
    };
  return {
    ...OK,
    ...(ref.kind === "pdf" ? {} : { message: `${/^[aeiou]/.test(KIND_WORD[ref.kind]) ? "an" : "a"} ${KIND_WORD[ref.kind]}. It will be this entity's supporting file in Uwazi.` }),
    actions: [{ kind: "remove-file", label: "Remove file" }],
  };
}

/** Whether a row holds anything. An empty row has no status and no checks. */
export function rowFilled(row: BatchRow, grid: TemplateGrid, valueOf: (colId: string) => string): boolean {
  if (row.doc || row.files?.length) return true;
  return grid.columns.some((c) => (c.kind === "title" || c.kind === "field" || c.kind === "relation") && !!valueOf(c.id).trim());
}

/** One cell's state. `value` is what the cell holds now (a column set to
 *  "All rows" hands every row the first row's value). */
export function cellInfo(row: BatchRow, col: BatchColumn, value: string, L: GridLookups, suggest = true): CellInfo {
  const v = value.trim();
  const typeName = L.typeName(row.typeId);
  if (col.kind === "doc") {
    if (!row.doc && row.wanted?.doc)
      return {
        tint: "warn",
        blocks: true,
        missing: false,
        message: `“${row.wanted.doc}” was not in the ZIP. Drop it on the row, or create the row without it.`,
        actions: [
          { kind: "choose", label: "Choose a file" },
          { kind: "drop-wanted", label: "Create it without the file" },
        ],
      };
    if (!row.doc) return { ...OK, message: "drop a PDF on the row, or press Enter to choose one.", actions: [{ kind: "choose", label: "Choose a file" }] };
    return fileInfo(row.doc, L);
  }
  if (col.kind === "files") {
    const list = row.files ?? [];
    const wanted = row.wanted?.files ?? [];
    if (!list.length && wanted.length)
      return {
        tint: "warn",
        blocks: true,
        missing: false,
        message: `${wanted.map((n) => `“${n}”`).join(", ")} ${wanted.length === 1 ? "was" : "were"} not in the ZIP. Drop ${wanted.length === 1 ? "it" : "them"} on the row, or create the row without ${wanted.length === 1 ? "it" : "them"}.`,
        actions: [
          { kind: "choose", label: "Choose files" },
          { kind: "drop-wanted", label: `Create it without ${wanted.length === 1 ? "the file" : "them"}` },
        ],
      };
    if (!list.length) return { ...OK, message: "drop files on the row, or press Enter to choose them.", actions: [{ kind: "choose", label: "Choose files" }] };
    const infos = list.map((f) => fileInfo(f, L));
    const bad = infos.find((i) => i.blocks);
    if (bad) return { ...bad, actions: [...(bad.actions ?? []).filter((a) => a.kind === "retry"), { kind: "remove-files", label: list.length === 1 ? "Remove file" : "Remove all" }] };
    return {
      ...OK,
      message: `${list.map((f) => f.name).join(", ")}.`,
      actions: [
        { kind: "choose", label: "Add files" },
        { kind: "remove-files", label: list.length === 1 ? "Remove file" : "Remove all" },
      ],
    };
  }
  if (col.kind === "title") return v ? OK : { tint: "warn", blocks: true, missing: false, placeholder: "required", message: "every entity needs a title." };
  if (!v) {
    if (!col.required) return OK;
    return row.origin === "typed"
      ? { tint: "warn", blocks: true, missing: false, placeholder: "required", message: `required by ${typeName}.` }
      : {
          tint: "",
          blocks: false,
          missing: true,
          placeholder: "required",
          message: `required by ${typeName}. This row came from ${row.origin === "file" ? "a file" : "an import"}, so it can be created as Incomplete.`,
        };
  }
  if (col.kind === "relation") {
    const parts = relationParts(row, col, v, L, suggest);
    const target = L.typeName(col.targetTypeId);
    const twin = parts.find((p) => p.twins);
    if (twin) {
      const dates = twin.twins!.map((t) => t.createdAt ?? "");
      return {
        tint: "warn",
        blocks: true,
        missing: false,
        message: `${twin.twins!.length.toLocaleString()} ${target} are titled “${twin.text}”: choose one.`,
        actions: twin.twins!.slice(0, 4).map((t, i) => ({
          kind: "pick" as const,
          label: `Use the ${target}${t.createdAt ? ` created ${t.createdAt}` : ""}${dates.indexOf(t.createdAt ?? "") !== i ? ` (${i + 1})` : ""}`,
          to: twin.text,
          id: t.id,
        })),
      };
    }
    const open = parts.find((p) => p.close);
    if (open)
      return {
        tint: "warn",
        blocks: true,
        missing: false,
        message:
          open.closeCount === 1
            ? `“${open.text}” is part of one ${target}'s title. Use it, or create a new one.`
            : `“${open.text}” matches ${open.closeCount!.toLocaleString()} ${target}: choose one.`,
        actions: [
          ...open.close!.map((t) => ({ kind: "use" as const, label: `Use “${t}”`, from: open.text, to: t })),
          { kind: "as-new", label: `Create “${open.text}” as a new ${target}`, to: open.text, adds: true },
        ],
      };
    const fresh = parts.filter((p) => p.isNew);
    const ownRow = parts.find((p) => p.rowKey);
    if (!fresh.length)
      return ownRow ? { ...OK, message: `“${ownRow.text}” is ${target} row ${ownRow.rowN} of this batch: it links to the entity that row becomes.` } : OK;
    const first = fresh[0];
    return {
      ...OK,
      message: `“${first.text}” matches no ${target}. Creating this batch will also create it as a new ${target}.`,
      actions: (first.near ?? []).map((t) => ({ kind: "use" as const, label: `Use “${t}”`, from: first.text, to: t })),
      news: fresh.map((p) => ({ kind: "entity", label: p.text, groupId: col.targetTypeId, groupName: target })),
    };
  }
  const f = col.field;
  if (f.type === "select" || f.type === "multiselect") {
    const labels = f.type === "select" ? [v] : splitValues(v);
    const unknown = labels.filter((x) => !L.option(row.typeId, f, x));
    if (!unknown.length) return OK;
    const options = L.options(row.typeId, f);
    const t = L.thesaurus(row.typeId, f);
    const bad = unknown.find((x) => !accepted(row, col.id, x));
    if (bad)
      return {
        tint: "warn",
        blocks: true,
        missing: false,
        message: `“${bad}” is not a value of ${col.label}.`,
        actions: [
          ...(suggest ? near(options.map((o) => ({ label: o.label, fold: foldLabel(o.label) })), bad) : []).map((s) => ({ kind: "use" as const, label: `Use “${s}”`, from: bad, to: s })),
          // "�" is a character the file's reading lost: never a value.
          ...(t && !bad.includes("\uFFFD") ? [{ kind: "as-new" as const, label: `Add “${bad}” to ${t.name}`, to: bad, adds: true }] : []),
        ],
      };
    return {
      ...OK,
      message: `“${unknown[0]}” will be added to ${t?.name ?? col.label} when this batch is created.`,
      news: unknown.map((x) => ({ kind: "value", label: x, groupId: t?.id ?? "", groupName: t?.name ?? col.label })),
    };
  }
  const bad = (message: string): CellInfo => ({ tint: "warn", blocks: true, missing: false, message });
  if (f.propertyType === "geolocation") return geoParts(v) ? OK : bad(`“${v}” is not a location; use latitude|longitude (14.6349|-90.5069).`);
  if (f.propertyType === "daterange") return rangeParts(v) ? OK : bad(`“${v}” is not a date range; use dd/mm/yyyy:dd/mm/yyyy.`);
  // Warnings (a far-off date, an http link) do not hold a row back.
  const issue = fieldIssue(f, f.type === "link" ? linkParts(v).url : v);
  if (issue?.severity !== "error") return OK;
  return {
    tint: "warn",
    blocks: true,
    missing: false,
    message:
      valueKindOf(f) === "date"
        ? `“${v}” is not a date; use dd/mm/yyyy.`
        : valueKindOf(f) === "numeric"
          ? `“${v}” is not a number.`
          : f.type === "link"
            ? `“${v}” is not a link; use label|https://… or the address alone.`
            : issue.message.charAt(0).toLowerCase() + issue.message.slice(1),
  };
}

/* ── Rows' status ───────────────────────────────────────────────────────── */

export type RowStatus =
  | { kind: "ready" }
  /** Would be created without a value its template requires. `choice`: the
   *  reader decides (the row came from a file or an import); otherwise the
   *  grid has no column for the property and the row is created as it is. */
  | { kind: "incomplete"; missing: string[]; choice: boolean }
  | { kind: "fix"; n: number }
  | { kind: "refused"; reason: string };

export interface RowCheck {
  filled: boolean;
  status: RowStatus | null;
  infos: Record<string, CellInfo>;
  /** The first column that blocks, for "go to the first". */
  firstBad?: string;
  /** The entity this row updates instead of creating one (an import's `id`
   *  column naming an entity of the row's template). */
  update?: { id: string; title: string };
}

export function checkRow(row: BatchRow, grid: TemplateGrid, valueOf: (colId: string) => string, L: GridLookups, suggest = true): RowCheck {
  const filled = rowFilled(row, grid, valueOf);
  if (!filled) return { filled, status: null, infos: {} };
  const infos: Record<string, CellInfo> = {};
  let n = 0;
  let firstBad: string | undefined;
  const missing: string[] = [];
  for (const c of grid.columns) {
    const info = cellInfo(row, c, c.kind === "doc" || c.kind === "files" ? "" : valueOf(c.id), L, suggest);
    infos[c.id] = info;
    if (info.blocks) {
      n++;
      firstBad ??= c.id;
    }
    if (info.missing) missing.push(c.label);
  }
  // Uwazi's `id` column: an entity of this template is updated, its values
  // replaced by the row's; an id nothing has creates a new entity; an id of
  // another template cannot be either.
  let update: RowCheck["update"];
  const id = row.cells[UPDATE_ID]?.trim();
  const existing = id ? L.entity(id) : undefined;
  if (existing && existing.typeId === row.typeId) {
    update = { id: existing.id, title: existing.title };
    if (!infos[TITLE].blocks) infos[TITLE] = { ...infos[TITLE], message: `this row updates “${existing.title}” (id ${existing.id}): its values are replaced by the row's.` };
  } else if (existing && !infos[TITLE].blocks) {
    infos[TITLE] = { tint: "warn", blocks: true, missing: false, message: `id “${id}” is ${withArticle(L.typeName(existing.typeId))} (“${existing.title}”), not ${withArticle(L.typeName(row.typeId))}. Move the row to that template or clear its id.`, actions: [{ kind: "clear-id", label: "Clear the id: create a new entity" }] };
    n++;
    firstBad ??= TITLE;
  }
  const status: RowStatus = n
    ? { kind: "fix", n }
    : row.refused
      ? { kind: "refused", reason: row.refused }
      : missing.length || grid.requiredLeft.length
        ? { kind: "incomplete", missing: [...missing, ...grid.requiredLeft], choice: missing.length > 0 }
        : { kind: "ready" };
  return { filled, status, infos, firstBad, ...(update ? { update } : {}) };
}

const withArticle = (name: string) => `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`;

/* ── A row as an entity ─────────────────────────────────────────────────── */

/** A row's values as the fields of its record, in every language.
 *  `valueIdFor` resolves a thesaurus label (the run has added the new values
 *  by then) and `relationIds` the entities a relationship cell names. */
export function rowFields(
  row: BatchRow,
  grid: TemplateGrid,
  valueOf: (colId: string) => string,
  L: GridLookups,
  relationIds: (col: BatchColumn & { kind: "relation" }) => string[],
): Record<Language, AnyMetadataField[]> {
  const fresh = templateFields(row.typeId, L.corpus, { newEntity: true });
  const byLang = Object.fromEntries(LANGUAGES.map((l) => [l, fresh[l].map((f) => ({ ...f }) as AnyMetadataField)])) as Record<Language, AnyMetadataField[]>;
  for (const c of grid.columns) {
    const raw = c.kind === "field" || c.kind === "relation" ? valueOf(c.id).trim() : "";
    if (!raw) continue;
    if (c.kind === "relation") {
      const ids = relationIds(c);
      if (!ids.length) continue;
      for (const l of LANGUAGES) {
        const target = templateMirror(L.corpus, c.targetTypeId);
        byLang[l] = [...byLang[l].filter((x) => x.id !== c.id), { ...blankRelationship(L.corpus, c.prop, l, target), connectedEntityIds: ids }];
      }
      continue;
    }
    if (c.kind !== "field") continue;
    const f = c.field;
    if (f.type === "select" || f.type === "multiselect") {
      const labels = f.type === "select" ? [raw] : splitValues(raw);
      const keys = labels.map((x) => L.option(row.typeId, f, x)?.id).filter((k): k is string => !!k);
      const t = L.thesaurus(row.typeId, f);
      const { byLang: lab, ids } = labelsForKeys(keys, t ? t.values : null, L.corpus);
      for (const l of LANGUAGES) {
        const target = byLang[l].find((x) => x.id === f.id) as MetadataField | undefined;
        if (!target) continue;
        target.value = lab[l].join(", ");
        if (f.type === "multiselect") target.values = lab[l];
        target.valueIds = ids.filter((x): x is string => !!x);
      }
      continue;
    }
    // The typed values a display string cannot hold are written with it.
    let typed: Partial<MetadataField> = { value: raw };
    if (f.type === "date" && !f.list) {
      const d = parseDateValue(raw);
      if (d) typed = { value: asRecordDate(d) };
    } else if (f.type === "link") typed = withLink(linkParts(raw));
    else if (f.propertyType === "geolocation") {
      const geo = geoParts(raw);
      if (geo) typed = withGeo(geo);
    } else if (f.propertyType === "daterange") {
      const range = rangeParts(raw);
      if (range) typed = withRanges([range], false);
    }
    const plain = f.type === "text" || f.type === "multiline";
    for (const l of LANGUAGES) {
      const target = byLang[l].find((x) => x.id === f.id) as MetadataField | undefined;
      if (!target) continue;
      Object.assign(target, typed);
      // An import's column for this language (`property__es`) wins over the
      // grid's one value.
      const own = plain && !f.propertyType?.match(/^(numeric|geolocation|daterange|generatedid)$/) ? row.cells[langCell(f.id, l)]?.trim() : "";
      if (own) target.value = own;
    }
  }
  return byLang;
}

/* ── Copy ───────────────────────────────────────────────────────────────── */

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** "9 Diligencia and 4 Documento". */
export function byTemplateText(counts: [name: string, n: number][]): string {
  const parts = counts.filter(([, n]) => n > 0).map(([name, n]) => `${n.toLocaleString()} ${name}`);
  return parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** Where a batch's rows came from, as its notification and log entry say it. */
export interface BatchSource {
  kind: "typed" | "files" | "import";
  /** Files dropped or picked; an import's filename. */
  files?: number;
  name?: string;
}
/** Where one row's entity came from, for its intake facts: an imported row
 *  keeps its file and row, a row made from a file its filename. */
export function rowSource(row: BatchRow, n: number): { kind: "import"; filename: string; row: number } | { kind: "upload"; filename: string } | { kind: "batch"; row: number } {
  if (row.src) return { kind: "import", filename: row.src.name, row: row.src.row };
  if (row.origin === "file" && row.doc) return { kind: "upload", filename: row.doc.name };
  return { kind: "batch", row: n };
}

export function sourceText(s: BatchSource): string {
  if (s.kind === "import") return s.name ? `from ${s.name}` : "from an import";
  if (s.kind === "files") return `from ${plural(s.files ?? 0, "dropped file")}`;
  return "from typed rows";
}

/** "30 Nov, 14:32": how a batch is named in the Status facet and its chip. */
export function batchLabel(at: number): string {
  const d = new Date(at);
  const month = d.toLocaleString("en", { month: "short" });
  return `Batch · ${d.getDate()} ${month}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
