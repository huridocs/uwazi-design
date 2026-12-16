import { RestrictedMark } from "./RestrictedMark";
import { IncompleteMark } from "./IncompleteMark";
import { missingRequired } from "../../utils/createRules";
import { PinToggle } from "../shared/PinToggle";
import { UploadStateMark } from "./UploadStateMark";
import { Fragment, memo, useLayoutEffect, useMemo, useRef } from "react";
import { onCardBlur, onCardFocus, onCardKeyDown, syncCardStops } from "./cardKeys";
import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  CirclePlay,
  Clapperboard,
  Image as ImageIcon,
  Link2,
  Maximize2,
  Pilcrow,
  Table2,
  X,
} from "lucide-react";
import { useAtomValue, useStore } from "jotai";
import { languageAtom } from "../../atoms/language";
import { EntityTypeTag } from "../shared/EntityTypeTag";
import { HighlightedText } from "../shared/HighlightedText";
import { ThesaurusValueLabel } from "../shared/ThesaurusValueLabel";
import {
  EntitySelectBox,
  FOCUS_RING_ON_SELECT,
  PREVIEWED_RING,
  SELECTED_LOOK,
  holdTextSelection,
  lastPointerWasTouch,
  selectionIntent,
} from "./EntitySelectBox";
import { librarySelectionActiveAtom, librarySelectModeAtom } from "../../atoms/library";
import { EntityThumbnail, QuietMark } from "./EntityThumbnail";
import { measurePeekRoom, peekEnter, peekLeave } from "./docPeek";
import { CardValue, ownsItsRemainder } from "./CardValue";
import { LIBRARY_SORTS } from "../../data/libraryDisplay";
import { entityCorpusOf, getEntityType, imageFocusKey, type EntityImage } from "../../data/entities";
import { templateMirror } from "../../data/templates/mirror";
import { entityPropertyValues } from "../../utils/propertyValues";
import { formatDate } from "../../utils/dateFormat";
import { hiddenMatchFields } from "../../utils/librarySnippets";
import { entityCardFields, type EntityScalarField } from "../../utils/entityFields";
import type { PropertyKind } from "../../utils/propertyKind";
import type { CardMark, MediaMark } from "../../data/entities";
import type { Entity } from "../../data/entities";
import {
  libraryCardInfoAtom,
  libraryCardSideAtom,
  cardFieldLimit,
  librarySortAtom,
  librarySortDirAtom,
  librarySearchScopeAtom,
  librarySearchMatchAtom,
  libraryPropertySortsAtom,
  libraryThumbSizeAtom,
  type LibrarySort,
  libraryThumbFitAtom,
  libraryThumbFrameAtom,
  type LibraryViewMode,
  type ThumbFrame,
  type ThumbSize,
} from "../../atoms/library";

/** The preview slot per Display-menu size and frame.
 *
 *  Landscape is a full-width band with a fixed height per size. Portrait is the
 *  card's full width at 3:4; `LibraryView` narrows the columns for portrait, and
 *  Size steps the column count there rather than a height here.
 *
 *  Both are definite boxes before an image loads (fixed height, or aspect against
 *  the column width), so loading shifts nothing. `m` is 144px because below that
 *  a document's first page is unreadable; `s` (60px) is for readers who want the
 *  text, with the page as an identifier. Each floor keeps the same offset from its band. */
const COVER_H: Record<ThumbSize, string> = { s: "h-[3.75rem]", m: "h-36", l: "h-48" };
const CARD_FLOOR: Record<ThumbSize, string> = {
  s: "min-h-[13.25rem]",
  m: "min-h-[18.5rem]",
  l: "min-h-[21.5rem]",
};
/** The list row's chip is square at every frame (see `EntityThumbnail`) and is
 *  sized against the row's two text lines, not the band. */
const CHIP_BOX: Record<ThumbSize, string> = { s: "w-7 h-7", m: "w-9 h-9", l: "w-12 h-12" };

/** The side layout's slot: a fixed width per size at the frame's ratio (4:3 or
 *  3:4), a definite box before any image loads. It spans the card's rows, so it
 *  is the card's floor and `CARD_FLOOR` does not apply. */
const SIDE_W: Record<ThumbSize, string> = { s: "", m: "w-40", l: "w-52" };
/** A side card shows at most three properties, whatever the Display menu says,
 *  so its height stays near its slot's. The rest is counted in the footer (`+N`). */
const SIDE_FIELD_CAP = 3;
const SIDE_SHAPE: Record<ThumbFrame, string> = { landscape: "aspect-[4/3]", portrait: "aspect-[3/4]" };
/** Small is set by height (3.75rem) at the frame's ratio, both sides written out
 *  so the box is definite before any image loads. The card is then as tall as
 *  its text, not its slot. */
const SIDE_SMALL: Record<ThumbFrame, string> = {
  landscape: "h-[3.75rem] w-[5rem]",
  portrait: "h-[3.75rem] w-[2.8125rem]",
};

