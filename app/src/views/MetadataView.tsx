import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { Search, ClipboardCopy, ChevronDown, Pencil, Pin, Sparkles, X } from "lucide-react";
import { AdaptiveSplitView } from "../components/layout/AdaptiveSplitView";
import { MainTabs } from "../components/layout/MainTabs";
import { DrawerTabs } from "../components/layout/DrawerTabs";
import { DocMeta } from "../components/layout/DocMeta";
import { MetadataRecord } from "../components/metadata/MetadataRecord";
import { ConnectionGroupCard } from "../components/metadata/ConnectionGroupCard";
import { RelationshipFieldCard } from "../components/metadata/RelationshipFieldCard";
import { RelationshipFieldEditor } from "../components/metadata/RelationshipFieldEditor";
import { CopyFromPicker } from "../components/metadata/CopyFromPicker";
import { ProvenanceLine } from "../components/shared/ProvenanceLine";
import { EntityPill } from "../components/shared/EntityPill";
import { FieldMessage, issueBorderClass } from "../components/shared/FieldMessage";
import {
  validateValue,
  countBySeverity,
  type ValidationIssue,
} from "../utils/validation";
import { discardChangesMessage, discardChangesPrompt, discardNewEntityMessage, discardNewEntityPrompt, savedChildrenNote, fieldIssue, hasValue, requiredLabel, requiredNames } from "../utils/createRules";
import { fillTargetAtom, fillRequestAtom } from "../atoms/fillTarget";
import { ListeningChip } from "../components/metadata/ListeningChip";
import { MultiLanguageField } from "../components/metadata/MultiLanguageField";
import type { CopyMatch, CopyPlan, CopyUnit } from "../utils/copyFrom";
import { proposedTitle, templateFields, type DraftFile, type EditResult } from "../utils/createEntity";
import { TemplateStructure } from "../components/relationships/TemplateStructure";
import { EntityPreviewSlideOver } from "../components/relationships/EntityPreviewSlideOver";
import { groupConnections, relationLabel, specInherits } from "../utils/inheritance";
import {
  chosenLabels,
  withLabels,
  type MetadataField,
  type RelationshipMetadataField,
} from "../data/metadata";
import { AddThesaurusValueModal, ThesaurusPicker } from "../components/metadata/ThesaurusPicker";
import { BulkEditBody } from "../components/metadata/BulkEditBody";
import {
  addThesaurusValueAtom,
  bindingKey,
  createThesaurusAtom,
  fieldKeys,
  foldLabel,
  labelsForKeys,
  localizeValues,
  pseudoKey,
  selectableLabels,
  thesauriAtom,
  thesaurusBindingsAtom,
} from "../atoms/thesauri";
import type { Corpus } from "../data/entityChanges";
import type { ThesaurusValue } from "../data/settings";
import { focusedEntityIdAtom } from "../atoms/focusedEntity";
import { breakpointAtom } from "../atoms/viewport";
import { draftPrefillAtom, resolveFills, withFills, type ResolvedFill } from "../atoms/draftPrefill";
import { previewEntityIdAtom } from "../atoms/entityPreview";
import { fillHeld, withoutFill } from "../utils/filterPrefill";
import { sameTitles } from "../utils/titleMatch";
import { draftKnownTitleAtom, draftSavedChildrenAtom, draftMarksAtom, draftLiveTitleAtom, draftCancelRequestAtom, draftUnlinkRequestAtom, draftEntityIdAtom, draftFilesAtom, draftLinkRequestAtom, draftPinsAtom, draftTitlesAtom, draftTouchedAtom, openChildDraftAtom, pinKey, recentTemplatesAtom, retypeDraftAtom, saveEntityEditAtom } from "../atoms/entityChanges";
import { entityCorpusOf, getEntity, getEntityType, type Entity } from "../data/entities";
import { templateMirror } from "../data/templates/mirror";
import { corpusEntitiesAtom, corpusTypes } from "../atoms/dataSource";
import { entityTypesAtom } from "../atoms/entities";
import { typeLabelColor } from "../utils/typeColor";
import { getEntityProfile } from "../data/entityProfiles";
import { filesAtom } from "../atoms/files";
import { activeFilterCountAtom } from "../atoms/filters";
import { LANGUAGES, languageAtom, type Language } from "../atoms/language";
import { entityMetadataAtom, makeEntityPropReader } from "../atoms/entityMetadata";
import { DrawerFilesBody } from "../components/files/DrawerFilesBody";
import { EditInput } from "../components/metadata/EditInput";
import { scopedReferencesAtom } from "../atoms/references";
import { RelationshipsDrawerSection } from "../components/relationships/RelationshipsDrawerSection";
import { RelationshipsFiltersTab, filtersGround, useRelFiltersDock } from "../components/relationships/RelationshipsFiltersTab";
import { useNotify } from "../hooks/useNotify";
import { focusMetadataFieldAtom } from "../atoms/library";
import { useRegisterDirtyForm } from "../hooks/useDirtyGuard";
import { EntityBarActions } from "../components/entity/EntityBarActions";
import { DraftFilesSection, orderDraftFiles } from "../components/entity/DraftFilesSection";
import { SplitCommit } from "../components/shared/SplitCommit";
import { MOD_KEY } from "../components/library/SelectionScopeMenu";
import { ModalHostProvider } from "../components/shared/Modal";
import { paneOwnsEvent, useLibraryPane } from "../components/library/libraryPane";
import { fromDateInputValue, toDateInputValue } from "../utils/dateValue";
import { DateInput } from "../components/shared/DateInput";
import { DRAWER_MIN_WIDTH } from "../hooks/useDrawerWidth";
import { BAR_DANGER, BAR_GHOST, BAR_LEAD } from "../components/shared/warmButton";
import { ConfirmDialog } from "../components/shared/ConfirmDialog";
import { Hint } from "../components/shared/Hint";
import { FormOutline, type OutlineItem } from "../components/metadata/FormOutline";
import { TemplateSelect } from "../components/shared/TemplateSelect";
import { flashElement } from "../utils/flash";
import { MediaFieldEditor } from "../components/metadata/MediaFieldEditor";
import { TypedFieldEditor } from "../components/metadata/TypedFieldEditors";
import { armsOnFocus, withLink } from "../utils/typedValues";

interface MetadataViewProps {
  tabs: { id: string; label: string; count?: number }[];
  activeTab: string;
  onTabChange: (id: string) => void;
  onBack?: () => void;
}

export function MetadataView({ tabs, activeTab, onTabChange, onBack }: MetadataViewProps) {
  const [editing, setEditing] = useState(false);
  const [language, setLanguage] = useAtom(languageAtom);
  const focusedId = useAtomValue(focusedEntityIdAtom);
  const saveEdit = useSetAtom(saveEntityEditAtom);

  // The pane Copy From covers, tab strip included (see ModalHostProvider).
  const [paneEl, setPaneEl] = useState<HTMLDivElement | null>(null);

  const renderLeft = (menuTrigger?: ReactNode) => (
    // Narrow gutter host, like the other entity tabs: all four share one tab
    // strip, so a different gutter here would move the strip on tab switch.
    <ModalHostProvider host={paneEl}>
    <div ref={setPaneEl} data-gutter-host className="gutter-host relative flex flex-col h-full min-h-0 bg-paper">
      <MainTabs
        tabs={tabs}
        activeId={activeTab}
        onChange={onTabChange}
        onBack={onBack}
        languages={LANGUAGES}
        availableLanguages={LANGUAGES}
        activeLanguage={language}
        onLanguageChange={(lang) => setLanguage(lang as Language)}
        /* While editing, the picker selects the language being written: every
           field's editor and MultiLanguageField's `current` follow it, so
           MainTabs labels it as such. */
        languageEditing={editing}
      />

      {editing ? (
        <MetadataEditBody
          onCancel={() => setEditing(false)}
          onSave={(result) => {
            saveEdit({ id: focusedId, result, language });
            setEditing(false);
          }}
          menuSlot={menuTrigger}
        />
      ) : (
        <MetadataReadBody onEdit={() => setEditing(true)} onDeleted={onBack} menuSlot={menuTrigger} />
      )}
    </div>
    </ModalHostProvider>
  );

  return (
    <AdaptiveSplitView
      left={renderLeft()}
      mobileLeft={(menuTrigger) => renderLeft(menuTrigger)}
      right={<MetadataDrawer />}
      paneOverlay={<EntityPreviewSlideOver />}
      defaultRightWidth={560}
      minRightWidth={DRAWER_MIN_WIDTH}
      mobileSections={[
        { id: "details", label: "Details", content: <MetadataDrawer /> },
      ]}
    />
  );
}

/* ── Read Mode ── */

function MetadataReadBody({
  onEdit,
  onDeleted,
  menuSlot,
}: {
  onEdit: () => void;
  /** After Delete: the entity is gone, so the view leaves it. */
  onDeleted?: () => void;
  menuSlot?: ReactNode;
}) {
  const language = useAtom(languageAtom)[0];
  const focusedId = useAtomValue(focusedEntityIdAtom);
  const profile = getEntityProfile(focusedId);
  const allFields = profile.metadata[language];
  const fields = allFields.filter((f): f is MetadataField => f.type !== "relationship");
  const mobile = useAtomValue(breakpointAtom) === "mobile";

  return (
    <>
      <DocMeta showPdfSelector={false} />

      {/* `data-print-root`: what a printed page holds, with DocMeta (print.css). */}
      <div data-print-root className="bleed flex-1 overflow-auto body-top pb-8">
        {/* Full width, no max-width cap: the label column sizes to the labels,
            so a wide pane only gives the values more room. */}
        <div className="w-full space-y-3">
          {/* The same component the drawer renders. */}
          <MetadataRecord profile={profile} language={language} />
        </div>
      </div>

      
      {/* Action bar */}
      <div
        className="bleed flex items-center gap-3 h-12 bg-paper shrink-0"
        style={{ borderTop: "1px solid var(--border-primary)" }}
      >
        {/* "Edit metadata" beside the Relationships drawer's "Edit
            relationships": on a desktop both bars show at once. A phone shows
            one bar at a time. Both carry the pencil. */}
        <button
          onClick={onEdit}
          data-gutter-align="box"
          className={`flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-medium ${BAR_LEAD} rounded-md transition-colors cursor-pointer`}
        >
          <Pencil size={12} aria-hidden className="text-ink-tertiary" /> {mobile ? "Edit" : "Edit metadata"}
        </button>
        {/* Share, Permissions | Delete for this entity. Icon-only below 768px:
            with labels the bar overflows phone widths and pushes the sheet menu
            off screen. */}
        <EntityBarActions entityId={focusedId} onDeleted={onDeleted} compact={mobile} />
        <div className="flex-1" />
        {menuSlot}
      </div>
    </>
  );
}

/* ── Edit Mode ── */

export interface MetadataEditBodyProps {
  onCancel: () => void;
  /** Called after the mocked save succeeds, with every language's title and
   *  scalar fields. Creating an entity reads it; other hosts only close. */
  onSave: (result: EditResult) => void;
  menuSlot?: ReactNode;
  /** Must be distinct per mounted instance: the Metadata view and the Library
   *  drawer can both mount this form, and the dirty-form registry and
   *  click-to-fill key off the session id (a shared id would collide). */
  sessionId?: string;
  /** Label for these edits in the discard confirm. */
  dirtyLabel?: string;
  /** Drawer flavour: tighter gutters and no side-by-side field pairs. */
  compact?: boolean;
  /** The focused entity (default), or a bulk set edited by `BulkEditBody`. */
  subject?: { kind: "entity" } | { kind: "bulk"; ids: string[] };
  /** Creating an entity: Template leads the form and properties take pins.
   *  `onSaveAndNew` adds "Save and create another" to the commit (a child
   *  draft has none: it returns to its parent). `beside`: the draft's
   *  document is shown beside the form, so click-to-fill has a source and
   *  arms; without one no field listens. `measure`: the fields keep the
   *  40rem measure, centred in a pane wider than that. */
  draft?: {
    onSaveAndNew?: (result: EditResult, pinned: ReadonlySet<string>) => void;
    beside?: boolean;
    measure?: boolean;
    /** A child draft, opened from a relationship field: the template is the
     *  one that field takes and cannot be changed. `field` is its label. */
    locked?: { typeId: string; field: string };
    /** The host's header holds the template switch (`TemplatePicker`) and
     *  passes each choice here; `nonce` 0 is no choice yet. Left out:
     *  Template is a field of the form. */
    templateRequest?: { typeId: string; nonce: number };
    /** Where a dropped file is caught for this draft's Files: the whole
     *  Create entity modal, not only the form. */
    dropHost?: RefObject<HTMLElement | null>;
    /** What the host has to say in the bar, after Copy from: one line in a
     *  slot that is always there, so the bar's buttons never move. */
    status?: ReactNode;
  };
}

/** The metadata edit form. Exported so the Library's entity drawer renders this
 *  component instead of a copy; a second copy of validation, click-to-fill,
 *  Copy From and the dirty guard would drift.
 *
 *  A bulk subject renders `BulkEditBody`, whose fields show whether the
 *  entities agree. Split here so neither form's hooks run for the other. */
