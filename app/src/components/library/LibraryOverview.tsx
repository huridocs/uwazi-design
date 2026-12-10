import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { noWidow } from "../../utils/typography";
import { useAtomValue, useSetAtom } from "jotai";
import { ArrowRight, Bookmark, Pin, Search } from "lucide-react";
import { dataSourceAtom, libraryEntitiesAtom, libraryTypesAtom, type DataSource } from "../../atoms/dataSource";
import { languageAtom, type Language } from "../../atoms/language";
import { collectionSettings, overviewSections, type OverviewActionId, type OverviewSectionId } from "../../atoms/settingsSingletons";
import {
  libraryContentFiltersAtom,
  libraryCountryFiltersAtom,
  libraryDateFromAtom,
  libraryDateToAtom,
  libraryDescriptorFiltersAtom,
  libraryHasSyncAtom,
  libraryInheritedFiltersAtom,
  libraryMapBoundsAtom,
  libraryOpenEntityIdAtom,
  libraryOverviewOriginAtom,
  libraryTypeFiltersAtom,
  libraryViewModeAtom,
  networkCentreCommunityAtom,
  type LibraryViewMode,
} from "../../atoms/library";
import { networkCitedAtom, networkGraphAtom } from "../../atoms/network";
import { canNameCommunity } from "../../data/network/graph";
import { notebookAtom } from "../../atoms/notebook";
import { applyLibrarySnapshotAtom, savedViewsAtom, snapshotFilterCount } from "../../atoms/savedViews";
import { templatesAtom } from "../../atoms/templates";
import { getEntity, getEntityType, type Entity, type EntityType } from "../../data/entities";
import { loadNetworkLayout, placeNetworkCached, type NetworkPlacement, type StoredLayout } from "../../data/network/layout";
import { CONTENT_ROWS, carriesContent, entityContent } from "../../utils/entityContent";
import { overviewFacetCandidates, type OverviewFacetCandidate } from "../../utils/overviewFacets";
import type { MapBounds } from "../../utils/libraryFilter";
import {
  bucketSeries,
  entityTime,
  formatDay,
  formatMoment,
  preciseTime,
  timeExtent,
  toBound,
  toISODate,
  type TimeBucket,
  type TimeUnit,
} from "../../utils/timeline";
import { typeLabelColor } from "../../utils/typeColor";
import { BAR_LEAD, COMMIT_FILL } from "../shared/warmButton";
import { EntityCard } from "./EntityCard";
import { openEntityAtom } from "../../atoms/focusedEntity";
import { ChartTip } from "./BucketBreakdown";
import { vegasSyncAtom } from "../../atoms/vegasSync";
import { formatClock } from "../../data/vegas/links";
import { ComparisonList, VegasSyncTable, momentName } from "./VegasSyncTable";
import { OverviewSync } from "./OverviewSync";
import { OverviewNetwork } from "./OverviewNetwork";
import { vegasSyncModel } from "../../data/vegas/syncLanes";
import { syncPlayheadAtom, syncWindowAtom } from "../../atoms/syncView";

const OverviewMap = lazy(() => import("./OverviewMap"));

/* The Library's Overview: what the collection holds, on one page, and a way
 * into each part of it. Every chart is an entry point: a click applies the
 * filter it stands for and opens the view that shows it best
 * (`libraryOverviewOriginAtom` then brings the reader back here when they
 * clear it). It reads the whole collection, never the filters: the Overview
 * has none (`LibraryView` leaves it when one is set or a search starts).
 *
 * A section the collection has nothing for is left out. Cards size to their
 * content; where two columns meet, the last card in the shorter one takes the
 * slack (the map, when there is one). While a lazy corpus loads, the
 * skeleton has the loaded layout's parts in the same places. */

/** The sheet's side padding: the hero, the captions and the bands. */
const SHEET_X = "px-5 @3xl:px-10";
/** The sheet's grid: four columns on a phone, twelve from a wide sheet. Every
 *  block spans whole columns of it. */
const GRID = "grid grid-cols-4 @3xl:grid-cols-12 gap-x-6";
const HERO_BUTTON =
  "inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md text-sm font-medium cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40";
/** The map is the hero visual from this share of located records. */
const HERO_MAP_SHARE = 0.2;
const HERO_SYNC_H = 120;
const HERO_NETWORK_H = 280;
/** Records shown as cards under "Most connected records". */
const FEATURED = 6;
const FEATURED_PER_TEMPLATE = 2;
const FEATURED_TITLE = { connected: "Most connected entities", recent: "Recently modified", cited: "Most cited entities", manual: "Featured entities", none: "" };
const FEATURED_COPY = {
  connected: "The entities linked to the most others. Sources are left out: they are cited by many entities they say little about.",
  recent: "The entities changed most recently.",
  cited: "The entities other entities refer to most often.",
  manual: undefined,
  none: undefined,
};
/** "3,752 with documents": what a record holds, after "with". */
const CONTAINS_WORDS: Record<string, string> = { document: "documents", image: "images", video: "video", audio: "audio" };

/** Lanes the Overview's timeline draws; the Timeline view draws every one. */
const LANES = 6;
const LANE_H = 24;
/** A column's least width: the lanes take the finest unit that leaves every
 *  column this much, so the busiest days of a short window stay apart. */
const LANE_COL_MIN = 9;
/** The largest dot's least diameter: a narrow column still draws a dot that
 *  reads; a dot may then reach into its neighbours' columns. */
const LANE_DOT_MIN = 14;
const LANE_UNITS: TimeUnit[] = ["second", "minute", "hour", "day", "week", "month", "quarter", "year", "decade"];
const LANE_LABEL_PITCH = 40;
/** Templates, facet values and communities listed per card. */
const TOP_TEMPLATES = 8;
const TOP_VALUES = 6;
const TOP_COMMUNITIES = 4;
/** "Other" is listed as a content language only from this share up. */
const OTHER_LANGUAGE_MIN = 0.05;
const RECENT = 5;
/** The map is drawn when this share of the records, or this many, are located. */
const MAP_SHARE = 0.1;
const MAP_MIN = 50;

/** The lanes draw the window holding this share of the dated records when it
 *  is under this share of the whole span. */
const FOCUS_SHARE = 0.7;
const FOCUS_RATIO = 0.25;
const UNIT_MS: Record<TimeUnit, number> = {
  second: 1000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
  week: 7 * 86_400_000,
  month: 30.44 * 86_400_000,
  quarter: 91.3 * 86_400_000,
  year: 365.25 * 86_400_000,
  decade: 3652.5 * 86_400_000,
};
const TICK_STEPS: Record<TimeUnit, number[]> = {
  second: [1, 5, 10, 15, 30],
  minute: [1, 2, 5, 10, 15, 30],
  hour: [1, 2, 3, 6, 12],
  day: [1, 2, 7, 14],
  week: [1, 2, 4, 8],
  month: [1, 2, 3, 6, 12],
  quarter: [1, 2, 4],
  year: [1, 2, 5, 10, 20, 50],
  decade: [1, 2, 5],
};
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = 86_400_000;
const n = (v: number) => v.toLocaleString();
const plural = (v: number, one: string, many = `${one}s`) => `${n(v)} ${v === 1 ? one : many}`;
/** Rounded down, so 99.4% never reads as all of them. */
const pct = (part: number, whole: number) => `${whole ? Math.floor((part / whole) * 100) : 0}%`;

