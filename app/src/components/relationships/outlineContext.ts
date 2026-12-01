import type { Reference } from "../../data/references";
import { NO_LABEL_RELATION_TYPE } from "../../data/references";
import { entityCorpusOf, getEntity } from "../../data/entities";
import { templatesMirror } from "../../data/templates/mirror";
import { referencesFor } from "../../atoms/references";
import { relationTypeIdOf } from "../../atoms/relationTypes";
import { relationDisplayLabel } from "../../utils/inheritance";
import { isContested } from "../../utils/refEvidence";
import type { OutlineContext } from "../../utils/relationshipGroups";

/** What the outline's grouping (`utils/relationshipGroups.ts`) reads about the
 *  collection, for one record. `all` is the Sample's live reference corpus;
 *  the imported collections read their own. `ownRefs` is the record's
 *  unfiltered set, so hub members are read whatever the filters hide. Other
 *  records' references are read once per context. */
export function outlineContextFor(focusedId: string, all: Reference[], ownRefs?: Reference[]): OutlineContext {
  const corpus = entityCorpusOf(focusedId);
  const cache = new Map<string, Reference[]>();
  if (ownRefs) cache.set(focusedId, ownRefs);
  return {
    focusedId,
    templates: templatesMirror(corpus),
    templateOf: (id) => getEntity(id)?.typeId,
    titleOf: (id) => getEntity(id)?.title ?? "Unknown entity",
    typeIdOf: (type) => relationTypeIdOf(corpus, type),
    typeLabel: (type) => relationDisplayLabel(type),
    // CEJIL's adapter writes "related" for a relationship stored with no type
    // (`cejilReferencesFor`); its registry has no such type.
    isUntyped: (type) => type === NO_LABEL_RELATION_TYPE || (corpus === "cejil" && type === "related"),
    referencesOf: (id) => {
      let hit = cache.get(id);
      if (!hit) cache.set(id, (hit = referencesFor(id, all)));
      return hit;
    },
    isContested,
  };
}
