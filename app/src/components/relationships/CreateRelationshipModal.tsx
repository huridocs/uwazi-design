import { Fragment, useEffect, useId, useRef, useState, useMemo } from "react";
import { Plus } from "lucide-react";
import { useAtom, useSetAtom, useAtomValue, useStore } from "jotai";
import { entityPickerOpenAtom, textSelectionAtom } from "../../atoms/selection";
import { referencesAtom, scopedReferencesAtom, relationTypesAtom } from "../../atoms/references";
import { relationTypeStoredAs, relationTypesCorpus, relationTypesOfAtom } from "../../atoms/relationTypes";
import { entitiesAtom } from "../../atoms/entities";
import { focusedEntityIdAtom } from "../../atoms/focusedEntity";
import { templateTypesAtom } from "../../atoms/templates";
import { claimRefForUndoAtom, createEntityAtom } from "../../atoms/entityChanges";
import { getEntityType, entityCorpusOf, getEntity, type Entity } from "../../data/entities";
import { RelationType } from "../../data/references";
import { EntityPill } from "../shared/EntityPill";
import { t } from "../../utils/i18n";
import { foldLabel, searchTitles } from "../../utils/titleMatch";
import { BAR_GHOST } from "../shared/warmButton";
import { Modal, MODAL_BUTTON, MODAL_COMMIT } from "../shared/Modal";
import {
  MODAL_INPUT,
  ModalField,
  ModalList,
  ModalListRow,
  ModalSearchRow,
  ModalSectionLabel,
  ModalStatus,
  ModalTypeDot,
} from "../shared/ModalParts";
import { notificationsAtom, toastsAtom } from "../../atoms/notifications";

type Step = "entity" | "new-entity" | "relation";

/** Three-step create-relationship flow: pick (or create) the target entity,
 *  then pick the relation type. The new-entity path pre-fills the title with
 *  the source selection text, selected whole: a quote is rarely the name, so
 *  typing replaces it and the arrow keys keep it. The entity is created like
 *  any other (`createEntityAtom`): its template's empty record, intake facts,
 *  the collection's recents and an Undo, in the focused entity's collection. */
