import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { createScope, ScopeProvider } from "jotai-scope";
import { FileText } from "lucide-react";
import {
  closeChildDraftAtom,
  commitDraftAtom,
  discardDraftStackAtom,
  draftCancelRequestAtom,
  draftEntityIdAtom,
  draftFilesAtom,
  draftParentsAtom,
  draftVersionAtom,
  recordCreatedUndoAtom,
  startDraftAtom,
  type DraftParent,
} from "../../atoms/entityChanges";
import { ENTITY_VIEW_ATOMS } from "../../atoms/librarySplit";
import { filtersDrawerBase, overlayEntityBase, overlayStackBase } from "../../atoms/rightPane";
import { focusedEntityIdAtom, focusEntityForPreviewAtom } from "../../atoms/focusedEntity";
import { fillTargetAtom } from "../../atoms/fillTarget";
import { dirtyFormsListAtom } from "../../atoms/dirtyGuard";
import { attachUploadsAtom } from "../../atoms/fileUploads";
import { toastsAtom } from "../../atoms/notifications";
import { libraryOpenEntityIdAtom } from "../../atoms/library";
import { appViewAtom } from "../../atoms/navigation";
import { languageAtom } from "../../atoms/language";
import { breakpointAtom } from "../../atoms/viewport";
import { entityCorpusOf, getEntity, getEntityType } from "../../data/entities";
import type { EditResult } from "../../utils/createEntity";
import { discardNewEntityPrompt } from "../../utils/createRules";
import { Modal, ModalHostProvider } from "../shared/Modal";
import { ModalTypeDot } from "../shared/ModalParts";
import { LayerBack, LayerBreadcrumb, LayerRail } from "../shared/ModalLayers";
import { ConfirmDialog } from "../shared/ConfirmDialog";
import { MetadataEditBody } from "../../views/MetadataView";
import { DocumentViewer } from "../viewer/DocumentViewer";
import { EntityPreviewSlideOver } from "../relationships/EntityPreviewSlideOver";

/** What the modal keeps to itself: the focus (the draft), the viewer's page,
 *  selection and click-to-fill, and the preview's slide-over stack. The view
 *  under the modal keeps its own, so an entity being edited there is not
 *  replaced by the draft opened from one of its fields. */
const SCOPED = [...ENTITY_VIEW_ATOMS, overlayEntityBase, overlayStackBase, filtersDrawerBase];

let nonce = 0;

/** Creating an entity: one modal the size of the viewport.
 *
 *  Every route that ends in the single form opens it (the Create menu, the
 *  template list, Upload of one file, the phone's Actions sheet, a
 *  relationship field's "New <template> “title”"): `App` mounts it while
 *  there is a draft (`draftEntityIdAtom`). The form is `MetadataEditBody`
 *  with `draft`, at the 40rem measure. While a PDF is listed the document is
 *  in a pane beside the form (read from the local file; nothing is uploaded
 *  before Save) and click-to-fill arms.
 *
 *  An entity made on the way is a layer in the same modal, not a second
 *  dialog (`draftParentsAtom`): the form it was asked from folds to a rail at
 *  the start edge, the header shows the path, and the child's form takes the
 *  rest. Saving the child links it into the field that asked and returns
 *  there. Escape, the rail and the parent's crumb close the top layer as its
 *  Cancel does; × closes every layer, after one question naming each draft
 *  that holds something. A child with no PDF of its own keeps its parent's
 *  document beside it, so its fields can be filled from that document. */
export function CreateEntityModal() {
  const draftId = useAtomValue(draftEntityIdAtom);
  if (!draftId) return null;
  return <Scoped />;
}

function Scoped() {
  const parent = useStore();
  const scope = useMemo(
    () =>
      createScope({
        atoms: SCOPED,
        // The store `useStore` returns is jotai's internal store under its public type.
        parentStore: parent as unknown as Parameters<typeof createScope>[0]["parentStore"],
        name: "create-entity",
      }),
    [parent],
  );
  return (
    <ScopeProvider scope={scope}>
      <Layers />
    </ScopeProvider>
  );
}

