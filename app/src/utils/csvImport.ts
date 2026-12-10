import { LANGUAGE_NAMES, LANGUAGES, type Language } from "../atoms/language";
import type { Corpus } from "../data/entityChanges";
import { templateMirror } from "../data/templates/mirror";
import {
  TITLE,
  UPDATE_ID,
  checkRow,
  langCell,
  plural,
  relationTitles,
  splitValues,
  valueColumns,
  type BatchColumn,
  type BatchRow,
  type GridLookups,
  type NewItem,
  type RowCheck,
  type TemplateGrid,
} from "./batchGrid";
import { templateFields } from "./createEntity";
import { foldLabel, valueKindOf } from "./createRules";
import { titleKey, titleMatch } from "./titleMatch";
import { csvText, decodeCsv, garbled, looksBinary, openZip, parseCsv, type ParsedCsv, type ZipArchive } from "./csvParse";
import { parseDateValue } from "./dateValue";
import type { MetadataField } from "../data/metadata";

/** Import spreadsheet's rules, apart from its drawing: reading the file,
 *  matching its columns to a template, turning each row into a batch row,
 *  and saying what the rows would do before anything is created.
 *
 *  A row becomes a `BatchRow` and is checked by the grid's own `checkRow`,
 *  so the mapping step, the grid and the background job cannot disagree
 *  about a value. Uwazi's CSV forms are translated to the grid's on the way
 *  in: several values with "|" (a multiselect also ";"), a thesaurus value
 *  as "parent::child", dates in the collection's format or ISO. */

/** Up to this many rows open in the grid; more run as a background job. */
export const IMPORT_GRID_ROWS = 1000;

/* ── The file ───────────────────────────────────────────────────────────── */

export interface ImportFile {
  name: string;
  size: number;
  csv: ParsedCsv;
  /** A ZIP's other root files, by name: the documents its rows name. */
  zip?: ZipArchive;
  zipFiles?: string[];
  /** Files in folders inside the ZIP: Uwazi skips them, so they are counted
   *  and not used. */
  nested?: number;
  /** The bytes were not UTF-8 and were read as Windows-1252. */
  encoding?: "windows-1252";
}

export type ImportRead = { ok: true; file: ImportFile } | { ok: false; error: string };

/** Read a chosen file. Every refusal names the file and what to do. */
export async function readImportFile(f: File): Promise<ImportRead> {
  const name = f.name;
  let bytes: Uint8Array;
  let zip: ZipArchive | undefined;
  if (/\.zip$/i.test(name)) {
    try {
      zip = await openZip(f);
    } catch (e) {
      return { ok: false, error: `“${name}” could not be read as a ZIP (${(e as Error).message}).` };
    }
    // Uwazi's name, in any case: Windows does not mind "Import.csv".
    const csvName = zip.names.find((n) => n.toLowerCase() === "import.csv");
    const csv = csvName ? await zip.file(csvName) : null;
    if (!csv)
      return {
        ok: false,
        error: zip.names.some((n) => /(^|\/)import\.csv$/i.test(n))
          ? `import.csv is inside a folder in “${name}”. Put it at the root of the ZIP, beside the files.`
          : `“${name}” has no import.csv at its root. The spreadsheet must have that name.`,
      };
    bytes = new Uint8Array(await csv.arrayBuffer());
  } else bytes = new Uint8Array(await f.arrayBuffer());
  const { text, encoding } = decodeCsv(bytes);
  if (looksBinary(text)) return { ok: false, error: `“${zip ? "import.csv" : name}” does not read as text. Save the spreadsheet as CSV (UTF-8) and choose it again.` };
  const csv = parseCsv(text);
  if (!csv.header.some(Boolean)) return { ok: false, error: `“${name}” is empty.` };
  if (csv.header.length < 2 && !csv.rows.length) return { ok: false, error: `“${name}” has one column and no rows. A spreadsheet needs a header row, then one row per entity.` };
  if (!csv.rows.length) return { ok: false, error: `“${name}” has a header row and no rows under it.` };
  const root = zip ? zip.names.filter((n) => !n.includes("/") && n.toLowerCase() !== "import.csv") : undefined;
  return {
    ok: true,
    file: {
      name,
      size: f.size,
      csv,
      ...(zip ? { zip, zipFiles: root, nested: zip.names.filter((n) => n.includes("/")).length } : {}),
      ...(encoding === "windows-1252" ? { encoding } : {}),
    },
  };
}