/** Sorts whose value goes in the card's sort-and-search box (huridocs/uwazi#10144):
 *  values a card would not otherwise show, or shows among other lines. Title,
 *  Template and Relationships shade their own element instead; Relevance has no
 *  value to show. */
const boxSort = (sort: LibrarySort) =>
  sort === "recent" || sort === "modified" || sort === "country" || sort.startsWith("prop:");

/** The words a screen reader hears for the order ("newest first"). */
function orderWords(kind: "date" | "number" | "text", dir: "asc" | "desc"): string {
  if (kind === "date") return dir === "desc" ? "newest first" : "oldest first";
  if (kind === "number") return dir === "desc" ? "highest first" : "lowest first";
  return dir === "asc" ? "A to Z" : "Z to A";
}

/** How many matched properties the box lists before "+N more". */
const BOX_MATCHES = 2;

/** Footer glyph and accessible label for each kind that cannot be a card line.
 *  Media is split by the value (set by the adapter): a recording that is neither
 *  clearly video nor audio gets the neutral play mark. */
const MARK_ICON: Record<CardMark, typeof Pilcrow> = {
  long: Pilcrow,
  table: Table2,
  video: Clapperboard,
  audio: AudioLines,
  media: CirclePlay,
};
const MARK_LABEL: Record<CardMark, string> = {
  long: "Has a written summary",
  table: "Has a table",
  video: "Has video",
  audio: "Has audio",
  media: "Has media",
};
const isMediaMark = (m: CardMark): m is MediaMark => m === "video" || m === "audio" || m === "media";

/** Kinds whose value is something to open (a place, a connected entity, a table,
 *  a file). Only these become triggers: each trigger is a tab stop on every card,
 *  and making every property one would triple the stops per grid row. */
const INSPECTABLE = new Set<PropertyKind>(["place", "relationship", "table", "media", "files"]);

/** A trigger needs an inspectable kind and the template key the record is keyed
 *  on; without the key there is nothing to focus. */
function inspectable(f: EntityScalarField): boolean {
  return !!f.key && !!f.kind && INSPECTABLE.has(f.kind);
}

/** Parent-grid row tracks one card claims, one per row it draws (slot? · title ·
 *  metadata? · footer). Static strings because Tailwind reads class names, not
 *  expressions. Every card on screen must claim the same count, or cards in a
 *  visual row stop sharing subgrid tracks. */
const ROW_SPAN: Record<number, string> = {
  2: "row-span-2",
  3: "row-span-3",
  4: "row-span-4",
};

/** A standalone card has no grid to share tracks with, so it draws its own:
 *  content rows at their height, the footer row taking what the card is
 *  stretched by, so a card beside a taller one keeps its rhythm and only the
 *  footer moves down. A subgrid here would take its wrapper's auto tracks, and
 *  the stretch would be split between them. */
const OWN_ROWS: Record<number, string> = {
  2: "grid-rows-[auto_1fr]",
  3: "grid-rows-[auto_auto_1fr]",
  4: "grid-rows-[auto_auto_auto_1fr]",
};

/** Whether a field's value only repeats the card's title (as a whole word or
 *  phrase in it) or its template's name: "Volley 9" on "Volley 9 · 22:12:34". */