export function LibraryOverview({ loading }: { loading: boolean }) {
  const entities = useAtomValue(libraryEntitiesAtom);
  const source = useAtomValue(dataSourceAtom);
  const language = useAtomValue(languageAtom);
  const types = useAtomValue(libraryTypesAtom);
  const settings = useAtomValue(collectionSettings.valueAtom);
  /** Settings › Collection › Overview; the defaults draw it as it always was. */
  const config = settings.overview;
  const ready = !loading;

  /* ── Entry points ─────────────────────────────────────────────────── */
  const setView = useSetAtom(libraryViewModeAtom);
  const setOrigin = useSetAtom(libraryOverviewOriginAtom);
  const setTypes = useSetAtom(libraryTypeFiltersAtom);
  const setFrom = useSetAtom(libraryDateFromAtom);
  const setTo = useSetAtom(libraryDateToAtom);
  const setContent = useSetAtom(libraryContentFiltersAtom);
  const setCountries = useSetAtom(libraryCountryFiltersAtom);
  const setDescriptors = useSetAtom(libraryDescriptorFiltersAtom);
  const setInherited = useSetAtom(libraryInheritedFiltersAtom);
  const setMapBounds = useSetAtom(libraryMapBoundsAtom);
  const setOpen = useSetAtom(libraryOpenEntityIdAtom);
  const setCentre = useSetAtom(networkCentreCommunityAtom);
  const openEntity = useSetAtom(openEntityAtom);
  const applySnapshot = useSetAtom(applyLibrarySnapshotAtom);
  /** Apply a filter, then open `view`; clearing that filter comes back here. */
  const enter = useCallback(
    (view: LibraryViewMode, apply: () => void) => {
      apply();
      setOrigin(true);
      setView(view);
    },
    [setOrigin, setView],
  );
  const openRecord = useCallback(
    (id: string) => {
      setView("cards");
      setOpen(id);
    },
    [setView, setOpen],
  );

  /* ── What the collection holds ─────────────────────────────────────── */
  const typeById = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);
  const typeOf = useCallback(
    (id: string): EntityType => typeById.get(id) ?? getEntityType(id) ?? { id, name: id, color: "#6B7280" },
    [typeById],
  );

  // One pass for the counts the header, the template list and the Content
  // card read. Per collection, never per keystroke: the Overview has no query.
  const summary = useMemo(() => {
    const byType = new Map<string, number>();
    const contains = new Map<string, number>();
    const languages = new Map<string, number>();
    let quoted = 0;
    let located = 0;
    for (const e of entities) {
      byType.set(e.typeId, (byType.get(e.typeId) ?? 0) + 1);
      const c = entityContent(e, source);
      for (const k of c.contains ?? []) contains.set(k, (contains.get(k) ?? 0) + 1);
      for (const k of c.language ?? []) languages.set(k, (languages.get(k) ?? 0) + 1);
      if (c.quotes?.includes("has")) quoted++;
      if (e.geo) located++;
    }
    return {
      byType: [...byType.entries()].sort((a, b) => b[1] - a[1]),
      contains,
      languages: [...languages.entries()]
        .filter(([l, c]) => l !== "Other" || c / Math.max(1, entities.length) >= OTHER_LANGUAGE_MIN)
        .sort((a, b) => b[1] - a[1]),
      quoted,
      located,
      extent: timeExtent(entities),
    };
  }, [entities, source]);

  const recent = useMemo(
    () =>
      entities
        .filter((e) => e.updatedAt)
        .sort((a, b) => b.updatedAt!.localeCompare(a.updatedAt!))
        .slice(0, RECENT),
    [entities],
  );

  const facets = useFacetSummaries(entities, source, language, ready, config.valueFacets);
  const vegasSync = useAtomValue(vegasSyncAtom);
  const sync = source === "vegas" ? vegasSync : null;
  const [syncTableOpen, setSyncTableOpen] = useState(false);
  const hasSync = useAtomValue(libraryHasSyncAtom);
  const syncModel = useMemo(() => (hasSync ? vegasSyncModel() : null), [hasSync]);
  const setSyncWindow = useSetAtom(syncWindowAtom);
  const setSyncPlayhead = useSetAtom(syncPlayheadAtom);
  /** Sync at the first volley: a five-minute window from just before it,
   *  the playhead on it. */
  const openSync = useCallback(() => {
    const first = syncModel?.volleys[0];
    if (first) {
      setSyncWindow({ from: first.at - 66, to: first.at + 234 });
      setSyncPlayhead(first.at);
    }
    setView("sync");
  }, [syncModel, setSyncWindow, setSyncPlayhead, setView]);
  const network = useNetworkSummary(source, ready);

  const total = entities.length;
  const showMap = ready && summary.located > 0 && (summary.located >= MAP_MIN || summary.located / total >= MAP_SHARE);
  const showNetwork = ready && !!network && network.communities.length > 0;
  const contentRows = [
    ...CONTENT_ROWS.contains
      .map((r) => ({ id: r.id, label: r.label, count: summary.contains.get(r.id) ?? 0, group: "contains" as const }))
      .filter((r) => r.count > 0),
    ...(summary.quoted > 0 ? [{ id: "has", label: "Quoted passages", count: summary.quoted, group: "quotes" as const }] : []),
  ];
  const containsRows = contentRows.filter((r) => r.group === "contains");
  const showContains = ready && containsRows.length > 0;
  /** Every template when only one or two would be left out. */
  const templatesShown = summary.byType.length <= TOP_TEMPLATES + 2 ? summary.byType.length : TOP_TEMPLATES;
  const withContent = useMemo(() => (ready ? entities.filter((e) => carriesContent(e, source)).length : 0), [ready, entities, source]);
  const showLanguages = ready && summary.languages.length > 0;
  const showContent = showContains || showLanguages || (ready && summary.quoted > 0);
  const showLanes = !ready || !!summary.extent;
  const notebook = useAtomValue(notebookAtom);
  const views = useAtomValue(savedViewsAtom);
  const pins = notebook.pins.map((p) => getEntity(p.id)).filter((e): e is Entity => !!e);
  const showYours = ready && (views.length > 0 || pins.length > 0);
  const showRecent = ready && recent.length > 0;

  const located = useMemo(() => entities.filter((e) => e.geo), [entities]);
  const [scaleNote, setScaleNote] = useState<string | null>(null);
  const dated = useMemo(() => entities.filter((e) => entityTime(e) !== null), [entities]);
  const datesFocus = useMemo(() => (summary.extent ? focusWindow(dated, summary.extent) : null), [dated, summary.extent]);

  /* ── The hero visual ───────────────────────────────────────────────── */
  // One picture of the collection, from what it holds: the recordings on one
  // clock where there is a Sync model, the map where a fifth of the records or
  // more are located, else the time lanes. While a corpus loads, the lazy
  // collections are known: Las Vegas draws the strip, the others the lanes.
  // Settings can name one instead; a named one the collection has nothing
  // for leaves the hero without a visual.
  const autoHero: "sync" | "map" | "time" | null = !ready
    ? source === "vegas"
      ? "sync"
      : "time"
    : hasSync && syncModel
      ? "sync"
      : showMap && summary.located / Math.max(1, total) >= HERO_MAP_SHARE
        ? "map"
        : summary.extent
          ? "time"
          : showMap
            ? "map"
            : null;
  const heroKind: "sync" | "map" | "time" | "network" | null =
    config.heroVisual === "auto"
      ? autoHero
      : config.heroVisual === "none"
        ? null
        : config.heroVisual === "map"
          ? !ready || showMap ? "map" : null
          : config.heroVisual === "timeline"
            ? !ready || summary.extent ? "time" : null
            : !ready || showNetwork ? "network" : null;

  /* ── Featured records ──────────────────────────────────────────────── */
  // The records linked to the most others, at most two per template so the
  // set shows the collection's range (never a source: it is cited by many
  // records it says nothing about); where the collection has no links, the
  // most recently changed.
  // Settings can ask for the most recent, the most cited (references to the
  // record), or a hand-picked list (in its order, missing records skipped).
  const graph = useAtomValue(networkGraphAtom);
  const cited = useAtomValue(networkCitedAtom);
  const featuredMode = config.featured.mode;
  const manualKey = config.featured.ids.join("\u0000");
  const featured = useMemo(() => {
    if (!ready) return { kind: "none" as const, records: [] as Entity[] };
    if (featuredMode === "recent") return { kind: "recent" as const, records: recent.slice(0, FEATURED) };
    if (featuredMode === "manual") {
      const byId = new Map(entities.map((e) => [e.id, e]));
      const records = manualKey
        .split("\u0000")
        .map((id) => byId.get(id))
        .filter((e): e is Entity => !!e)
        .slice(0, FEATURED);
      return { kind: "manual" as const, records };
    }
    if (featuredMode === "cited") {
      const records = entities
        .filter((e) => (cited.get(e.id) ?? 0) > 0)
        .sort((p, q) => cited.get(q.id)! - cited.get(p.id)! || p.title.localeCompare(q.title))
        .slice(0, FEATURED);
      return { kind: "cited" as const, records };
    }
    if (graph.a.length > 0 && graph.ids.length === entities.length) {
      const order = graph.ids
        .map((_, i) => i)
        .filter((i) => graph.degree[i] > 0 && canNameCommunity(graph, i))
        .sort((p, q) => graph.degree[q] - graph.degree[p] || p - q);
      const perType = new Map<string, number>();
      const picked: number[] = [];
      for (const i of order) {
        const t = graph.typeIds[i];
        if ((perType.get(t) ?? 0) >= FEATURED_PER_TEMPLATE) continue;
        perType.set(t, (perType.get(t) ?? 0) + 1);
        picked.push(i);
        if (picked.length === FEATURED) break;
      }
      const records = picked.map((i) => getEntity(graph.ids[i]) ?? entities[i]).filter((e): e is Entity => !!e);
      if (records.length >= 3) return { kind: "connected" as const, records };
    }
    return { kind: "recent" as const, records: recent.slice(0, FEATURED) };
  }, [ready, graph, entities, recent, featuredMode, manualKey, cited]);

  // Thumbnails on the featured cards follow the Library's Auto rule, applied
  // to this set: all of them when half or more carry a preview, else none.
  const featuredPreview =
    featured.records.filter((e) => carriesContent(e, source)).length * 2 >= featured.records.length;

  /* ── Copy ──────────────────────────────────────────────────────────── */
  const docs = summary.contains.get("document") ?? 0;
  const intro = config.intro.trim();
  const facts = intro ? (
    noWidow(bindSentences(intro))
  ) : ready ? (
    <>
      {plural(total, "entity", "entities")}
      {datesFocus ? (
        <span title={summary.extent ? `All dates: ${spanWords(summary.extent.min, summary.extent.max)}` : undefined}>
          , most of them from {windowWords(datesFocus.min, datesFocus.max)}
        </span>
      ) : summary.extent ? (
        <> {rangePhrase(summary.extent.min, summary.extent.max)}</>
      ) : null}
      {summary.languages.filter(([l]) => l !== "Other").length > 0 &&
        noWidow(`, in ${listWords(summary.languages.filter(([l]) => l !== "Other").map(([l]) => l))}`)}
      {(() => {
        const withParts = [
          ...CONTENT_ROWS.contains
            .map((r) => [summary.contains.get(r.id) ?? 0, CONTAINS_WORDS[r.id] ?? r.label.toLowerCase()] as const)
            .filter(([c]) => c > 0)
            .map(([c, w]) => `${n(c)}\u00a0with ${w}`),
          ...(summary.located > 0 ? [`${n(summary.located)}\u00a0with a place on the map`] : []),
        ];
        // The sentence's last two words stay together (no lone "map." on a line).
        return withParts.length ? noWidow(`; ${listWords(withParts)}`) : "";
      })()}
      .
    </>
  ) : null;

  const top = summary.byType.slice(0, 3).map(([id, c]) => ({ name: typeOf(id).name, count: c }));
  const templatesCopy =
    top.length === 0
      ? null
      : bindSentences(
          `${top[0].name} is the largest, with ${plural(top[0].count, "entity", "entities")}` +
            (top.length > 1 ? `, then ${listWords(top.slice(1).map((t) => t.name))}.` : "."),
        );
  const contentLanguages = summary.languages.filter(([l]) => l !== "Other").map(([l]) => l);
  const contentCopy = contentLanguages.length
    ? bindSentences(`Their content is in ${listWords(contentLanguages)}${summary.languages.some(([l]) => l === "Other") ? " and other languages" : ""}.`)
    : null;
  const whenCopy = !summary.extent
    ? null
    : bindSentences(
        datesFocus
          ? `${pct(dated.length - datesFocus.outside, dated.length)} of the dated entities fall ${
              sameDay(datesFocus.min, datesFocus.max) ? `on ${windowWords(datesFocus.min, datesFocus.max)}` : `between ${longDay(datesFocus.min)} and ${longDay(datesFocus.max)}`
            }.` +
              (datesFocus.outside > 0 ? ` The other ${n(datesFocus.outside)} run from ${spanWords(summary.extent.min, summary.extent.max)}.` : "")
          : `Dated entities run ${rangePhrase(summary.extent.min, summary.extent.max)}.` +
              (total - dated.length > 0 ? ` ${plural(total - dated.length, "entity has", "entities have")} no date.` : ""),
      );
  const whereCopy = bindSentences(`${pct(summary.located, total)} of the ${plural(total, "entity", "entities")} in the collection.`);
  const firstCommunity = network?.communities[0];
  const connectsCopy =
    network && firstCommunity
      ? bindSentences(
          `The largest, with ${plural(firstCommunity.size, "entity", "entities")}, gathers around ${firstCommunity.name}` +
            (firstCommunity.with.length ? `, with ${listWords(firstCommunity.with)}.` : "."),
        )
      : null;

  /* ── Entry points as views ─────────────────────────────────────────── */
  const rootRef = useRef<HTMLDivElement>(null);
  /** The masthead's search box: the nearest one above the Overview. */
  const focusSearch = () => {
    let el = rootRef.current?.parentElement ?? null;
    while (el && !el.querySelector('input[aria-label="Search entities"]')) el = el.parentElement;
    el?.querySelector<HTMLInputElement>('input[aria-label="Search entities"]')?.focus();
  };
  /** The hero's buttons, from Settings in their order; one the collection
   *  cannot offer is left out. The first is the solid one. */
  const savedView = views.find((v) => v.id === config.savedViewId);
  const actions = config.actions.flatMap((id): { id: OverviewActionId; label: string; onClick: () => void }[] => {
    switch (id) {
      case "browse":
        return [{ id, label: "Browse the collection", onClick: () => setView("cards") }];
      case "search":
        return [{ id, label: "Search", onClick: focusSearch }];
      case "sync":
        return hasSync && syncModel ? [{ id, label: "Open Sync", onClick: openSync }] : [];
      case "network":
        return showNetwork ? [{ id, label: "Open the network", onClick: () => setView("network") }] : [];
      case "map":
        return showMap ? [{ id, label: "Explore the map", onClick: () => setView("map") }] : [];
      case "timeline":
        return ready && summary.extent ? [{ id, label: "Open the timeline", onClick: () => setView("timeline") }] : [];
      case "savedView":
        return savedView ? [{ id, label: `Open ${savedView.name}`, onClick: () => applySnapshot(savedView.snapshot) }] : [];
    }
  });

  const mapView = (
    <Suspense fallback={null}>
      <OverviewMap
        located={located}
        onMap={() => setView("map")}
        onRecord={(id) => {
          setView("map");
          setOpen(id);
        }}
        onArea={(b: MapBounds) =>
          enter("map", () => {
            // The area is a filter only while the map is in front:
            // the view first, then the area.
            setView("map");
            setMapBounds(b);
          })
        }
      />
    </Suspense>
  );
  const lanesView = (
    <OverviewLanes
      entities={entities}
      typeOf={typeOf}
      onScale={setScaleNote}
      onLane={(typeId) => enter("timeline", () => setTypes({ [typeId]: true }))}
      onCell={(typeId, b, fine) =>
        enter("timeline", () => {
          setTypes({ [typeId]: true });
          // A minute or an hour is a timed bound; a day and up, days.
          setFrom(fine ? toBound(b.start) : toISODate(b.start));
          setTo(fine ? toBound(b.end - 1000) : toISODate(b.end - DAY));
        })
      }
    />
  );
  // A community's template is shown only where the listed ones differ; the
  // same template under every row says nothing.
  const listed = network?.communities.slice(0, TOP_COMMUNITIES) ?? [];
  // Bands are numbered in the order they are drawn; one that is left out
  // takes no number.
  let bandCount = 0;
  const nextBand = () => String(++bandCount).padStart(2, "0");
  const mixedTemplates = new Set(listed.map((c) => c.typeId)).size > 1;

  /** The featured band already lists the most recent records. */
  const recentFeatured =
    featured.kind === "recent" && featured.records.length > 0 && overviewSections(config).some((sec) => sec.id === "featured" && sec.on);

  const sectionViews: Record<OverviewSectionId, () => ReactNode> = {
    contents: () => (
      <>
        {/* ── What's in it ── the templates. */}
        <Band
          number={nextBand()}
          title="What's in it"
          figure={ready ? { value: n(summary.byType.length), label: summary.byType.length === 1 ? "template" : "templates" } : undefined}
          copy={ready ? templatesCopy : null}
          action={ready ? { label: "Open Cards", onClick: () => setView("cards") } : undefined}
        >
          {ready ? (
            <BarList
              label="Entities per template"
              rows={summary.byType.slice(0, templatesShown).map(([id, count]) => ({
                key: id,
                label: typeOf(id).name,
                color: typeOf(id).color,
                count,
                action: `Show the ${n(count)} ${typeOf(id).name} entities`,
                onClick: () => enter("cards", () => setTypes({ [id]: true })),
              }))}
              more={
                summary.byType.length > templatesShown
                  ? { label: `${plural(summary.byType.length - templatesShown, "more template")} in Cards`, onClick: () => setView("cards") }
                  : undefined
              }
            />
          ) : (
            <BarSkeleton rows={TOP_TEMPLATES} />
          )}
        </Band>
      </>
    ),
    content: () => (
      <>
        {/* ── Content ── what the records carry and the languages of their
            content; quoted passages apart, as they are not a kind of file. */}
        {ready && showContent && (
          <Band
            number={nextBand()}
            title="Content"
            figure={withContent > 0 ? { value: pct(withContent, total), label: "carry a document, an image or a recording" } : undefined}
            copy={contentCopy}
          >
            <div className="grid grid-cols-1 @3xl:grid-cols-2 gap-x-6 gap-y-8">
              {(showContains || summary.quoted > 0) && (
                <div className="grid content-start gap-8 min-w-0">
                  {showContains && (
                    <Group title="Contains" note={`of ${plural(total, "entity", "entities")}`}>
                      <BarList
                        label="Entities by what they contain"
                        scaleTo={total}
                        rows={containsRows.map((r) => ({
                          key: `contains:${r.id}`,
                          label: r.label,
                          count: r.count,
                          action: `Show the ${n(r.count)} entities with ${r.label.toLowerCase()}`,
                          onClick: () => enter("cards", () => setContent({ contains: { [r.id]: true } })),
                        }))}
                      />
                    </Group>
                  )}
                  {summary.quoted > 0 && (
                    <Group title="Passages" note={`of ${plural(total, "entity", "entities")}`}>
                      <BarList
                        label="Entities with quoted passages"
                        scaleTo={total}
                        rows={[
                          {
                            key: "quotes:has",
                            label: "Quoted passages",
                            count: summary.quoted,
                            action: `Show the ${n(summary.quoted)} entities with quoted passages`,
                            onClick: () => enter("cards", () => setContent({ quotes: { has: true } })),
                          },
                        ]}
                      />
                    </Group>
                  )}
                </div>
              )}
              {showLanguages && (
                <Group title="Language" note={`of ${plural(total, "entity", "entities")}`}>
                  <BarList
                    label="Entities by the language of their content"
                    scaleTo={total}
                    rows={summary.languages.map(([l, count]) => ({
                      key: `language:${l}`,
                      label: l,
                      count,
                      action: `Show the ${n(count)} entities in ${l}`,
                      onClick: () => enter("cards", () => setContent({ language: { [l]: true } })),
                    }))}
                  />
                </Group>
              )}
            </div>
          </Band>
        )}
      </>
    ),
    when: () => (
      <>
        {/* ── When ── unless the hero already draws the lanes. */}
        {ready && summary.extent && heroKind !== "time" && (
          <Band
          number={nextBand()}
            title="When"
            figure={
              datesFocus
                ? sameDay(datesFocus.min, datesFocus.max)
                  ? { value: `${clock(Math.floor(datesFocus.min / 60_000) * 60_000, "minute")}–${clock(Math.floor(datesFocus.max / 60_000) * 60_000, "minute")}`, label: longDay(datesFocus.min) }
                  : { value: spanFigure(datesFocus.min, datesFocus.max), label: `${pct(dated.length - datesFocus.outside, dated.length)} of the dated entities` }
                : { value: spanFigure(summary.extent.min, summary.extent.max), label: plural(dated.length, "dated entity", "dated entities") }
            }
            copy={whenCopy}
            action={{ label: "Open Timeline", onClick: () => setView("timeline") }}
           
          >
            {lanesView}
          </Band>
        )}
      </>
    ),
    where: () => (
      <>
        {/* ── Where ── unless the hero is the map. */}
        {showMap && heroKind !== "map" && (
          <Band number={nextBand()} title="Where" figure={{ value: n(summary.located), label: summary.located === 1 ? "entity with a location" : "entities with a location" }} copy={whereCopy} action={{ label: "Open Map", onClick: () => setView("map") }}>
            <div className="relative h-[18rem] @3xl:h-[22rem] rounded-md overflow-hidden bg-vellum">{mapView}</div>
          </Band>
        )}
      </>
    ),
    connections: () => (
      <>
        {/* ── How it connects ── */}
        {(!ready || showNetwork) && (
          <Band
          number={nextBand()}
            title="How it connects"
            figure={ready && network ? { value: n(network.communities.length), label: network.communities.length === 1 ? "community of linked entities" : "communities of linked entities" } : undefined}
            copy={ready ? connectsCopy : null}
            action={ready ? { label: "Open Network", onClick: () => setView("network") } : undefined}
           
          >
            {ready && network ? (
              <BarList
                label="Largest communities"
                rows={listed.map((c) => ({
                  key: String(c.id),
                  label: c.name,
                  color: mixedTemplates ? typeOf(c.typeId).color : undefined,
                  sub: c.with.length ? `with ${c.with.join(", ")}` : undefined,
                  count: c.size,
                  action: `Open the Network on ${c.name}'s community, ${plural(c.size, "entity", "entities")}`,
                  onClick: () => {
                    setCentre(c.id);
                    setView("network");
                  },
                }))}
              />
            ) : (
              <BarSkeleton rows={6} />
            )}
          </Band>
        )}
      </>
    ),
    sync: () => (
      <>
        {/* ── Sync quality (Las Vegas) ── how closely the recordings agree on
            each volley's clock. A row opens the volley; the full table lists
            every aligned moment. */}
        {ready && sync && sync.moments.some((m) => m.volley) && (
          <Band
          number={nextBand()}
            title="Sync quality"
            figure={{ value: pct(sync.totals.within2, sync.totals.counted), label: `of ${n(sync.totals.counted)} annotations within 2 s` }}
            copy={bindSentences(
              "Measured against each moment's median time. A volley's spread is how far apart its recordings place it; an outlier is more than 2 s off.",
            )}
            action={{ label: "Open table", onClick: () => setSyncTableOpen(true) }}
           
          >
            <div className="flex flex-col gap-10">
              <div className="min-w-0">
                <div aria-hidden className="flex items-center gap-3 h-6 px-0 text-xs font-semibold text-ink-secondary">
                  <span className="flex-1 min-w-0">Volley</span>
                  <span className="hidden @xl:block w-16 text-end">Gap</span>
                  <span className="w-14 @xl:w-20 text-end">Rec.</span>
                  <span className="w-14 @xl:w-20 text-end">Spread</span>
                  <span className="w-16 @xl:w-24 text-end">Outliers</span>
                </div>
                <ul aria-label="Sync quality by volley" className="flex flex-col -mx-2">
                  {sync.moments
                    .filter((m) => m.volley)
                    .sort((a, b) => a.volley! - b.volley!)
                    .map((m) => {
                      const gap = sync.intervals.find((i) => i.to === m.volley)?.seconds;
                      return (
                        <li key={m.momentId}>
                          <RowButton
                            onClick={() => openRecord(m.momentId)}
                            label={`Open ${momentName(m)}: ${plural(m.recordings, "recording")}, spread ${m.spread} s, ${plural(m.outliers.length, "outlier")}`}
                          >
                            <span className="min-w-0 flex-1 flex items-baseline gap-2">
                              <span className="text-sm text-ink truncate">{momentName(m)}</span>
                              <span className="text-xs text-ink-tertiary tabular-nums">{m.median !== null ? formatClock(m.median) : ""}</span>
                            </span>
                            <span className="hidden @xl:block w-16 text-end text-xs text-ink-tertiary tabular-nums">{gap !== undefined ? `+${gap} s` : ""}</span>
                            <span className="w-14 @xl:w-20 text-end text-xs text-ink-secondary tabular-nums">{m.recordings}</span>
                            <span className="w-14 @xl:w-20 text-end text-xs text-ink-secondary tabular-nums">{m.spread} s</span>
                            <span className={`w-16 @xl:w-24 text-end text-xs tabular-nums ${m.outliers.length ? "text-warning-label font-semibold" : "text-ink-tertiary"}`}>
                              {m.outliers.length || "None"}
                            </span>
                          </RowButton>
                        </li>
                      );
                    })}
                </ul>
              </div>
              {sync.comparisons.length > 0 && (
                <Group title="Against other accounts" note="Known from press summaries, not read at source">
                  <ComparisonList rows={sync.comparisons} onOpen={openRecord} />
                </Group>
              )}
            </div>
          </Band>
        )}
      </>
    ),
    values: () => (
      <>
        {/* ── Most used values ── a column per property. */}
        {ready && facets.length > 0 && (
          <Band
          number={nextBand()}
            title="Most used values"
            copy={bindSentences(`The values the entities share most often, in ${listWords(facets.map((f) => f.title))}.`)}
           
          >
            <div className={`grid grid-cols-1 gap-x-8 gap-y-6 ${facets.length === 1 ? "" : "@3xl:grid-cols-2"}`}>
              {facets.map((f) => (
                <Group key={f.key} title={f.title} note={plural(f.distinct, "value")}>
                  <BarList
                    label={`${f.title}, most used values`}
                    rows={f.values.map(([v, count]) => ({
                      key: v,
                      label: v,
                      count,
                      action: `Show the ${n(count)} entities with ${f.title} ${v}`,
                      onClick: () =>
                        enter("cards", () => {
                          if (f.kind === "country") setCountries({ [v]: true });
                          else if (f.kind === "descriptor") setDescriptors({ [v]: true });
                          else setInherited({ [f.key]: { [v]: true } });
                        }),
                    }))}
                  />
                </Group>
              ))}
            </div>
          </Band>
        )}
      </>
    ),
    featured: () => (
      <>
        {/* ── Featured records ── as the Library's own cards. */}
        {featured.records.length > 0 && (
          <Band
          number={nextBand()}
            title={FEATURED_TITLE[featured.kind]}
            copy={FEATURED_COPY[featured.kind]}
           
          >
            <ul className="grid grid-cols-1 @2xl:grid-cols-2 gap-3">
              {featured.records.map((e) => (
                // Each card its own grid: standalone cards differ in rows (a
                // preview or none), so they do not share one grid's tracks. The
                // card draws its own rows (`standalone`); `grid` stretches it.
                <li key={e.id} className="grid">
                  <EntityCard
                    entity={e}
                    layout="cards"
                    query=""
                    selected={false}
                    onSelect={(id) => openRecord(id)}
                    onView={openEntity}
                    standalone
                    preview={featuredPreview}
                  />
                </li>
              ))}
            </ul>
          </Band>
        )}
      </>
    ),
  };

  return (
    <div ref={rootRef} data-component="LibraryOverview" aria-busy={loading} className="@container pb-3">
      <article className="rounded-lg bg-paper overflow-hidden">
        {/* ── Hero ── the collection's name, what it is at a reading measure,
            its key facts as one sentence, and the ways in. */}
        <header data-part="hero" className={`${SHEET_X} ${GRID} gap-y-8 pt-12 pb-12 @3xl:pt-20`}>
          <h1 className="col-span-4 @3xl:col-span-11 text-5xl @3xl:text-7xl font-semibold tracking-tight text-ink leading-[0.95]">
            {bindNumbers(settings.name || "Untitled collection")}
          </h1>
          {/* Asymmetric: what the collection is on the start columns, the
              facts as one sentence across from it; on a phone the facts come
              before the actions. */}
          {settings.description && (
            <p className="col-span-4 @3xl:col-span-5 @3xl:row-start-2 text-base leading-7 text-ink-secondary">
              {noWidow(bindSentences(settings.description))}
            </p>
          )}
          <p data-part="facts" className="col-span-4 @3xl:col-start-7 @3xl:col-span-6 @3xl:row-start-2 @3xl:row-span-2 min-h-[5.25rem] text-xl leading-8 text-ink tabular-nums">
            {facts ?? (
              <span aria-hidden className="flex flex-col gap-3 pt-2">
                <span className="block h-4 w-full rounded-sm bg-vellum" />
                <span className="block h-4 w-[80%] rounded-sm bg-vellum" />
                <span className="block h-4 w-[55%] rounded-sm bg-vellum" />
              </span>
            )}
          </p>
          <div data-part="actions" className="col-span-4 @3xl:col-span-5 @3xl:row-start-3 flex flex-wrap items-center gap-2 self-start">
            {actions.map((a, i) => (
              <button key={a.id} type="button" onClick={a.onClick} className={`${HERO_BUTTON} ${i === 0 ? COMMIT_FILL : BAR_LEAD}`}>
                {a.id === "search" && <Search size={14} aria-hidden />}
                {a.label}
                {a.id !== "browse" && a.id !== "search" && <ArrowRight size={14} aria-hidden className="rtl:-scale-x-100" />}
              </button>
            ))}
          </div>
        </header>

        {/* ── Hero visual ── edge to edge of the sheet. */}
        {heroKind && (
          <figure data-part="hero-visual" className="m-0 border-t border-border">
            {heroKind === "map" ? (
              // `isolate`: Leaflet's panes sit at z-index 400 and, without a
              // stacking context of their own, drew over every dialog.
              <div className="relative isolate h-[20rem] @3xl:h-[26rem] bg-vellum">{ready && mapView}</div>
            ) : (
              <div className={`${SHEET_X} pt-8 pb-4`}>
                {heroKind === "network" ? (
                  ready && network ? (
                    <OverviewNetwork
                      graph={graph}
                      placement={network.placement}
                      colorOf={(id) => typeOf(id).color}
                      label={`Open the Network: ${plural(total, "entity", "entities")} in ${plural(network.communities.length, "community", "communities")}`}
                      onOpen={() => setView("network")}
                      height={HERO_NETWORK_H}
                    />
                  ) : (
                    <div aria-hidden className="rounded-md bg-vellum" style={{ height: HERO_NETWORK_H }} />
                  )
                ) : heroKind === "sync" ? (
                  ready && syncModel ? (
                    <OverviewSync model={syncModel} onOpen={openSync} height={HERO_SYNC_H} />
                  ) : (
                    <div aria-hidden className="rounded-md bg-vellum" style={{ height: HERO_SYNC_H + 40 }} />
                  )
                ) : ready ? (
                  lanesView
                ) : (
                  <BarSkeleton rows={LANES} />
                )}
              </div>
            )}
            <figcaption className={`${SHEET_X} min-h-12 mb-12 flex flex-wrap items-center gap-x-6 gap-y-1 py-3 text-xs leading-5 text-ink-secondary`}>
              <span className="min-w-0 flex-1">
                {!ready
                  ? " "
                  : heroKind === "sync" && syncModel
                    ? `${plural(syncModel.lanes.filter((l) => l.start !== undefined).length, "recording")} on one clock, with the ${plural(syncModel.volleys.length, "volley")} numbered. Bars are the recordings known to run in each ten seconds.`
                    : heroKind === "map"
                      ? `${plural(summary.located, "entity", "entities")} with a location`
                      : heroKind === "network"
                        ? network
                          ? `${plural(network.communities.length, "community", "communities")} of linked entities. Each dot is an entity, in its template's colour.`
                          : " "
                        : whenCopy ?? scaleNote}
              </span>
              {ready && (
                <OpenLink
                  label={heroKind === "sync" ? "Open Sync" : heroKind === "map" ? "Open Map" : heroKind === "network" ? "Open Network" : "Open Timeline"}
                  onClick={heroKind === "sync" ? openSync : () => setView(heroKind === "map" ? "map" : heroKind === "network" ? "network" : "timeline")}
                />
              )}
            </figcaption>
          </figure>
        )}

        <div className={SHEET_X}>
          {overviewSections(config)
            .filter((sec) => sec.on)
            .map((sec) => (
              <Fragment key={sec.id}>{sectionViews[sec.id]()}</Fragment>
            ))}

          {/* ── Recently modified · Yours ── */}
          {((showRecent && !recentFeatured) || showYours) && (
            <section data-part="lists" className="grid grid-cols-1 @3xl:grid-cols-2 gap-x-6 gap-y-8 pt-3 pb-12 border-t border-border">
              {showRecent && !recentFeatured && (
                <Group title="Recently modified">
                  <RecordList
                    records={recent.map((e) => ({ e, meta: formatDay(Date.parse(e.updatedAt!)) }))}
                    typeOf={typeOf}
                    onOpen={openRecord}
                  />
                </Group>
              )}
              {showYours && (
                <Group title="Saved views and pins">
                  <ul className="flex flex-col -mx-2">
                    {views.map((v) => {
                      const k = snapshotFilterCount(v.snapshot);
                      return (
                        <li key={v.id}>
                          <RowButton onClick={() => applySnapshot(v.snapshot)} label={`Open saved view ${v.name}`}>
                            <Bookmark size={13} aria-hidden className="shrink-0 text-ink-muted" />
                            <span className="min-w-0 flex-1 truncate text-sm text-ink" title={v.name}>{v.name}</span>
                            <span className="shrink-0 text-xs text-ink-tertiary tabular-nums">
                              {k === 0 ? "No filters" : plural(k, "filter")}
                            </span>
                          </RowButton>
                        </li>
                      );
                    })}
                    {pins.map((e) => (
                      <li key={e.id}>
                        <RowButton onClick={() => openRecord(e.id)} label={`Open ${e.title}`}>
                          <Pin size={13} aria-hidden className="shrink-0 text-ink-muted" />
                          <span className="min-w-0 flex-1 truncate text-sm text-ink" title={e.title}>{e.title}</span>
                          <TemplateName type={typeOf(e.typeId)} />
                        </RowButton>
                      </li>
                    ))}
                  </ul>
                </Group>
              )}
            </section>
          )}
        </div>
      </article>
      {syncTableOpen && sync && (
        <VegasSyncTable
          sync={sync}
          onClose={() => setSyncTableOpen(false)}
          onOpenMoment={(id) => {
            setSyncTableOpen(false);
            openRecord(id);
          }}
        />
      )}
    </div>
  );
}

