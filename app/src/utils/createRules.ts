import type { Language } from "../atoms/language";
import type { AnyMetadataField, MetadataField } from "../data/metadata";
import type { TemplateDef } from "../data/templates/types";
import type { Entity } from "../data/entities";
import { templatesMirror } from "../data/templates/mirror";
import { entityCorpusOf } from "../data/entities";
import { getEntityProfile } from "../data/entityProfiles";
import { overlayRecord } from "../data/entityChanges";
import { validateValue, type ValidationIssue, type ValueKind } from "./validation";
import { foldLabel } from "./titleMatch";

/** The rules every way of creating an entity shares: the single form, Batch
 *  entry's grid, Upload, Import and the relationship picker's "New entity".
 *
 *  - Required comes from the template: a property whose Required flag is
 *    ticked in Settings › Templates, plus Title, which every entity needs.
 *    Nothing else is required (Description no longer is, decision 4 of the
 *    entity creation proposal, 2026-11-30).
 *  - A value is checked by its property type: a date parses, a number is a
 *    number, a link is a URL (`validateValue`).
 *  - A select or multiselect value must be one its thesaurus holds, matched
 *    case- and accent-blind.
 *
 *  An entity missing a required value is Incomplete (`missingRequired`). The
 *  single form and typed grid rows block on it; Upload and Import may create
 *  such entities, which the Library then marks (`IncompleteMark`). */

const TITLE = "title";

/* ── Required ───────────────────────────────────────────────────────────── */

const requiredCache = new WeakMap<TemplateDef, ReadonlySet<string>>();
/** The property names a template requires, Title included. */
export function requiredNames(template: TemplateDef | undefined): ReadonlySet<string> {
  if (!template) return new Set([TITLE]);
  const hit = requiredCache.get(template);
  if (hit) return hit;
  const out = new Set([TITLE, ...template.properties.filter((p) => p.required).map((p) => p.name)]);
  requiredCache.set(template, out);
  return out;
}

export const isRequired = (template: TemplateDef | undefined, name: string): boolean =>
  requiredNames(template).has(name);

/** A form label for a field: "Fecha*" when its template requires it. */
export const requiredLabel = (label: string, required: boolean) => (required ? `${label}*` : label);

/** Whether a field holds a value, whatever its type keeps it in. */
export function hasValue(f: AnyMetadataField): boolean {
  if (f.type === "relationship") return f.connectedEntityIds.length > 0;
  if (f.values?.length) return true;
  if (f.items?.length) return true;
  if (f.dates?.some((d) => d.trim())) return true;
  if (f.ranges?.some((r) => r.from.trim() || r.to.trim())) return true;
  if (f.link?.url.trim()) return true;
  return !!f.value?.trim();
}

/* ── Type checks ────────────────────────────────────────────────────────── */

/** Which check a field's value gets. A list type (multidate, daterange) holds
 *  display text, not one date, so it is checked as text. */
export function valueKindOf(f: Pick<MetadataField, "type" | "propertyType" | "list">): ValueKind {
  if (f.propertyType === "numeric") return "numeric";
  if (f.type === "date" && !f.list) return "date";
  if (f.type === "link") return "link";
  if (f.type === "multiline") return "multiline";
  return "text";
}

/** One field's most pressing problem, or null: required and empty, else the
 *  type check. `value` is what the form holds now (its text box). */
export function fieldIssue(
  f: Pick<MetadataField, "type" | "propertyType" | "list" | "label">,
  value: string,
  { required = false, filled }: { required?: boolean; filled?: boolean } = {},
): ValidationIssue | null {
  // Values a text box does not hold (a multiselect's set, a range's ends):
  // the caller says whether there is one.
  if (filled !== undefined && !value.trim()) {
    return required && !filled ? { severity: "error", message: `${f.label} is required.` } : null;
  }
  return validateValue(valueKindOf(f), value, { required, label: f.label });
}

/* ── Thesauri ───────────────────────────────────────────────────────────── */

/** Case- and accent-blind, trimmed: how a typed or pasted label is matched
 *  against a thesaurus (and a title, `utils/titleMatch.ts`). */
export { foldLabel };

/** The thesaurus value a label names, or null when the thesaurus does not
 *  hold it. */
export function thesaurusValueFor<V extends { id: string; label: string }>(options: V[], label: string): V | null {
  const key = foldLabel(label);
  return options.find((v) => foldLabel(v.label) === key) ?? null;
}

/* ── Incomplete ─────────────────────────────────────────────────────────── */

/** The required properties a set of values leaves empty, as the template
 *  labels them, Title first. A value in any language counts. */
export function missingFrom(
  template: TemplateDef | undefined,
  title: string,
  fieldsByLang: Partial<Record<Language, AnyMetadataField[]>>,
): string[] {
  return missingPropsFrom(template, title, fieldsByLang).map((p) => p.label);
}

