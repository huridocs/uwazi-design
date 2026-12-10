import { atom, type Getter } from "jotai";
import { LANGUAGES, languageAtom, type Language } from "./language";
import { labelsForKeys, thesauriAtom, thesaurusBindingsAtom } from "./thesauri";
import { corpusEntitiesAtom } from "./dataSource";
import {
  facetNarrows,
  libraryCountryFiltersAtom,
  libraryDescriptorFiltersAtom,
  libraryFacetMatchAtom,
  libraryFilterGroupsAtom,
  libraryInheritedFiltersAtom,
} from "./library";
import { startDraftAtom } from "./entityChanges";
import type { Corpus } from "../data/entityChanges";
import type { MetadataField } from "../data/metadata";
import { templateMirror, templatesMirror } from "../data/templates/mirror";
import { gridLookups } from "../utils/batchGrid";
import { templateFields } from "../utils/createEntity";
import { filterFills, pickUsable, type FacetPick, type FilterFill } from "../utils/filterPrefill";
import { libraryInheritedDefs } from "../utils/libraryFacets";
import { facetActive, groupEffective, inheritedKey } from "../utils/libraryFilter";
import { foldLabel } from "../utils/titleMatch";
import { blankRelationship } from "../utils/templateProjection";

/** The property the Library's fixed Countries and Descriptors facets list,
 *  per collection. Where a collection has none here, the fixed facet fills
 *  nothing; its property facets still do. */
const COUNTRY_PROPERTY: Partial<Record<Corpus, string>> = { mock: "country", cejil: "pa_s" };
const DESCRIPTOR_PROPERTY: Partial<Record<Corpus, string>> = { cejil: "descriptores" };

/** The Library's value facets that narrow, as Create reads them
 *  (`utils/filterPrefill.ts`). */
export function facetPicksOf(get: Getter, corpus: Corpus, language: Language): FacetPick[] {
  const match = get(libraryFacetMatchAtom);
  const on = (rec: Record<string, boolean> | undefined) =>
    Object.entries(rec ?? {})
      .filter(([, v]) => v)
      .map(([k]) => k);
  const all: FacetPick[] = [];
  const country = COUNTRY_PROPERTY[corpus];
  if (country) all.push({ key: "country", property: country, mode: match.country ?? "any", ticked: on(get(libraryCountryFiltersAtom)) });
  const descriptor = DESCRIPTOR_PROPERTY[corpus];
  if (descriptor)
    all.push({ key: "descriptor", property: descriptor, mode: match.descriptor ?? "any", ticked: on(get(libraryDescriptorFiltersAtom)) });
  const inherited = get(libraryInheritedFiltersAtom);
  for (const def of libraryInheritedDefs(corpus, language)) {
    const key = inheritedKey(def.propId);
    all.push({ key, property: def.property ?? def.propId, mode: match[key] ?? "any", ticked: on(inherited[def.propId]) });
  }
  const narrowing = facetNarrows(get);
  const groups = get(libraryFilterGroupsAtom).filter((g) => groupEffective(g, narrowing));
  return all
    .filter((p) => facetActive(p.mode, p.ticked.length))
    .map((p) => (groups.some((g) => g.keys.includes(p.key)) ? { ...p, grouped: true } : p));
}

/** A fill with what the form prints and writes: the field's label in the
 *  form's language, and a select's label in every language. */
export type ResolvedFill = FilterFill & { label: string; labels?: Record<Language, string> };

/** The fields `picks` fill on a new entity of `typeId`. */
export function resolveFills(get: Getter, corpus: Corpus, typeId: string, language: Language, picks: readonly FacetPick[]): ResolvedFill[] {
  if (!picks.some(pickUsable)) return [];
  const template = templateMirror(corpus, typeId);
  if (!template) return [];
  const blank = templateFields(typeId, corpus)[language];
  const fieldOf = (name: string) => blank.find((f) => f.id === name);
  const L = gridLookups({
    corpus,
    language,
    thesauri: get(thesauriAtom(corpus)),
    bindings: get(thesaurusBindingsAtom(corpus)),
    entities: get(corpusEntitiesAtom(corpus)),
    staged: new Map(),
    typeName: () => "",
  });
  const fills = filterFills(
    picks,
    template.properties.map((p) => ({
      name: p.name,
      type: p.type,
      ...(p.content ? { content: p.content } : {}),
      // The adapter collections' connections are read-only on the form.
      ...(p.type === "relationship" && corpus !== "mock" ? { readOnly: true } : {}),
    })),
    {
      option: (prop, label) => {
        const f = fieldOf(prop.name);
        const v = f ? L.option(typeId, f, label) : null;
        return v ? { id: v.id, label: v.label } : null;
      },
      entity: (target, title) => {
        const hits = L.titled(target, foldLabel(title));
        return hits.length === 1 ? { id: hits[0].id, title: hits[0].title } : null;
      },
    },
  );
  return fills.map((fill): ResolvedFill => {
    if (fill.kind === "relationship") {
      const prop = template.properties.find((p) => p.name === fill.property)!;
      return { ...fill, label: blankRelationship(corpus, prop, language).label };
    }
    const f = fieldOf(fill.property)!;
    const t = L.thesaurus(typeId, f);
    const { byLang } = labelsForKeys([fill.valueId], t ? t.values : null, corpus);
    const labels = Object.fromEntries(LANGUAGES.map((l) => [l, byLang[l][0] ?? fill.text])) as Record<Language, string>;
    return { ...fill, label: f.label, labels };
  });
}