/* ── Parts ────────────────────────────────────────────────────────────── */

/** A narrative band on the sheet's grid, hung from a hairline rule: a label
 *  column (the band's number over its heading), a text column (the figure
 *  that carries the band, a sentence or two, the way into its view) and the
 *  visual. Wide sheet: three columns side by side (2 · 3 · 7). Medium: label
 *  and text stacked on the start four columns, the visual on the other
 *  eight. Phone: one column, in reading order. Every column starts at the
 *  rule, so nothing leaves a gap under the heading. */
function Band({
  number,
  title,
  figure,
  copy,
  note,
  action,
  children,
}: {
  /** "01": the band's place on the page. */
  number: string;
  title: string;
  /** A large number with what it counts under it. */
  figure?: { value: string; label: string };
  copy?: ReactNode;
  /** A line under the copy that names the visual's scale. */
  note?: string | null;
  action?: { label: string; onClick: () => void };
  children?: ReactNode;
}) {
  return (
    <section data-part="band" aria-label={title} className={`${GRID} gap-y-6 @3xl:grid-rows-[auto_1fr] pt-3 pb-16 border-t border-border`}>
      <header className="col-span-4 @6xl:col-span-2 flex items-baseline gap-3 @6xl:flex-col @6xl:gap-1">
        <span aria-hidden className="text-sm font-semibold tabular-nums text-ink-tertiary">
          {number}
        </span>
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
      </header>
      <div className="col-span-4 @3xl:row-start-2 @6xl:row-start-1 @6xl:col-start-3 @6xl:col-span-3 min-w-0 flex flex-col items-start">
        {figure && (
          <p className="flex flex-col gap-2 mb-6">
            <span
              className={`${figure.value.length > 9 ? "text-4xl" : "text-5xl @3xl:text-6xl"} font-semibold tracking-tight leading-none text-ink tabular-nums`}
              dir="ltr"
            >
              {figure.value}
            </span>
            <span className="text-sm text-ink-secondary">{figure.label}</span>
          </p>
        )}
        {copy !== undefined && (
          <p className="max-w-[30rem] min-h-6 text-sm leading-6 text-ink-secondary">
            {copy ?? <span aria-hidden className="block h-3 w-[min(22rem,90%)] mt-1.5 rounded-sm bg-vellum" />}
          </p>
        )}
        {note && <p className="mt-2 text-xs text-ink-tertiary">{note}</p>}
        {action && (
          <div className="mt-4">
            <OpenLink {...action} />
          </div>
        )}
      </div>
      {children && (
        <div className="col-span-4 min-w-0 @3xl:col-start-5 @3xl:col-span-8 @3xl:row-start-1 @3xl:row-span-2 @6xl:col-start-6 @6xl:col-span-7 @6xl:row-span-1">
          {children}
        </div>
      )}
    </section>
  );
}