export function MetadataEditBody(props: MetadataEditBodyProps) {
  const subject = props.subject;
  if (subject?.kind === "bulk")
    return <BulkEditBody ids={subject.ids} onCancel={props.onCancel} onApplied={() => props.onCancel()} />;
  return <EntityEditBody {...props} />;
}

function EntityEditBody({
  onCancel,
  onSave,
  draft,
  menuSlot,
  sessionId = "metadata-edit",
  dirtyLabel = "Metadata edits",
  compact = false,
}: MetadataEditBodyProps) {
  const language = useAtom(languageAtom)[0];
  const focusedId = useAtomValue(focusedEntityIdAtom);
  const getProp = makeEntityPropReader(useAtomValue(entityMetadataAtom));
  const profile = getEntityProfile(focusedId);
  /* ── Title, per language ─────────────────────────────────────────────────
     Uwazi stores a title per language, so the form holds all of them.
     `titles` is the whole record; `title` is the current language's slice,
     which validation, click-to-fill, the dirty guard and the save read. */
  const authoredTitles = useMemo<Partial<Record<Language, string>>>(
    () => Object.fromEntries(
      LANGUAGES.map((l) => [l, profile.document?.[l]?.title]).filter(([, v]) => v),
    ),
    [profile],
  );
  // A retyped draft's form remounts with the titles it held, per language.
  const draftTitles = useAtomValue(draftTitlesAtom);
  const initialTitles = useMemo(() => {
    if (draftTitles?.id === focusedId) return draftTitles.titles;
    const fallback = getEntity(focusedId)?.title ?? "";
    return Object.fromEntries(
      LANGUAGES.map((l) => [l, profile.document?.[l]?.title ?? fallback]),
    ) as Record<Language, string>;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once, at mount
  }, [profile, focusedId]);
  /* Scalar fields are held per language, like the title: Uwazi stores text
     values per language, and one shared array would save one language's text
     into another's record. `fields` / `setFields` address the current slice. */
  const initialFieldsByLang = useMemo(
    () =>
      Object.fromEntries(
        LANGUAGES.map((l) => [
          l,
          profile.metadata[l].filter((f): f is MetadataField => f.type !== "relationship"),
        ]),
      ) as Record<Language, MetadataField[]>,
    [profile],
  );
  const initialFields = initialFieldsByLang[language];
  const [titles, setTitles] = useState<Record<Language, string>>(initialTitles);
  /** Languages holding a machine-written value no human has touched yet. */
  // A draft back from a child draft mounts with the marks it held.
  const store = useStore();
  const [heldMarks] = useState(() => {
    const m = draft ? store.get(draftMarksAtom) : null;
    return m?.id === focusedId ? m : null;
  });
  // Read once: a later mount of this draft must not take them again.
  useEffect(() => {
    if (heldMarks && store.get(draftMarksAtom)?.id === focusedId) store.set(draftMarksAtom, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- at mount
  }, []);
  const [machineTitles, setMachineTitles] = useState<Partial<Record<Language, boolean>>>(heldMarks?.machineTitles ?? {});
  const title = titles[language];
  /* A draft's layer is named by its title (the Create entity modal's
     breadcrumb and rail): published a beat after typing stops, so the modal
     does not render on every key. */
  const setLiveTitle = useSetAtom(draftLiveTitleAtom);
  useEffect(() => {
    if (!draft) return;
    const t = window.setTimeout(() => setLiveTitle({ id: focusedId, title: (title ?? "").trim() }), 200);
    return () => window.clearTimeout(t);
  }, [draft, focusedId, title, setLiveTitle]);
  const setTitle = (v: string) => setTitleFor(language, v);
  /* A draft's files (Create entity): held with the draft, uploaded after Save. */
  const [draftFilesState, setDraftFilesState] = useAtom(draftFilesAtom);
  const draftFiles = draft && draftFilesState?.id === focusedId ? draftFilesState.files : NO_FILES;
  /** The file whose name the title was proposed from, until the title is
   *  edited: the Title label row then carries "from filename". */
  const titleFromKey = draft && draftFilesState?.id === focusedId ? (draftFilesState.titleFrom ?? null) : null;
  const setDraftFiles = (files: DraftFile[]) =>
    setDraftFilesState((prev) => ({ id: focusedId, files, ...(prev?.id === focusedId && prev.titleFrom ? { titleFrom: prev.titleFrom } : {}) }));
  const clearTitleFrom = () => setDraftFilesState((prev) => (prev?.titleFrom ? { id: prev.id, files: prev.files } : prev));
  /** The files changed: the title follows the primary document's filename
   *  (the first file's when there is no PDF) while it is empty or still the
   *  one proposed. A title the reader typed is never replaced. */
  const proposeTitle = (next: DraftFile[]): string => {
    if (title.trim() && !titleFromKey) return "";
    const source = orderDraftFiles(next)[0];
    if (!source) {
      if (titleFromKey) {
        setTitles((prev) => ({ ...prev, [language]: "" }));
        setDraftFilesState({ id: focusedId, files: next });
      }
      return "";
    }
    if (source.key === titleFromKey) return "";
    const proposed = proposedTitle(source.file.name);
    setTitles((prev) => ({ ...prev, [language]: proposed }));
    setDraftFilesState({ id: focusedId, files: next, titleFrom: source.key });
    setIssues((prev) => (prev.title ? { ...prev, title: null } : prev));
    return "Title proposed from its filename.";
  };
  const setTitleFor = (lang: Language, v: string, machine = false) => {
    // Typed, filled or translated: the title is the reader's now.
    if (lang === language) clearTitleFrom();
    setTitles((prev) => ({ ...prev, [lang]: v }));
    setMachineTitles((prev) => (prev[lang] === machine ? prev : { ...prev, [lang]: machine }));
  };
  const [fieldsByLang, setFieldsByLang] =
    useState<Record<Language, MetadataField[]>>(initialFieldsByLang);
  const fields = fieldsByLang[language];
  const setFields = (updater: (prev: MetadataField[]) => MetadataField[]) =>
    setFieldsByLang((prev) => ({ ...prev, [language]: updater(prev[language]) }));
  /** Machine-written values, by field id then language. Cleared per cell the
   *  moment a person types in it. */
  const [machineFields, setMachineFields] =
    useState<Record<string, Partial<Record<Language, boolean>>>>(heldMarks?.machineFields ?? {});
  const [showIcon, setShowIcon] = useState(true);
  /* The icon section stays closed until "Add icon" in the Title row opens it,
     since most entities have none. An entity with an icon shows it open: a set
     value is never hidden behind a disclosure. */
  const [icon, setIcon] = useState<string | null>(null);
  const [iconOpen, setIconOpen] = useState(false);
  const iconShown = iconOpen || icon !== null;
  /** On a draft, changing it retypes the draft (`retypeDraftAtom`): values
      whose key and type the new template shares carry over, the rest drop, and
      the form remounts. On a saved entity it is presentational only. */
  const [templateId, setTemplateId] = useState(profile.typeId);
  // The template's own name for its title (Settings › Templates may rename it).
  const titleLabel =
    templateMirror(entityCorpusOf(focusedId), templateId)?.commonProperties.find((p) => p.name === "title")?.label || "Title";
  const draftId = useAtomValue(draftEntityIdAtom);
  const retypeDraft = useSetAtom(retypeDraftAtom);
  /** A template change that would drop values asks first, naming them. */
  const [pendingTemplate, setPendingTemplate] = useState<{ typeId: string; labels: string[] } | null>(null);
  const requestTemplate = (typeId: string) => {
    if (draft?.locked && typeId !== draft.locked.typeId) return;
    if (draftId !== focusedId || typeId === profile.typeId) return changeTemplate(typeId);
    const next = templateFields(typeId, entityCorpusOf(focusedId));
    // A value in any language is dropped with its field; the field is named
    // once, in the form's language.
    const dropped = new Set<string>();
    for (const l of LANGUAGES) {
      const keep = new Map(next[l].map((f) => [f.id, f.type]));
      for (const f of fieldsByLang[l]) {
        if (f.id === "description") continue;
        const filled = !!(f.value?.trim() || f.values?.length);
        if (filled && keep.get(f.id) !== f.type) dropped.add(f.id);
      }
    }
    const labels = new Set(fieldsByLang[language].filter((f) => dropped.has(f.id)).map((f) => f.label));
    if (labels.size) setPendingTemplate({ typeId, labels: [...labels] });
    else changeTemplate(typeId);
  };
  const changeTemplate = (typeId: string) => {
    setTemplateId(typeId);
    if (draftId !== focusedId || typeId === profile.typeId) return;
    const next = templateFields(typeId, entityCorpusOf(focusedId));
    const carried = Object.fromEntries(
      LANGUAGES.map((l) => {
        const had = new Map(fieldsByLang[l].map((f) => [f.id, f]));
        const out: MetadataField[] = next[l].map((f) => {
          const h = had.get(f.id);
          if (!h || h.type !== f.type) return f;
          return {
            ...f,
            value: h.value,
            ...(h.values ? { values: h.values } : {}),
            ...(h.valueIds ? { valueIds: h.valueIds } : {}),
          };
        });
        // Description is the form's own box, not a template property.
        const desc = had.get("description");
        if (desc && !out.some((f) => f.id === "description")) out.push(desc);
        return [l, out];
      }),
    ) as Record<Language, MetadataField[]>;
    // The form that mounts on the new template is seeded from what carried
    // over, so it could not tell it holds changes.
    if (dirty) setTouched(focusedId);
    // The form mounts again over the new template's record: it takes its
    // marks with it, as it does across a child draft.
    store.set(draftMarksAtom, { id: focusedId, machineTitles, machineFields, freshLabels: [...freshLabels] });
    // The Library's filters fill the new template's fields that are still
    // empty, except those whose chip was removed.
    const refilled =
      prefillOn && prefill
        ? withFills(carried, resolveFills(store.get, prefill.corpus, typeId, language, prefill.picks), prefill.corpus, typeId, new Set(prefill.dismissed))
        : carried;
    retypeDraft({ id: focusedId, typeId, fieldsByLang: refilled, title: titles[language] ?? "", titles });
  };
  const notify = useNotify();

  /* ── Pins (drafts only) ── A pinned value carries into the next draft on
     "Save and create another", per corpus and template (`draftPinsAtom`).
     Title, Description, files and connections never pin: they identify the record. */
  const [pinsByKey, setPinsByKey] = useAtom(draftPinsAtom);
  const pinK = pinKey(entityCorpusOf(focusedId), profile.typeId);
  const pinned = useMemo(() => new Set(pinsByKey[pinK] ?? []), [pinsByKey, pinK]);
  const togglePin = (id: string) =>
    setPinsByKey((prev) => {
      const cur = new Set(prev[pinK] ?? []);
      if (cur.has(id)) cur.delete(id);
      else cur.add(id);
      return { ...prev, [pinK]: [...cur] };
    });
  const pinFor = (id: string, label: string) =>
    // A child draft has no "Save and create another": nothing to carry into.
    draft?.onSaveAndNew ? <PinToggle pinned={pinned.has(id)} label={label} onToggle={() => togglePin(id)} /> : undefined;

  // One editor per connection, keyed so multi-inheritance siblings sync.
  // Read-only fields (CEJIL projections, chain inheritance) render as read
  // cards at their template position (see `editUnits`).
  const allRelFields = profile.metadata[language].filter(
    (f): f is RelationshipMetadataField => f.type === "relationship",
  );
  const relFields = allRelFields.filter((f) => !f.readOnly);
  const readOnlyRel = groupConnections(allRelFields.filter((f) => f.readOnly), language, getProp);
  const { groups, singles } = groupConnections(relFields, language);
  const connectionDefs = [
    ...groups.map((g) => ({
      key: g.connectionKey,
      title: g.label,
      relationLabel: g.relationLabel,
      targetTypeId: g.targetTypeId,
      columns: g.columns,
      entityIds: g.rows.map((r) => r.entityId),
    })),
    ...singles.map((f) => ({
      key: f.id,
      title: f.label,
      relationLabel: relationLabel(f.relationType),
      targetTypeId: f.targetTypeId,
      columns: specInherits(f)
        ? [{
            fieldId: f.id,
            label: f.inheritLabel ?? f.label,
            inheritProperty: f.inheritProperty,
            inheritPath: f.inheritPath,
            inheritLeaf: f.inheritLeaf,
          }]
        : [],
      entityIds: f.connectedEntityIds,
    })),
  ];
  const [connections, setConnections] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(connectionDefs.map((d) => [d.key, d.entityIds])),
  );
  /** The record's field ids a connection is stored under: a single field's
   *  own, or every member of a group sharing its `connectionKey`. */
  const connectionFieldIds = (key: string) =>
    groups.some((g) => g.connectionKey === key) ? relFields.filter((f) => f.connectionKey === key).map((f) => f.id) : [key];
  const connectionIdsOf = (d: (typeof connectionDefs)[number]) => connections[d.key] ?? d.entityIds;
  /** The connections a Save writes: every field of every connection, by id. */
  const connectionsByField = () =>
    Object.fromEntries(connectionDefs.flatMap((d) => connectionFieldIds(d.key).map((id) => [id, connectionIdsOf(d)])));

  /* ── Filled from your filters (a draft from the Library's Create) ──
     The fields the Library's filters named start filled
     (`atoms/draftPrefill.ts`). One chip per field that still holds what the
     filter put there; its × empties the field. A template change fills the
     new template's fields (`changeTemplate`). */
  const [prefill, setPrefill] = useAtom(draftPrefillAtom);
  const prefillOn = !!draft && !draft.locked && prefill?.id === focusedId;
  const fills = useMemo(
    () => (prefillOn && prefill ? resolveFills(store.get, prefill.corpus, profile.typeId, language, prefill.picks) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the store is stable
    [prefillOn, prefill?.picks, profile.typeId, language],
  );
  const connectionOfField = (property: string) => connectionDefs.find((d) => connectionFieldIds(d.key).includes(property));
  const heldFills = fills.filter((f) => {
    if (prefill?.dismissed.includes(f.property)) return false;
    const d = f.kind === "relationship" ? connectionOfField(f.property) : undefined;
    return fillHeld(f, fields.find((x) => x.id === f.property), d ? connectionIdsOf(d) : undefined);
  });
  const fillsRef = useRef<HTMLUListElement>(null);
  const clearFill = (fill: ResolvedFill, at: number) => {
    setPrefill((p) => (p && p.id === focusedId ? { ...p, dismissed: [...p.dismissed, fill.property] } : p));
    if (fill.kind === "relationship") {
      const d = connectionOfField(fill.property);
      if (d) setConnections((prev) => ({ ...prev, [d.key]: (prev[d.key] ?? d.entityIds).filter((id) => id !== fill.entityId) }));
    } else
      setFieldsByLang(
        (prev) =>
          Object.fromEntries(
            LANGUAGES.map((l) => [
              l,
              // Only the filter's value: a multiselect keeps what the reader
              // added beside it.
              prev[l].map((x) => (x.id === fill.property ? withoutFill(x, fill, fill.labels?.[l] ?? fill.text) : x)),
            ]),
          ) as Record<Language, MetadataField[]>,
      );
    // The chip that took its place, else the one before, else Title.
    window.setTimeout(() => {
      const left = fillsRef.current?.querySelectorAll<HTMLButtonElement>("button");
      const next = left?.length ? left[Math.min(at, left.length - 1)] : document.getElementById(inputId("title"));
      next?.focus({ preventScroll: true });
    }, 0);
  };

  /* ── Already in the library (drafts) ── After three characters, the
     entities of this template with the same title, folded or in another word
     order (`sameTitles`). It never blocks the Save. Quiet for a child draft
     whose title was offered as "New … anyway", while it is still that title. */
  const setPreview = useSetAtom(previewEntityIdAtom);
  const knownTitle = useAtomValue(draftKnownTitleAtom);
  const sameTitleEntities = useAtomValue(corpusEntitiesAtom(entityCorpusOf(focusedId)));
  const deferredTitle = useDeferredValue(title);
  const sameTitled = useMemo(() => {
    if (!draft) return [];
    if (knownTitle?.id === focusedId && foldLabel(knownTitle.title) === foldLabel(deferredTitle)) return [];
    return sameTitles(
      deferredTitle,
      sameTitleEntities.filter((e) => e.typeId === profile.typeId && e.id !== focusedId),
      (e) => e.title,
    );
  }, [draft, knownTitle, focusedId, deferredTitle, sameTitleEntities, profile.typeId]);

  /* ── Validation ──────────────────────────────────────────────────────────
     Errors block save; warnings allow it. The rules are the ones every
     creation path shares (utils/createRules.ts): Title and the properties the
     template marks Required, then each value by its type. Description is not
     required. A Required property of a type the form checks no value of (a
     connection, a country, a file list) is checked for being filled only.
     Checked on blur and save; a flagged field re-checks live so a fix clears
     it. */
  const template = templateMirror(entityCorpusOf(focusedId), templateId);
  const required = requiredNames(template);
  const scalarEditable = fields.filter(
    (f) => f.id !== "description" && f.type !== "country" && f.type !== "file-list",
  );
  /** The fields Save checks: the scalars, and a required country or file list. */
  const checked = fields.filter(
    (f) => f.id !== "description" && (f.type !== "country" && f.type !== "file-list" ? true : required.has(f.id)),
  );
  /** Connections the template requires, keyed as the form keys them. */
  const requiredConnections = connectionDefs.filter((d) => connectionFieldIds(d.key).some((id) => required.has(id)));
  const connectionIssue = (d: (typeof connectionDefs)[number], ids: string[]): ValidationIssue | null =>
    requiredConnections.includes(d) && ids.length === 0
      ? { severity: "error", message: `${d.title} is required by the ${template?.name ?? "entity's"} template.` }
      : null;
  /** The media editor validates its own value and reports here. A ref, so a
   *  save reads the result of the same keystroke, not the last render. Unset
   *  for an untouched value: stored data does not block a save. */
  const mediaIssues = useRef<Record<string, ValidationIssue | null>>({});
  const issueFor = (id: string, value: string): ValidationIssue | null => {
    if (id === "title") return validateValue("text", value, { required: true, label: titleLabel });
    const f = fields.find((x) => x.id === id);
    if (!f) return null;
    const own = f.type === "media" ? mediaIssues.current[id] : null;
    if (own) return own;
    const filled = hasValue({ ...f, value });
    // A missing required value names the rule that asks for it.
    if (required.has(id) && !filled && !value.trim())
      return { severity: "error", message: `${f.label} is required by the ${template?.name ?? "entity's"} template.` };
    const issue = fieldIssue(f, value, { required: required.has(id), filled });
    // The media editor checks its own value's form; only Required is ours.
    return f.type === "media" && issue?.severity !== "error" ? null : issue;
  };
  const [issues, setIssues] = useState<Record<string, ValidationIssue | null>>({});
  const [saveAttempted, setSaveAttempted] = useState(false);
  /* A language switch changes the Title value on screen, so clear its message;
     it re-flags on blur or save. */
  useEffect(() => {
    setIssues((prev) => (prev.title ? { ...prev, title: null } : prev));
  }, [language]);
  const flag = (id: string, value: string) =>
    setIssues((prev) => ({ ...prev, [id]: issueFor(id, value) }));
  /** Live re-check, but only for fields already carrying a message. */
  const reflag = (id: string, value: string) =>
    setIssues((prev) => (prev[id] ? { ...prev, [id]: issueFor(id, value) } : prev));
  const { errors: errorCount, warnings: warningCount } = countBySeverity(Object.values(issues));
  // EditSection's htmlFor uses the same `field-${id}` scheme; keep them aligned.
  // A new entity's form can be open over another edit form (the Create entity
  // modal over the entity it was asked from), so its ids take their own prefix.
  const idPrefix = draft ? "new-field-" : "field-";
  const inputId = (id: string) => `${idPrefix}${id}`;
  const msgId = (id: string) => `${idPrefix}${id}-msg`;
  const fieldAria = (id: string) => ({
    "aria-invalid": issues[id]?.severity === "error" || undefined,
    "aria-describedby": issues[id] ? msgId(id) : undefined,
  });

  /* ── Save lifecycle ── idle → saving → failed → retry, mocked at 800ms. A
     title containing "[fail]" always fails, to demo the failed state. Success
     unmounts the session (and its dirty registration) via onSave(); failure
     stays mounted and shows on the button, and a click re-validates and retries. */
  const [saveState, setSaveState] = useState<"idle" | "saving" | "failed">("idle");
  const saving = saveState === "saving";
  const aliveRef = useRef(true);
  // Set true on mount, not only false on unmount: StrictMode runs the cleanup
  // once before the real mount, and a cleanup-only guard leaves saves stuck.
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const handleSave = (then: "close" | "another" = "close") => {
    if (saving) return; // aria-disabled; the loader explains the ignored click
    const next: Record<string, ValidationIssue | null> = { title: issueFor("title", title) };
    for (const f of checked) next[f.id] = issueFor(f.id, f.value);
    for (const d of requiredConnections) next[d.key] = connectionIssue(d, connectionIdsOf(d));
    setIssues(next);
    const firstError = ["title", ...checked.map((f) => f.id), ...requiredConnections.map((d) => d.key)].find(
      (id) => next[id]?.severity === "error",
    );
    if (firstError) {
      setSaveAttempted(true);
      document.getElementById(inputId(firstError))?.focus();
      return;
    }
    setSaveState("saving");
    window.setTimeout(() => {
      if (!aliveRef.current) return;
      if (title.includes("[fail]")) setSaveState("failed");
      // The connections go with the values: a Required one is what completes
      // the entity.
      else if (then === "another" && draft?.onSaveAndNew) draft.onSaveAndNew({ titles, fieldsByLang, files: draftFiles, connections: connectionsByField() }, pinned);
      else onSave({ titles, fieldsByLang, connections: connectionsByField(), ...(draft ? { files: draftFiles } : {}) });
    }, 800);
  };
  const templateConfirm = (
      <ConfirmDialog
      open={!!pendingTemplate}
      title={`Change to ${getEntityType(pendingTemplate?.typeId ?? "")?.name ?? "this template"}?`}
      message={`${getEntityType(pendingTemplate?.typeId ?? "")?.name ?? "It"} has no ${
        pendingTemplate && pendingTemplate.labels.length === 1 ? "property" : "properties"
      } for ${pendingTemplate?.labels.join(", ")}, so ${
        pendingTemplate && pendingTemplate.labels.length === 1 ? "that value is" : "those values are"
      } dropped. The values both templates share are kept.`}
      confirmLabel="Change template"
      cancelLabel="Keep this template"
      onConfirm={() => {
        const t = pendingTemplate!.typeId;
        setPendingTemplate(null);
        changeTemplate(t);
      }}
      onCancel={() => setPendingTemplate(null)}
    />
  );
  /* An existing entity's form shows Template as a field. A draft's form does
     not: in the Create entity modal the header's title is the switch
     (`draft.templateSlot`), and a child locked by its relationship field has
     a plain title and one line here saying what set it. */
  const templateSection = !draft ? (
    <EditSection label="Template*">
      <TemplatePicker value={templateId} onChange={requestTemplate} />
      {/* The 16px row every other field keeps under its input for messages,
          so the gaps between fields come out even. */}
      <div aria-hidden className="h-4" />
      {templateConfirm}
    </EditSection>
  ) : (
    <>
      {draft.locked ? (
        <p data-part="template-note" className="text-xs text-ink-tertiary">
          {`Set by ${draft.locked.field}, which takes ${getEntityType(draft.locked.typeId)?.name ?? "this template"}\u00a0entities.`}
        </p>
      ) : !draft.templateRequest ? (
        // No header holds the switch (a host other than the modal): the field.
        <EditSection label="Template*">
          <TemplatePicker value={templateId} onChange={requestTemplate} />
          <p className="text-meta text-ink-tertiary">{TEMPLATE_SWITCH_NOTE}</p>
        </EditSection>
      ) : null}
      {templateConfirm}
    </>
  );
  /* The header's switch asks; the form answers, since it holds the values a
     change would drop. */
  const seenTemplateRequest = useRef(draft?.templateRequest?.nonce ?? 0);
  useEffect(() => {
    const r = draft?.templateRequest;
    if (!r || r.nonce === seenTemplateRequest.current) return;
    seenTemplateRequest.current = r.nonce;
    requestTemplate(r.typeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a request, read once
  }, [draft?.templateRequest?.nonce]);

  const saveBlocked = saveAttempted && errorCount > 0;
  /* ── Required left ── Title and the properties the template requires that
     hold no value yet, in form order. The bar counts them; a click on the
     count moves to the next one. */
  const missingIds = [
    ...(title.trim() ? [] : ["title"]),
    ...checked.filter((f) => required.has(f.id) && !hasValue(f)).map((f) => f.id),
    ...requiredConnections.filter((d) => connectionIdsOf(d).length === 0).map((d) => d.key),
  ];
  const nextMissing = useRef(0);
  const focusNextMissing = () => {
    if (!missingIds.length) return;
    const at = missingIds.indexOf((document.activeElement as HTMLElement | null)?.id.slice(idPrefix.length) ?? "");
    const id = missingIds[(at >= 0 ? at + 1 : nextMissing.current) % missingIds.length];
    nextMissing.current = (missingIds.indexOf(id) + 1) % missingIds.length;
    const el = document.getElementById(inputId(id));
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  /** Errors on values that are present: the line above the bar counts these
   *  only; a missing value is the counter's. */
  const invalidCount = Object.entries(issues).filter(([id, i]) => i?.severity === "error" && !missingIds.includes(id)).length;

  const updateField = (id: string, value: string) => {
    setFields((prev) =>
      // Description and Country render from fixed boxes whatever the template
      // holds, so a missing field is created on first write; mapping only
      // would silently drop every keystroke and every fill.
      prev.some((f) => f.id === id)
        ? prev.map((f) =>
            f.id !== id
              ? f
              : f.propertyType === "link"
                ? { ...f, ...withLink({ label: f.link?.label ?? "", url: value }) }
                : // A plain write over a list would leave its listed values
                  // stale: they go, and the record prints the new text.
                  { ...f, value, ...(f.displayValues ? { displayValues: undefined } : {}) },
          )
        : [...prev, { id, label: id === "description" ? "Description" : id, type: "multiline", value }],
    );
    reflag(id, value);
  };

  /** Write one field in one language (the translation rows). Creates the field
   *  if that language's seed lacks it, like `updateField`. */
  const updateFieldFor = (id: string, lang: Language, value: string, machine = false) => {
    setFieldsByLang((prev) => {
      const list = prev[lang];
      const label = fields.find((f) => f.id === id)?.label ?? id;
      const type = fields.find((f) => f.id === id)?.type ?? "text";
      return {
        ...prev,
        [lang]: list.some((f) => f.id === id)
          ? list.map((f) => (f.id === id ? { ...f, value } : f))
          : [...list, { id, label, type, value }],
      };
    });
    setMachineFields((prev) =>
      prev[id]?.[lang] === machine ? prev : { ...prev, [id]: { ...prev[id], [lang]: machine } },
    );
    if (lang === language) reflag(id, value);
  };
  /** A select / multiselect holds labels from a thesaurus, which are the same
   *  in every language (Uwazi stores the value's id and translates it at
   *  display), so a choice is written into every language's copy at once. */
  const setLabels = (id: string, byLang: Record<Language, string[]>, ids: (string | null)[]) =>
    setFieldsByLang(
      (prev) =>
        Object.fromEntries(
          LANGUAGES.map((l) => [l, prev[l].map((f) => (f.id === id ? withLabels(f, byLang[l], ids) : f))]),
        ) as Record<Language, MetadataField[]>,
    );
  /** Labels created from this form, tagged "New" in their list until it closes. */
  const [freshLabels, setFreshLabels] = useState<ReadonlySet<string>>(new Set(heldMarks?.freshLabels ?? []));
  const corpus = entityCorpusOf(focusedId);

  /** Every language's value for one field — what the translation rows show. */
  const valuesFor = (id: string) =>
    Object.fromEntries(
      LANGUAGES.map((l) => [l, fieldsByLang[l].find((f) => f.id === id)?.value ?? ""]),
    ) as Record<Language, string>;
  /** The seed's per-language values, so a mocked translation can return the
   *  real one. Not `valuesFor`, which holds what the user typed. */
  const authoredFor = (id: string) =>
    Object.fromEntries(
      LANGUAGES.map((l) => [l, initialFieldsByLang[l].find((f) => f.id === id)?.value]).filter(
        ([, v]) => v,
      ),
    ) as Partial<Record<Language, string>>;

  /* ── Click-to-fill ────────────────────────────────────────────────────────
     Focus arms a field; the arm is latched (atoms/fillTarget) because finding
     the value means leaving the field. The document viewer and the entity
     preview send requests addressed by field id. */
  const [rawFillTarget, setFillTarget] = useAtom(fillTargetAtom);
  const [fillRequest, sendFill] = useAtom(fillRequestAtom);
  const bodyRef = useRef<HTMLDivElement>(null);
  /** The arm, only if this session owns it. Read this, never the atom: the
   *  other mounted form edits the same entity and has rows with the same ids. */
  const fillTarget = rawFillTarget?.sessionId === sessionId ? rawFillTarget : null;

  // Disarm on unmount, or the next session would listen for a field nobody
  // focused. Only this session's arm: closing the drawer must not disarm the main view.
  useEffect(
    () => () => setFillTarget((prev) => (prev?.sessionId === sessionId ? null : prev)),
    [setFillTarget, sessionId],
  );

  const splitPane = useLibraryPane();
  // Escape disarms, on the window since focus is usually in another pane. Skipped
  // inside a dialog, so closing the source preview doesn't also disarm. Bound only
  // while armed.
  useEffect(() => {
    if (!fillTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.activeElement?.closest('[role="dialog"]')) return;
      // In Split, only the pane the key is in disarms its own field.
      if (!paneOwnsEvent(splitPane, e)) return;
      setFillTarget(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fillTarget, setFillTarget, splitPane]);

  // Apply a request, then clear it. The field is usually out of view, so it
  // scrolls into view and flashes to show where the value landed.
  useEffect(() => {
    // Only the session that armed the field writes; both forms see the atom.
    if (!fillRequest || fillRequest.sessionId !== sessionId) return;
    const { fieldId, value } = fillRequest;
    if (fieldId === "title") setTitle(value);
    else updateField(fieldId, value);
    sendFill(null);
    if (beside) armNextMissing(fieldId);
    const el = bodyRef.current?.querySelector<HTMLElement>(`[data-fill-id="${CSS.escape(fieldId)}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    // The flash ends itself: `sendFill(null)` re-runs this effect, which would
    // cancel a timeout returned from here.
    flashElement(el);
    // Watch object identity (`nonce`), so the same text filled twice fires twice.
  }, [fillRequest, sendFill, sessionId]);

  /** The input skin. An armed field keeps the focus ring while blurred, so the
   *  user can see which field is waiting for a value. No new selected colour. */
  const fieldClass = (fieldId: string, extra = "") =>
    `w-full px-3 py-2 text-sm text-ink bg-paper rounded-md border transition-shadow
     focus:outline-none focus:ring-2 focus:ring-carbon/20 focus:border-carbon/40 ${
       fillTarget?.fieldId === fieldId
         ? "ring-2 ring-carbon/20 border-carbon/40"
         : issueBorderClass(issues[fieldId])
     } ${extra}`;

  /** Focus arms; blur does nothing. Click arms too: after Escape the field
   *  still has focus, and a click is the way to re-arm it. */
  const arm = (fieldId: string, label: string) => () =>
    setFillTarget({ sessionId, fieldId, label });
  /* A new entity's form listens only while its document is beside it: with
     nothing to select from, a field that says it is listening is wrong (UX
     audit M17). */
  const canArm = !draft || !!draft.beside;
  // The document went (its PDF was removed): a field still listening has
  // nothing left to listen to.
  useEffect(() => {
    if (!canArm && fillTarget?.sessionId === sessionId) setFillTarget(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on the pane going
  }, [canArm]);
  const armProps = (fieldId: string, label: string) =>
    canArm
      ? {
          onFocus: arm(fieldId, label),
          onClick: arm(fieldId, label),
        }
      : {};

  /* ── Typed editors (step M4) ── A property type with its own value shape
     (numeric, date lists and ranges, link, place, generated id, image) gets
     its editor from TypedFieldEditors. Its value is the same in every
     language, so a change is written into each language's copy, as a
     thesaurus choice is. */
  const isTyped = (f: MetadataField) =>
    !!f.propertyType &&
    ["numeric", "generatedid", "multidate", "daterange", "multidaterange", "link", "geolocation", "image"].includes(
      f.propertyType,
    );
  /* In the two-column flow a value that is one short line takes one column:
     a short text, a date, a number, a link, a generated id. A select does
     too (`ThesaurusFieldEditor`). Long text, lists of values, a place, an
     image, media and relationship fields span both. */
  const takesHalf = (f: MetadataField) =>
    f.propertyType
      ? ["numeric", "link", "generatedid", "date", "text"].includes(f.propertyType)
      : f.type === "text" || f.type === "date";
  const updateTyped = (id: string, patch: Partial<MetadataField>) => {
    setFieldsByLang(
      (prev) =>
        Object.fromEntries(
          LANGUAGES.map((l) => [
            l,
            prev[l].some((f) => f.id === id)
              ? prev[l].map((f) => (f.id === id ? { ...f, ...patch } : f))
              : [...prev[l], { ...(fields.find((f) => f.id === id) as MetadataField), ...patch }],
          ]),
        ) as Record<Language, MetadataField[]>,
    );
    if (patch.value !== undefined) reflag(id, patch.value);
  };
  const imageFiles = (profile.files ?? [])
    .filter((f) => f.type === "image" && f.url)
    .map((f) => ({ id: f.id, name: f.name, url: f.url! }));
  const typedEditor = (field: MetadataField) =>
    isTyped(field) ? (
      <TypedFieldEditor
        field={field}
        inputId={inputId(field.id)}
        onPatch={(patch) => updateTyped(field.id, patch)}
        inputClass={fieldClass(field.id)}
        armProps={armsOnFocus(field) ? armProps(field.id, field.label) : undefined}
        aria={fieldAria(field.id)}
        onBlur={(v) => flag(field.id, v)}
        images={imageFiles}
      />
    ) : null;


  /* Fields below Description in template order, as the read record uses, so
     edit mode does not reorder them. Title, Template and Description keep fixed
     controls above. Controls the template doesn't declare go last (Geolocation
     always; Country when there is no `country` field). A multi-inheritance group
     renders once, at its first member's position. */
  type EditUnit =
    | { kind: "country" }
    | { kind: "geolocation" }
    | { kind: "scalar"; field: MetadataField }
    | { kind: "files"; field: MetadataField }
    | { kind: "connection"; def: (typeof connectionDefs)[number] }
    | { kind: "derived-group"; group: (typeof readOnlyRel.groups)[number] }
    | { kind: "derived-single"; field: RelationshipMetadataField };
  const editableGroupKeys = new Set(groups.map((g) => g.connectionKey));
  const derivedGroupByKey = new Map(readOnlyRel.groups.map((g) => [g.connectionKey, g]));
  const placedUnits = new Set<string>();
  const editUnits: EditUnit[] = [];
  for (const f of profile.metadata[language]) {
    if (f.type === "relationship") {
      if (f.readOnly) {
        const group = f.connectionKey ? derivedGroupByKey.get(f.connectionKey) : undefined;
        const key = group ? `derived:${group.connectionKey}` : f.id;
        if (placedUnits.has(key)) continue;
        placedUnits.add(key);
        editUnits.push(group ? { kind: "derived-group", group } : { kind: "derived-single", field: f });
      } else {
        const key = f.connectionKey && editableGroupKeys.has(f.connectionKey) ? f.connectionKey : f.id;
        const def = connectionDefs.find((d) => d.key === key);
        if (!def || placedUnits.has(key)) continue;
        placedUnits.add(key);
        editUnits.push({ kind: "connection", def });
      }
      continue;
    }
    if (f.id === "description") continue;
    // A legacy `country` field (name and flag) keeps its picker; a template's
    // country property is a select on the Countries thesaurus (decision S3) and
    // is edited like any select.
    if (f.type === "country") {
      editUnits.push({ kind: "country" });
      continue;
    }
    // The form's own copy of the field: it holds the edited value.
    const field = fields.find((x) => x.id === f.id);
    if (!field) continue;
    editUnits.push({ kind: field.type === "file-list" ? "files" : "scalar", field });
  }
  if (!editUnits.some((u) => u.kind === "country") && !fields.some((f) => f.id === "country"))
    editUnits.push({ kind: "country" });
  // The fixed place box stands in only where the template declares no place.
  if (!fields.some((f) => f.propertyType === "geolocation")) editUnits.push({ kind: "geolocation" });

  /* ── Copy From ────────────────────────────────────────────────────────────
     The picker chooses the source and properties; the ticked set lands in this
     form's state. Nothing is saved until Save; Cancel discards it. Kept out of
     atoms so no closure outlives the form. */
  const [pickerOpen, setPickerOpen] = useState(false);
  /** unit key → the entity it was copied from. Survives until the edit ends. */
  const [copiedFrom, setCopiedFrom] = useState<Record<string, string>>({});
  const target = getEntity(focusedId);

  /** The plan's matches, reduced to what this form can apply and show.
   *  `plan.matches` is schema-level; a unit here is either a scalar with a
   *  controlled editor (not `country`, whose picker isn't bound to this state,
   *  nor `file-list`, whose inputs are uncontrolled) or a connection keyed by
   *  its def, so sibling columns over one `connectionKey` count as one.
   *  Everything else is returned as `unstageable`. */
  const copyUnitsFor = (plan: CopyPlan) => {
    const matches = plan.matches;
    const units: CopyUnit[] = [];
    const byKey = new Map<string, CopyUnit>();
    const unstageable: CopyMatch[] = [];
    for (const m of matches) {
      if (m.copies === "connection") {
        // Singles are keyed by field id, groups by their shared key.
        const def =
          connectionDefs.find((d) => d.key === m.id) ??
          connectionDefs.find((d) => d.columns.some((c) => c.fieldId === m.id));
        if (!def) {
          unstageable.push(m);
          continue;
        }
        const open = byKey.get(def.key);
        if (open) {
          open.matches.push(m);
          continue;
        }
        const unit: CopyUnit = {
          key: def.key,
          kind: "connection",
          label: def.title,
          row: m,
          matches: [m],
        };
        byKey.set(def.key, unit);
        units.push(unit);
        continue;
      }
      const field = fields.find((f) => f.id === m.id);
      if (!field || field.type === "country" || field.type === "file-list") {
        unstageable.push(m);
        continue;
      }
      const unit: CopyUnit = { key: m.id, kind: "value", label: m.label, row: m, matches: [m] };
      byKey.set(m.id, unit);
      units.push(unit);
    }
    return { units, unstageable };
  };

  /** Write the ticked units into form state and record each one's source. */
  const applyCopy = (source: Entity, taking: CopyUnit[]) => {
    setFields((prev) =>
      prev.map((f) => {
        const u = taking.find((x) => x.kind === "value" && x.key === f.id);
        if (!u) return f;
        // A multiselect copies its set (labels and ids); splitting the display
        // string on ", " would break a label that contains one.
        return f.type === "multiselect"
          ? withLabels(f, u.row.sourceValues ?? [], u.row.sourceValueIds)
          : { ...f, ...u.row.sourceTyped, value: u.row.sourceValue ?? "" };
      }),
    );
    // A typed value is the same in every language: it lands in each copy.
    for (const u of taking)
      if (u.kind === "value" && isTyped(fields.find((f) => f.id === u.key) ?? ({} as MetadataField)))
        updateTyped(u.key, { ...u.row.sourceTyped, value: u.row.sourceValue ?? "" });
    setConnections((prev) => {
      const next = { ...prev };
      for (const u of taking) {
        if (u.kind === "connection") next[u.key] = u.row.sourceConnectedEntityIds ?? [];
      }
      return next;
    });
    setCopiedFrom((prev) => ({
      ...prev,
      ...Object.fromEntries(taking.map((u) => [u.key, source.id])),
    }));
    setPickerOpen(false);
  };

  /* After the first copy every field mounts its provenance slot, so later
     copies don't shift the form (PATTERNS §3). */
  const copyActive = Object.keys(copiedFrom).length > 0;

  const phone = useAtomValue(breakpointAtom) === "mobile";
  const touch = phone ? "touch-target" : "";
  const beside = !!draft?.beside;
  const [touchedId, setTouched] = useAtom(draftTouchedAtom);
  /* ── Dirty guard ── registered while mounted, so navigation asks to confirm
     while anything differs from the opening values. Save and Cancel unmount
     the session, which unregisters it. */
  // Values changed since the form opened: each language's title and fields,
  // and each connection. The guard says how many would be lost.
  const changedValues =
    LANGUAGES.filter((l) => titles[l] !== initialTitles[l]).length +
    LANGUAGES.reduce(
      (n, l) =>
        n +
        fieldsByLang[l].filter((f) => f.value !== initialFieldsByLang[l].find((i) => i.id === f.id)?.value).length,
      0,
    ) +
    connectionDefs.filter((d) => {
      const ids = connections[d.key];
      return ids !== undefined && ids.join("|") !== d.entityIds.join("|");
    }).length;
  const dirty =
    changedValues > 0 ||
    copyActive ||
    draftFiles.length > 0 ||
    // A draft that mounted again (another template, a child draft's return)
    // with changes: this form was seeded from them, so it cannot tell on its own.
    (!!draft && touchedId === focusedId);
  /** A draft's guard names what goes: the new entity, how many values it
   *  holds and which files. An untouched draft closes without asking. */
  // An edit names the record as saved and how many values go (UX audit M1).
  const discardPrompt = draft ? discardNewEntityPrompt(template?.name) : discardChangesPrompt(initialTitles[language]);
  // Entities already saved from this draft's relationship fields outlive it.
  const savedChildren = useAtomValue(draftSavedChildrenAtom)[focusedId];
  const discardMessage = draft
    ? [
        discardNewEntityMessage({
          templateName: template?.name,
          title,
          values: (title.trim() ? 1 : 0) + scalarEditable.filter((f) => hasValue(f)).length + (fields.some((f) => f.id === "description" && hasValue(f)) ? 1 : 0),
          files: orderDraftFiles(draftFiles).map((f) => f.file.name),
        }),
        savedChildrenNote((savedChildren ?? []).map((c) => c.title)),
      ]
        .filter(Boolean)
        .join(" ")
    : discardChangesMessage(changedValues);
  useRegisterDirtyForm(sessionId, dirtyLabel, dirty, discardPrompt, discardMessage, draft ? focusedId : undefined, focusedId);
  /* The List's "Edit in form": the form opens on this entity, focused on one
     field's control (its first, for a field drawn as several). Read once per
     request; a field the form does not draw focuses nothing. */
  const [focusRequest, setFocusRequest] = useAtom(focusMetadataFieldAtom);
  useEffect(() => {
    if (!focusRequest?.edit || focusRequest.entityId !== focusedId) return;
    const id = inputId(focusRequest.fieldKey);
    const frame = requestAnimationFrame(() => {
      setFocusRequest(null);
      const el = document.getElementById(id) ?? document.querySelector<HTMLElement>(`[id^="${CSS.escape(id)}-"]`);
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `inputId` is a pure prefix
  }, [focusRequest, focusedId, setFocusRequest]);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const cancel = () => {
    if (saving) return;
    // A draft with anything in it asks first; an edit's Cancel discards as
    // it always has.
    if (draft && dirty) setConfirmCancel(true);
    else onCancel();
  };

  /* ── Layers ── The Create entity modal sends Escape, its breadcrumb and
     its rail here, so they ask what this form's Cancel asks. */
  const [cancelRequest, setCancelRequest] = useAtom(draftCancelRequestAtom);
  const handledCancel = useRef(0);
  useEffect(() => {
    if (!cancelRequest || !draft || cancelRequest.id !== focusedId || handledCancel.current === cancelRequest.nonce) return;
    handledCancel.current = cancelRequest.nonce;
    setCancelRequest(null);
    cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a request, read once
  }, [cancelRequest]);

  /* A relationship field's "New <template> “title”" opens a child draft in
     the Create entity modal. A draft is put aside with what this form holds
     (`openChildDraftAtom`) and mounts again when the child ends; an existing
     entity's form stays mounted under the modal. Either way the child comes
     back as a value (`draftLinkRequestAtom`): the field takes the focus and,
     when the child was saved, the new entity. */
  const openChildDraft = useSetAtom(openChildDraftAtom);
  const createInField = (d: (typeof connectionDefs)[number], typedTitle: string, known = false) => {
    const total = 1 + checked.filter((f) => required.has(f.id)).length + requiredConnections.length;
    openChildDraft({
      parent: {
        kind: draft ? "draft" : "entity",
        id: focusedId,
        typeId: profile.typeId,
        title: title.trim(),
        waiting: { key: d.key, label: d.title, sessionId, typeId: d.targetTypeId },
        required: { total, filled: total - missingIds.length },
        ...(draft ? { discardMessage } : {}),
      },
      held: draft
        ? { fieldsByLang, titles, connections: connectionsByField(), dirty, marks: { machineTitles, machineFields, freshLabels: [...freshLabels] } }
        : undefined,
      child: { typeId: d.targetTypeId, title: typedTitle, corpus, known },
    });
  };
  const [linkRequest, setLinkRequest] = useAtom(draftLinkRequestAtom);
  const handledLink = useRef(0);
  useEffect(() => {
    if (!linkRequest || linkRequest.sessionId !== sessionId || linkRequest.parentId !== focusedId) return;
    if (handledLink.current === linkRequest.nonce) return;
    handledLink.current = linkRequest.nonce;
    const { key, entityId } = linkRequest;
    setLinkRequest(null);
    const def = connectionDefs.find((x) => x.key === key);
    const made = entityId ? getEntity(entityId) : undefined;
    if (made && def && made.typeId !== def.targetTypeId) {
      // The child's template is locked to the field's, so this is a guard:
      // an entity of another template is never added to the field.
      notify(
        `${made.title || "The new entity"} was not added to ${def.title}, which takes ${getEntityType(def.targetTypeId)?.name ?? "another template"}\u00a0entities`,
        "error",
      );
    } else if (entityId && def) {
      setConnections((prev) => {
        const ids = prev[key] ?? def.entityIds;
        return ids.includes(entityId) ? prev : { ...prev, [key]: [...ids, entityId] };
      });
      setIssues((prev) => (prev[key] ? { ...prev, [key]: null } : prev));
    }
    // After the modal's focus trap has given the focus back.
    // No cleanup: the request is handled once, and StrictMode's second run
    // of this effect would cancel the only timer.
    window.setTimeout(() => {
      const el = document.getElementById(inputId(key));
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: "center" });
    }, 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a request, read once
  }, [linkRequest]);

  /* An entity this form links stopped existing (the Undo of its creation):
     it leaves every relationship field here, saved or not. */
  const unlinkRequest = useAtomValue(draftUnlinkRequestAtom);
  const handledUnlink = useRef(unlinkRequest?.nonce ?? 0);
  useEffect(() => {
    if (!unlinkRequest || handledUnlink.current === unlinkRequest.nonce) return;
    handledUnlink.current = unlinkRequest.nonce;
    const gone = new Set(unlinkRequest.ids);
    setConnections((prev) => {
      let changed = false;
      const next: typeof prev = { ...prev };
      for (const d of connectionDefs) {
        const ids = prev[d.key] ?? d.entityIds;
        if (!ids.some((id) => gone.has(id))) continue;
        next[d.key] = ids.filter((id) => !gone.has(id));
        changed = true;
      }
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a request, read once
  }, [unlinkRequest]);

  /* Beside the document, click-to-fill is armed on arrival: the first empty
     required field that takes a passage (dates and thesaurus values do not).
     After a fill the next one arms, so a run of fields is select, click,
     select, click. */
  const armable = (f: MetadataField) =>
    f.type !== "date" && f.type !== "select" && f.type !== "multiselect" && f.type !== "media" && (!isTyped(f) || armsOnFocus(f));
  const armNextMissing = (skip?: string) => {
    const next =
      !title.trim() && skip !== "title"
        ? { fieldId: "title", label: titleLabel }
        : scalarEditable
            .filter((f) => f.id !== skip && required.has(f.id) && !hasValue(f) && armable(f))
            .map((f) => ({ fieldId: f.id, label: f.label }))[0];
    if (!next) return;
    setFillTarget({ sessionId, ...next });
    // The armed field is the one being worked on: it comes into view.
    requestAnimationFrame(() => document.getElementById(inputId(next.fieldId))?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  };
  useEffect(() => {
    if (beside) armNextMissing();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on arrival only
  }, [beside]);

  /* ── Auto-translate, for the form ── */
  const [translateNonce, setTranslateNonce] = useState(0);
  const needsTranslation = (v: Partial<Record<Language, string>>) =>
    !!v[language]?.trim() && LANGUAGES.some((l) => l !== language && !v[l]?.trim());
  /** The fields a run would fill, in the order the form draws them. */
  const translatableIds = [
    ...(needsTranslation(titles) ? ["title"] : []),
    ...(needsTranslation(valuesFor("description")) ? ["description"] : []),
    ...editUnits.flatMap((u) =>
      u.kind === "scalar" && !isTyped(u.field) && (u.field.type === "text" || u.field.type === "multiline") && needsTranslation(valuesFor(u.field.id))
        ? [u.field.id]
        : [],
    ),
  ];
  const translatable = translatableIds.length > 0;

  /* ── Outline ── the form's fields in the order they are drawn (see
     `FormOutline`). Inherited groups are not listed: they are not filled here. */
  const outlineItems: OutlineItem[] = [
    { id: "title", label: titleLabel, required: true, filled: !!title.trim() },
    ...(draft ? [{ id: "files", label: "Files", required: false, filled: draftFiles.length > 0 }] : []),
    { id: "description", label: "Description", required: required.has("description"), filled: fields.some((f) => f.id === "description" && hasValue(f)) },
    ...editUnits.flatMap((u): OutlineItem[] =>
      u.kind === "connection"
        ? [{ id: u.def.key, label: u.def.title, required: requiredConnections.includes(u.def), filled: (connections[u.def.key] ?? u.def.entityIds).length > 0 }]
        : u.kind === "scalar" || u.kind === "files"
          ? [{ id: u.field.id, label: u.field.label, required: required.has(u.field.id), filled: u.kind === "files" ? !!u.field.items?.length : hasValue(u.field) }]
          : [],
    ),
  ];
  const jumpTo = (id: string) => {
    const lane = bodyRef.current;
    if (!lane) return;
    const input = document.getElementById(inputId(id));
    const section = lane.querySelector<HTMLElement>(`[data-outline="${CSS.escape(id)}"]`) ?? input?.closest<HTMLElement>(".pin-host") ?? input;
    if (!section) return;
    section.scrollIntoView({ block: "center" });
    /* The field itself: its input, or the first control of its widget (a
       picker's search, the first checkbox). Never a control of the label
       row (languages, Add icon, the pin). */
    const control = 'textarea, input:not([type=hidden]), select, button, [tabindex]:not([tabindex="-1"])';
    const usable = (el: HTMLElement) => !el.closest('[data-part="label-row"]') && !el.matches(":disabled");
    const target =
      input && input.matches(control) && usable(input)
        ? input
        : [...(input ?? section).querySelectorAll<HTMLElement>(control)].find(usable) ??
          [...section.querySelectorAll<HTMLElement>(control)].find(usable);
    target?.focus({ preventScroll: true });
  };

  /* ── Shortcuts ── inside the form: Cmd/Ctrl+Enter saves, and on a draft
     Cmd/Ctrl+Shift+Enter saves and opens the next one. No key outside it. */
  const barRef = useRef<HTMLDivElement>(null);
  const saveRef = useRef(handleSave);
  saveRef.current = handleSave;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || e.altKey) return;
      const at = e.target as Node | null;
      if (!at || !(bodyRef.current?.contains(at) || barRef.current?.contains(at))) return;
      e.preventDefault();
      saveRef.current(e.shiftKey && draft ? "another" : "close");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [draft]);

  return (
    <>
      {pickerOpen && target && (
        <CopyFromPicker
          target={target}
          resolveUnits={copyUnitsFor}
          onCopy={applyCopy}
          onClose={() => setPickerOpen(false)}
        />
      )}
      <div
        ref={bodyRef}
        /* A `bleed` scroll lane; the fields sit on the host's gutter. */
        className={`bleed flex-1 overflow-auto body-top pb-8 ${draft?.measure ? "@container/form" : "space-y-1"}`}
        /* The form sits 0.75rem inside the pane's gutter and below the tab
           strip's usual body gap, so it does not run to the pane edge or sit on
           the tabs (huridocs/uwazi#10107). Inline, so it wins over `bleed` and
           `body-top`. */
        style={{
          paddingInline: "calc(var(--gutter, 0px) + 0.75rem)",
          paddingTop: "calc(var(--body-top, var(--spacing-stack)) + 0.75rem)",
        }}
      >
       <FormMeasure on={!!draft?.measure} outline={draft?.measure ? <FormOutline items={outlineItems} onJump={jumpTo} /> : null}>
        {/* A draft asks for its template first: it decides the fields. */}
        {draft && templateSection}

        {/* What the Library's filters filled: one line at a fixed height, kept
            across template changes, there only when the filters fill a field
            of one of the collection's templates. */}
        {prefillOn && (
          <div
            data-part="filled-from-filters"
            aria-hidden={heldFills.length ? undefined : true}
            className="h-7 flex items-center gap-1.5 min-w-0 overflow-x-auto no-scrollbar whitespace-nowrap"
          >
            {heldFills.length > 0 && (
              <>
                {/* A phone's line keeps the room for the chips. */}
                <span id={`${idPrefix}filled-from-filters`} className="shrink-0 text-xs text-ink-tertiary">
                  <span className="@[30rem]/form:hidden">From filters:</span>
                  <span className="hidden @[30rem]/form:inline">Filled from your filters:</span>
                </span>
                <ul ref={fillsRef} aria-labelledby={`${idPrefix}filled-from-filters`} className="flex items-center gap-1.5">
                  {heldFills.map((f, i) => {
                    const text = f.kind === "relationship" ? f.text : (f.labels?.[language] ?? f.text);
                    return (
                      <li
                        key={f.property}
                        data-part="filter-fill"
                        className="shrink-0 inline-flex items-center gap-1 h-6 ps-2 pe-0.5 rounded-md bg-vellum text-meta font-medium"
                      >
                        <span className="text-ink-tertiary">{f.label}</span>
                        <span className="text-ink">{text}</span>
                        <button
                          type="button"
                          onClick={() => clearFill(f, i)}
                          aria-label={`Remove ${f.label} ${text}, filled from your filters`}
                          title={`Empty ${f.label}`}
                          className={`w-5 h-5 inline-flex items-center justify-center rounded-md text-ink-tertiary hover:text-ink hover:bg-warm transition-colors cursor-pointer
                            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-carbon/40 ${touch}`}
                        >
                          <X size={12} aria-hidden />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        )}

        {/* Title */}
        <EditSection
          outline="title"
          label={`${titleLabel}*`}
          htmlFor={inputId("title")}
          listening={fillTarget?.fieldId === "title"}
          onStopListening={() => setFillTarget(null)}
          chip={
            titleFromKey && (
              <span
                data-part="from-filename"
                className="inline-flex items-center h-4 px-1.5 rounded-md bg-carbon-tint text-carbon-label text-meta font-medium leading-none whitespace-nowrap"
              >
                from filename
              </span>
            )
          }
          action={
            !iconShown && (
              <button
                onClick={() => setIconOpen(true)}
                className="text-meta font-medium text-ink-tertiary hover:text-ink-secondary transition-colors cursor-pointer"
              >
                Add icon
              </button>
            )
          }
        >
          <textarea
            id={inputId("title")}
            data-fill-id="title"
            value={title}
            {...armProps("title", titleLabel)}
            onChange={(e) => {
              setTitle(e.target.value);
              reflag("title", e.target.value);
            }}
            onBlur={(e) => flag("title", e.currentTarget.value)}
            {...fieldAria("title")}
            rows={2}
            className={fieldClass("title", "resize-none")}
          />
          {/* The other languages. Always mounted, so only opening it moves the
              section below. It also holds the validation line (`messageSlot`),
              so the field reserves one line, not two. */}
          <MultiLanguageField
            messageSlot={
              <>
                <FieldMessage id={msgId("title")} issue={issues.title} />
                {/* A draft's "Already in the library", in the line the
                    message reserves: a title that is required and empty has
                    nothing to match. */}
                {draft && (
                  <span role="status" data-part="same-title" className="flex items-center gap-1 min-w-0 text-meta leading-4 text-ink-tertiary">
                    {!issues.title && sameTitled.length > 0 && (
                      <>
                        <span className="shrink-0">Already in the library:</span>
                        <span className="min-w-0 truncate font-medium text-ink-secondary">{sameTitled[0].title}</span>
                        <span aria-hidden className="shrink-0 text-ink-muted">·</span>
                        <button
                          type="button"
                          data-part="open-same-title"
                          onClick={() => setPreview(sameTitled[0].id)}
                          aria-label={`Open ${sameTitled[0].title}`}
                          className={`shrink-0 font-medium text-ink-secondary hover:text-ink hover:underline underline-offset-2 rounded-xs cursor-pointer
                            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-carbon/40 ${touch}`}
                        >
                          Open
                        </button>
                        {sameTitled.length > 1 && <span className="shrink-0 tabular-nums">+{(sameTitled.length - 1).toLocaleString()} more</span>}
                      </>
                    )}
                  </span>
                )}
              </>
            }
            hasMessage={!!issues.title}
            label={titleLabel}
            idPrefix={inputId("title")}
            languages={LANGUAGES}
            chip
            translateNonce={translateNonce}
            current={language}
            values={titles}
            machine={machineTitles}
            onChange={setTitleFor}
            authored={authoredTitles}
          />
        </EditSection>

        {/* Shown on demand (`iconShown`). Clear removes the icon and closes the
            section, so no empty picker stays open. */}
        {iconShown && (
          <EditSection label="Icon">
            <button
              onClick={() => notify("Icon picker isn't available in the prototype")}
              className={`w-full px-3 py-2 text-sm ${icon ? "text-ink" : "text-ink-muted"} bg-paper border border-border rounded-md text-left`}
            >
              {icon ?? "Select icon…"}
            </button>
            <div className="flex items-center justify-between mt-2">
              <Checkbox checked={showIcon} onChange={setShowIcon} label="Show icon" />
              <button
                onClick={() => {
                  setIcon(null);
                  setIconOpen(false);
                }}
                className="text-xs text-ink-tertiary hover:text-ink-secondary cursor-pointer"
              >
                Clear
              </button>
            </div>
          </EditSection>
        )}

        {/* A new entity's files, under its title: a PDF proposes the title.
            An existing entity manages its files on its Files tab. */}
        {draft && (
          <EditSection label="Files" outline="files">
            <DraftFilesSection
              files={draftFiles}
              onChange={setDraftFiles}
              onChanged={proposeTitle}
              dropHost={draft.dropHost ?? bodyRef}
              touch={phone}
            />
          </EditSection>
        )}

        {/* Template: the type's square dot carries its colour; the name is ink,
            as in every template picker. */}
        {!draft && templateSection}

        {/* Description */}
        <EditSection
          outline="description"
          label="Description"
          htmlFor={inputId("description")}
          listening={fillTarget?.fieldId === "description"}
          onStopListening={() => setFillTarget(null)}
        >
          <textarea
            id={inputId("description")}
            data-fill-id="description"
            value={fields.find((f) => f.id === "description")?.value ?? ""}
            {...armProps("description", "Description")}
            onChange={(e) => updateField("description", e.target.value)}
            onBlur={(e) => flag("description", e.currentTarget.value)}
            {...fieldAria("description")}
            rows={6}
            className={fieldClass("description", "resize-y")}
          />
          <MultiLanguageField
            messageSlot={<FieldMessage id={msgId("description")} issue={issues.description} />}
            hasMessage={!!issues.description}
            label="Description"
            idPrefix={inputId("description")}
            languages={LANGUAGES}
            chip
            translateNonce={translateNonce}
            current={language}
            values={valuesFor("description")}
            machine={machineFields["description"] ?? {}}
            onChange={(lang, value, machine) => updateFieldFor("description", lang, value, machine)}
            authored={authoredFor("description")}
            multiline
          />
          {/* Description is outside the `editUnits` loop, so it renders its own slot. */}
          <CopyFieldSlot
            active={copyActive}
            sourceId={copiedFrom["description"]}
          />
        </EditSection>

        {/* Every other field in template order (see `editUnits`): scalar
            editors (date / link / text / multiline), file-list item editors,
            connection editors, and derived connections as read-only cards. */}
        {editUnits.map((unit) => {
          if (unit.kind === "country") {
            return (
              <EditSection key="control:country" label="Country" outline="control:country">
                <CountryPicker />
              </EditSection>
            );
          }
          if (unit.kind === "geolocation") {
            return (
              <EditSection key="control:geolocation" label="Geolocation" outline="control:geolocation">
                <div className="h-40 bg-warm rounded-md flex items-center justify-center overflow-hidden">
                  <span className="text-xs text-ink-tertiary">Map preview</span>
                </div>
                {/* Stacks in the drawer: side by side, each box is narrower than its value. */}
                <div className={`gap-2 mt-2 ${compact ? "flex flex-col" : "flex items-center"}`}>
                  <EditInput label="Latitude" value="" placeholder="Value" />
                  <EditInput label="Longitude" value="" placeholder="Value" />
                </div>
              </EditSection>
            );
          }
          if (unit.kind === "connection") {
            const d = unit.def;
            return (
              <div key={`connection:${d.key}`} className="space-y-1.5">
                <RelationshipFieldEditor
                  title={requiredLabel(d.title, requiredConnections.includes(d))}
                  relationLabel={d.relationLabel}
                  targetTypeId={d.targetTypeId}
                  columns={d.columns}
                  entityIds={connections[d.key] ?? d.entityIds}
                  inputId={inputId(d.key)}
                  describedBy={issues[d.key] ? msgId(d.key) : undefined}
                  onCreate={(typed, anyway) => createInField(d, typed, anyway)}
                  onChange={(ids) => {
                    setConnections((prev) => ({ ...prev, [d.key]: ids }));
                    setIssues((prev) => (prev[d.key] ? { ...prev, [d.key]: connectionIssue(d, ids) } : prev));
                  }}
                />
                {requiredConnections.includes(d) && <FieldMessage id={msgId(d.key)} issue={issues[d.key]} />}
                {/* A copy replaces the connection set, so it shows its source.
                    One row per connection, not per inherited column. */}
                <CopyFieldSlot
                  active={copyActive}
                  sourceId={copiedFrom[d.key]}
                />
              </div>
            );
          }
          // Derived / chain-traversed connections are not edited inline (managed
          // via the relationship graph), so they keep their read cards here.
          if (unit.kind === "derived-group") {
            return <ConnectionGroupCard key={`derived:${unit.group.connectionKey}`} group={unit.group} />;
          }
          if (unit.kind === "derived-single") {
            return <RelationshipFieldCard key={unit.field.id} field={unit.field} span="full" />;
          }
          if (unit.kind === "files") {
            const field = unit.field;
            return (
              <EditSection key={field.id} label={field.label}>
                {field.items?.map((item, i) => (
                  <div key={i} className="space-y-1">
                    {item.label && (
                      <span className="text-xs text-ink-tertiary">{item.label}</span>
                    )}
                    <input
                      type="text"
                      defaultValue={item.value}
                      className="w-full px-3 py-2 text-sm text-ink bg-paper border border-border rounded-md
                        focus:outline-none focus:ring-2 focus:ring-carbon/20 focus:border-carbon/40"
                    />
                  </div>
                ))}
              </EditSection>
            );
          }
          const field = unit.field;
          if (field.type === "select" || field.type === "multiselect") {
            return (
              <ThesaurusFieldEditor
                key={field.id}
                field={field}
                corpus={corpus}
                typeId={profile.typeId}
                language={language}
                fresh={freshLabels}
                onChange={(byLang, ids) => {
                  setLabels(field.id, byLang, ids);
                  reflag(field.id, byLang[language].join(", "));
                }}
                onFresh={(labels) => setFreshLabels((prev) => new Set([...prev, ...labels]))}
                required={required.has(field.id)}
                domId={inputId(field.id)}
                messageSlot={<FieldMessage id={msgId(field.id)} issue={issues[field.id]} reserve />}
                copySlot={<CopyFieldSlot active={copyActive} sourceId={copiedFrom[field.id]} />}
                pinSlot={pinFor(field.id, field.label)}
              />
            );
          }
          return (
            <EditSection
              key={field.id}
              label={requiredLabel(field.label, required.has(field.id))}
              htmlFor={inputId(field.id)}
              listening={fillTarget?.fieldId === field.id}
              onStopListening={() => setFillTarget(null)}
              action={pinFor(field.id, field.label)}
              span={takesHalf(field) ? "half" : undefined}
            >
              {typedEditor(field) ?? (field.type === "media" ? (
                // Keyed per language: chapter titles are translated and the
                // editor seeds its rows at mount. Not armed for click-to-fill.
                <MediaFieldEditor
                  key={`${language}:${field.id}`}
                  inputId={inputId(field.id)}
                  label={field.label}
                  value={field.value}
                  onChange={(raw) => updateField(field.id, raw)}
                  describedBy={issues[field.id] ? msgId(field.id) : undefined}
                  onIssue={(issue) => {
                    mediaIssues.current[field.id] = issue;
                    setIssues((prev) => ({ ...prev, [field.id]: issue }));
                  }}
                />
              ) : field.type === "date" ? (
                // Not armed: a date input only takes `yyyy-mm-dd`, and a prose
                // passage would be dropped. The value is converted both ways
                // (utils/dateValue) because seeds hold `dd/mm/yyyy` or prose,
                // which the browser would blank.
                <DateInput
                  id={inputId(field.id)}
                  value={toDateInputValue(field.value)}
                  onChange={(iso) => updateField(field.id, fromDateInputValue(iso, field.value))}
                  onBlur={() => flag(field.id, field.value)}
                  {...fieldAria(field.id)}
                  className={fieldClass(field.id)}
                />
              ) : field.type === "multiline" ? (
                <textarea
                  id={inputId(field.id)}
                  data-fill-id={field.id}
                  value={field.value}
                  {...armProps(field.id, field.label)}
                  onChange={(e) => updateField(field.id, e.target.value)}
                  onBlur={(e) => flag(field.id, e.currentTarget.value)}
                  {...fieldAria(field.id)}
                  rows={4}
                  className={fieldClass(field.id, "resize-y")}
                />
              ) : (
                <input
                  id={inputId(field.id)}
                  data-fill-id={field.id}
                  type="text"
                  value={field.value}
                  {...armProps(field.id, field.label)}
                  onChange={(e) => updateField(field.id, e.target.value)}
                  onBlur={(e) => flag(field.id, e.currentTarget.value)}
                  {...fieldAria(field.id)}
                  className={fieldClass(field.id)}
                />
              ))}
              {/* Only text and multiline are translated; other types are the same
                  in every language, so they reserve their own message line. */}
              {(isTyped(field) || (field.type !== "text" && field.type !== "multiline")) && (
                <FieldMessage id={msgId(field.id)} issue={issues[field.id]} reserve />
              )}
              {!isTyped(field) && (field.type === "text" || field.type === "multiline") && (
                <MultiLanguageField
                  messageSlot={<FieldMessage id={msgId(field.id)} issue={issues[field.id]} />}
                  hasMessage={!!issues[field.id]}
                  label={field.label}
                  idPrefix={inputId(field.id)}
                  languages={LANGUAGES}
                  chip
                  translateNonce={translateNonce}
                  current={language}
                  values={valuesFor(field.id)}
                  machine={machineFields[field.id] ?? {}}
                  onChange={(lang, value, machine) => updateFieldFor(field.id, lang, value, machine)}
                  authored={authoredFor(field.id)}
                />
              )}
              <CopyFieldSlot
                active={copyActive}
                sourceId={copiedFrom[field.id]}
              />
            </EditSection>
          );
        })}
       </FormMeasure>

      </div>

      {/* Save summary: a fixed-height line, always mounted, so a failed save
          does not shift the footer. role="alert" fires on save, not per keystroke. */}
      <div className="bleed flex items-center justify-end h-6 bg-paper shrink-0">
        {saveState === "failed" ? (
          <span role="alert" className="text-meta font-medium text-seal-label truncate">
            Save failed: the server did not answer. Nothing was saved.
          </span>
        ) : saveBlocked ? (
          <span role="alert" className="text-meta font-medium text-seal-label truncate">
            {invalidCount > 0 ? (
              `${invalidCount} ${invalidCount === 1 ? "value is" : "values are"} not valid.`
            ) : (
              // Announced only: the counter in the bar shows it, in seal.
              <span className="sr-only">
                {missingIds.length} required {missingIds.length === 1 ? "value is" : "values are"} missing.
              </span>
            )}
          </span>
        ) : warningCount > 0 ? (
          <span className="text-meta text-warning">
            {warningCount} warning{warningCount === 1 ? "" : "s"} — saving is still allowed.
          </span>
        ) : null}
      </div>

      {/* The bar: Copy from, the required-left counter in a fixed slot,
          Cancel, then the commit. A container: below 27rem (a 360px drawer)
          Copy from folds to its icon. On phones every target takes a 44px
          hit box (`touch-target`) and the bar keeps its 3rem. */}
      <div
        ref={barRef}
        data-part="edit-bar"
        className={`@container bleed flex items-center h-12 bg-paper shrink-0 ${compact ? "gap-2" : "gap-3"}`}
        style={{ borderTop: "1px solid var(--border-primary)" }}
      >
        {/* Edit mode only, as in Uwazi. */}
        <Hint text="Copy from…" describe={false}>
          {(hint) => (
            <button
              {...hint}
              onClick={() => setPickerOpen(true)}
              data-gutter-align="box"
              aria-label="Copy from…"
              className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap
                ${BAR_GHOST} rounded-md transition-colors cursor-pointer ${touch}
                focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30`}
            >
              <ClipboardCopy size={13} className="text-ink-tertiary" aria-hidden />
              <span className="hidden @[32rem]:inline">Copy from…</span>
            </button>
          )}
        </Hint>

        {/* One Auto-translate for the form (UX audit M18): every text field
            fills its empty languages from the one being read. */}
        <Hint text={translatable ? "Auto-translate" : "Nothing to translate: write a value first, or every language has one"} describe={!translatable}>
          {(hint) => (
            <button
              {...hint}
              type="button"
              data-part="auto-translate-all"
              onClick={() => {
                if (!translatableIds.length) return;
                setTranslateNonce((n) => n + 1);
                // Each field it fills opens its languages; the first comes into view.
                const first = document.getElementById(inputId(translatableIds[0]))?.closest(".pin-host");
                window.setTimeout(() => first?.scrollIntoView({ block: "nearest" }), 60);
              }}
              aria-disabled={!translatable || undefined}
              aria-label="Auto-translate the empty languages"
              className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap rounded-md transition-colors ${touch}
                focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30 ${
                  translatable ? `${BAR_GHOST} cursor-pointer` : "text-ink-muted cursor-default"
                }`}
            >
              <Sparkles size={13} className={translatable ? "text-ink-tertiary" : ""} aria-hidden />
              <span className="hidden @[40rem]:inline">Auto-translate</span>
            </button>
          )}
        </Hint>

        {/* The room between the bar's two ends: the host's status line (the
            Create entity modal's "Created … · Undo"), or nothing. Always
            mounted, and it takes only the room the bar has left. */}
        <div
          role="status"
          data-part="bar-status"
          className="me-auto flex-1 min-w-0 h-6 flex items-center gap-1.5 text-xs text-ink-tertiary whitespace-nowrap"
        >
          {draft?.status ||
            // The pins "Save and create another" carries, while there are any.
            (draft?.onSaveAndNew && pinned.size > 0 && (
              // A narrow bar (a phone) keeps the pin and the count; the sentence
              // is still read out.
              <span data-part="pins" className="inline-flex items-center gap-1 min-w-0 tabular-nums">
                <Pin size={11} aria-hidden className="shrink-0 fill-current" />
                <span className="truncate">
                  {pinned.size}
                  <span className="sr-only @[27rem]:not-sr-only">{` ${pinned.size === 1 ? "value" : "values"} pinned for the next\u00a0one`}</span>
                </span>
              </span>
            ))}
        </div>

        {/* Always mounted at one width, so the buttons beside it never move.
            Empty at zero; seal after a Save that was blocked. */}
        <button
          type="button"
          data-part="required-left"
          onClick={focusNextMissing}
          tabIndex={missingIds.length ? 0 : -1}
          aria-hidden={missingIds.length ? undefined : true}
          title={missingIds.length ? "Go to the next required field" : undefined}
          className={`w-[3rem] @[27rem]:w-[6.25rem] shrink-0 h-6 text-end text-meta tabular-nums whitespace-nowrap rounded-md ${touch}
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30 ${
              missingIds.length ? "cursor-pointer hover:text-ink" : "pointer-events-none"
            } ${saveAttempted && missingIds.length ? "text-seal-label font-medium" : "text-ink-tertiary"}`}
        >
          {/* A narrow bar (a phone) keeps the count and drops "required". */}
          {missingIds.length ? (
            <>
              {missingIds.length}
              <span className="hidden @[27rem]:inline"> required</span> left
            </>
          ) : (
            ""
          )}
        </button>

        <button
          onClick={cancel}
          aria-disabled={saving || undefined}
          className={`shrink-0 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-ink-secondary rounded-md transition-colors ${touch} ${
            saving ? "opacity-50 cursor-not-allowed" : "hover:bg-warm hover:text-ink cursor-pointer"
          }`}
        >
          Cancel
        </button>
        {/* The commit uses aria-disabled, not `disabled`: a blocked save stays
            clickable to re-validate and focus the first invalid field. A
            draft's chevron holds "Save and create another". */}
        <SplitCommit
          label={saveState === "failed" ? "Retry" : "Save"}
          onCommit={() => handleSave()}
          busy={saving}
          failed={saveState === "failed"}
          blocked={saveBlocked}
          touch={phone}
          items={
            draft?.onSaveAndNew
              ? [
                  { label: "Save", keys: `${MOD_SIGN} Enter`, onSelect: () => handleSave() },
                  {
                    label: "Save and create another",
                    sub: pinned.size
                      ? `Keeps ${pinned.size} pinned ${pinned.size === 1 ? "value" : "values"}`
                      : `Opens an empty ${template?.name ?? "entity"}`,
                    keys: `${MOD_SIGN} ⇧ Enter`,
                    onSelect: () => handleSave("another"),
                  },
                ]
              : undefined
          }
        />
        {menuSlot}
      </div>
      <ConfirmDialog
        open={confirmCancel}
        title={discardPrompt ?? ""}
        message={discardMessage ?? ""}
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        variant="danger"
        scope="pane"
        onConfirm={() => {
          setConfirmCancel(false);
          onCancel();
        }}
        onCancel={() => setConfirmCancel(false)}
      />
    </>
  );
}

/* ── Edit helpers ── */

/** The fields at the 40rem measure, centred: the Create entity modal's pane
 *  is wider than a form should be. Off, the children sit in the lane as they
 *  are. */
/** A new entity's form in a pane of any width (the Create entity modal).
 *  The pane is the `form` container, and the form follows its width:
 *  - under 64rem, one column at the 40rem measure, centred;
 *  - from 64rem, up to 80rem wide, fields flowing in two columns
 *    (`form-flow`, index.css): a field marked `data-span="half"` takes one,
 *    every other spans both, in template order row by row. A half field
 *    alone on its row grows to fill it, so a spanning field never leaves a
 *    hole before it;
 *  - from 80rem, the outline in a column at the inline end, which stays in
 *    view while the form scrolls. */
function FormMeasure({ on, outline, children }: { on: boolean; outline?: ReactNode; children: ReactNode }) {
  if (!on) return <>{children}</>;
  return (
    <div className="mx-auto w-full max-w-[40rem] @[64rem]/form:max-w-[80rem] @[80rem]/form:max-w-[96rem] flex items-start gap-8 md:pt-2">
      {/* Not `data-measure`: that caps each child at 40rem, and here the
          wrapper sets the measure for the width it is in. */}
      <div data-part="form-flow" className="form-flow flex-1 min-w-0">
        {children}
      </div>
      {outline && <div className="hidden @[80rem]/form:block sticky top-0 w-56 shrink-0 max-h-[calc(100dvh-11.5rem)] overflow-y-auto px-1.5 -mx-1.5">{outline}</div>}
    </div>
  );
}


const NO_FILES: DraftFile[] = [];
/** The modifier as the menu prints it: ⌘ on Apple's, Ctrl elsewhere. */
const MOD_SIGN = MOD_KEY === "Cmd" ? "⌘" : "Ctrl";

/** A property's pin. Revealed on the field's hover or focus (`.pin-host` /
 *  `.pin-toggle` in index.css); always shown once pinned. */
function PinToggle({ pinned, label, onToggle }: { pinned: boolean; label: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={pinned}
      aria-label={pinned ? `Unpin ${label}` : `Pin ${label} for the next entity`}
      title={pinned ? "Pinned: this value carries into the next entity" : "Pin: carry this value into the next entity"}
      onClick={onToggle}
      data-part="pin"
      className={`pin-toggle inline-flex items-center gap-1 h-4 px-1.5 rounded-sm text-meta font-medium transition-colors cursor-pointer
        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30 ${
          pinned ? "bg-carbon-tint text-carbon-label" : "text-ink-tertiary hover:text-ink-secondary"
        }`}
    >
      <Pin size={10} aria-hidden className={pinned ? "fill-current" : ""} />
      {pinned ? "Pinned" : "Pin"}
    </button>
  );
}

function EditSection({
  label,
  icon,
  action,
  children,
  htmlFor,
  listening,
  onStopListening,
  chip,
  span,
  outline,
}: {
  /** In a form that flows in two columns (`form-flow`): this field takes one.
   *  Left out, it spans both. */
  span?: "half";
  /** The field's id in the form's outline, for the jump to it. */
  outline?: string;
  label: string;
  icon?: React.ReactNode;
  /** A quiet control at the end of the label row (e.g. "Add icon"). The row is
   *  always mounted, so it costs no layout. */
  action?: React.ReactNode;
  children: React.ReactNode;
  /** The labelled control's id. Needed so screen readers name the input and a
   *  label click focuses (and so arms) the field. */
  htmlFor?: string;
  /** This field is armed for click-to-fill. */
  listening?: boolean;
  onStopListening?: () => void;
  /** A small chip after the label ("from filename"), in the listening
   *  chip's slot; the listening chip takes it while the field is armed. */
  chip?: React.ReactNode;
}) {
  return (
    <div data-span={span} data-outline={outline} className="pin-host space-y-1.5">
      {label && (
        // The form-label recipe, as in `settings/SettingsField.tsx`. `min-h-4`
        // matches the listening chip's `h-4`, so arming a field shifts nothing.
        <div data-part="label-row" className="flex items-center gap-2 min-h-4">
          {icon}
          {/* Semibold ink, so each field's name stands out from its value
              (huridocs/uwazi#10107). */}
          <label htmlFor={htmlFor} className="text-sm font-semibold text-ink">
            {label}
          </label>
          {listening && onStopListening && (
            <ListeningChip label={label.replace(/\*$/, "")} onStop={onStopListening} />
          )}
          {!listening && chip}
          {/* The row's end: the field's languages chip (`MultiLanguageField`
              draws it into the slot), then its action. */}
          <span className="ms-auto flex items-center gap-2">
            <span data-part="lang-slot" className="flex items-center" />
            {action}
          </span>
        </div>
      )}
      {children}
    </div>
  );
}

/** A select / multiselect editor: the thesaurus picker, with "Add value" and,
 *  for a select with a value, "Clear" (a radio group can't be emptied by click).
 *  Values come from the corpus's thesauri store. An added value is written to
 *  the store on the modal's Save; the choice is saved or discarded with the form. */
function ThesaurusFieldEditor({
  field,
  corpus,
  typeId,
  language,
  fresh,
  onChange: onChoice,
  onFresh,
  copySlot,
  pinSlot,
  required = false,
  messageSlot,
  domId,
}: {
  field: MetadataField;
  corpus: Corpus;
  typeId: string;
  language: Language;
  fresh: ReadonlySet<string>;
  /** The choice as labels in every language, and the value ids behind them. */
  onChange: (byLang: Record<Language, string[]>, ids: (string | null)[]) => void;
  onFresh: (labels: string[]) => void;
  copySlot?: ReactNode;
  /** The draft form's pin toggle, on the label row with Clear / Add value. */
  pinSlot?: ReactNode;
  /** The template marks it Required: its label carries the asterisk. */
  required?: boolean;
  /** The field's validation line, under the list. */
  messageSlot?: ReactNode;
  /** The id the form focuses it by. */
  domId: string;
}) {
  const thesauri = useAtomValue(thesauriAtom(corpus));
  const bindings = useAtomValue(thesaurusBindingsAtom(corpus));
  const addValue = useSetAtom(addThesaurusValueAtom);
  const store = useStore();
  const createThesaurus = useSetAtom(createThesaurusAtom);
  const [adding, setAdding] = useState(false);
  const thesaurusId = bindings[bindingKey(typeId, field.id)] ?? field.thesaurus;
  const thesaurus = thesauri.find((t) => t.id === thesaurusId) ?? null;
  const multiple = field.type === "multiselect";
  // Localised because CEJIL records hold translated labels but its thesauri
  // hold Spanish. A choice is its value ids (`fieldKeys`), labelled per language.
  const shown = useMemo(
    () => (thesaurus ? localizeValues(thesaurus.values, corpus, language) : null),
    [thesaurus, corpus, language],
  );
  const chosen = fieldKeys(field, thesaurus?.values ?? null, corpus, language);
  const onChange = (keys: string[], values: ThesaurusValue[] | null = thesaurus?.values ?? null) => {
    const { byLang, ids } = labelsForKeys(keys, values, corpus);
    onChoice(byLang, ids);
  };
  const choose = (key: string) =>
    onChange(multiple ? (chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key]) : [key]);

  const quiet =
    "text-meta font-medium text-ink-tertiary hover:text-ink-secondary transition-colors cursor-pointer";
  return (
    <EditSection
      label={requiredLabel(field.label, required)}
      span={multiple ? undefined : "half"}
      action={
        <span className="inline-flex items-center gap-3">
          {!multiple && chosen.length > 0 && (
            <button type="button" onClick={() => onChange([])} className={quiet}>
              Clear
            </button>
          )}
          {thesaurus && (
            <button type="button" onClick={() => setAdding(true)} className={quiet}>
              Add value
            </button>
          )}
          {pinSlot}
        </span>
      }
    >
      {/* The save's first-error focus lands here (`field-<id>`), as on an input. */}
      <div id={domId} tabIndex={-1} className="focus:outline-none">
      <ThesaurusPicker
        label={field.label}
        values={shown}
        multiple={multiple}
        chosen={chosen}
        onToggle={choose}
        fresh={fresh}
        templateName={getEntityType(typeId)?.name}
        onCreateThesaurus={(name, labels) => {
          const id = createThesaurus({ corpus, name, labels, bind: { typeId, propertyId: field.id } });
          // The new values' ids, read back from the store it was written to.
          const values = store.get(thesauriAtom(corpus)).find((t) => t.id === id)?.values ?? [];
          const keys = values.map((v) => v.id);
          if (keys.length) {
            onChange(multiple ? keys : [keys[0]], values);
            onFresh(keys);
          }
        }}
      />
      </div>
      {messageSlot}
      {copySlot}
      {adding && thesaurus && (
        <AddThesaurusValueModal
          thesaurusName={thesaurus.name}
          existing={selectableLabels(shown ?? [])}
          onClose={() => setAdding(false)}
          onSave={(label) => {
            // A label the reader's language already shows IS that value.
            let key = fieldKeys(
              { type: "select", value: selectableLabels(shown ?? []).find((l) => foldLabel(l) === foldLabel(label)) ?? "" },
              thesaurus.values,
              corpus,
              language,
            )[0];
            let values = thesaurus.values;
            if (!key) {
              const saved = addValue({ corpus, thesaurusId: thesaurus.id, label });
              key = saved.id ?? pseudoKey(saved.label);
              values = store.get(thesauriAtom(corpus)).find((t) => t.id === thesaurus.id)?.values ?? values;
              if (!thesaurus.values.some((v) => v.id === saved.id || v.values?.some((c) => c.id === saved.id)))
                onFresh([key]);
            }
            if (!chosen.includes(key)) onChange(multiple ? [...chosen, key] : [key], values);
            setAdding(false);
          }}
        />
      )}
    </EditSection>
  );
}

function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-ink-secondary cursor-pointer">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-3.5 h-3.5 rounded accent-ink cursor-pointer"
      />
      {label}
    </label>
  );
}

const countries = [
  { flag: "🇦🇷", name: "Argentina" },
  { flag: "🇧🇷", name: "Brasil" },
  { flag: "🇧🇴", name: "Bolivia" },
  { flag: "🇨🇱", name: "Chile" },
  { flag: "🇨🇴", name: "Colombia" },
  { flag: "🇪🇨", name: "Ecuador" },
  { flag: "🇬🇾", name: "Guyana" },
  { flag: "🇵🇾", name: "Paraguay" },
  { flag: "🇵🇪", name: "Perú" },
  { flag: "🇺🇾", name: "Uruguay" },
  { flag: "🇸🇷", name: "Suriname" },
  { flag: "🇻🇪", name: "Venezuela" },
];

/** The form's Template field: `TemplateSelect` over the edited entity's
 *  corpus, with the templates this session created in listed first. */
/** The line under the header switch's list. */
export const TEMPLATE_SWITCH_NOTE = "Changing it keeps the values both templates share.";

export function TemplatePicker({
  value,
  onChange,
  quiet,
  note,
  entityId,
}: {
  /** The entity whose corpus lists the templates, where the caller is not
   *  inside that entity's view. */
  entityId?: string;
  value: string;
  onChange: (id: string) => void;
  /** The header's switch: a toolbar control, with a line under its list. */
  quiet?: boolean;
  note?: string;
}) {
  // The edited entity's corpus: a CEJIL record's template is a CEJIL template.
  const focusedId = useAtomValue(focusedEntityIdAtom);
  const corpus = entityCorpusOf(entityId ?? focusedId);
  const types = corpusTypes(corpus, useAtomValue(entityTypesAtom));
  const recent = useAtomValue(recentTemplatesAtom)[corpus] ?? [];
  return <TemplateSelect value={value} onChange={onChange} types={types} recent={recent} quiet={quiet} note={note} label={quiet ? "Template" : undefined} />;
}

function CountryPicker() {
  const [query, setQuery] = useState("");
  const filtered = countries.filter((c) =>
    c.name.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="space-y-2">
      <div className="relative">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search"
          className="w-full h-8 pl-3 pr-8 text-xs font-medium bg-paper border border-border rounded-md
            placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-carbon/20"
        />
        <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none" />
      </div>
      <div tabIndex={0} role="group" aria-label="Countries" className="border border-border rounded-md max-h-60 overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30">
        {/* Selected */}
        <div className="flex items-center gap-2 px-3 py-2 bg-carbon-tint">
          <span className="text-lg leading-none">🇦🇷</span>
          <span className="text-sm font-medium text-ink">Argentina</span>
        </div>
        {/* List */}
        {filtered
          .filter((c) => c.name !== "Argentina")
          .map((c) => (
            <div
              key={c.name}
              className="flex items-center gap-2 px-3 py-2 hover:bg-warm cursor-pointer transition-colors"
            >
              <span className="text-lg leading-none">{c.flag}</span>
              <span className="text-sm text-ink">{c.name}</span>
            </div>
          ))}
      </div>
    </div>
  );
}

/* ── Drawer ── */

function MetadataDrawer() {
  const [references] = useAtom(scopedReferencesAtom);
  const [files] = useAtom(filesAtom);

  const relFilterCount = useAtomValue(activeFilterCountAtom);
  // The filters are a tab of their own: the dot marks filters set while the
  // reader is on another tab.
  const drawerTabs = [
    { id: "relationships", label: "Relationships", count: references.length },
    { id: "files", label: "Files", count: files.length },
    { id: "template", label: "Template" },
    { id: "filters", label: "Filters", dot: relFilterCount > 0 },
  ];

  const [activeDrawerTab, setActiveDrawerTab] = useState("relationships");
  useRelFiltersDock(() => setActiveDrawerTab("filters"));

  return (
    // The gutter host (see `gutter-host`): tabs and tab bodies carry no side padding.
    <div data-gutter-host className={`gutter-host relative flex flex-col h-full overflow-clip ${filtersGround(activeDrawerTab)}`}>
      {/* A connected entity in a relationship field opens its preview in this drawer. */}
      <EntityPreviewSlideOver />
      <DrawerTabs
        tabs={drawerTabs}
        activeId={activeDrawerTab}
        onChange={setActiveDrawerTab}
      />

      {activeDrawerTab === "template" ? (
        <TemplateStructure />
      ) : activeDrawerTab === "files" ? (
        <DrawerFilesBody />
      ) : activeDrawerTab === "relationships" ? (
        <RelationshipsDrawerSection />
      ) : activeDrawerTab === "filters" ? (
        <RelationshipsFiltersTab />
      ) : (
        <div className="flex-1 flex items-center justify-center">
          <p className="text-sm text-ink-tertiary capitalize">{activeDrawerTab} content</p>
        </div>
      )}
    </div>
  );
}

/** The "↳ copied from …" line under a field. Mounted for every field once any
 *  copy has landed (`active`), so a later copy doesn't shift the form
 *  (PATTERNS §3). Naming the source per field lets a user revert one by hand,
 *  which Uwazi's copy does not allow. */
function CopyFieldSlot({ active, sourceId }: { active: boolean; sourceId?: string }) {
  if (!active) return null;
  const source = sourceId ? getEntity(sourceId) : undefined;
  return (
    <div className="h-5 flex items-center">
      {source && (
        <ProvenanceLine label="copied from">
          <EntityPill typeId={source.typeId} label={source.title} />
        </ProvenanceLine>
      )}
    </div>
  );
}