/** `fieldsByLang` with the fills written into the fields that are still
 *  empty, in every language; `skip` names properties left alone (chips the
 *  reader removed). A relationship fill becomes the field's one connection. */
export function withFills(
  fieldsByLang: Record<Language, MetadataField[]>,
  fills: readonly ResolvedFill[],
  corpus: Corpus,
  typeId: string,
  skip?: ReadonlySet<string>,
): Record<Language, MetadataField[]> {
  const todo = fills.filter((f) => !skip?.has(f.property));
  if (!todo.length) return fieldsByLang;
  const template = templateMirror(corpus, typeId);
  return Object.fromEntries(
    LANGUAGES.map((l) => {
      let out = fieldsByLang[l];
      for (const fill of todo) {
        if (fill.kind === "relationship") {
          const had = out.find((x) => x.id === fill.property) as unknown as { connectedEntityIds?: string[] } | undefined;
          if (had?.connectedEntityIds?.length) continue;
          const prop = template?.properties.find((p) => p.name === fill.property);
          if (!prop) continue;
          const target = prop.content ? templateMirror(corpus, prop.content) : undefined;
          // As Batch entry writes a connection into a new record's fields.
          const rel = { ...blankRelationship(corpus, prop, l, target), connectedEntityIds: [fill.entityId] };
          out = [...out.filter((x) => x.id !== fill.property), rel as unknown as MetadataField];
          continue;
        }
        const label = fill.labels?.[l] ?? fill.text;
        out = out.map((x) => {
          if (x.id !== fill.property || x.type !== fill.kind) return x;
          if (fill.kind === "select" ? x.value.trim() : x.values?.length) return x;
          return fill.kind === "multiselect"
            ? { ...x, value: label, values: [label], valueIds: [fill.valueId] }
            : { ...x, value: label, valueIds: [fill.valueId] };
        });
      }
      return [l, out];
    }),
  ) as Record<Language, MetadataField[]>;
}

/** The filters a draft was started from, while its form is open: the form
 *  draws one chip per field they filled and fills again when the template
 *  changes. `dismissed`: properties whose chip the reader removed. Set only
 *  when the filters fill something on one of the collection's templates, so
 *  the line keeps its place across template changes and is not there when it
 *  could never hold a chip. */
export const draftPrefillAtom = atom<{ id: string; corpus: Corpus; picks: FacetPick[]; dismissed: string[] } | null>(null);

/** The Library's Create: a draft of `typeId`, its fields filled from the
 *  Library's filters (`utils/filterPrefill.ts`). Returns the draft's id. */
export const startDraftFromLibraryAtom = atom(null, (get, set, { typeId, corpus }: { typeId: string; corpus: Corpus }): string => {
  const language = get(languageAtom);
  const picks = facetPicksOf(get, corpus, language).filter(pickUsable);
  const fills = picks.length ? resolveFills(get, corpus, typeId, language, picks) : [];
  const fillsSomewhere =
    fills.length > 0 || (picks.length > 0 && templatesMirror(corpus).some((t) => resolveFills(get, corpus, t.id, language, picks).length > 0));
  const id = set(startDraftAtom, {
    typeId,
    corpus,
    ...(fills.length ? { fill: (fields: Record<Language, MetadataField[]>) => withFills(fields, fills, corpus, typeId) } : {}),
  });
  set(draftPrefillAtom, fillsSomewhere ? { id, corpus, picks, dismissed: [] } : null);
  return id;
});

/** "Save and create another": the next draft of the same template, with the
 *  pinned values carried and, when the draft just saved was filled from the
 *  Library's filters, the same fills (less the ones dismissed, and less a
 *  pinned field, which keeps the value carried). The chips line stays, so
 *  the form does not move. */
export const startNextDraftAtom = atom(
  null,
  (
    get,
    set,
    { from, typeId, corpus, carry, only }: { from: string; typeId: string; corpus: Corpus; carry: Partial<Record<Language, MetadataField[]>>; only: ReadonlySet<string> },
  ): string => {
    const prefill = get(draftPrefillAtom);
    const held = prefill?.id === from ? prefill : null;
    const fills = held ? resolveFills(get, corpus, typeId, get(languageAtom), held.picks) : [];
    const skip = new Set([...only, ...(held?.dismissed ?? [])]);
    const id = set(startDraftAtom, {
      typeId,
      corpus,
      carry,
      only,
      ...(fills.length ? { fill: (fields: Record<Language, MetadataField[]>) => withFills(fields, fills, corpus, typeId, skip) } : {}),
    });
    set(draftPrefillAtom, held ? { ...held, id } : null);
    return id;
  },
);