export function CreateRelationshipModal() {
  const [open, setOpen] = useAtom(entityPickerOpenAtom);
  const [selection, setSelection] = useAtom(textSelectionAtom);
  const entities = useAtomValue(entitiesAtom);
  const createEntity = useSetAtom(createEntityAtom);
  const setNotifications = useSetAtom(notificationsAtom);
  const sampleTypes = useAtomValue(relationTypesAtom);
  const setReferences = useSetAtom(scopedReferencesAtom);
  const setToasts = useSetAtom(toastsAtom);
  const focusedId = useAtomValue(focusedEntityIdAtom);
  // The new entity belongs to the collection of the entity it is linked from.
  const corpus = entityCorpusOf(focusedId);
  const entityTypes = useAtomValue(templateTypesAtom(corpus));
  // The focused record's collection's own types: a CEJIL reference with a
  // Sample type would read as nothing its collection knows.
  const corpusTypes = useAtomValue(relationTypesOfAtom(relationTypesCorpus(corpus)));
  const relationTypes = corpus === "mock" ? sampleTypes : corpusTypes;
  const store = useStore();
  const [search, setSearch] = useState("");
  const [selectedEntity, setSelectedEntity] = useState<Entity | null>(null);
  const [chosenRelation, setSelectedRelation] = useState<RelationType>("relates_to");
  const selectedRelation = relationTypes.some((r) => r.id === chosenRelation) ? chosenRelation : (relationTypes[0]?.id ?? chosenRelation);
  const [step, setStep] = useState<Step>("entity");

  // New-entity form state
  const [newEntityTitle, setNewEntityTitle] = useState("");
  /** The Undo of the entity this flow created, while its link is next. */
  const [createdUndo, setCreatedUndo] = useState<{ id: string; ref: string } | null>(null);
  const claimRefForUndo = useSetAtom(claimRefForUndoAtom);
  const titleId = useId();
  const typeLabelId = useId();
  const [pickedTypeId, setNewEntityTypeId] = useState<string | null>(null);
  const newEntityTypeId = pickedTypeId && entityTypes.some((t) => t.id === pickedTypeId) ? pickedTypeId : (entityTypes[0]?.id ?? "");
  const titleRef = useRef<HTMLInputElement>(null);
  // The prefilled title opens selected whole.
  useEffect(() => {
    if (step === "new-entity") titleRef.current?.select();
  }, [step]);

  const filtered = useMemo(() => {
    if (!search.trim()) return entities;
    // Titles as the relationship picker matches them; a template's name
    // still lists its entities, after the title matches.
    const byTitle = searchTitles(search, entities, (e) => e.title);
    const q = foldLabel(search);
    const seen = new Set(byTitle.map((e) => e.id));
    return [...byTitle, ...entities.filter((e) => !seen.has(e.id) && foldLabel(getEntityType(e.typeId)?.name ?? "").includes(q))];
  }, [search, entities]);

  const grouped = useMemo(() => {
    const groups = new Map<string, Entity[]>();
    filtered.forEach((e) => {
      const group = groups.get(e.typeId) ?? [];
      group.push(e);
      groups.set(e.typeId, group);
    });
    return groups;
  }, [filtered]);

  const reset = () => {
    setSelectedEntity(null);
    setStep("entity");
    setSearch("");
    setNewEntityTitle("");
    setCreatedUndo(null);
  };

  const handleClose = () => {
    setOpen(false);
    reset();
  };

  const handleStartNewEntity = () => {
    // Copy the selection text into the title field as a starting point.
    setNewEntityTitle(selection?.text.trim() ?? "");
    setStep("new-entity");
  };

  const handleConfirmNewEntity = () => {
    const title = newEntityTitle.trim();
    if (!title || !newEntityTypeId) return;
    const { id, ref } = createEntity({
      corpus,
      typeId: newEntityTypeId,
      title,
      source: { kind: "reference", fromEntityId: focusedId },
    });
    const typeName = entityTypes.find((t) => t.id === newEntityTypeId)?.name ?? "entity";
    setNotifications((prev) => [
      {
        id: `n-create-${Date.now()}`,
        kind: "success",
        title: `Created “${title}” as ${typeName}.`,
        detail: "Undo removes it until it is edited, linked, published or deleted.",
        time: Date.now(),
        read: false,
        action: { label: "Undo", kind: "undo" as const, ref },
      },
      ...prev,
    ]);
    setSelectedEntity(getEntity(id) ?? { id, title, typeId: newEntityTypeId });
    setCreatedUndo({ id, ref });
    setStep("relation");
  };

  const handleCreate = () => {
    if (!selectedEntity) return;

    // When opened from the action bar there's no text selection — create an
    // entity-level reference (no sourceSelection). When opened from a text
    // selection, anchor to it.
    const newRef = {
      id: `ref-${Date.now()}`,
      // The FOCAL entity, not the corpus's original author. `e3` was hardcoded
      // here, so a relationship created from any other entity was stored as one
      // of e3's — half-hidden today because `scopedReferencesAtom` writes new
      // rows verbatim and reconciles by id, and the reader flips perspective
      // anyway; it stops being hidden the moment the store is edge-shaped.
      sourceEntityId: focusedId,
      targetEntityId: selectedEntity.id,
      relationType: relationTypeStoredAs(corpus, selectedRelation),
      ...(selection
        ? {
            sourceSelection: {
              text: selection.text,
              page: selection.page,
              top: selection.rect.top,
              left: selection.rect.left,
              width: selection.rect.width,
              height: selection.rect.height,
            },
          }
        : {}),
      createdAt: new Date().toISOString().split("T")[0],
    };

    setReferences((prev) => [...prev, newRef]);
    // Said only for a reference that is there.
    const written = store.get(referencesAtom).some((r) => r.id === newRef.id);
    // The link to the entity this flow just made is part of making it: its
    // Undo stays live, and takes the link back out too.
    if (written && createdUndo?.id === selectedEntity.id) claimRefForUndo({ ref: createdUndo.ref, refId: newRef.id });
    setToasts((prev) => [
      ...prev,
      written
        ? {
            id: Date.now().toString(),
            message: t("System", "Relationship created", `Relationship to “${selectedEntity.title}” created`),
            type: "success" as const,
          }
        : {
            id: Date.now().toString(),
            message: `The relationship to “${selectedEntity.title}” could not be created`,
            type: "error" as const,
          },
    ]);

    setOpen(false);
    setSelection(null);
    reset();
  };

  if (!open) return null;

  // Named after its trigger, "Create relationship"; the subtitle says the
  // step. The new-entity step is its own action.
  const headerTitle = step === "new-entity" ? t("System", "New entity") : t("System", "Create relationship");
  const stepLine = step === "entity" ? t("System", "choose the entity") : step === "relation" ? t("System", "choose the relationship type") : null;

  // Back, then the step's commit. The entity step commits by picking a row,
  // so it has no footer.
  const back = (
    <button
      type="button"
      data-part="back"
      data-gutter-align="box"
      onClick={() => setStep("entity")}
      className={`me-auto ${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer`}
    >
      {t("System", "Back")}
    </button>
  );
  const footer =
    step === "new-entity" ? (
      <>
        {back}
        <button
          type="button"
          data-part="confirm"
          onClick={handleConfirmNewEntity}
          disabled={!newEntityTitle.trim()}
          className={`${MODAL_COMMIT} disabled:opacity-40 disabled:cursor-not-allowed`}
        >
          {t("System", "Create entity")}
        </button>
      </>
    ) : step === "relation" ? (
      <>
        {back}
        <button type="button" data-part="confirm" onClick={handleCreate} className={MODAL_COMMIT}>
          {t("System", "Create relationship")}
        </button>
      </>
    ) : undefined;

  return (
    <Modal
      component="CreateRelationshipModal"
      size="md"
      maxHeight="md:max-h-[80vh]"
      portal={false}
      dismissOnScrim={false}
      scrimProps={{ "data-step": step }}
      onClose={handleClose}
      title={headerTitle}
      subtitle={
        stepLine || selection ? (
          <>
            {stepLine}
            {stepLine && selection ? " · " : ""}
            {selection ? (
              <>
                {t("System", "from")} “{selection.text.slice(0, 60)}
                {selection.text.length > 60 ? "…" : ""}”
              </>
            ) : null}
          </>
        ) : undefined
      }
      closeLabel={t("System", "Close")}
      flush
      footer={footer}
    >
    {step === "entity" && (
      <>
        <ModalSearchRow
          value={search}
          onChange={setSearch}
          placeholder={t("System", "Search entities…")}
          ariaLabel={t("System", "Search entities")}
          clearLabel={t("System", "Clear search")}
          autoFocus
        />

        <ModalList data-part="entities">
          {/* Create-new affordance pinned at the top */}
          <ModalListRow
            part="create-entity"
            onClick={handleStartNewEntity}
            leading={<Plus size={13} aria-hidden className="text-ink-muted shrink-0" />}
            title={selection ? t("System", "New entity from the selected text…") : t("System", "New entity…")}
            titleClassName="text-ink-secondary"
          />

          {Array.from(grouped.entries()).map(([typeId, ents]) => {
            const type = getEntityType(typeId);
            return (
              <Fragment key={typeId}>
                <ModalSectionLabel as="h4" row>
                  {type?.name}
                </ModalSectionLabel>
                {ents.map((entity) => (
                  <ModalListRow
                    key={entity.id}
                    part="entity"
                    onClick={() => {
                      setSelectedEntity(entity);
                      setStep("relation");
                    }}
                    selected={selectedEntity?.id === entity.id}
                    leading={<ModalTypeDot color={type?.color} />}
                    title={entity.title}
                  />
                ))}
              </Fragment>
            );
          })}
          {filtered.length === 0 && (
            <ModalStatus as="li">
              {t("System", "No entities match")} "{search}"
            </ModalStatus>
          )}
        </ModalList>
      </>
    )}

    {step === "new-entity" && (
      <>
        <div data-part="new-entity" className="bleed shrink-0 py-4">
          <ModalField
            label={t("System", "Title")}
            htmlFor={titleId}
            hint={t("System", "Pre-filled from your selection. Edit as needed.")}
          >
            <input
              ref={titleRef}
              id={titleId}
              type="text"
              value={newEntityTitle}
              onChange={(e) => setNewEntityTitle(e.target.value)}
              className={MODAL_INPUT}
              autoFocus
            />
          </ModalField>
        </div>
        <div role="group" aria-labelledby={typeLabelId} className="bleed-flush flex-1 min-h-0 flex flex-col">
          <div className="bleed pb-1">
            <ModalSectionLabel as="span" id={typeLabelId}>
              {t("System", "Entity type")}
            </ModalSectionLabel>
          </div>
          <ModalList atEdge>
            {entityTypes.map((type) => (
              <ModalListRow
                key={type.id}
                part="entity-type"
                onClick={() => setNewEntityTypeId(type.id)}
                pressed={newEntityTypeId === type.id}
                selected={newEntityTypeId === type.id}
                leading={<ModalTypeDot color={type.color} />}
                title={type.name}
              />
            ))}
          </ModalList>
        </div>
      </>
    )}

    {step === "relation" && (
      <>
        <div data-part="target" className="bleed shrink-0 flex items-center gap-2 py-2 border-b border-border">
          <span className="text-xs text-ink-tertiary">{t("System", "Target:")}</span>
          <EntityPill
            typeId={selectedEntity?.typeId ?? ""}
            label={selectedEntity?.title}
            size="md"
          />
        </div>
        <ModalList data-part="relation-types">
          {relationTypes.map((rel) => (
            <ModalListRow
              key={rel.id}
              part="relation-type"
              onClick={() => setSelectedRelation(rel.id)}
              pressed={selectedRelation === rel.id}
              selected={selectedRelation === rel.id}
              title={rel.label}
            />
          ))}
        </ModalList>
      </>
    )}
    </Modal>
  );
}