/** "Open Map →": the way from a band or the hero visual into its view. */
function OpenLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 inline-flex items-center gap-1 h-7 px-2 -mx-2 rounded-md text-xs font-medium text-ink-secondary hover:text-ink hover:bg-warm transition-colors cursor-pointer
        focus:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40"
    >
      {label}
      <ArrowRight size={12} aria-hidden className="rtl:-scale-x-100" />
    </button>
  );
}

/** A titled block: a caps label, a note, and the way into the view that
 *  shows it in full. A card holds one or several. */
function Group({
  title,
  note,
  action,
  children,
}: {
  title: string;
  note?: string;
  action?: { label: string; onClick: () => void };
  children: ReactNode;
}) {
  return (
    <div role="group" aria-label={title} className="flex flex-col flex-1 min-w-0 min-h-0">
      {/* A phone has no tooltip to recover a cut note: there it takes a line
          of its own under the label and wraps. */}
      <header className="shrink-0 flex flex-wrap items-center gap-x-2 min-h-6 mb-2">
        <h3 className="shrink-0 text-xs font-semibold text-ink">{title}</h3>
        {note && (
          <span className="order-last basis-full text-xs text-ink-tertiary tabular-nums @xl:order-none @xl:basis-auto @xl:min-w-0 @xl:flex-1 @xl:truncate" title={note}>
            {note}
          </span>
        )}
        {action && (
          <button
            type="button"
            onClick={action.onClick}
            className="ms-auto shrink-0 flex items-center gap-1 h-6 px-1.5 -me-1.5 rounded-md text-xs font-medium text-ink-secondary hover:text-ink hover:bg-warm transition-colors cursor-pointer
              focus:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40"
          >
            {action.label}
            <ArrowRight size={12} aria-hidden className="rtl:-scale-x-100" />
          </button>
        )}
      </header>
      {children}
    </div>
  );
}

