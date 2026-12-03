import { getDefaultStore } from "jotai";
import type { Reference } from "../../data/references";
import { NO_LABEL_RELATION_TYPE } from "../../data/references";
import { entityCorpusOf, getEntity } from "../../data/entities";
import { getEntityProfile } from "../../data/entityProfiles";
import type { RelationshipMetadataField } from "../../data/metadata";
import { templatesMirror } from "../../data/templates/mirror";
import { referencesFor } from "../../atoms/references";
import { relationInverseLabel, relationIsGeneric, relationTypeIdOf } from "../../atoms/relationTypes";
import { languageAtom } from "../../atoms/language";
import { relationDisplayLabel } from "../../utils/inheritance";
import { isContested } from "../../utils/refEvidence";
import type { OutlineContext, OutlineField } from "../../utils/relationshipGroups";

/** Whether a collection's outline names incoming groups from the other end
 *  by default. Nepal and Las Vegas seed those names for every type; the
 *  Sample and CEJIL read as Uwazi's data can (a relationship type has no
 *  inverse label there, huridocs/uwazi issue 4407). */
export const outlineInverseNamesDefault = (corpus: ReturnType<typeof entityCorpusOf>) => corpus === "nepal" || corpus === "vegas";

/** No relationship type: `no_label`, or CEJIL's "related", which its adapter
 *  writes for a relationship stored with no type (`cejilReferencesFor`); its
 *  registry has no such type. */
export const relationIsUntyped = (corpus: ReturnType<typeof entityCorpusOf>, type: string) =>
  type === NO_LABEL_RELATION_TYPE || (corpus === "cejil" && type === "related");

/** What the outline's grouping (`utils/relationshipGroups.ts`) reads about the
 *  collection, for one record. `all` is the Sample's live reference corpus;
 *  the imported collections read their own. `ownRefs` is the record's
 *  unfiltered set, so hub members are read whatever the filters hide. Other
 *  records' references are read once per context. */
export function outlineContextFor(focusedId: string, all: Reference[], ownRefs?: Reference[], inverseNames?: boolean | null): OutlineContext {
  const corpus = entityCorpusOf(focusedId);
  const inverse = inverseNames ?? outlineInverseNamesDefault(corpus);
  const cache = new Map<string, Reference[]>();
  if (ownRefs) cache.set(focusedId, ownRefs);
  const templates = templatesMirror(corpus);
  return {
    focusedId,
    templates,
    templateOf: (id) => getEntity(id)?.typeId,
    titleOf: (id) => getEntity(id)?.title ?? "Unknown entity",
    knows: (id) => !!getEntity(id),
    typeIdOf: (type) => relationTypeIdOf(corpus, type),
    typeLabel: (type) => relationDisplayLabel(type),
    inverseLabel: (type) => (inverse ? relationInverseLabel(corpus, type) : undefined),
    isGeneric: (type) => relationIsGeneric(corpus, type),
    isUntyped: (type) => relationIsUntyped(corpus, type),
    // Every CEJIL link is a collapsed hub edge, and the import kept only the
    // `to` member's role: an untyped one had a role in Uwazi that is gone.
    roleLost: (ref) => corpus === "cejil" && ref.relationType === "related" && !!ref.hubId,
    roleLostNote: "The CEJIL import did not keep this relationship's role",
    referencesOf: (id) => {
      let hit = cache.get(id);
      if (!hit) cache.set(id, (hit = referencesFor(id, all)));
      return hit;
    },
    fieldsOf: (id) => fieldsOf(id, templates, corpus),
    isContested,
  };
}

/** A record's relationship fields as its Metadata tab holds them, in template
 *  order. Only the fields its template declares: a derived field (the
 *  Sample's Judges, reached through the case's Judgments) lists records the
 *  record has no link to. */
function fieldsOf(
  id: string,
  templates: ReturnType<typeof templatesMirror>,
  corpus: ReturnType<typeof entityCorpusOf>,
): OutlineField[] | undefined {
  const typeId = getEntity(id)?.typeId;
  const template = templates.find((t) => t.id === typeId);
  if (!template) return undefined;
  const props = template.properties.filter((p) => p.type === "relationship");
  const lang = getDefaultStore().get(languageAtom);
  const shown = getEntityProfile(id).metadata[lang].filter((f): f is RelationshipMetadataField => f.type === "relationship");
  const out: OutlineField[] = [];
  for (const p of props) {
    const f = shown.find((x) => x.id === p.name || x.keyAliases?.includes(p.name));
    if (!f) continue;
    const ids = f.connectedEntityIds.filter((x) => x !== id);
    out.push({
      name: p.name,
      ...(f.connectionKey ? { connectionKey: f.connectionKey } : {}),
      label: f.label,
      typeId: p.relationType ?? relationTypeIdOf(corpus, f.relationType),
      ids,
      ...(f.connectedLabels ? { labels: f.connectedLabels } : {}),
      ...(f.totalConnected !== undefined && f.totalConnected > f.connectedEntityIds.length ? { capped: true } : {}),
      ...(p.content ? { content: p.content } : {}),
    });
  }
  return out;
}
