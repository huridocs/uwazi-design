import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { X, Plus, Search, PenLine, Link2, Info, ListPlus } from "lucide-react";
import { languageAtom } from "../../atoms/language";
import { corpusEntitiesAtom } from "../../atoms/dataSource";
import { entityCorpusOf, getEntity, getEntityType, type Entity } from "../../data/entities";
import { entityCardLine } from "../../utils/entityFields";
import { formatDate } from "../../utils/dateFormat";
import { flattenPastedList, foldLabel, homonymNotes, homonymText, isNameListIn, parseNameList, rankByTitle, sameTitles, titleKey } from "../../utils/titleMatch";
import { entityMetadataAtom, makeEntityPropReader } from "../../atoms/entityMetadata";
import { EntityPill } from "../shared/EntityPill";
import { InheritedValueTag, MissingValue } from "./InheritedValue";
import { resolveInheritedValue, type ConnectionColumn } from "../../utils/inheritance";
import { previewEntityIdAtom } from "../../atoms/entityPreview";
import { addNamesAtom, createEntityAtom, fieldUnlinkRequestAtom } from "../../atoms/entityChanges";
import { NameReviewList, type KeyedTarget } from "./NameReviewList";
import { focusedEntityIdAtom } from "../../atoms/focusedEntity";
import { notificationsAtom } from "../../atoms/notifications";
import { requestMetadataFocusAtom } from "../../atoms/library";


/**
 * Edits ONE connection. The connection (`entityIds`) is the editable part;
 * inherited values are read-only previews. Because sibling fields share a
 * connection, editing here updates them all at once (multi-inheritance sync is
 * the parent's job — it owns one `entityIds` array per connection key).
 */