function RowButton({
  onClick,
  label,
  tall = false,
  children,
}: {
  onClick: () => void;
  label: string;
  /** Two lines: a name with its template under it. */
  tall?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`group w-full flex items-center gap-3 ${tall ? "h-11" : "h-7"} px-2 rounded-md text-start hover:bg-warm transition-colors cursor-pointer
        focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-carbon/40`}
    >
      {children}
    </button>
  );
}

function TemplateName({ type }: { type: EntityType }) {
  return (
    <span className="shrink-0 flex items-center gap-1.5 min-w-0 max-w-[45%]">
      <span aria-hidden className="w-2 h-2 shrink-0 rounded-[2px]" style={{ backgroundColor: type.color }} />
      <span className="truncate text-xs" style={{ color: typeLabelColor(type.color) }}>
        {type.name}
      </span>
    </span>
  );
}

interface BarRow {
  key: string;
  label: string;
  /** A template: its colour on a dot beside the label. */
  color?: string;
  /** A second line under the label (a community's other leading records). */
  sub?: string;
  count: number;
  action: string;
  onClick: () => void;
}

/** A ranked list of horizontal bars, each drawn to scale from zero against
 *  `scaleTo` (the largest row when absent). The label takes the row; the bar
 *  has a short track of its own at the end, the exact count right after it,
 *  so a number is never far from its bar. One quiet ink tint for every bar:
 *  identity, where there is one, is the template dot, and the label stays
 *  ink. */