/** The same, as the properties' names and labels (Title is `title`). */
function missingPropsFrom(
  template: TemplateDef | undefined,
  title: string,
  fieldsByLang: Partial<Record<Language, AnyMetadataField[]>>,
): { name: string; label: string }[] {
  const names = requiredNames(template);
  const out: { name: string; label: string }[] = [];
  if (!title.trim()) out.push({ name: TITLE, label: template?.commonProperties.find((p) => p.name === TITLE)?.label || "Title" });
  if (names.size === 1) return out;
  const lists = Object.values(fieldsByLang).filter((l): l is AnyMetadataField[] => !!l);
  for (const p of template?.properties ?? []) {
    if (!p.required) continue;
    const filled = lists.some((l) =>
      l.some((f) => (f.id === p.name || (f.type === "relationship" && f.keyAliases?.includes(p.name))) && hasValue(f)),
    );
    if (!filled) out.push({ name: p.name, label: p.label });
  }
  return out;
}

const NONE: readonly string[] = [];
const missingCache = new WeakMap<Entity, { templates: TemplateDef[]; record: unknown; missing: readonly string[] }>();
/** An entity's missing required values (template labels), or an empty list
 *  when it is complete. Derived, never stored: it follows the template, so
 *  ticking Required in Settings marks the entities that lack the value.
 *  Cached per entity object, record and template list, all immutable. */
export function missingRequired(entity: Entity): readonly string[] {
  const corpus = entityCorpusOf(entity.id);
  const templates = templatesMirror(corpus);
  const record = overlayRecord(entity.id);
  const hit = missingCache.get(entity);
  if (hit && hit.templates === templates && hit.record === record) return hit.missing;
  const template = templates.find((t) => t.id === entity.typeId);
  // Most templates require Title only, and every entity has one: no profile
  // is read for them.
  const missing =
    requiredNames(template).size === 1
      ? entity.title.trim()
        ? NONE
        : missingFrom(template, entity.title, {})
      : missingFrom(template, entity.title, getEntityProfile(entity.id).metadata);
  const out = missing.length ? missing : NONE;
  missingCache.set(entity, { templates, record, missing: out });
  return out;
}

export const isIncomplete = (entity: Entity) => missingRequired(entity).length > 0;

/** An entity's missing required properties by name (Title is `title`): the
 *  List's columns to finish it in. Only read for an incomplete entity. */
export function missingRequiredNames(entity: Entity): string[] {
  if (!isIncomplete(entity)) return [];
  const template = templatesMirror(entityCorpusOf(entity.id)).find((t) => t.id === entity.typeId);
  return missingPropsFrom(template, entity.title, getEntityProfile(entity.id).metadata).map((p) => p.name);
}

/* ── Guard copy ─────────────────────────────────────────────────────────── */

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** The question an edit's discard asks, naming the record when there is one:
 *  "Discard changes to “jnkemba”?" */
export function discardChangesPrompt(name: string | undefined): string {
  const n = name?.trim();
  return n ? `Discard changes to “${n}”?` : "Discard changes?";
}

/** What that discard loses: "2 changed values will be lost." */
export function discardChangesMessage(changed: number): string {
  return changed > 0 ? `${count(changed, "changed value")} will be\u00a0lost.` : "Your changes will be\u00a0lost.";
}

/** The question a new entity's discard asks: "Discard the new Diligencia?" */
export function discardNewEntityPrompt(templateName: string | undefined): string {
  return `Discard the new ${templateName ?? "entity"}?`;
}

/** What that discard loses, as the dialog's message: "“Declaración testigo
 *  15” has not been saved. Its 3 filled values and 2 files (a.pdf, b.m4a)
 *  will be lost." Two files are named and the rest counted. The files were
 *  never uploaded, so nothing is said about the server. */
export function discardNewEntityMessage({
  templateName,
  title,
  values,
  files,
}: {
  templateName: string | undefined;
  title: string;
  /** Filled values, the title included. */
  values: number;
  files: string[];
}): string {
  const who = title.trim() ? `“${title.trim()}”` : `This ${templateName ?? "entity"}`;
  const named = files.slice(0, 2).join(", ") + (files.length > 2 ? ` and ${files.length - 2} more` : "");
  const lost = [
    values ? count(values, "filled value") : "",
    files.length ? `${count(files.length, "file")} (${named})` : "",
  ].filter(Boolean);
  return lost.length ? `${who} has not been saved. Its ${lost.join(" and ")} will be\u00a0lost.` : `${who} has not been saved.`;
}

/** What a discarded draft leaves behind: the entities saved from its
 *  relationship fields, which stay in the collection without the link the
 *  draft would have given them. "Ana Ministerio was saved and stays in the
 *  collection, not linked." Two are named and the rest counted. Empty when
 *  there are none. */
export function savedChildrenNote(titles: string[]): string {
  if (!titles.length) return "";
  const named = titles.slice(0, 2).map((t) => t.trim() || "An untitled entity");
  const rest = titles.length - named.length;
  const who = rest > 0 ? `${named.join(", ")} and ${rest} more` : named.join(" and ");
  return titles.length === 1
    ? `${who} was saved and stays in the collection, not\u00a0linked.`
    : `${who} were saved and stay in the collection, not\u00a0linked.`;
}
