import { atom, type Getter } from "jotai";
import { atomFamily } from "jotai/utils";
import { entitiesAtom } from "./entities";
import { templateTypesAtom, templateTypesMirror } from "./templates";
import { entityCorpusOf, type Entity, type EntityType } from "../data/entities";
import { cejilLibraryEntities } from "../data/cejil/adapt";
import { artworkLibraryEntities } from "../data/artworks/adapt";
import { travesiaLibraryEntities } from "../data/travesia/adapt";
import { nepalLibraryEntities } from "../data/nepal/adapt";
import { vegasLibraryEntities } from "../data/vegas/adapt";
import { libraryEntityOverlayAtom } from "./entityChanges";
import { applyOverlay, overlayMirror, type Corpus, type CorpusOverlay } from "../data/entityChanges";

export type DataSource = "mock" | "cejil" | "artworks" | "travesia" | "nepal" | "vegas";

/** Which dataset the Library renders. Every load starts on `cejil`; a switch
 *  lasts until the next load and is not stored. `mock` keeps the curated demo
 *  (Velásquez etc.); `cejil` shows the real public summa.cejil.org sample;
 *  `artworks` is the bundled image corpus (see `data/artworks/adapt.ts`);
 *  `travesia` is a fictional shelter network generated over a real schema
 *  (see `data/travesia/`), loaded on demand like CEJIL; `nepal` is a real
 *  open-source corpus on the 2024–2026 protests (see `data/nepal/`), the same way;
 *  `vegas` is a real open-source corpus of the recordings of the 1 October 2017
 *  shooting in Las Vegas (see `data/vegas/`), the same way again.
 *  Scoped to the Library — EntityView/Relationships stay on the mock seed. */
export const dataSourceAtom = atom<DataSource>("cejil");

// The collection used to be kept in localStorage under this key; drop it so
// an old value has no effect.
try {
  localStorage.removeItem("uwazi:dataSource");
} catch {
  /* storage blocked */
}

/** Flipped true once the lazy CEJIL corpus (public/cejil-data/*.json) has been
 *  fetched. LibraryView triggers the load and sets this; the entity atom below
 *  re-evaluates when it changes. */
export const cejilReadyAtom = atom(false);
/** The same, for the Travesía corpus (public/travesia-data/*.json). */
export const travesiaReadyAtom = atom(false);
/** The same, for the Nepal corpus (public/nepal-data/*.json). */
export const nepalReadyAtom = atom(false);
/** The same, for the Las Vegas corpus (public/vegas-data/*.json). */
export const vegasReadyAtom = atom(false);

/** One corpus's slice of the overlay. A derived atom per corpus: a write to
 *  one corpus leaves the others' slices the same object, so the list below
 *  is not rebuilt (and its list-keyed caches not invalidated) for a change
 *  that never touched it. */
const corpusOverlayAtom = atomFamily((corpus: Corpus) =>
  atom<CorpusOverlay>((get) => get(libraryEntityOverlayAtom)[corpus]),
);

/** The entity list the Library shows, by source. CEJIL data loads on demand, so
 *  this is [] until `cejilReadyAtom` flips (the Library shows a loading state). */
export const libraryEntitiesAtom = atom<Entity[]>((get) => {
  const source = get(dataSourceAtom);
  // The session's changes over the corpus (`data/entityChanges.ts`): created
  // entities first, deleted ones out, patched ones as new objects so every
  // per-entity cache recomputes. With none, the corpus's own array comes back
  // as is — its identity keys caches too.
  return overlaid(get(corpusOverlayAtom(source)), seedFor(source, get));
});

/** One collection's entities, whatever the Library shows: for work that
 *  belongs to a collection and outlives a switch (a background import). */
export const corpusEntitiesAtom = atomFamily((corpus: DataSource) =>
  // The collection shown: the Library's own list, so its caches are shared.
  atom<Entity[]>((get) => (get(dataSourceAtom) === corpus ? get(libraryEntitiesAtom) : applyOverlay(get(corpusOverlayAtom(corpus)), seedFor(corpus, get)))),
);

/** The last overlay applied, by its inputs' identity. Split's right pane
 *  evaluates this atom in its own scope; with the same overlay and corpus it
 *  gets the same array, and every cache keyed on the array is shared. */