function BarList({
  rows,
  label,
  scaleTo,
  more,
}: {
  rows: BarRow[];
  label: string;
  scaleTo?: number;
  /** A last row for what the list leaves out ("4 more templates in Cards"). */
  more?: { label: string; onClick: () => void };
}) {
  const max = scaleTo ?? Math.max(1, ...rows.map((r) => r.count));
  return (
    <ul aria-label={label} className="flex flex-col -mx-2">
      {rows.map((r) => (
        <li key={r.key}>
          <RowButton onClick={r.onClick} label={r.action} tall={!!r.sub}>
            <span className="min-w-0 flex-1 max-w-[16rem] flex flex-col justify-center">
              <span className="min-w-0 flex items-center gap-1.5">
                {r.color && <span aria-hidden className="w-2 h-2 shrink-0 rounded-[2px]" style={{ backgroundColor: r.color }} />}
                {/* A truncated name keeps its whole text in the tooltip. */}
                <span className="min-w-0 truncate text-sm text-ink" title={r.label}>
                  {r.label}
                </span>
              </span>
              {r.sub && (
                <span className="min-w-0 truncate text-xs text-ink-tertiary" title={r.sub}>
                  {r.sub}
                </span>
              )}
            </span>
            <span aria-hidden className="relative shrink-0 w-[28%] max-w-[9rem] h-1.5 bg-ink/5">
              <span
                className="absolute inset-y-0 start-0 bg-ink/25 group-hover:bg-ink/50 transition-colors"
                style={{ width: `${Math.max(1, (r.count / max) * 100)}%` }}
              />
            </span>
            <span className="shrink-0 w-12 text-end text-xs text-ink-secondary tabular-nums group-hover:text-ink">{n(r.count)}</span>
          </RowButton>
        </li>
      ))}
      {more && (
        <li>
          <RowButton onClick={more.onClick} label={`Open Cards: ${more.label}`}>
            <span className="min-w-0 truncate text-xs font-medium text-ink-secondary group-hover:text-ink">{more.label}</span>
            <ArrowRight size={12} aria-hidden className="shrink-0 text-ink-tertiary rtl:-scale-x-100" />
          </RowButton>
        </li>
      )}
    </ul>
  );
}

function BarSkeleton({ rows }: { rows: number }) {
  return (
    <div aria-hidden className="flex flex-col">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 h-7">
          <span className="flex-1 min-w-0"><span className="block h-3 rounded-sm bg-vellum" style={{ width: `${Math.max(30, 70 - i * 5)}%` }} /></span>
          <span className="shrink-0 w-[28%] max-w-[9rem] h-1.5 bg-vellum" />
          <span className="shrink-0 w-12" />
        </div>
      ))}
    </div>
  );
}

function RecordList({
  records,
  typeOf,
  onOpen,
}: {
  records: { e: Entity; meta: string }[];
  typeOf: (id: string) => EntityType;
  onOpen: (id: string) => void;
}) {
  return (
    <ul className="flex flex-col -mx-2">
      {records.map(({ e, meta }) => (
        <li key={e.id}>
          <RowButton onClick={() => onOpen(e.id)} label={`Open ${e.title}`}>
            <span className="min-w-0 flex-1 truncate text-sm text-ink" title={e.title}>{e.title}</span>
            <TemplateName type={typeOf(e.typeId)} />
            <span className="shrink-0 w-[5.5rem] text-end text-xs text-ink-tertiary tabular-nums">{meta}</span>
          </RowButton>
        </li>
      ))}
    </ul>
  );
}

const sameDay = (a: number, b: number) => toISODate(a) === toISODate(b);
/** "22:05", or "22:05:10" for seconds, in UTC like every collection date. */
const clock = (ms: number, unit: TimeUnit) => new Date(ms).toISOString().slice(11, unit === "second" ? 19 : 16);


/** The shortest window that holds FOCUS_SHARE of the dated records, by each
 *  record's precise time, when it is under FOCUS_RATIO of the whole span;
 *  null otherwise. The lanes draw it instead of the whole span, and the
 *  header's Dates figure names it. */
function focusWindow(dated: Entity[], full: { min: number; max: number } | null) {
  if (!full || dated.length === 0) return null;
  const times = dated.map((e) => preciseTime(e)!).sort((a, b) => a - b);
  const k = Math.max(1, Math.ceil(times.length * FOCUS_SHARE));
  let lo = times[0], hi = times[times.length - 1];
  for (let i = 0; i + k - 1 < times.length; i++) {
    const w = times[i + k - 1] - times[i];
    if (w < hi - lo) {
      lo = times[i];
      hi = times[i + k - 1];
    }
  }
  if (hi - lo >= (full.max - full.min) * FOCUS_RATIO) return null;
  const outside = times.filter((t) => t < lo || t > hi).length;
  return { min: lo, max: hi, outside };
}

/* ── Axis labels ──────────────────────────────────────────────────────── */

/** Least space between two axis labels. */
const TICK_GAP = 8;
let measureCtx: CanvasRenderingContext2D | null = null;
/** An axis label's width in the `text-meta` face, measured, not guessed. */
function labelWidth(text: string): number {
  if (typeof document === "undefined") return text.length * 6;
  if (!measureCtx) {
    measureCtx = document.createElement("canvas").getContext("2d");
    if (measureCtx) {
      const root = getComputedStyle(document.documentElement);
      const rem = parseFloat(root.getPropertyValue("--text-meta")) || 0.6875;
      measureCtx.font = `400 ${rem * (parseFloat(root.fontSize) || 16)}px ${getComputedStyle(document.body).fontFamily}`;
    }
  }
  return measureCtx ? Math.ceil(measureCtx.measureText(text).width) : text.length * 6;
}

/* ── Copy ─────────────────────────────────────────────────────────────── */

/** "a, b and c". */
function listWords(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Binds the first word of every sentence after the first to the word after
 *  it, so a line never ends on a sentence's first word. */
function bindSentences(text: string): string {
  return text.replace(/([.!?]) (\S+) /g, "$1 $2\u00a0");
}

/** Binds a number to the word after it ("1 October"), so a display line
 *  never ends on the number alone. */
const bindNumbers = (text: string) => text.replace(/(\d) (?=\S)/g, "$1\u00a0");

const longDay = (ms: number) =>
  bindNumbers(new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }));