export function RelationshipFieldEditor({
  title,
  relationLabel,
  targetTypeId,
  columns,
  entityIds,
  onChange,
  inputId,
  describedBy,
  onCreate,
  subjectId,
  compact = false,
}: {
  title: string;
  relationLabel: string;
  targetTypeId: string;
  columns: ConnectionColumn[];
  entityIds: string[];
  onChange: (ids: string[]) => void;
  /** The id of its add control (the form's "next required field" target). */
  inputId?: string;
  /** The id of a message about it (a Required connection left empty). */
  describedBy?: string;
  /** "New <template> “typed title”": open a new entity's form with that
   *  title (the Create entity modal, as a layer over this form). The form
   *  adds the saved entity to the field. Absent: the entity is created at
   *  once from the title alone. `anyway`: the text matches entities of the
   *  template, and the reader chose to create past them. */
  onCreate?: (title: string, anyway: boolean) => void;
  /** The entity whose field this is, where it is not the focused entity (a
   *  Library List cell's popover): its collection, and what a created
   *  entity is linked from. */
  subjectId?: string;
  /** A List cell's popover: no title row and no note, the picker open. */
  compact?: boolean;
}) {
  const lang = useAtomValue(languageAtom);
  const focused = useAtomValue(focusedEntityIdAtom);
  const focusedId = subjectId ?? focused;
  const corpus = entityCorpusOf(focusedId);
  // The record's own collection with the session's changes, so an entity made
  // with "New …" is found again (it was the Sample's seed alone).
  const allEntities = useAtomValue(corpusEntitiesAtom(corpus));
  const getEntityProp = makeEntityPropReader(useAtomValue(entityMetadataAtom));
  const setOverlay = useSetAtom(previewEntityIdAtom);
  const createEntity = useSetAtom(createEntityAtom);
  const addNames = useSetAtom(addNamesAtom);
  const setNotifications = useSetAtom(notificationsAtom);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(compact);
  /** "Add several": the names under review, or null for the search. */
  const [review, setReview] = useState<string[] | null>(null);
  const editorId = useId();
  const fieldTitle = title.replace(/\*$/, "");
  /* Escape closed the picker: the focus goes to "Add entity", which takes
     the search box's place (and its id). */
  const returnFocus = useRef(false);
  useEffect(() => {
    if (adding || !returnFocus.current) return;
    returnFocus.current = false;
    if (inputId) document.getElementById(inputId)?.focus();
  }, [adding, inputId]);
  const titleId = useId();
  const entityHeader = getEntityType(targetTypeId)?.name ?? "Entity";

  // The template's entities, titles keyed once per list (the session's
  // changes give a new list).
  const keyedTargets = useMemo<KeyedTarget[]>(
    () => allEntities.filter((e) => e.typeId === targetTypeId).map((e) => ({ id: e.id, title: e.title, entity: e, ...titleKey(e.title) })),
    [allEntities, targetTypeId],
  );
  const typed = query.trim();
  // A line break or ";" between two names makes the text a list: the lead
  // row becomes "Add N names…", reviewed before anything is created.
  const listNames = useMemo(
    () => (isNameListIn(query, (t) => sameTitles(t, keyedTargets, (k) => k.title).length > 0) ? parseNameList(query) : null),
    [query, keyedTargets],
  );
  // Matched as Batch entry matches (`utils/titleMatch.ts`): accents and case
  // folded, words in any order, the exact title first. Empty: every one.
  const matched = useMemo(() => (listNames ? [] : typed ? rankByTitle(typed, keyedTargets, (t) => t) : keyedTargets), [listNames, typed, keyedTargets]);
  const candidates = useMemo(() => matched.filter((t) => !entityIds.includes(t.entity.id)).map((t) => t.entity), [matched, entityIds]);
  // A second line per candidate: its card line, and where several share a
  // title, what tells them apart. Read only while the picker is open.
  const notes = useMemo(() => {
    const out = new Map<string, string>();
    if (!adding) return out;
    const byFold = new Map<string, Entity[]>();
    for (const e of candidates) {
      const fold = foldLabel(e.title);
      const group = byFold.get(fold);
      if (group) group.push(e);
      else byFold.set(fold, [e]);
    }
    for (const group of byFold.values()) {
      const lines = group.map((e) => ({ id: e.id, detail: entityCardLine(e, lang) || undefined, createdAt: e.createdAt ? formatDate(e.createdAt) : undefined }));
      if (group.length === 1) out.set(group[0].id, lines[0].detail ?? "");
      else for (const [id, note] of homonymNotes(lines)) out.set(id, homonymText(note));
    }
    return out;
  }, [adding, candidates, lang]);

  // Any title can be created here, as the Relationships tab's dialog does
  // (UX audit M8): last in the list, and "anyway" when the template already
  // holds an entity the text matches, connected or not. With `onCreate` its
  // form opens over this one; without, it is one entity through
  // `createEntityAtom`, with its Undo in the Beacon, added to the field at once.
  const anyway = matched.length > 0;
  const createAndAdd = () => {
    if (onCreate) {
      setQuery("");
      setAdding(false);
      onCreate(typed, anyway);
      return;
    }
    const { id, ref } = createEntity({
      corpus,
      typeId: targetTypeId,
      title: typed,
      source: { kind: "reference", fromEntityId: focusedId },
    });
    setNotifications((prev) => [
      {
        id: `n-create-${Date.now()}`,
        kind: "success",
        title: `Created “${typed}” as ${entityHeader}.`,
        detail: "Undo removes it until it is edited, linked, published or deleted.",
        time: Date.now(),
        read: false,
        action: { label: "Undo", kind: "undo" as const, ref },
      },
      ...prev,
    ]);
    add(id);
  };

  /* "Add several" committed: the existing entities and the new title-only
     ones join the field in list order, as ONE undo (`addNamesAtom`) with one
     Beacon line. The focus returns to the field's add control. */
  const addSeveral = (items: ({ id: string } | { create: string })[]) => {
    const { ids, created, ref } = addNames({ corpus, typeId: targetTypeId, items, editor: editorId, fromEntityId: focusedId });
    onChange([...entityIds, ...ids]);
    const made = created.length;
    setNotifications((prev) => [
      {
        id: `n-add-several-${Date.now()}`,
        kind: "success",
        title: `Added ${ids.length} to ${fieldTitle}${made ? `; ${made} created` : ""}.`,
        ...(made
          ? {
              detail: `Undo takes them out of ${fieldTitle} and removes the ${made} created, until one of those is edited, linked, published or deleted.`,
              action: { label: "Undo", kind: "undo" as const, ref },
            }
          : { detail: `Each one leaves ${fieldTitle} with its ×.` }),
        time: Date.now(),
        read: false,
      },
      ...prev,
    ]);
    setReview(null);
    setQuery("");
    setAdding(false);
    returnFocus.current = true;
  };

  /* The Undo of an "Add several" from this editor: the field lets go of
     everything that add put in it. Read once per request. */
  const unlinkRequest = useAtomValue(fieldUnlinkRequestAtom);
  const handledUnlink = useRef(unlinkRequest?.nonce ?? 0);
  const latest = useRef({ entityIds, onChange });
  latest.current = { entityIds, onChange };
  useEffect(() => {
    if (!unlinkRequest || handledUnlink.current === unlinkRequest.nonce) return;
    handledUnlink.current = unlinkRequest.nonce;
    if (unlinkRequest.editor !== editorId) return;
    const gone = new Set(unlinkRequest.ids);
    const { entityIds: ids, onChange: change } = latest.current;
    if (ids.some((id) => gone.has(id))) change(ids.filter((id) => !gone.has(id)));
  }, [unlinkRequest, editorId]);

  const searchRef = useRef<HTMLInputElement>(null);
  const add = (id: string) => {
    onChange([...entityIds, id]);
    setQuery("");
    // A List cell's popover keeps the picker for the next one; its Done
    // commits them all.
    if (compact) searchRef.current?.focus();
    else setAdding(false);
  };
  const remove = (id: string) => onChange(entityIds.filter((x) => x !== id));
  const requestFocus = useSetAtom(requestMetadataFocusAtom);
  /* An inherited cell is read-only: Enter, F2 or a double-click opens its
     source entity in the slide-over, on the property it inherits. */
  const openSource = (id: string, c: ConnectionColumn) => {
    setOverlay(id);
    if (c.inheritProperty) requestFocus({ entityId: id, fieldKey: c.inheritProperty });
  };
  /* The table's keys: the inline-end arrow on an entity's pill enters its
     inherited cells; arrows move among them (Up and Down keep the column),
     the inline-start arrow from the first, or Escape, returns to the pill. */
  const onTableKeyDown = (e: KeyboardEvent<HTMLTableElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const t = e.target as HTMLElement;
    const row = t.closest("tr");
    if (!row) return;
    const rtl = getComputedStyle(t).direction === "rtl";
    const fwd = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    const cells = [...row.querySelectorAll<HTMLElement>('td[data-part="inherited"]')];
    const pill = row.querySelector<HTMLElement>('[data-part="entity-open"]');
    const go = (el: HTMLElement | null | undefined) => {
      if (!el) return;
      e.preventDefault();
      el.focus();
    };
    if (t === pill) {
      if (e.key === fwd) go(cells[0]);
      return;
    }
    const i = cells.indexOf(t);
    if (i < 0) return;
    if (e.key === fwd) go(cells[i + 1]);
    else if (e.key === back) go(i === 0 ? pill : cells[i - 1]);
    else if (e.key === "Escape") go(pill);
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const rows = [...(row.parentElement?.querySelectorAll("tr") ?? [])];
      const next = rows[rows.indexOf(row) + (e.key === "ArrowDown" ? 1 : -1)];
      go(next?.querySelectorAll<HTMLElement>('td[data-part="inherited"]')[i]);
    } else if (e.key === "Enter" || e.key === "F2") {
      const id = row.getAttribute("data-entity-id");
      const c = columns[i];
      if (id && c) {
        e.preventDefault();
        openSource(id, c);
      }
    }
  };

  return (
    /* A group, named by its title. The title was a `<label>` with no control
       to label — it named nothing. */
    <div data-component="RelationshipFieldEditor" role="group" aria-labelledby={titleId} className="@container/rel space-y-1.5">
      <div data-part="header" className={compact ? "sr-only" : "flex items-center gap-1.5"}>
        <Link2 size={14} className="text-carbon" aria-hidden />
        {/* The form-label recipe (`settings/SettingsField.tsx`), not the card-title one
            this used to borrow — it names the connection editor's input, and a
            14px bold label made one field in the metadata form shout while its
            neighbours spoke. */}
        <span id={titleId} data-part="title" className="text-xs font-medium text-ink-secondary">{title}</span>
        <span data-part="relation" className="text-meta text-ink-tertiary">
          via <span className="text-carbon font-medium">{relationLabel}</span>
        </span>
      </div>

      {/* Connected entities — the editable part, as the same bordered table the
          read view uses (entity + inherited value columns), plus per-row edit
          actions (Source / Remove). */}
      <div className="border border-border rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          {/* Under 30rem (a 28rem drawer, a phone) the table takes the card's
              width and its cells truncate, so nothing scrolls under the
              actions. */}
          <table
            data-part="table"
            role={columns.length ? "grid" : undefined}
            onKeyDown={onTableKeyDown}
            className="w-full text-sm border-collapse @max-[30rem]/rel:table-fixed"
          >
            <caption className="sr-only">{`${title}: connected entities`}</caption>
            <thead>
              <tr className="text-meta font-semibold uppercase tracking-wider text-ink-tertiary">
                <th scope="col" data-part="column-header" className="py-1.5 px-3 text-start truncate @max-[30rem]/rel:w-[45%]">
                  {entityHeader}
                </th>
                {columns.map((c) => (
                  <th key={c.fieldId} scope="col" data-part="column-header" className="py-1.5 px-3 text-start whitespace-nowrap truncate">
                    <span className="inline-flex items-center gap-1">
                      <Link2 size={10} className="text-carbon" aria-hidden />
                      {c.label}
                    </span>
                  </th>
                ))}
                {/* The actions stay at the inline end of a table that scrolls
                    sideways (a 28rem drawer, a phone), so Remove is never off
                    screen. */}
                <th scope="col" className="sticky end-0 z-[1] w-0 @max-[30rem]/rel:w-[4.25rem] px-2"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {entityIds.length === 0 ? (
                <tr data-part="empty">
                  <td
                    colSpan={columns.length + 2}
                    className="px-3 py-2.5 text-xs text-ink-tertiary border-t border-border/40"
                  >
                    No connected entities yet.
                  </td>
                </tr>
              ) : (
                entityIds.map((id) => {
                  const entity = allEntities.find((e) => e.id === id) ?? getEntity(id);
                  return (
                    <tr key={id} data-part="row" data-entity-id={id} className="border-t border-border/40 hover:bg-warm/30 transition-colors">
                      <td className="py-1.5 px-3 align-middle overflow-hidden">
                        <button
                          type="button"
                          data-part="entity-open"
                          onClick={() => setOverlay(id)}
                          title="Preview source entity"
                          className="inline-flex max-w-full rounded-md hover:opacity-80 transition-opacity cursor-pointer"
                        >
                          <EntityPill typeId={entity?.typeId ?? targetTypeId} label={entity?.title ?? "Unknown entity"} />
                        </button>
                      </td>
                      {columns.map((c) => {
                        const v = resolveInheritedValue(id, c, lang, getEntityProp);
                        return (
                          <td
                            key={c.fieldId}
                            data-part="inherited"
                            tabIndex={-1}
                            aria-readonly
                            title="Inherited: open the source to edit"
                            onDoubleClick={() => openSource(id, c)}
                            className="py-1.5 px-3 align-middle whitespace-nowrap overflow-hidden border-s border-border/40 cursor-default
                              focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-carbon/40"
                          >
                            <span className="inline-flex max-w-full min-w-0 align-middle">
                              {v ? (
                                <InheritedValueTag value={v} propLabel={c.label} relationLabel={relationLabel} hideGlyph />
                              ) : (
                                <MissingValue propLabel={c.label} />
                              )}
                            </span>
                          </td>
                        );
                      })}
                      {/* The paper is on the box inside: a collapsed-border
                          table paints a sticky cell's own background under the
                          other cells' text, which showed through. */}
                      <td className="sticky end-0 z-[1] p-0 align-middle border-s border-border/40">
                        <div className="flex items-center justify-end gap-0.5 py-1 px-2 bg-paper">
                          <button
                            type="button"
                            data-part="source"
                            onClick={() => setOverlay(id)}
                            title="Edit at source"
                            aria-label={`Edit ${entity?.title ?? "entity"} at source`}
                            className="flex items-center gap-1 px-1.5 h-6 text-meta font-medium text-ink-secondary rounded hover:bg-warm transition-colors cursor-pointer"
                          >
                            <PenLine size={12} aria-hidden />
                            {/* The word where the field is wide enough (not in
                                a 28rem drawer or on a phone): the icon, its
                                hint and its name carry it there. */}
                            <span className="hidden @[30rem]/rel:inline">Source</span>
                          </button>
                          <button
                            type="button"
                            data-part="remove"
                            onClick={() => remove(id)}
                            title="Remove from this field"
                            aria-label={`Remove ${entity?.title ?? "entity"} from ${title}`}
                            className="flex items-center justify-center w-6 h-6 rounded text-ink-muted hover:bg-warm hover:text-seal-label transition-colors cursor-pointer"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add an entity to the connection */}
      {adding && review ? (
        <div data-part="picker" className="border border-border rounded-md overflow-hidden">
          <NameReviewList
            names={review}
            targets={keyedTargets}
            connectedIds={entityIds}
            typeId={targetTypeId}
            typeName={entityHeader}
            fieldTitle={fieldTitle}
            corpus={corpus}
            language={lang}
            onBack={() => setReview(null)}
            onCommit={addSeveral}
          />
        </div>
      ) : adding ? (
        <div data-part="picker" className="border border-border rounded-md overflow-hidden">
          <div className="relative">
            <input
              ref={searchRef}
              autoFocus
              id={inputId}
              aria-describedby={describedBy}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onPaste={(e) => {
                // An input drops line breaks: a pasted list keeps its names
                // apart as "; ".
                const text = e.clipboardData.getData("text");
                if (!/[\r\n]/.test(text)) return;
                e.preventDefault();
                const el = e.currentTarget;
                const at = el.selectionStart ?? query.length;
                const to = el.selectionEnd ?? at;
                setQuery(query.slice(0, at) + flattenPastedList(text) + query.slice(to));
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && listNames) {
                  e.preventDefault();
                  setReview(listNames);
                  return;
                }
                if (e.key !== "Escape") return;
                // The picker's own Escape: clear what is typed, then close the
                // picker. Claimed, so a dialog holding the form stays open. In
                // a List cell's popover the picker stays open: an Escape with
                // nothing typed is the popover's.
                if (!query && compact) return;
                e.preventDefault();
                e.stopPropagation();
                if (query) setQuery("");
                else {
                  setAdding(false);
                  returnFocus.current = true;
                }
              }}
              placeholder="Search entities…"
              aria-label={`Search ${entityHeader} to add`}
              className="w-full h-8 pl-3 pr-8 text-xs font-medium bg-paper border-b border-border
                placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-carbon/20"
            />
            <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none" />
          </div>
          <div className="max-h-[11.25rem] overflow-auto">
            {listNames ? (
              <button
                type="button"
                data-part="add-several"
                onClick={() => setReview(listNames)}
                className="flex items-center gap-2 w-full px-3 py-2 text-start text-xs font-medium text-ink hover:bg-warm transition-colors"
              >
                <ListPlus size={13} className="shrink-0 text-ink-tertiary" aria-hidden />
                Add {listNames.length} names…
              </button>
            ) : candidates.length === 0 && !typed ? (
              <div className="px-3 py-2 text-xs text-ink-tertiary">No matching entities.</div>
            ) : (
              candidates.map((e) => {
                const note = notes.get(e.id);
                return (
                  <button
                    type="button"
                    key={e.id}
                    data-part="candidate"
                    onClick={() => add(e.id)}
                    className="flex flex-col items-start gap-0.5 w-full px-3 py-2 text-start hover:bg-warm transition-colors"
                  >
                    <EntityPill typeId={e.typeId} label={e.title} />
                    {note && (
                      <span data-part="candidate-note" className="max-w-full truncate text-xs text-ink-tertiary">
                        {note}
                      </span>
                    )}
                  </button>
                );
              })
            )}
            {typed && !listNames && (
              <button
                type="button"
                data-part="create"
                onClick={createAndAdd}
                className="flex items-center gap-2 w-full px-3 py-2 text-start text-xs text-ink-secondary hover:bg-warm hover:text-ink transition-colors border-t border-border/40 first:border-t-0"
              >
                <Plus size={13} className="shrink-0 text-ink-tertiary" aria-hidden />
                <span className="min-w-0 truncate">
                  New {entityHeader} <span className="font-medium text-ink">“{typed}”</span>
                  {anyway && " anyway"}
                </span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <button
          type="button"
          id={inputId}
          aria-describedby={describedBy}
          data-part="add"
          onClick={() => setAdding(true)}
          className="flex items-center gap-1.5 px-2.5 h-7 text-xs font-medium text-ink-secondary bg-warm hover:bg-parchment hover:text-ink rounded-md transition-colors"
        >
          <Plus size={13} /> Add entity
        </button>
      )}

      {columns.length > 0 && !compact && (
        <p data-part="note" className="flex items-start gap-1.5 text-meta text-ink-tertiary">
          <Info size={12} className="text-carbon shrink-0 mt-px" aria-hidden />
          Inherited values are read-only. Change the connection above, or edit the source entity.
        </p>
      )}
    </div>
  );
}
