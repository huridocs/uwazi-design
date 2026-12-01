import { atom } from "jotai";
import { dataSourceAtom, libraryTypesAtom } from "./dataSource";
import { libraryTypeFiltersAtom } from "./library";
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
 *  Read in the store of the pane it acts for: in Split each pane has its own
 *  type filter. */
export const templateChoiceAtom = atom<string | null>((get) => {
  const types = get(libraryTypesAtom);
  const known = (id: string) => types.some((t) => t.id === id);
  const filtered = Object.entries(get(libraryTypeFiltersAtom))
    .filter(([, on]) => on)
    .map(([id]) => id);
  if (filtered.length === 1 && known(filtered[0])) return filtered[0];
  const last = (get(recentTemplatesAtom)[get(dataSourceAtom)] ?? []).find(known);
  if (last) return last;
  return types.length === 1 ? types[0].id : null;
});

/** Whether the choice came from the Library's filter: Create entity then
 *  names the template on its button. */
export const templateChoiceFilteredAtom = atom((get) => {
  const filtered = Object.entries(get(libraryTypeFiltersAtom)).filter(([, on]) => on);
  return filtered.length === 1 && get(templateChoiceAtom) === filtered[0][0];
});