/* ── Columns ────────────────────────────────────────────────────────────── */

/** The ZIP's documents: Uwazi's `file` and `attachments` columns. */
export const ZIP_FILE = "__file";
export const ZIP_ATTACHMENTS = "__attachments";

export interface ImportTarget {
  id: string;
  label: string;
  col?: BatchColumn;
}

/** What a spreadsheet column may become: the grid's value columns, the id
 *  of an entity to update and, for a ZIP, the two file columns. */
export function importTargets(grid: TemplateGrid, zip: boolean): ImportTarget[] {
  return [
    ...valueColumns(grid).map((c) => ({ id: c.id, label: c.label + (c.required ? "*" : ""), col: c })),
    { id: UPDATE_ID, label: "Entity id (update existing)" },
    ...(zip
      ? [
          { id: ZIP_FILE, label: "Document (a file in the ZIP)" },
          { id: ZIP_ATTACHMENTS, label: "Supporting files (in the ZIP)" },
        ]
      : []),
  ];
}

/** One spreadsheet column's place: a target's id (null: not imported) and,
 *  for a `property__es` column, its language. */
export interface ColumnMap {
  target: string | null;
  lang?: Language;
  /** Why an unmatched column is left out, when it is known. */
  why?: string;
  /** The place came from the last import into this template. */
  remembered?: boolean;
  /** The reader set it (or it gave way to a column the reader set). */
  chosen?: boolean;
}

const LANG_SUFFIX = /^(.*?)__([a-z]{2})$/i;
/** "fecha_del_hecho" and "Fecha del hecho" are one name. */
const foldName = (s: string) => foldLabel(s.replace(/[_\s]+/g, " "));