const monthYear = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** "1986 to 2021"; months for a span shorter than two years; one month alone. */
function spanWords(min: number, max: number): string {
  if (max - min >= 2 * 365 * DAY) {
    const a = new Date(min).getUTCFullYear();
    const b = new Date(max).getUTCFullYear();
    return a === b ? String(a) : `${a} to ${b}`;
  }
  const a = monthYear(min);
  const b = monthYear(max);
  return a === b ? a : `${a} to ${b}`;
}

/** A span as a figure: "1986–2021", "Jan 2023–Mar 2024", "Aug–Dec 2025". */
function spanFigure(min: number, max: number): string {
  if (max - min >= 2 * 365 * DAY) {
    const a = new Date(min).getUTCFullYear();
    const b = new Date(max).getUTCFullYear();
    return a === b ? String(a) : `${a}–${b}`;
  }
  const ma = MONTH_SHORT[new Date(min).getUTCMonth()];
  const mb = MONTH_SHORT[new Date(max).getUTCMonth()];
  const ya = new Date(min).getUTCFullYear();
  const yb = new Date(max).getUTCFullYear();
  if (ya === yb) return ma === mb ? `${ma} ${ya}` : `${ma}–${mb} ${ya}`;
  return `${ma} ${ya}–${mb} ${yb}`;
}

/** "from 1986 to 2021", or "in March 2024" for one month or year. */
function rangePhrase(min: number, max: number): string {
  const w = spanWords(min, max);
  return w.includes(" to ") ? `from ${w}` : `in ${w}`;
}

/** A concentrated window in words: "1 October 2017, between 22:00 and 22:20"
 *  within a day, else "28 August to 11 December 2025". */
function windowWords(min: number, max: number): string {
  if (sameDay(min, max)) {
    const lo = Math.floor(min / 60_000) * 60_000;
    const hi = Math.floor(max / 60_000) * 60_000;
    return `${longDay(min)}, between ${clock(lo, "minute")} and ${clock(hi, "minute")}`;
  }
  return `${longDay(min)} to ${longDay(max)}`;
}

/** The hero's facts sentence as plain text, in the hero's words: Settings ›
 *  Collection shows it as the Introduction's placeholder (an empty
 *  introduction means this sentence). Keep it in step with `facts` above. */
export function overviewFactsText(entities: Entity[], source: DataSource): string {
  if (entities.length === 0) return "";
  const contains = new Map<string, number>();
  const languages = new Map<string, number>();
  let located = 0;
  for (const e of entities) {
    const c = entityContent(e, source);
    for (const k of c.contains ?? []) contains.set(k, (contains.get(k) ?? 0) + 1);
    for (const k of c.language ?? []) languages.set(k, (languages.get(k) ?? 0) + 1);
    if (e.geo) located++;
  }
  const extent = timeExtent(entities);
  const focus = extent ? focusWindow(entities.filter((e) => entityTime(e) !== null), extent) : null;
  const langs = [...languages.entries()].filter(([l]) => l !== "Other").sort((a, b) => b[1] - a[1]).map(([l]) => l);
  const withParts = [
    ...CONTENT_ROWS.contains
      .map((r) => [contains.get(r.id) ?? 0, CONTAINS_WORDS[r.id] ?? r.label.toLowerCase()] as const)
      .filter(([c]) => c > 0)
      .map(([c, w]) => `${n(c)} with ${w}`),
    ...(located > 0 ? [`${n(located)} with a place on the map`] : []),
  ];
  return (
    plural(entities.length, "entity", "entities") +
    (focus ? `, most of them from ${windowWords(focus.min, focus.max)}` : extent ? ` ${rangePhrase(extent.min, extent.max)}` : "") +
    (langs.length ? `, in ${listWords(langs)}` : "") +
    (withParts.length ? `; ${listWords(withParts)}` : "") +
    "."
  ).replace(/\u00a0/g, " ");
}

/* ── Timeline lanes ───────────────────────────────────────────────────── */

/** The Timeline view's Lanes, reduced: the six largest templates, one column
 *  per period at the finest unit that fits, a dot's area its count on one
 *  scale. The range is where the records are: when most of them sit in a
 *  small part of the whole span (the Vegas recordings, twenty minutes of one
 *  night in a span of nine years) the lanes draw that window, and say so and
 *  how many records fall outside it. A lane opens Timeline on its template; a
 *  dot, on its template and period. */