function repeatsCard(value: string, title: string, templateName?: string): boolean {
  const v = value.trim();
  if (!v) return true;
  if (templateName && v.toLowerCase() === templateName.toLowerCase()) return true;
  const esc = v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}($|[^\\p{L}\\p{N}])`, "iu").test(title);
}

/** A Library result for one entity: title, metadata label/value pairs, footer
 *  (template tag · Open). Clicking the card previews it in the drawer; Open
 *  navigates to it. */
export const EntityCard = memo(function EntityCard({
  entity,
  layout,
  query,
  selected,
  connections = 0,
  onSelect,
  onView,
  onFocusProperty,
  onOpenImage,
  metadataTrack = true,
  selectable = false,
  onRemove,
  className = "",
  as: Root = "article",
  standalone = false,
  preview,
}: {
  entity: Entity;
  layout: LibraryViewMode;
  /** The query to highlight. A prop, never a `libraryQueryAtom` subscription:
   *  that would re-render every mounted card on each keystroke. `LibraryView`
   *  passes the deferred query, so a card re-renders once per settled query. */
  query: string;
  selected: boolean;
  connections?: number;
  /** Preview, or a selection when Cmd/Ctrl or Shift is held; the event is
   *  passed so the host can tell which. */
  onSelect: (id: string, e?: React.MouseEvent) => void;
  onView: (id: string) => void;
  /** Render the visually hidden `EntitySelectBox`. Off where there are no bulk
   *  actions (the template preview). */
  selectable?: boolean;
  /** The selection drawer's "Remove from selection" X, shown on hover or focus.
   *  Its slot is reserved on every row so it shifts nothing. List layout only;
   *  `null` keeps the slot empty (a row already removed). */
  onRemove?: ((id: string) => void) | null;
  /** Extra classes on the root (the selection drawer dims an unticked row). */
  className?: string;
  /** Open the entity in the drawer with one property focused (scrolled to and
   *  flashed). Hosts without property triggers omit it. */
  onFocusProperty?: (id: string, fieldKey: string) => void;
  /** Show one image full size. The view owns the lightbox so a grid mounts one
   *  overlay, not one per card. */
  onOpenImage?: (image: EntityImage) => void;
  /** Whether the grid draws a metadata track at all; computed once by the view
   *  for every card. See the track comment below. */
  metadataTrack?: boolean;
  /** Root element: `article` by default; list hosts pass `li` so the card is the
   *  list item itself. A wrapper `li` would take the subgrid row tracks and the
   *  cards would stop sharing them. */
  as?: "article" | "li";
  /** A card shown outside the Library's grid (the Overview's featured
   *  records): no field that only repeats the title or the template's name,
   *  and its own row tracks (`OWN_ROWS`) instead of a subgrid. */
  standalone?: boolean;
  /** Thumbnails for this card, decided by its host for the whole set it
   *  belongs to; absent, the Library's Display setting decides. */
  preview?: boolean;
}) {
  const store = useStore();
  // One tab stop per card (`cardKeys.ts`): the inner controls are put back at
  // -1 after every render unless focus is on one of them.
  const cardRef = useRef<HTMLElement & HTMLLIElement>(null);
  useLayoutEffect(() => syncCardStops(cardRef.current));
  const language = useAtomValue(languageAtom);
  const sort = useAtomValue(librarySortAtom);
  const info = useAtomValue(libraryCardInfoAtom);
  const thumbSize = useAtomValue(libraryThumbSizeAtom);
  const thumbFit = useAtomValue(libraryThumbFitAtom);
  const thumbFrame = useAtomValue(libraryThumbFrameAtom);
  // Side only in the grid; the atom already falls back on phones and with
  // previews off.
  const side = useAtomValue(libraryCardSideAtom) && layout === "cards";
  const showPreview = preview ?? info.preview;
  const showMetadata = info.metadata;
  const showConnections = info.connections;

  const connectionBadge = showConnections && connections > 0 && (
    <span
      className={`inline-flex items-center gap-1 text-meta text-ink-tertiary tabular-nums ${
        sort === "connections" ? "rounded-sm bg-vellum -mx-1 px-1 -my-px py-px" : ""
      }`}
      title={sort === "connections" ? `Sorted by relationships: ${connections}` : `${connections} relationships`}
    >
      <Link2 size={11} className="text-ink-muted" />
      {connections.toLocaleString()}
    </span>
  );

  // Only fields that resolved to a value; shared with the list table's metadata columns.
  // The template's showInCard properties (utils/entityFields).
  const allFields = entityCardFields(entity, language);
  const scalarFields = standalone ? allFields.filter((f) => !repeatsCard(f.value, entity.title, getEntityType(entity.typeId)?.name)) : allFields;
  /* No fixed ceiling: the count is the Display menu's choice (First 3 /
     First 5 / All), read only while the Metadata switch is on. The subgrid
     keeps rows level whatever the line counts, and no "Language" row is added
     because the toolbar already shows it. */
  const menuLimit = cardFieldLimit(info.fields);
  const limit = side ? Math.min(menuLimit ?? Infinity, SIDE_FIELD_CAP) : menuLimit;
  /* The sort-and-search box (huridocs/uwazi#10144): the value the order is by,
     and the properties a query matched that the card does not show. It is the
     metadata track's first item, extra to the Display menu's limit, and shown
     with the Metadata switch off. A sorted property that is one of the card's
     lines moves into the box, so it is never printed twice. */
  const sortDir = useAtomValue(librarySortDirAtom);
  const searchScope = useAtomValue(librarySearchScopeAtom);
  const searchMatch = useAtomValue(librarySearchMatchAtom);
  const q = query.trim();
  const sortInBox = boxSort(sort);
  const sortedName = sort.startsWith("prop:") ? sort.slice(5) : null;
  const sortedLine = !sortInBox
    ? undefined
    : scalarFields.find((f) =>
        sortedName
          ? (f.key ?? f.id) === sortedName
          : sort === "country" && !!entity.country && f.value === entity.country,
      );
  const lineFields = sortedLine ? scalarFields.filter((f) => f !== sortedLine) : scalarFields;
  const fields = limit === null ? lineFields : lineFields.slice(0, limit);
  /* Properties the limit left out, shown as `+N`. None with Metadata off: the
     reader turned properties off, so a count on every card is noise. */
  const beyond = showMetadata ? lineFields.length - fields.length : 0;

  const sortedLabel = useAtomValue(libraryPropertySortsAtom).concat(LIBRARY_SORTS).find((c) => c.id === sort)?.label ?? sort;
  let sortPart: { label: string; words: string; field?: EntityScalarField; text?: string } | null = null;
  if (sort === "recent" || sort === "modified") {
    const raw = sort === "recent" ? entity.createdAt : (entity.updatedAt ?? entity.createdAt);
    sortPart = { label: sortedLabel, words: orderWords("date", sortDir), text: formatDate(raw) };
  } else if (sort === "country") {
    sortPart = { label: sortedLabel, words: orderWords("text", sortDir), field: sortedLine, text: entity.country };
  } else if (sortedName) {
    const type = templateMirror(entityCorpusOf(entity.id), entity.typeId)?.properties.find((p) => p.name === sortedName)?.type;
    const kind = type === "date" || type === "multidate" || type === "daterange" || type === "multidaterange" ? "date" : type === "numeric" ? "number" : "text";
    /* A date sort shows the full date the sort compares, not the card line's
       shorter form (CEJIL's lines print the year). */
    const full = kind === "date" || !sortedLine;
    const value = full ? entityPropertyValues(entity, sortedName, language)[0] : undefined;
    sortPart = {
      label: sortedLabel,
      words: orderWords(kind, sortDir),
      field:
        (full ? undefined : sortedLine) ??
        (value
          ? { id: sortedName, key: sortedName, label: sortedLabel, value, kind: kind === "date" ? (type?.includes("range") ? "dateSpan" : "date") : undefined }
          : undefined),
    };
  }

  /* Matched properties the card does not show: not its lines (none with
     Metadata off), not the box's sorted value, not the title. */
  const boxed = [...(showMetadata ? fields : []), ...(sortedLine ? [sortedLine] : [])];
  const boxKeys = boxed.map((f) => f.key ?? f.id);
  const boxLabels = boxed.map((f) => f.label);
  if (entity.country && (sort === "country" || (showMetadata && fields.some((f) => f.value === entity.country))))
    boxKeys.push("country");
  const boxKey = `${boxKeys.join(",")}|${boxLabels.join(",")}`;
  const matches = useMemo(
    () => (q ? hiddenMatchFields(entity, q, language, boxKeys, { scope: searchScope, match: searchMatch, visibleLabels: boxLabels }) : []),
    // `boxKey` stands in for the array so a fresh literal doesn't re-scan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entity, q, language, boxKey, searchScope, searchMatch],
  );
  const hasBox = !!sortPart || matches.length > 0;
  /* One answer for the grid, like `metadataTrack`: with a box sort or a query
     every card claims the metadata track, so rows stay level whether or not
     this card has a box. */
  const track = (showMetadata && metadataTrack) || sortInBox || !!q;

  /* Kinds that cannot be a card line; adapter-supplied, absent in the mock sample. */
  const marks = showMetadata ? (entity.marks ?? []) : [];
  /* Only a real `image` asset enlarges; see the slot below for why the other kinds don't. */
  const enlargeable =
    showPreview && layout === "cards" && entity.preview === "image" && !!entity.image && !!onOpenImage;
  /* Images after the first (the first is the slot's picture), and only those with
     a property key, since the link opens the record at that key. */
  const extraImages =
    showMetadata && metadataTrack
      ? (entity.images ?? []).slice(1).filter((img) => !!img.fieldKey)
      : [];
  /* Title, Template and Relationships sorts shade their own element, so they
     add no line and move nothing. */
  const sortedNote = `Sorted by ${sortedLabel}`;
  const sortMark = (on: boolean) =>
    on ? "rounded-sm bg-vellum -mx-1 px-1 -my-px py-px" : "";
  const markTitle = marks.map((m) => MARK_LABEL[m]).join(" · ");

  /* A line's value: inspectable kinds (see `INSPECTABLE`) are a nested button
     above the primary action that stops propagation. A text value runs to three
     lines (`CardValue lines={3}`); dates, places and chips keep one. `+N more`
     is a shrink-0 sibling so the ellipsis never cuts it off. Don't combine
     `block` with a `line-clamp`: `block` overrides the clamp's `display`. */
  const valueOf = (f: EntityScalarField) => (
    <>
      {inspectable(f) && onFocusProperty && f.key ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onFocusProperty(entity.id, f.key!);
          }}
          aria-label={`Open ${f.label} on ${entity.title}`}
          className="flex min-w-0 text-start rounded-sm cursor-pointer
            underline decoration-transparent hover:decoration-current underline-offset-2
            transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40"
        >
          <CardValue field={f} query={query} compact={side} lines={3} />
        </button>
      ) : (
        <CardValue field={f} query={query} compact={side} lines={3} />
      )}
      {!!f.more && !ownsItsRemainder(f, side) && (
        <span className="shrink-0 text-meta text-ink-tertiary">+{f.more} more</span>
      )}
    </>
  );
  /* The box's pairs use the lines' recipes, so the box reads as part of the
     record, set apart only by its ground. */
  const boxLabel = `flex min-w-0 text-meta font-semibold uppercase text-ink-tertiary leading-tight ${
    side ? "self-baseline leading-snug tracking-wide" : "tracking-wider"
  }`;
  const boxValue = `flex items-baseline gap-1 min-w-0 text-xs text-ink leading-snug ${side ? "self-baseline" : ""}`;

  const viewButton = (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onView(entity.id);
      }}
      className="shrink-0 inline-flex items-center px-2.5 h-6 text-meta font-medium text-ink-secondary bg-warm hover:bg-parchment hover:text-ink rounded-md transition-colors cursor-pointer whitespace-pre"
    >
      {/* "Open entity", as every open-entity commit; a narrow card's footer
          (two phone columns) shows "Open" and keeps the word for screen
          readers. A List row has no such container and always shows both. */}
      Open<span className="@max-[15rem]/foot:sr-only"> entity</span>
    </button>
  );

  const base = `group relative text-start rounded-md border transition-colors cursor-pointer data-[peek]:z-10 has-[:focus-visible]:z-10 ${FOCUS_RING_ON_SELECT}`;
  // Previewed and selected both use bg-parchment. The selected case is CSS off
  // the hidden checkbox, so a selection change re-renders only the box.
  const surface = `${selected ? `bg-parchment border-border ${PREVIEWED_RING}` : "bg-paper border-border/60 hover:bg-parchment"}
    ${SELECTED_LOOK}`;
  const selectBox = selectable ? <EntitySelectBox id={entity.id} title={entity.title} /> : null;

  // The card is not a button because it hosts nested controls. A stretched
  // invisible button carries the keyboard and screen-reader path; mouse clicks
  // on content bubble to the container's plain onClick.
  const primaryAction = (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`Preview ${entity.title}`}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(entity.id, e);
      }}
      data-part="primary-action"
      className="absolute inset-0 w-full cursor-pointer rounded-[inherit] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-carbon/30"
    />
  );

  if (layout === "list") {
    const type = getEntityType(entity.typeId);
    const metaFields = scalarFields.slice(0, 2);
    // Two-line row: title, then type and key fields. The leading block is the
    // thumbnail or a `QuietMark`, so rows align and carry the type colour.
    return (
      <Root
        ref={cardRef}
        data-component="EntityCard"
        data-layout="list"
        onFocus={onCardFocus}
        onBlur={onCardBlur}
        onKeyDown={onCardKeyDown}
        onClick={(e) => onSelect(entity.id, e)}
        onMouseDown={holdTextSelection}
        className={`${base} ${surface} w-full ${className}`}
      >
        {primaryAction}
        {selectBox}
        <div className="relative px-3 py-2 flex items-center gap-3">
          {showPreview &&
            (entity.preview ? (
              <EntityThumbnail
                kind={entity.preview}
                entityId={entity.id}
                image={entity.image}
                youtubeId={entity.youtubeId}
                size="sm"
                fit={thumbFit}
                tint={type?.color}
                className={`${CHIP_BOX[thumbSize]} rounded shrink-0 overflow-hidden`}
              />
            ) : (
              // Same mark as the grid's empty slot; its parts scale with the box.
              <QuietMark tint={type?.color} className={`${CHIP_BOX[thumbSize]} rounded shrink-0`} />
            ))}
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold text-ink truncate leading-snug">
              <HighlightedText text={entity.title} query={query} fieldKey="title" />
            </div>
            <div className="flex items-center gap-1.5 text-meta text-ink-tertiary min-w-0">
              {!showPreview && (
                <span
                  className="w-1.5 h-1.5 rounded-[2px] shrink-0"
                  style={{ backgroundColor: type?.color ?? "#6B7280" }}
                />
              )}
              <span className="shrink-0">{type?.name ?? entity.typeId}</span>
              {showMetadata &&
                metaFields.map((f) => (
                  <Fragment key={f.id}>
                    <span className="shrink-0 text-ink-muted">·</span>
                    <CardValue field={f} query={query} compact />
                  </Fragment>
                ))}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {connectionBadge}
            {viewButton}
            {onRemove !== undefined && (
              <span className="w-6 h-6 shrink-0 flex">
                {onRemove && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      // From the keyboard (`detail` 0), move focus to the
                      // neighbour's X so focus is not lost when this row unmounts.
                      const li = e.currentTarget.closest("li");
                      const next =
                        e.detail === 0
                          ? (li?.nextElementSibling ?? li?.previousElementSibling)?.querySelector<HTMLButtonElement>(
                              "[data-part=remove]",
                            )
                          : null;
                      onRemove(entity.id);
                      next?.focus();
                    }}
                    data-part="remove"
                    aria-label={`Remove ${entity.title} from selection`}
                    title="Remove from selection"
                    className="w-6 h-6 flex items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-warm
                      opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer
                      focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30"
                  >
                    <X size={13} />
                  </button>
                )}
              </span>
            )}
          </div>
        </div>
      </Root>
    );
  }

  // A min-height only with metadata on in the landscape stacked layout, where
  // field counts vary. In portrait the aspect slot and row stretch keep cards
  // level, and a rem floor would be right at only one column width.
  const minHeight =
    showPreview && track && thumbFrame === "landscape" && !side
      ? CARD_FLOOR[thumbSize]
      : "";

  /** One track per row drawn; see `ROW_SPAN`. */
  const rowCount = 2 + (showPreview && !side ? 1 : 0) + (track ? 1 : 0);

  /** Landscape is the fixed band, portrait the card's width at 3:4. How the
   *  picture sits inside is `ImageThumb`'s object-fit. */
  const slotShape = side
    ? `${thumbSize === "s" ? SIDE_SMALL[thumbFrame] : `${SIDE_W[thumbSize]} ${SIDE_SHAPE[thumbFrame]}`} row-span-full col-start-1 self-start`
    : `w-full ${thumbFrame === "portrait" ? "aspect-[3/4]" : COVER_H[thumbSize]}`;
  /** Side layout: text rows are placed explicitly in column 2 so child order
   *  can never put one under the slot. */
  const textCol = side ? "col-start-2" : "";
  /** A landscape document peeks out of its band on hover (`docPeek.ts`), so its
   *  wrapper must not clip. */
  const peekDoc = entity.preview === "document" && thumbFrame === "landscape";
  return (
    // A subgrid: the card's rows are the parent grid's tracks, so a wrapping
    // title grows that row's title track for every card in the row.
    //
    // Each row needs its own `relative`. The primary-action button is `absolute
    // inset-0`; a static sibling would paint under it and its nested controls
    // would stop taking clicks. Positioned siblings paint in DOM order.
    <Root
      data-component="EntityCard"
      data-layout="cards"
      data-card-layout={side ? "side" : "stacked"}
      // The keyboard peek is CSS (`:focus-visible`) but still needs the room
      // above it measured.
      ref={cardRef}
      onFocus={(e) => {
        onCardFocus(e);
        if (peekDoc) measurePeekRoom(e.currentTarget);
      }}
      onBlur={onCardBlur}
      onKeyDown={onCardKeyDown}
      onClick={(e) => onSelect(entity.id, e)}
      onMouseDown={holdTextSelection}
      className={`${base} ${surface} ${minHeight} grid ${standalone ? OWN_ROWS[rowCount] : `grid-rows-subgrid ${ROW_SPAN[rowCount]}`} gap-y-2.5 p-3 ${
        side ? "grid-cols-[auto_minmax(0,1fr)] gap-x-3" : ""
      }`}
    >
      {primaryAction}
      {selectBox}
      {/* With thumbnails drawn, Auto or On, every card keeps the slot: a
          `QuietMark` where there is nothing to preview, so a grid row never
          mixes shapes. */}
      {showPreview && (
        <span
          data-part="preview"
          className={`relative min-w-0 shrink-0 ${slotShape}`}
          // The page peek follows the thumbnail, not the card; see `docPeek.ts`.
          onPointerEnter={peekDoc ? peekEnter : undefined}
          onPointerLeave={peekDoc ? peekLeave : undefined}
        >
          {entity.preview ? (
            enlargeable ? (
              /* A nested control above the primary action, with
                 `stopPropagation` so a click never also selects. Only real image
                 assets: video/audio are drawings, and a document thumbnail is a
                 raster at card width, so enlarging it only blurs it; Open shows
                 the document. */
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  // A selection gesture (Cmd/Ctrl or Shift, a touch tap
                  // while a selection is active, any click in the bar's
                  // Select mode) selects instead. Read at click
                  // time so no card subscribes to the selection.
                  if (
                    selectionIntent(e) ||
                    (lastPointerWasTouch() && store.get(librarySelectionActiveAtom)) ||
                    store.get(librarySelectModeAtom)
                  ) {
                    onSelect(entity.id, e);
                    return;
                  }
                  onOpenImage!(entity.image!);
                }}
                aria-label={`Open ${entity.image!.filename ?? entity.title} full size`}
                title="View full size"
                /* `cursor-zoom-in!` overrides the global `cursor: pointer` on
                   buttons in `index.css`; the cursor signals that this enlarges. */
                className="thumb-zoom-trigger relative block h-full w-full cursor-zoom-in! rounded
                  focus:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40"
              >
                <EntityThumbnail
                  kind={entity.preview}
                  entityId={entity.id}
                  image={entity.image}
                  fit={thumbFit}
                  frame={thumbFrame}
                  peek={thumbFrame === "landscape"}
                  tint={getEntityType(entity.typeId)?.color}
                  className="h-full w-full rounded overflow-hidden border border-border/60"
                />
                {/* Zoom icon shown on hover or focus. `.thumb-zoom` /
                    `.thumb-zoom-trigger` are plain rules in index.css because a
                    Tailwind named-group variant loses a specificity tie there. */}
                <span
                  aria-hidden
                  className="thumb-zoom pointer-events-none absolute bottom-1 end-1 flex items-center
                    justify-center w-5 h-5 rounded-md bg-ink/60 text-paper"
                >
                  <Maximize2 size={11} />
                </span>
              </button>
            ) : (
              <EntityThumbnail
                kind={entity.preview}
                entityId={entity.id}
                image={entity.image}
                youtubeId={entity.youtubeId}
                fit={thumbFit}
                frame={thumbFrame}
                peek={thumbFrame === "landscape"}
                lift={peekDoc && thumbSize === "s"}
                // Every card frame and size that shows a page gets the loupe. The
                // list row's chip (above) has none: a 136px lens over a ~2.5rem
                // chip covers the row, and the drawer preview is one click away.
                loupe={entity.preview === "document"}
                tint={getEntityType(entity.typeId)?.color}
                className={`h-full w-full rounded border border-border/60 ${peekDoc ? "" : "overflow-hidden"}`}
              />
            )
          ) : (
            <QuietMark tint={getEntityType(entity.typeId)?.color} frame={thumbFrame} className="h-full w-full rounded" />
          )}
        </span>
      )}
      {/* Up to three lines; the subgrid track aligns titles across a row, so a
          long title grows its row's track for every card in it. Without subgrid
          support, `not-supports-…` reserves the three lines instead. */}
      <span
        data-part="title"
        /* `self-start`: a stretched box taller than three lines makes
           `line-clamp` show a fourth line cut mid-glyph. */
        className={`relative min-w-0 ${textCol} self-start text-sm font-semibold text-ink leading-snug line-clamp-3
          not-supports-[grid-template-rows:subgrid]:min-h-[3.625rem]`}
      >
        <span
          className={sortMark(sort === "title")}
          title={sort === "title" ? sortedNote : undefined}
        >
          <HighlightedText text={entity.title} query={query} fieldKey="title" />
        </span>
      </span>

      {/* `metadataTrack` is one answer for the whole result set, so every card
          claims the same tracks. A per-card `fields.length > 0` would break the
          shared subgrid. It drops the gap when no card has any property. */}
      {track && (
        /* Labels use `MetadataCard`'s field-label style (uppercase, tracked,
           muted) so values are what the eye scans; `space-y-2` separates pairs
           while label and value stay tight. */
        /* A `dl` with one `dt`/`dd` per property; the per-pair `div` is valid
           inside a `dl` and keeps label and value together. */
        <dl
          data-part="metadata"
          // `@container/fields`: a chip row drops chips as the card narrows
          // (CardValue), measured against this box, not the viewport.
          className={`@container/fields relative min-w-0 ${textCol} ${
            side ? "self-start grid grid-cols-[fit-content(42%)_minmax(0,1fr)] gap-x-2 gap-y-1" : "space-y-2"
          }`}
        >
          {hasBox && (
            /* Pairs sit straight in the box (a `div` in a `dl` holds `dt`/`dd`
               only). Side: the box spans both columns and takes them as a
               subgrid, so its labels line up with the lines below. */
            <div
              data-part="sort-search"
              className={`min-w-0 rounded-md bg-vellum px-2 py-1.5 ${
                side ? "col-span-2 grid grid-cols-subgrid gap-y-1" : "flex flex-col [&>dt:not(:first-child)]:mt-1.5"
              }`}
            >
              {sortPart && (
                <>
                  <dt className={boxLabel}>
                    <span aria-hidden className="inline-flex items-center gap-0.5 max-w-full">
                      <span className="truncate">{sortPart.label}</span>
                      {sortDir === "desc" ? (
                        <ArrowDown size={10} strokeWidth={2.5} className="shrink-0" />
                      ) : (
                        <ArrowUp size={10} strokeWidth={2.5} className="shrink-0" />
                      )}
                    </span>
                    <span className="sr-only">
                      Sorted by {sortPart.label}, {sortPart.words}
                    </span>
                  </dt>
                  <dd className={boxValue}>
                    {sortPart.field ? (
                      valueOf(sortPart.field)
                    ) : sortPart.text ? (
                      <span className="truncate tabular-nums">{sortPart.text}</span>
                    ) : (
                      <span className="text-ink-tertiary">No value</span>
                    )}
                  </dd>
                </>
              )}
              {matches.slice(0, BOX_MATCHES).map((m) => (
                <Fragment key={m.fieldKey}>
                  <dt className={boxLabel} title={m.field}>
                    <span className="truncate">{m.field}</span>
                  </dt>
                  <dd className={boxValue}>
                    <span className="line-clamp-2">
                      <HighlightedText text={m.excerpt} query={q} fieldKey={m.fieldKey} />
                    </span>
                  </dd>
                </Fragment>
              ))}
              {matches.length > BOX_MATCHES && (
                <dd className={`text-meta text-ink-tertiary leading-snug ${side ? "col-span-2" : "mt-1"}`}>
                  +{matches.length - BOX_MATCHES} more {matches.length - BOX_MATCHES === 1 ? "match" : "matches"}
                </dd>
              )}
            </div>
          )}

          {showMetadata && fields.map((f) => (
            /* Side: label and value columns, one line each. The label takes its
               natural width up to 42% (`fit-content`) so values keep at least
               58%. `contents` puts both straight into the grid. */
            <div key={f.id} data-field={f.id} className={side ? "contents" : "min-w-0"}>
              <dt
                className={`text-meta font-semibold uppercase text-ink-tertiary leading-tight ${
                  // Side: tighter tracking to fit a ~270px text column.
                  // Stacked: two lines at most, since some labels are full
                  // sentences and would push the grid row down.
                  side ? "block min-w-0 truncate self-baseline leading-snug tracking-wide" : "line-clamp-2 tracking-wider"
                }`}
                title={f.label}
              >
                {f.label}
              </dt>
              {/* A text value runs to three lines (`CardValue lines={3}`); dates,
                  places and chips keep one. `+N more` is a shrink-0 sibling so
                  the ellipsis never cuts it off. Don't combine `block` with a
                  `line-clamp`: `block` overrides the clamp's `display`. */}
              <dd className={`flex items-baseline gap-1 min-w-0 text-xs text-ink leading-snug ${side ? "self-baseline" : ""}`}>
                {valueOf(f)}
              </dd>
            </div>
          ))}

          {/* Card images beyond the one the slot shows, listed by filename; a
              click opens the record at that image. Inside the metadata track so
              it adds no row and the grid stays level. */}
          {extraImages.length > 0 && onFocusProperty && (
            <div className={`min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 ${side ? "col-span-2" : ""}`}>
              <span className="block text-meta font-semibold uppercase tracking-wider text-ink-tertiary leading-tight w-full">
                {extraImages.length === 1 ? "1 more image" : `${extraImages.length} more images`}
              </span>
              {extraImages.map((img, i) => (
                <button
                  key={`${img.url}-${i}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onFocusProperty(entity.id, imageFocusKey(img));
                  }}
                  aria-label={`Open ${img.filename ?? "image"} on ${entity.title}`}
                  title={img.filename}
                  className="inline-flex items-center gap-1 min-w-0 max-w-full text-xs text-ink
                    underline decoration-transparent hover:decoration-current underline-offset-2
                    transition-colors cursor-pointer rounded-sm
                    focus:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40"
                >
                  <ImageIcon size={11} className="shrink-0 text-ink-muted" aria-hidden />
                  <span className="truncate">{img.filename ?? "Image"}</span>
                </button>
              ))}
            </div>
          )}
        </dl>
      )}

      {/* Its own row track aligns footers across a grid row; `self-end` keeps it
          at the bottom in the no-subgrid fallback. */}
      <div
        data-part="footer"
        className={`@container/foot relative min-w-0 ${textCol} self-end flex items-center justify-between gap-2 pt-1`}
      >
        {/* `min-w-0` on this flex item too, or a long template name pushes the
            count and Open past the card's edge instead of truncating. */}
        <span
          className={`min-w-0 flex-1 ${sortMark(sort === "type")}`}
          title={sort === "type" ? sortedNote : undefined}
        >
          <EntityTypeTag typeId={entity.typeId} />
        </span>
        <div className="shrink-0 flex items-center gap-2">
          <UploadStateMark entityId={entity.id} />
          <IncompleteMark missing={missingRequired(entity)} />
          <RestrictedMark entity={entity} />
          {/* Marks and the count sit on the always-mounted footer, so they
              never make a card taller.

              A media mark is a pointer-only shortcut to the recording in the
              record (`MediaFieldValue`). It stays `aria-hidden` with no role:
              a focusable-looking control that the keyboard cannot reach would
              be announced as operable. Keyboard users use Open or the card;
              the sr-only line below names the mark. */}
          {marks.length > 0 && (
            <span className="flex items-center gap-1 text-ink-muted" title={markTitle}>
              {marks.map((m) => {
                const Icon = MARK_ICON[m];
                const key = isMediaMark(m) ? entity.mediaKeys?.[m] : undefined;
                if (key && onFocusProperty) {
                  return (
                    <span
                      key={m}
                      aria-hidden
                      data-part="media-mark"
                      data-kind={m}
                      onClick={(e) => {
                        e.stopPropagation();
                        onFocusProperty(entity.id, key);
                      }}
                      title={`${MARK_LABEL[m]} — open it in the entity`}
                      className="flex items-center rounded-sm cursor-pointer hover:text-ink transition-colors"
                    >
                      <Icon size={11} />
                    </span>
                  );
                }
                return <Icon key={m} size={11} aria-hidden data-part="mark" data-kind={m} />;
              })}
              <span className="sr-only">{markTitle}</span>
            </span>
          )}
          {beyond > 0 && (
            <span
              className="text-meta text-ink-tertiary tabular-nums"
              title={`${beyond} more ${beyond === 1 ? "property" : "properties"} on the entity`}
            >
              +{beyond}
            </span>
          )}
          {selectable && <PinToggle entityId={entity.id} title={entity.title} reveal />}
          {connectionBadge}
          {viewButton}
        </div>
      </div>
    </Root>
  );
});