const memoryKey = (corpus: Corpus, typeId: string) => `uwazi:import:mapping:${corpus}:${typeId}`;
function remembered(corpus: Corpus, typeId: string): Record<string, { target: string | null; lang?: Language }> {
  try {
    const raw = JSON.parse(localStorage.getItem(memoryKey(corpus, typeId)) ?? "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}
/** Keep where each header went, for the next import into this template:
 *  the columns placed, and the ones the reader chose to skip. A column left
 *  out only because no property matched is not kept, so a property added
 *  later with its name matches it. */
export function rememberMapping(corpus: Corpus, typeId: string, header: string[], mapping: ColumnMap[]) {
  try {
    const was = remembered(corpus, typeId);
    header.forEach((h, j) => {
      if (!h.trim()) return;
      const m = mapping[j];
      if (m?.target || m?.chosen || m?.remembered) was[foldName(h)] = { target: m?.target ?? null, ...(m?.lang ? { lang: m.lang } : {}) };
      else delete was[foldName(h)];
    });
    localStorage.setItem(memoryKey(corpus, typeId), JSON.stringify(was));
  } catch {
    // Storage blocked: the next import matches by name again.
  }
}
export function forgetMapping(corpus: Corpus, typeId: string) {
  try {
    localStorage.removeItem(memoryKey(corpus, typeId));
  } catch {
    // Nothing to forget.
  }
}

/** The language a header's `__es` suffix names, when it has one. */
export function headerLang(h: string): Language | undefined {
  const m = LANG_SUFFIX.exec(h.trim());
  return m ? LANGUAGES.find((l) => l === m[2].toUpperCase()) : undefined;
}

/** Place every header: where the last import into this template put it,
 *  else by name. A header matches a property's name ("fecha_del_hecho") or
 *  its label in any language, case- and accent-blind; "Title" and the
 *  template's own title label match Title; `id`, `file` and `attachments`
 *  are Uwazi's. A `__es` suffix names the column's language. */
export function autoMap({
  header,
  corpus,
  typeId,
  grid,
  zip,
  useMemory = true,
}: {
  header: string[];
  corpus: Corpus;
  typeId: string;
  grid: TemplateGrid;
  zip: boolean;
  useMemory?: boolean;
}): ColumnMap[] {
  const template = templateMirror(corpus, typeId);
  const targets = new Set(importTargets(grid, zip).map((t) => t.id));
  const byName = new Map<string, string>();
  const put = (name: string | undefined, id: string) => {
    const k = name ? foldName(name) : "";
    if (k && !byName.has(k)) byName.set(k, id);
  };
  for (const n of ["title", "título", "titre", "العنوان", template?.commonProperties.find((p) => p.name === TITLE)?.label]) put(n, TITLE);
  put("id", UPDATE_ID);
  for (const n of ["file", "files"]) put(n, ZIP_FILE);
  put("attachments", ZIP_ATTACHMENTS);
  const fields = templateFields(typeId, corpus);
  const cols = valueColumns(grid).filter((c) => c.kind !== "title");
  for (const c of cols) put(c.id, c.id);
  for (const c of cols) {
    put(c.label, c.id);
    for (const l of LANGUAGES) put(fields[l]?.find((f) => f.id === c.id)?.label, c.id);
  }
  // A property the grid has no column for is named, so its column is not
  // skipped without a reason.
  const left = new Map<string, string>();
  for (const p of template?.properties ?? [])
    if (!targets.has(p.name))
      for (const n of [p.name, p.label]) left.set(foldName(n), p.label);
  const memory = useMemory ? remembered(corpus, typeId) : {};
  const used = new Set<string>();
  return header.map((h): ColumnMap => {
    const m = LANG_SUFFIX.exec(h.trim());
    const lang = m ? LANGUAGES.find((l) => l === m[2].toUpperCase()) : undefined;
    const base = lang && m ? m[1] : h;
    const key = foldName(h);
    const was = memory[key];
    if (was && (was.target === null || targets.has(was.target))) {
      const k = `${was.target}:${was.lang ?? ""}`;
      if (was.target === null || !used.has(k)) {
        used.add(k);
        return { target: was.target, ...(was.lang ? { lang: was.lang } : {}), remembered: true };
      }
    }
    const id = byName.get(foldName(base));
    if (id && targets.has(id)) {
      const k = `${id}:${lang ?? ""}`;
      if (used.has(k)) return { target: null, why: "Another column already fills this property." };
      used.add(k);
      return { target: id, ...(lang ? { lang } : {}) };
    }
    if ((id === ZIP_FILE || id === ZIP_ATTACHMENTS) && !zip) return { target: null, why: "Files come with a ZIP: import.csv and the files at its root." };
    const gone = left.get(foldName(base));
    return { target: null, why: gone ? `${gone} has no place in a row. Add it from each entity's form.` : h.trim() ? "No property has this name." : "The column has no header." };
  });
}

/* ── Rows ───────────────────────────────────────────────────────────────── */

const pad = (n: number) => String(n).padStart(2, "0");
/** ISO dates ("2019-03-12", "2019/03/12", with or without a time) as the
 *  collection writes them. Anything else is left for the date check. */
function recordDate(v: string): string {
  // Day first with hyphens or dots ("16-10-2017") is the collection's
  // format with another separator.
  const dmy = /^(\d{1,2})[-.](\d{1,2})[-.](\d{4})$/.exec(v.trim());
  if (dmy) return parseDateValue(`${dmy[1]}/${dmy[2]}/${dmy[3]}`) ? `${pad(+dmy[1])}/${pad(+dmy[2])}/${dmy[3]}` : v;
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ].*)?$/.exec(v.trim());
  if (!m) return v;
  const d = parseDateValue(`${m[1]}-${pad(+m[2])}-${pad(+m[3])}`);
  return d ? `${pad(+m[3])}/${pad(+m[2])}/${m[1]}` : v;
}
/** A relationship cell's titles: Uwazi separates them with "|". */
const relationList = (v: string) =>
  v
    .split("|")
    .map((x) => x.trim())
    .filter(Boolean);
/** "Americas::Honduras" names Honduras. */
const leaf = (v: string) => v.split("::").pop()!.trim();

/** One spreadsheet cell as the grid's cell text. `several(label)`: the
 *  label is a value in more than one group of the column's thesaurus, so
 *  "group::value" keeps its group to say which. */
function cellText(col: BatchColumn | undefined, v: string, several: (f: MetadataField, label: string) => boolean = () => false): string {
  if (!col || !v) return v;
  if (col.kind === "relation") return relationList(v).join("; ");
  if (col.kind !== "field") return v;
  const f = col.field;
  const named = (x: string) => (x.includes("::") && several(f, leaf(x)) ? x.split("::").map((p) => p.trim()).join("::") : leaf(x));
  if (f.type === "select") return named(v);
  if (f.type === "multiselect")
    return v
      .split(/[|;]/)
      .map(named)
      .filter(Boolean)
      .join("; ");
  if (f.type === "date" && !f.list) return recordDate(v);
  if (f.propertyType === "daterange") {
    // "2019-01-01:2019-02-01": each end may be ISO.
    const at = v.indexOf(":");
    return at < 0 ? recordDate(v) : `${recordDate(v.slice(0, at))}:${recordDate(v.slice(at + 1))}`;
  }
  return v;
}

let rowSeq = 0;

/** The file's rows as batch rows of `typeId`, in the file's order. `addNew`
 *  names the select columns whose unknown values the reader chose to add to
 *  their thesaurus. */
export function importRows({
  file,
  mapping,
  typeId,
  grid,
  language,
  addNew,
  L,
}: {
  file: ImportFile;
  mapping: ColumnMap[];
  typeId: string;
  grid: TemplateGrid;
  language: Language;
  addNew: ReadonlySet<string>;
  L: GridLookups;
}): BatchRow[] {
  const cols = new Map(grid.columns.map((c) => [c.id, c]));
  const stamp = Date.now().toString(36);
  const several = (f: MetadataField, label: string) => L.options(typeId, f).filter((o) => foldLabel(o.label) === foldLabel(label)).length > 1;
  return file.csv.rows.map((raw, i) => {
    const cells: Record<string, string> = {};
    const later: [string, string][] = [];
    // A title holding ";" would split in two from the joined cell: the list
    // is kept as the file gave it.
    const titles: Record<string, string[]> = {};
    mapping.forEach((m, j) => {
      const v = (raw[j] ?? "").trim();
      if (!m.target || !v) return;
      const col = cols.get(m.target);
      const text = cellText(col, v, several);
      if (col?.kind === "relation" && (!m.lang || m.lang === language)) {
        const list = relationList(v);
        if (list.some((x) => x.includes(";"))) titles[m.target] = list;
      }
      if (!m.lang || m.lang === language) cells[m.target] = text;
      else {
        // Another language's column: kept beside the grid's value, and the
        // value itself when no column fills the grid's language.
        if (m.target !== TITLE) cells[langCell(m.target, m.lang)] = text;
        later.push([m.target, text]);
      }
    });
    for (const [id, text] of later) if (!cells[id]) cells[id] = text;
    const row: BatchRow = {
      key: `i${stamp}-${++rowSeq}`,
      typeId,
      origin: "import",
      cells,
      src: { name: file.name, row: file.csv.line[i] },
      ...(Object.keys(titles).length ? { titles } : {}),
    };
    for (const id of addNew) {
      const col = cols.get(id);
      const v = cells[id];
      if (!v || col?.kind !== "field") continue;
      const labels = col.field.type === "multiselect" ? splitValues(v) : [v];
      const unknown = labels.filter((x) => !L.option(typeId, col.field, x) && !garbled(x)).map(foldLabel);
      if (unknown.length) row.asNew = { ...row.asNew, [id]: unknown };
    }
    return row;
  });
}

/** The ZIP files a row names that the ZIP does not hold. */
export function missingZipFiles(row: BatchRow, zipFiles: ReadonlySet<string> | undefined): string[] {
  if (!zipFiles) return [];
  return zipNames(row).all.filter((n) => !zipFiles.has(n));
}
/** The ZIP files a row names, NFC as the ZIP's names are. */
export function zipNames(row: BatchRow): { doc?: string; attachments: string[]; all: string[] } {
  const doc = row.cells[ZIP_FILE]?.trim().normalize("NFC") || undefined;
  const attachments = (row.cells[ZIP_ATTACHMENTS] ?? "")
    .split("|")
    .map((x) => x.trim().normalize("NFC"))
    .filter(Boolean);
  return { doc, attachments, all: [...(doc ? [doc] : []), ...attachments] };
}

/* ── What the rows would do ─────────────────────────────────────────────── */

export interface ColumnReport {
  /** `warn`: values that hold their rows back. `new`: something will be
   *  created with the rows. `info`: worth knowing. `skip`: not imported. */
  tone: "ok" | "warn" | "new" | "info" | "skip";
  text: string;
  /** Unknown thesaurus values the reader may choose to add. */
  add?: { colId: string; n: number; thesaurus: string; on: boolean };
}

export interface DryRun {
  total: number;
  ready: number;
  incomplete: number;
  fix: number;
  /** Of the rows that would be written, those that update an entity. */
  updates: number;
  entities: NewItem[];
  values: NewItem[];
  files: number;
  /** A background import's rows would trip a stop rule (`importStop`) at
   *  this spreadsheet row. */
  stop?: { row: number; reason: string };
}

export interface RowProblem {
  /** The spreadsheet row. */
  row: number;
  property: string;
  message: string;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const quoted = (list: string[], max = 2) =>
  `${list
    .slice(0, max)
    .map((x) => `“${x}”`)
    .join(", ")}${list.length > max ? ` and ${(list.length - max).toLocaleString()} more` : ""}`;

/** Why a row cannot be written, for the import's failed rows: the first
 *  value that blocks it, named with the form it should have. Null: it can. */
export function rowProblem(row: BatchRow, check: RowCheck, grid: TemplateGrid, zipFiles?: ReadonlySet<string>): RowProblem | null {
  const n = row.src?.row ?? 0;
  if (check.status?.kind === "fix" && check.firstBad) {
    const col = grid.columns.find((c) => c.id === check.firstBad);
    return { row: n, property: col?.label ?? "", message: capital(check.infos[check.firstBad]?.message ?? "A value is not valid.") };
  }
  const gone = missingZipFiles(row, zipFiles);
  if (gone.length) return { row: n, property: gone.includes(zipNames(row).doc ?? "") ? "file" : "attachments", message: `${quoted(gone)} ${gone.length === 1 ? "is" : "are"} not at the root of the ZIP.` };
  return null;
}

/** Check every row once and say, per spreadsheet column and in total, what
 *  an import with this mapping would do. Nothing is written. */
export function analyseImport({
  file,
  mapping,
  rows,
  grid,
  L,
  addNew,
  includeIncomplete,
  job = false,
}: {
  file: ImportFile;
  mapping: ColumnMap[];
  rows: BatchRow[];
  grid: TemplateGrid;
  L: GridLookups;
  addNew: ReadonlySet<string>;
  includeIncomplete: boolean;
  /** The rows go to a background import, where a row to fix is a row that
   *  fails, not one that waits in the grid. */
  job?: boolean;
}): { reports: ColumnReport[]; dry: DryRun; problems: RowProblem[] } {
  const held = (n: number) => (job ? (n === 1 ? "That row fails." : "Those rows fail.") : n === 1 ? "It stays to fix." : "They stay to fix.");
  const zipFiles = file.zipFiles ? new Set(file.zipFiles) : undefined;
  const typeName = L.typeName(grid.typeId);
  const checks = rows.map((r) => checkRow(r, grid, (c) => r.cells[c] ?? "", L, false));
  const dry: DryRun = { total: rows.length, ready: 0, incomplete: 0, fix: 0, updates: 0, entities: [], values: [], files: 0 };
  const problems: RowProblem[] = [];
  const seenNew = new Set<string>();
  // The job's stop rules, row by row, as the job will meet them.
  let failed = 0;
  let streak = 0;
  const fails = (i: number, yes: boolean) => {
    if (!job || dry.stop) return;
    failed += yes ? 1 : 0;
    streak = yes ? streak + 1 : 0;
    const reason = importStop(failed, streak, i + 1);
    if (reason) dry.stop = { row: rows[i].src?.row ?? i + 2, reason };
  };
  rows.forEach((row, i) => {
    const check = checks[i];
    const problem = rowProblem(row, check, grid, zipFiles) ?? (check.status ? null : { row: row.src?.row ?? 0, property: "", message: "The row is empty." });
    if (problem) {
      dry.fix++;
      problems.push(problem);
      fails(i, true);
      return;
    }
    const st = check.status!;
    if (st.kind === "incomplete") dry.incomplete++;
    else dry.ready++;
    const left = st.kind === "incomplete" && st.choice && !includeIncomplete;
    fails(i, left);
    if (left) return;
    if (check.update) dry.updates++;
    dry.files += zipNames(row).all.length;
    for (const info of Object.values(check.infos))
      for (const item of info.news ?? []) {
        const k = `${item.kind}|${item.groupId}|${foldLabel(item.label)}`;
        if (seenNew.has(k)) continue;
        seenNew.add(k);
        (item.kind === "entity" ? dry.entities : dry.values).push(item);
      }
  });

  const reports = mapping.map((m, j): ColumnReport => {
    if (!m.target) return { tone: "skip", text: m.why ?? "Not imported." };
    const filled = file.csv.rows.filter((r) => (r[j] ?? "").trim()).length;
    if (m.target === UPDATE_ID) {
      let updates = 0;
      let other = 0;
      for (const r of rows) {
        const e = r.cells[UPDATE_ID] ? L.entity(r.cells[UPDATE_ID].trim()) : undefined;
        if (e?.typeId === grid.typeId) updates++;
        else if (e) other++;
      }
      if (other) return { tone: "warn", text: `${plural(other, "id")} ${other === 1 ? "belongs" : "belong"} to another template. ${held(other)}` };
      if (updates) return { tone: "info", text: `${plural(updates, "row")} ${updates === 1 ? "updates" : "update"} an existing ${typeName}: its values are replaced. ${filled - updates ? `${plural(filled - updates, "id")} ${filled - updates === 1 ? "is" : "are"} new.` : ""}`.trim() };
      return { tone: filled ? "info" : "ok", text: filled ? `No ${typeName} has these ids: every row is a new entity.` : "No values." };
    }
    if (m.target === ZIP_FILE || m.target === ZIP_ATTACHMENTS) {
      const gone = new Set<string>();
      for (const r of rows) {
        const names = zipNames(r);
        for (const n of m.target === ZIP_FILE ? (names.doc ? [names.doc] : []) : names.attachments) if (zipFiles && !zipFiles.has(n)) gone.add(n);
      }
      if (gone.size) return { tone: "warn", text: `${plural(gone.size, "file")} ${gone.size === 1 ? "is" : "are"} not at the root of the ZIP: ${quoted([...gone])}.` };
      return { tone: "ok", text: filled === 1 ? "The row names a file in the ZIP." : filled ? `All ${plural(filled, "row")} name a file in the ZIP.` : "No values." };
    }
    const col = grid.columns.find((c) => c.id === m.target);
    if (!col) return { tone: "skip", text: "Not imported." };
    if (m.lang && m.lang !== L.language && rows.some((r) => r.cells[langCell(col.id, m.lang!)])) {
      const own = mapping.some((x, k) => k !== j && x.target === m.target && (!x.lang || x.lang === L.language));
      if (own && col.kind === "title") return { tone: "info", text: `An entity has one title: the ${LANGUAGE_NAMES[L.language]} column is used.` };
      if (own) return { tone: "info", text: `Kept as the ${LANGUAGE_NAMES[m.lang]} value of ${col.label}.` };
      if (col.kind !== "title") return { tone: "info", text: `Kept as the ${LANGUAGE_NAMES[m.lang]} value. No column holds ${LANGUAGE_NAMES[L.language]}, so it is also the value shown in the grid.` };
    }
    let bad = 0;
    let first: { row: number; value: string } | null = null;
    let missing = 0;
    const ambiguous = new Set<string>();
    const twins = new Set<string>();
    const unknown = new Set<string>();
    const added = new Set<string>();
    const fresh = new Set<string>();
    const own = new Set<string>();
    rows.forEach((row, i) => {
      const info = checks[i].infos[col.id];
      if (!info) return;
      const v = (row.cells[col.id] ?? "").trim();
      if (info.missing) missing++;
      for (const item of info.news ?? []) (item.kind === "value" ? added : fresh).add(item.label);
      if (col.kind === "relation" && v)
        for (const x of relationTitles(row, col.id, v)) if (L.rowTargets(col.targetTypeId).some((r) => r.key !== row.key && r.fold === foldLabel(x))) own.add(x);
      if (!info.blocks) return;
      if (col.kind === "field" && (col.field.type === "select" || col.field.type === "multiselect") && v) {
        for (const x of col.field.type === "multiselect" ? splitValues(v) : [v]) if (!L.option(row.typeId, col.field, x)) unknown.add(x);
        bad++;
        return;
      }
      if (col.kind === "relation" && v) {
        for (const x of relationTitles(row, col.id, v)) {
          const key = titleKey(x);
          const same = L.titled(col.targetTypeId, key.fold).length;
          if (same > 1) twins.add(x);
          else if (!same && L.targets(col.targetTypeId).some((t) => titleMatch(key, t) !== null)) ambiguous.add(x);
        }
        return;
      }
      // An id of another template is the id column's to report.
      if (col.kind === "title" && v) return;
      bad++;
      first ??= { row: row.src?.row ?? i + 2, value: v };
    });
    const firstText = first ? ` First: row ${(first as { row: number }).row}, “${(first as { value: string }).value}”.` : "";
    if (col.kind === "title") return bad ? { tone: "warn", text: `${plural(bad, "row")} ${bad === 1 ? "has" : "have"} no title. ${held(bad)}` } : { tone: "ok", text: filled === 1 ? "The row has a title." : `All ${plural(filled, "row")} have a title.` };
    if (col.kind === "relation") {
      const target = L.typeName(col.targetTypeId);
      if (twins.size) return { tone: "warn", text: `${quoted([...twins])} ${twins.size === 1 ? "is" : "are"} the title of more than one ${target}${job ? ": those rows are not imported" : "; choose which in the grid"}.` };
      if (ambiguous.size) return { tone: "warn", text: `${quoted([...ambiguous])} ${ambiguous.size === 1 ? "is" : "are"} only part of a ${target}'s title. Write the whole title${job ? "" : ", or settle it in the grid"}.` };
      const rowsLine = own.size ? ` ${quoted([...own])} ${own.size === 1 ? "is a row" : "are rows"} of this file: ${own.size === 1 ? "it links" : "they link"} to the ${own.size === 1 ? "entity that row becomes" : "entities those rows become"}.` : "";
      if (fresh.size) return { tone: "new", text: `${plural(fresh.size, `new ${target}`, `new ${target} entities`)} will be created: ${quoted([...fresh])}.${rowsLine}` };
      if (own.size) return { tone: "ok", text: rowsLine.trim() };
      return { tone: "ok", text: filled ? `Every title is an existing ${target}.` : "No values." };
    }
    if (col.kind !== "field") return { tone: "skip", text: "Not imported." };
    const f = col.field;
    if (f.type === "select" || f.type === "multiselect") {
      const t = L.thesaurus(grid.typeId, f)?.name ?? col.label;
      if (unknown.size) {
        // A value with "�" was not read right: it is never offered.
        const bad = [...unknown].filter(garbled);
        const on = addNew.has(col.id);
        const addable = on ? added.size : unknown.size - bad.length;
        const unread = `${bad.length === 1 ? "“" + bad[0] + "” has" : `${bad.length.toLocaleString()} values have`} a character that was not read (“\uFFFD”); fix the file's encoding.`;
        return {
          tone: "warn",
          text:
            on && added.size
              ? `${plural(added.size, "value")} will be added to ${t}: ${quoted([...added])}. ${unread}`
              : `${plural(unknown.size, "value")} ${unknown.size === 1 ? "is" : "are"} not in ${t}: ${quoted([...unknown])}.${bad.length ? ` ${unread}` : ""}`,
          ...(addable ? { add: { colId: col.id, n: addable, thesaurus: t, on } } : {}),
        };
      }
      if (added.size) return { tone: "new", text: `${plural(added.size, "value")} will be added to ${t}: ${quoted([...added])}.`, ...(addNew.has(col.id) ? { add: { colId: col.id, n: added.size, thesaurus: t, on: true } } : {}) };
    } else if (bad) {
      const kind = valueKindOf(f);
      const what =
        f.propertyType === "geolocation"
          ? `${plural(bad, "value")} ${bad === 1 ? "is not a location" : "are not locations"}; use latitude|longitude.`
          : f.propertyType === "daterange"
            ? `${plural(bad, "value")} ${bad === 1 ? "is not a date range" : "are not date ranges"}; use dd/mm/yyyy:dd/mm/yyyy.`
            : kind === "date"
              ? `${plural(bad, "value")} ${bad === 1 ? "is not a date" : "are not dates"}; use dd/mm/yyyy.`
              : kind === "numeric"
                ? `${plural(bad, "value")} ${bad === 1 ? "is not a number" : "are not numbers"}.`
                : f.type === "link"
                  ? `${plural(bad, "value")} ${bad === 1 ? "is not a link" : "are not links"}; use label|https://….`
                  : `${plural(bad, "value")} ${bad === 1 ? "is" : "are"} not valid.`;
      return { tone: "warn", text: `${what}${firstText}` };
    }
    if (missing) return { tone: "info", text: `${plural(missing, "row")} ${missing === 1 ? "has" : "have"} no value. ${col.label} is required: ${missing === 1 ? "it is" : "they are"} created as Incomplete.` };
    return { tone: "ok", text: filled === 1 ? "The value fits." : filled ? `All ${plural(filled, "value")} fit.` : "No values." };
  });
  return { reports, dry, problems };
}

/** Uwazi stops an import that mostly fails: 500 failed rows, 25 failed rows
 *  in a row, or 60% of the first 50 rows. Checked after each row: `failed`
 *  and `streak` so far, `processed` rows read. Null: it goes on. */
export function importStop(failed: number, streak: number, processed: number): string | null {
  if (failed >= 500) return "500 rows failed";
  if (streak >= 25) return "25 rows in a row failed";
  if (processed === 50 && failed >= 30) return `${failed} of the first 50 rows failed`;
  return null;
}

/** The rows an import could not write, as a spreadsheet to correct and
 *  import again: the file's own header and cells, then the row it was and
 *  what was wrong. The two added columns match no property, so a re-import
 *  leaves them out. */
export function failedRowsFile(header: string[], rows: { cells: string[]; problem: RowProblem }[]): string {
  return csvText([
    [...header, "Import row", "Import problem"],
    ...rows.map((r) => [...header.map((_, j) => r.cells[j] ?? ""), r.problem.row, `${r.problem.property ? `${r.problem.property}: ` : ""}${r.problem.message}`]),
  ]);
}