let lastOverlaid: { overlay: CorpusOverlay; base: Entity[]; result: Entity[] } | null = null;
function overlaid(overlay: CorpusOverlay, base: Entity[]): Entity[] {
  if (lastOverlaid?.overlay !== overlay || lastOverlaid.base !== base) {
    lastOverlaid = { overlay, base, result: applyOverlay(overlay, base) };
  }
  return lastOverlaid.result;
}

function seedFor(source: DataSource, get: Getter): Entity[] {
  switch (source) {
    case "artworks":
      // Bundled TS — present the moment the app is, so no ready gate (see
      // `artworkLibraryEntities`).
      return artworkLibraryEntities();
    case "mock":
      return get(entitiesAtom);
    case "cejil":
      get(cejilReadyAtom); // subscribe: recompute once the corpus is present
      return cejilLibraryEntities();
    case "travesia":
      get(travesiaReadyAtom);
      return travesiaLibraryEntities();
    case "nepal":
      get(nepalReadyAtom);
      return nepalLibraryEntities();
    case "vegas":
      get(vegasReadyAtom);
      return vegasLibraryEntities();
    default: {
      // Compile-time: widening DataSource without answering here is a type
      // error. Runtime: an unknown value degrades to the mock seed instead
      // of crashing.
      const _exhaustive: never = source;
      void _exhaustive;
      return get(entitiesAtom);
    }
  }
}

/** Every entity of ONE entity's own corpus — the pool a feature draws from when
 *  it offers peers of a given entity rather than "whatever the Library is
 *  showing" (`libraryEntitiesAtom`, a Library setting).
 *
 *  Copy From read the Library's list, so editing a mock entity while the Library
 *  sat on artworks offered paintings as sources for a court case. Same seam, one
 *  step further: the CEJIL corpus loads lazily, so an empty list there means
 *  "not here yet", not "nothing to copy" — `loading` says which, and a caller
 *  that renders one sentence for both is telling the user something false.
 *
 *  Takes the mock list as an argument rather than reading `entitiesAtom` itself,
 *  so it stays a plain function; React callers pass `useAtomValue(entitiesAtom)`
 *  and subscribe to `cejilReadyAtom` for the load. */
export function entityCorpusPool(
  entityId: string,
  mock: Entity[],
): { corpus: DataSource; entities: Entity[]; loading: boolean } {
  const corpus = entityCorpusOf(entityId);
  // The session's changes apply here too: a pool that offered deleted
  // entities and never the created ones disagreed with the Library.
  const overlay = overlayMirror()[corpus];
  if (corpus === "artworks") return { corpus, entities: applyOverlay(overlay, artworkLibraryEntities()), loading: false };
  if (corpus === "cejil") {
    const entities = cejilLibraryEntities();
    return { corpus, entities: applyOverlay(overlay, entities), loading: entities.length === 0 };
  }
  if (corpus === "travesia" || corpus === "nepal" || corpus === "vegas") {
    const entities =
      corpus === "nepal" ? nepalLibraryEntities() : corpus === "vegas" ? vegasLibraryEntities() : travesiaLibraryEntities();
    return { corpus, entities: applyOverlay(overlay, entities), loading: entities.length === 0 };
  }
  return { corpus, entities: applyOverlay(overlay, mock), loading: false };
}

/** The templates of ONE corpus — for a surface about a single entity (its
 *  edit form's Template picker), which must offer that entity's own corpus's
 *  templates whatever the Library is showing. `mockTypes` is the Sample
 *  corpus's list (`entityTypesAtom`), passed in so this stays a function. */
export function corpusTypes(corpus: DataSource, mockTypes: EntityType[]): EntityType[] {
  // Every corpus's list is a projection of its templates (`atoms/templates.ts`).
  if (corpus === "mock") return mockTypes ?? templateTypesMirror("mock");
  return templateTypesMirror(corpus);
}

/** The entity types present for the active source (drives facet lists + colours). */
export const libraryTypesAtom = atom<EntityType[]>((get) => {
  const source = get(dataSourceAtom);
  switch (source) {
    case "artworks":
    case "cejil":
    case "travesia":
    case "nepal":
    case "vegas":
    case "mock":
      return get(templateTypesAtom(source));
    default: {
      // Same shape as libraryEntitiesAtom: type error on widening, mock
      // fallback for an unknown value.
      const _exhaustive: never = source;
      void _exhaustive;
      return get(templateTypesAtom("mock"));
    }
  }
});