const typeNameOf = (typeId: string | undefined) => getEntityType(typeId ?? "")?.name ?? "entity";
/** How a layer is named in the path and the rail. */
const layerName = (p: Pick<DraftParent, "kind" | "typeId" | "title">) =>
  p.kind === "draft" ? `New ${typeNameOf(p.typeId)}` : p.title || typeNameOf(p.typeId);

function Layers() {
  const draftId = useAtomValue(draftEntityIdAtom);
  // Re-read when the draft is rewritten in place (its template changed).
  useAtomValue(draftVersionAtom);
  const parents = useAtomValue(draftParentsAtom);
  const parent = parents[parents.length - 1];
  const language = useAtomValue(languageAtom);
  const phone = useAtomValue(breakpointAtom) === "mobile";
  const store = useStore();
  const commitDraft = useSetAtom(commitDraftAtom);
  const attachUploads = useSetAtom(attachUploadsAtom);
  const startDraft = useSetAtom(startDraftAtom);
  const closeChild = useSetAtom(closeChildDraftAtom);
  const discardStack = useSetAtom(discardDraftStackAtom);
  const requestCancel = useSetAtom(draftCancelRequestAtom);
  const fillTarget = useAtomValue(fillTargetAtom);
  const setFillTarget = useSetAtom(fillTargetAtom);

  /* The form edits the focused entity: this modal's own focus (see `SCOPED`). */
  const focus = useSetAtom(focusEntityForPreviewAtom);
  const focusArrived = useAtomValue(focusedEntityIdAtom) === draftId;
  useLayoutEffect(() => {
    if (draftId) focus(draftId);
  }, [draftId, focus]);

  /* A layer that opens takes the focus on its Title. One that comes back
     (its child ended) leaves it to its form, which puts it on the field that
     waited (`draftLinkRequestAtom`). */
  const panelRef = useRef<HTMLDivElement | null>(null);
  // Decided once per draft, in render: an effect runs twice in StrictMode.
  const layerRef = useRef({ id: "", depth: parents.length, returning: false });
  if (draftId && layerRef.current.id !== draftId)
    layerRef.current = {
      id: draftId,
      depth: parents.length,
      returning: layerRef.current.id !== "" && parents.length < layerRef.current.depth,
    };
  const returning = layerRef.current.returning;
  useEffect(() => {
    if (returning || !focusArrived) return;
    const t = window.setTimeout(() => {
      const title = panelRef.current?.querySelector<HTMLElement>("#new-field-title");
      title?.focus();
      if (title instanceof HTMLTextAreaElement) title.setSelectionRange(title.value.length, title.value.length);
    }, 40);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per layer
  }, [draftId, focusArrived]);

  /* ── The document pane ── the open draft's primary PDF, else the nearest
     draft under it that has one. Not on phones. */
  const held = useAtomValue(draftFilesAtom);
  const own = held && held.id === draftId ? held.files.find((f) => f.role === "document") : undefined;
  const lent = own
    ? undefined
    : [...parents]
        .reverse()
        .map((p) => ({ from: p, doc: p.files?.files.find((f) => f.role === "document") }))
        .find((x) => x.doc);
  const file = phone ? undefined : (own ?? lent?.doc)?.file;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const override = useMemo(() => (url ? { url, language: "EN" } : null), [url]);
  const beside = !!file;

  /* ── Closing every layer ── */
  const forms = useAtomValue(dirtyFormsListAtom);
  const [confirmAll, setConfirmAll] = useState(false);
  const [paneEl, setPaneEl] = useState<HTMLDivElement | null>(null);

  if (!draftId) return null;
  const entity = getEntity(draftId);
  const typeName = typeNameOf(entity?.typeId);
  const sessionId = `create-entity:${draftId}`;
  const cancelTop = () => requestCancel({ id: draftId, nonce: ++nonce });

  const topForm = forms.find((f) => f.draftId === draftId);
  const dirtyDrafts = [
    ...parents
      .filter((p) => p.kind === "draft" && p.touched)
      .map((p) => ({ prompt: discardNewEntityPrompt(typeNameOf(p.typeId)), message: p.discardMessage ?? "" })),
    ...(topForm?.isDirty ? [{ prompt: topForm.prompt ?? discardNewEntityPrompt(typeName), message: topForm.message ?? "" }] : []),
  ];
  const draftLayers = parents.filter((p) => p.kind === "draft").length;
  const closeAll = () => {
    // One draft: its own Cancel, with its own question.
    if (!draftLayers) cancelTop();
    else if (!dirtyDrafts.length) discardStack();
    else setConfirmAll(true);
  };

  /** Save the draft: it joins the library, its files join the upload queue
   *  as its own, and the Beacon gets "Created <title>" with Undo (and Open,
   *  when no layer is left to lose). Undo takes the entity back out until it
   *  is edited, linked or published; the files' own patch is its baseline. */
  const createFromDraft = (result: EditResult, after = "") => {
    const corpus = entityCorpusOf(draftId);
    const title = result.titles[language]?.trim() || Object.values(result.titles).find((t) => t.trim())?.trim() || "Untitled";
    const name = typeNameOf(entity?.typeId);
    const files = result.files ?? [];
    commitDraft({
      id: draftId,
      result,
      language,
      ...(parent ? { source: { kind: "reference" as const, fromEntityId: parent.id } } : {}),
    });
    attachUploads({ corpus, entityId: draftId, files });
    const ref = store.set(recordCreatedUndoAtom, { corpus, ids: [draftId] });
    store.set(toastsAtom, (prev) => [
      ...prev,
      {
        id: `created-${draftId}`,
        type: "success" as const,
        message: `Created ${title}`,
        detail: `${name}${files.length ? `, with ${files.length} ${files.length === 1 ? "file" : "files"}` : ""}.${after ? ` ${after}` : ""}`,
        actions: [
          ...(parent ? [] : [{ label: "Open", kind: "open" as const, ref: draftId }]),
          { label: "Undo", kind: "undo" as const, ref },
        ],
      },
    ]);
  };
  const save = (result: EditResult) => {
    if (parent) {
      createFromDraft(result, `Added to ${parent.waiting.label}.`);
      closeChild({ linked: draftId });
      return;
    }
    createFromDraft(result);
    // The Library shows what was made, unless another form there holds changes.
    if (store.get(appViewAtom) === "library" && !forms.some((f) => f.isDirty && f.draftId !== draftId))
      store.set(libraryOpenEntityIdAtom, draftId);
  };
  /** "Save and create another": the next draft of the same template takes
   *  this modal, its pinned properties filled from the record just saved. */
  const saveAndNew = (result: EditResult, pinned: ReadonlySet<string>) => {
    const typeId = entity?.typeId;
    if (!typeId) return;
    const corpus = entityCorpusOf(draftId);
    createFromDraft(
      result,
      pinned.size
        ? `The next one is open, with ${pinned.size} pinned ${pinned.size === 1 ? "value" : "values"}.`
        : "The next one is open.",
    );
    startDraft({ typeId, corpus, carry: result.fieldsByLang, only: pinned });
  };

  const crumbs = [
    ...parents.map((p, i) => ({ label: layerName(p), ...(i === parents.length - 1 ? { onClick: cancelTop } : {}) })),
    { label: `New ${typeName}` },
  ];

  return (
    <>
      <Modal
        component="CreateEntityModal"
        size="full"
        flush
        dismissOnScrim={false}
        panelRef={panelRef}
        onClose={closeAll}
        onEscape={() => {
          // A listening field stops listening first.
          if (fillTarget) setFillTarget(null);
          else cancelTop();
        }}
        closeLabel={parents.length ? "Close every layer" : "Close"}
        title={`New ${typeName}`}
        hideTitle
        leading={phone && parent ? <LayerBack to={layerName(parent)} onClick={cancelTop} /> : undefined}
        header={<LayerBreadcrumb crumbs={crumbs} label="Entities being created" />}
        panelProps={{ "data-layers": String(parents.length + 1) }}
      >
        <div className="bleed-flush flex-1 min-h-0 flex">
          {parent && (
            <LayerRail
              label="Opened from"
              mark={<ModalTypeDot color={getEntityType(parent.typeId)?.color} />}
              kicker={parent.kind === "draft" ? `New ${typeNameOf(parent.typeId)}` : typeNameOf(parent.typeId)}
              title={parent.title || "Untitled"}
              progress={
                parent.required.total
                  ? `${parent.required.filled} of ${parent.required.total} required filled`
                  : undefined
              }
              waiting={parent.waiting.label}
              note={`Save adds this ${typeName} to ${parent.waiting.label} and returns there.`}
              above={parents.length - 1}
              // With the document beside the form a tablet has no room for it.
              narrowHidden={beside}
              onBack={cancelTop}
            />
          )}
          {beside && (
            <div data-gutter-host data-part="document" className="gutter-host flex-1 min-w-0 min-h-0 flex flex-col bg-paper">
              <div className="bleed shrink-0 flex items-center gap-2 h-10 border-b border-border">
                <FileText size={14} aria-hidden className="shrink-0 text-ink-tertiary" />
                <span className="min-w-0 truncate text-xs font-medium text-ink-secondary" title={file!.name}>
                  {file!.name}
                </span>
                {lent && (
                  <span data-part="lent" className="shrink-0 text-xs text-ink-tertiary whitespace-nowrap">
                    Document of {layerName(lent.from)}
                  </span>
                )}
              </div>
              {/* `fileOverride`: the viewer reads this file and leaves the
                  focused entity's file atoms alone (a draft has none). */}
              {override && <DocumentViewer key={override.url} fileOverride={override} showMinimap={false} />}
            </div>
          )}
          <div
            ref={setPaneEl}
            data-gutter-host
            data-part="form"
            className={`gutter-host-main relative min-w-0 min-h-0 flex flex-col bg-paper overflow-clip ${
              beside ? `${parent ? "w-[min(44rem,50%)] lg:w-[min(38rem,44%)]" : "w-[min(44rem,50%)]"} shrink-0 border-s border-border` : "flex-1"
            }`}
          >
            <ModalHostProvider host={paneEl}>
              {focusArrived && (
                <MetadataEditBody
                  // A draft whose template changed is a new form over the new
                  // template's record (see `retypeDraftAtom`).
                  key={`${draftId}:${entity?.typeId}`}
                  compact={beside || phone}
                  sessionId={sessionId}
                  dirtyLabel={`New ${typeName}`}
                  onCancel={() => {
                    // On the next tick, once the form has left the dirty
                    // registry, so nothing asks about what Cancel discards.
                    window.setTimeout(() => (parent ? closeChild() : discardStack()), 0);
                  }}
                  onSave={save}
                  draft={{ ...(parent ? {} : { onSaveAndNew: saveAndNew }), beside, measure: true }}
                />
              )}
              {/* A relationship field's pill or "Source": the connected
                  entity, over the form. */}
              <div data-part="overlay-layer" className="absolute inset-0 pointer-events-none [&>[role=dialog]]:pointer-events-auto" style={{ zIndex: 20 }}>
                <EntityPreviewSlideOver />
              </div>
            </ModalHostProvider>
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmAll}
        title={dirtyDrafts.length === 1 ? dirtyDrafts[0].prompt : `Discard ${dirtyDrafts.length} new entities?`}
        message={dirtyDrafts.map((d) => d.message).filter(Boolean).join(" ")}
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        variant="danger"
        z="z-[60]"
        onConfirm={() => {
          setConfirmAll(false);
          discardStack();
        }}
        onCancel={() => setConfirmAll(false)}
      />
    </>
  );
}