function OverviewLanes({
  entities,
  typeOf,
  onScale,
  onLane,
  onCell,
}: {
  entities: Entity[];
  typeOf: (id: string) => EntityType;
  /** The scale in words ("By year, 1986 – 2021"), for the section's note. */
  onScale: (note: string | null) => void;
  onLane: (typeId: string) => void;
  /** `fine`: the bucket is shorter than a day, so its bounds carry a time. */
  onCell: (typeId: string, b: TimeBucket, fine: boolean) => void;
}) {
  const [w, setW] = useState(0);
  const ro = useRef<ResizeObserver | null>(null);
  // Measured in the ref itself: it runs again on every mount, which a
  // cleanup effect under StrictMode's double mount would not.
  const hostRef = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect();
    ro.current = null;
    if (!el) return;
    setW(Math.round(el.clientWidth));
    ro.current = new ResizeObserver(([entry]) => setW(Math.round(entry.contentRect.width)));
    ro.current.observe(el);
  }, []);
  const [hover, setHover] = useState<string | null>(null);

  const dated = useMemo(() => entities.filter((e) => entityTime(e) !== null), [entities]);
  const full = useMemo(() => timeExtent(dated), [dated]);
  const focus = useMemo(() => focusWindow(dated, full), [dated, full]);
  const extent = focus ?? full;
  // Wide enough at desktop widths for the longest template names CEJIL has
  // ("Geolocalización de los hechos del caso"); a cut name keeps a tooltip.
  // Below 560 each lane's name sits on its own line over the dots.
  const stacked = w > 0 && w < 560;
  const labelW = stacked ? 0 : w < 900 ? 200 : 264;
  const countW = stacked ? 0 : 48;
  const plotW = Math.max(0, w - labelW - countW);

  const unit = useMemo((): TimeUnit => {
    if (!extent) return "year";
    const span = extent.max - extent.min;
    // The finest unit whose columns fit the width: Nepal's weeks of protest
    // by day on a wide sheet, by week on a phone; CEJIL by year; the Vegas
    // window by minute. The column count follows the width, not the span.
    const fits = (u: TimeUnit) => (span / UNIT_MS[u] + 1) * LANE_COL_MIN <= plotW;
    return LANE_UNITS.find(fits) ?? "decade";
  }, [extent, plotW]);
  const fine = unit === "second" || unit === "minute" || unit === "hour";

  const { cols, lanes, max, more } = useMemo(() => {
    if (!extent || plotW <= 0) return { cols: [] as TimeBucket[], lanes: [], max: 1, more: 0 };
    const cols = bucketSeries(dated, unit, extent, fine ? preciseTime : entityTime);
    const byType = new Map<string, Map<string, number>>();
    for (const c of cols)
      for (const e of c.entities) {
        const lane = byType.get(e.typeId) ?? new Map<string, number>();
        lane.set(c.key, (lane.get(c.key) ?? 0) + 1);
        byType.set(e.typeId, lane);
      }
    const all = [...byType.entries()]
      .map(([typeId, cells]) => ({ typeId, cells, total: [...cells.values()].reduce((a, b) => a + b, 0) }))
      .sort((a, b) => b.total - a.total);
    const lanes = all.slice(0, LANES);
    let max = 1;
    for (const l of lanes) for (const v of l.cells.values()) max = Math.max(max, v);
    return { cols, lanes, max, more: all.length - lanes.length };
  }, [dated, unit, extent, plotW, fine]);

  useEffect(() => {
    if (!cols.length) return onScale(null);
    const first = cols[0], last = cols[cols.length - 1];
    const range = fine
      ? sameDay(first.start, last.start)
        ? `${formatDay(first.start)}, ${clock(first.start, unit)}–${clock(last.start, unit)}`
        : `${formatMoment(first.start, true)} – ${formatMoment(last.start, true)}`
      : unit === "week" || unit === "day"
        ? `${formatDay(first.start)} – ${formatDay(last.end - DAY)}`
        : first.label === last.label
          ? first.label
          : `${first.label} – ${last.label}`;
    onScale(`By ${unit}, ${range}`);
  }, [cols, unit, fine, onScale]);

  const colW = cols.length ? Math.max(LANE_COL_MIN, plotW / cols.length) : 0;
  // One scale for every dot: area is count over the busiest cell's.
  const rMax = Math.min(Math.max(colW, LANE_DOT_MIN), LANE_H) / 2 - 1;
  const radius = (v: number) => Math.max(1.5, Math.sqrt(v / max) * rMax);

  const ticks = useMemo(() => {
    const steps = TICK_STEPS[unit];
    const k = steps.find((st) => colW * st >= LANE_LABEL_PITCH) ?? steps[steps.length - 1];
    const totalW = cols.length * colW;
    const out: { i: number; label: string; x: number; w: number; start: boolean }[] = [];
    cols.forEach((c, i) => {
      const d = new Date(c.start);
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth();
      const rank =
        unit === "year" ? y
        : unit === "quarter" ? m / 3
        : unit === "month" ? m
        : unit === "day" ? d.getUTCDate() - 1
        : unit === "week" ? i
        : unit === "hour" ? d.getUTCHours()
        : unit === "minute" ? d.getUTCMinutes()
        : d.getUTCSeconds();
      if (rank % k !== 0) return;
      // A day label just before the next month's first ("29 Aug", "1 Sep")
      // breaks the step; the month start keeps its place.
      if (unit === "day" && k > 1) {
        const left = (Date.UTC(y, m + 1, 1) - c.start) / DAY;
        if (left < k * 0.6) return;
      }
      const label =
        unit === "second" ? clock(c.start, "second")
        : fine ? clock(c.start, unit)
        : unit === "day" || unit === "week" ? `${d.getUTCDate()} ${MONTH_SHORT[m]}`
        : unit === "year" || m === 0 ? String(y)
        : unit === "quarter" ? `Q${m / 3 + 1}`
        : MONTH_SHORT[m];
      // Thinned by the labels' measured widths: two never touch. Where a
      // start of a larger period ("1 Sep", "2024") meets an ordinary label,
      // the start wins.
      const w = labelWidth(label);
      const x = Math.min(Math.max((i + 0.5) * colW, w / 2), totalW - w / 2);
      const start =
        unit === "day" ? d.getUTCDate() === 1 : unit === "month" || unit === "quarter" ? m === 0 : unit === "hour" ? d.getUTCHours() === 0 : false;
      const prev = out[out.length - 1];
      if (prev && x - w / 2 < prev.x + prev.w / 2 + TICK_GAP) {
        if (!start || prev.start) return;
        out.pop();
        const before = out[out.length - 1];
        if (before && x - w / 2 < before.x + before.w / 2 + TICK_GAP) return;
      }
      out.push({ i, label, x, w, start });
    });
    return out;
  }, [cols, colW, unit, fine]);

  return (
    <div ref={hostRef} data-component="OverviewLanes" className="flex-1 min-h-0 flex flex-col">
      {cols.length > 0 && (
        <>
          {/* A range too long even for years scrolls here, never the page. */}
          <div dir="ltr" className="flex flex-col overflow-x-auto overflow-y-hidden">
            {lanes.map((lane) => {
              const type = typeOf(lane.typeId);
              const name = (
                <>
                  <span aria-hidden className="w-2 h-2 shrink-0 rounded-[2px] ms-1" style={{ backgroundColor: type.color }} />
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink-secondary">{type.name}</span>
                  <span className="shrink-0 w-10 text-end text-xs tabular-nums text-ink-tertiary">{n(lane.total)}</span>
                </>
              );
              const laneButton = (
                <button
                  type="button"
                  onClick={() => onLane(lane.typeId)}
                  aria-label={`Open Timeline on ${type.name}, ${plural(lane.total, "dated entity", "dated entities")}`}
                  className={`shrink-0 flex items-center gap-1.5 pe-2 rounded-md text-start hover:bg-warm cursor-pointer
                    focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-carbon/40 ${stacked ? "h-5 w-full" : "h-full"}`}
                  style={stacked ? undefined : { width: labelW + countW }}
                  title={type.name}
                >
                  {name}
                </button>
              );
              return (
                <div key={lane.typeId} className={stacked ? "flex flex-col" : "flex items-center"} style={stacked ? undefined : { height: LANE_H }}>
                  {laneButton}
                  <div className="relative flex" style={{ width: cols.length * colW, height: LANE_H }}>
                    <span
                      aria-hidden
                      className="absolute inset-x-0 top-1/2 h-px pointer-events-none"
                      style={{ backgroundColor: "var(--border-soft)" }}
                    />
                    {cols.map((c) => {
                      const v = lane.cells.get(c.key) ?? 0;
                      if (!v) return <div key={c.key} className="shrink-0" style={{ width: colW }} />;
                      const id = `${lane.typeId}:${c.key}`;
                      const r = radius(v);
                      return (
                        <div key={c.key} className="relative shrink-0 h-full" style={{ width: colW }}>
                          <button
                            type="button"
                            aria-label={`${type.name}, ${c.label}: ${plural(v, "entity", "entities")}. Open Timeline on it`}
                            onClick={() => onCell(lane.typeId, c, fine)}
                            onMouseEnter={() => setHover(id)}
                            onMouseLeave={() => setHover(null)}
                            onFocus={() => setHover(id)}
                            onBlur={() => setHover(null)}
                            className="absolute inset-0 flex items-center justify-center cursor-pointer rounded-sm
                              focus:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40"
                          >
                            <span
                              className="rounded-full"
                              style={{
                                width: r * 2,
                                height: r * 2,
                                backgroundColor: type.color,
                                opacity: hover === id ? 1 : 0.8,
                              }}
                            />
                          </button>
                          {hover === id && (
                            <ChartTip anchor="above">
                              {type.name} · {c.label} · {plural(v, "entity", "entities")}
                            </ChartTip>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {/* The time axis, under the lanes. */}
            <div className="flex h-5">
              <div className="shrink-0" style={{ width: labelW + countW }} />
              <div className="relative" style={{ width: cols.length * colW }}>
                {ticks.map((t) => (
                  <span
                    key={t.i}
                    className="absolute top-1 -translate-x-1/2 text-meta leading-none tabular-nums text-ink-tertiary whitespace-nowrap"
                    style={{ left: t.x }}
                  >
                    {t.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <p className="mt-auto pt-1 text-xs text-ink-tertiary">
            Dot area is the number of dated entities per {unit}.
            {more > 0 && ` ${plural(more, "more template")} in Timeline.`}
          </p>
        </>
      )}
    </div>
  );
}

/* ── Facets ───────────────────────────────────────────────────────────── */

interface FacetSummary {
  key: string;
  kind: "country" | "descriptor" | "property";
  title: string;
  distinct: number;
  values: [string, number][];
}

/** The first property facets the Filters panel lists for this collection
 *  (with no template ticked: CEJIL's Descriptores, then Countries, then the
 *  templates' default filters), up to three that hold two or more values,
 *  each with its most used values. Where Settings › Collection names facets
 *  (`picked`, by key or property name), those, in that order, each that holds
 *  a value. */
function useFacetSummaries(entities: Entity[], source: DataSource, language: Language, ready: boolean, picked: string[]): FacetSummary[] {
  const templates = useAtomValue(templatesAtom(source));
  const pickedKey = picked.join("\u0000");
  return useMemo(() => {
    if (!ready) return [];
    const all = overviewFacetCandidates(source, language);
    const named = picked.length > 0;
    const candidates = named
      ? picked
          .map((name) => all.find((c) => c.key === name) ?? all.find((c) => c.property === name))
          .filter((c, i, list): c is OverviewFacetCandidate => !!c && list.indexOf(c) === i)
      : all.filter((c) => c.byDefault);
    const out: FacetSummary[] = [];
    for (const c of candidates) {
      if (!named && out.length >= 3) break;
      const tally = new Map<string, number>();
      for (const e of entities) for (const v of c.valuesOf(e)) if (v) tally.set(v, (tally.get(v) ?? 0) + 1);
      if (tally.size < (named ? 1 : 2)) continue;
      const values = [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, TOP_VALUES);
      out.push({ key: c.key, kind: c.kind, title: c.title, distinct: tally.size, values });
    }
    return out;
    // `templates`: the property facets are read from the template store.
    // `picked` by content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entities, source, language, ready, templates, pickedKey]);
}

/* ── Network ──────────────────────────────────────────────────────────── */

interface CommunitySummary {
  id: number;
  /** The member with most neighbours. */
  name: string;
  /** The next two by neighbours: what tells this community from the others. */
  with: string[];
  typeId: string;
  size: number;
}

/** The collection's communities, largest first, from the Network view's own
 *  graph and stored layout. Null until the layout file has loaded, or where
 *  the collection has no links. */
function useNetworkSummary(source: DataSource, ready: boolean): { communities: CommunitySummary[]; placement: NetworkPlacement } | null {
  const graph = useAtomValue(networkGraphAtom);
  const [stored, setStored] = useState<{ source: DataSource; layout: StoredLayout | null } | null>(null);
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    loadNetworkLayout(source).then(
      (layout) => alive && setStored({ source, layout }),
      () => alive && setStored(null),
    );
    return () => {
      alive = false;
    };
  }, [source, ready]);
  return useMemo(() => {
    if (!ready || !stored || stored.source !== source || graph.a.length === 0) return null;
    const placement = placeNetworkCached(graph, stored.layout);
    return {
      placement,
      communities: placement.communities
        .filter((c) => c.members.length > 1)
        .map((c) => {
          const title = (i: number) => getEntity(graph.ids[i])?.title ?? graph.ids[i];
          const lead = [...c.members].sort((p, q) => graph.degree[q] - graph.degree[p] || p - q)
            .filter((i) => i !== c.top && canNameCommunity(graph, i));
          return {
          id: c.id,
          name: title(c.top),
          with: lead.slice(0, 2).map(title),
          typeId: c.typeId,
          size: c.members.length,
          };
        }),
    };
  }, [ready, stored, source, graph]);
}
