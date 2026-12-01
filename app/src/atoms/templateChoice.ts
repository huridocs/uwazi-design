import { atom } from "jotai";
import { dataSourceAtom, libraryTypesAtom } from "./dataSource";
import { libraryFilterGroupsAtom, libraryTypeFiltersAtom } from "./library";
import { recentTemplatesAtom } from "./entityChanges";

/** The template a new entity gets when the reader has not named one: the
 *  ONE rule behind Create entity, Batch entry, Upload and Import CSV.
 *
 *  1. The one template the Library is filtered to.
 *  2. Else the last template used to create in this collection
 *     (`recentTemplatesAtom`, session memory).
 *  3. Else, in a collection with a single template, that template.
 *  4. Else null: the caller asks, with a template list, before anything is
 *     created. The template flagged default is never taken in silence (it
 *     made every upload in CEJIL a Diligencia).
 *
 *  A Template facet in a NOT group excludes its ticked templates: none of
 *  them is ever taken, by any step. In an OR group with other facets it does
 *  not narrow the Library to one template, so step 1 does not apply.
 *
 *  Read in the store of the pane it acts for: in Split each pane has its own
 *  type filter. */
export const templateChoiceAtom = atom<string | null>((get) => {
  const ticked = Object.entries(get(libraryTypeFiltersAtom))
    .filter(([, on]) => on)
    .map(([id]) => id);
  const group = get(libraryFilterGroupsAtom).find((g) => g.keys.includes("type"));
  const excluded = new Set(group?.op === "not" ? ticked : []);
  const narrows = !group || (group.op === "or" && group.keys.length === 1);
  const types = get(libraryTypesAtom).filter((t) => !excluded.has(t.id));
  const known = (id: string) => types.some((t) => t.id === id);
  if (narrows && ticked.length === 1 && known(ticked[0])) return ticked[0];
  const last = (get(recentTemplatesAtom)[get(dataSourceAtom)] ?? []).find(known);
  if (last) return last;
  return types.length === 1 ? types[0].id : null;
});
