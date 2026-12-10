import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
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
  draftLiveTitleAtom,
  draftOriginPaneAtom,
  draftParentsAtom,
  draftVersionAtom,
  recordCreatedUndoAtom,
  undoAtom,
  undoStatusAtom,
  type DraftParent,
} from "../../atoms/entityChanges";
import { closeEntityInEveryPane, ENTITY_VIEW_ATOMS, rightPaneStore } from "../../atoms/librarySplit";
import { BAR_GHOST } from "../shared/warmButton";
import { libraryPaneSideAtom } from "../../atoms/paneSide";
import { filtersDrawerBase, overlayEntityBase, overlayStackBase } from "../../atoms/rightPane";
import { focusedEntityIdAtom, focusEntityForPreviewAtom } from "../../atoms/focusedEntity";
import { fillTargetAtom } from "../../atoms/fillTarget";
import { startNextDraftAtom } from "../../atoms/draftPrefill";
import { dirtyFormsListAtom, draftsDiscardedAtom } from "../../atoms/dirtyGuard";
import { useRegisterDirtyForm } from "../../hooks/useDirtyGuard";
import { attachUploadsAtom, cancelUploadsOfAtom } from "../../atoms/fileUploads";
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
import { MetadataEditBody, TemplatePicker, TEMPLATE_SWITCH_NOTE } from "../../views/MetadataView";
import { DocumentViewer } from "../viewer/DocumentViewer";
import { EntityPreviewSlideOver } from "../relationships/EntityPreviewSlideOver";
import { MobileOverlayStack } from "../relationships/MobileOverlayStack";
import { dragHasFiles } from "../../utils/pickFiles";

/** What the modal keeps to itself: the focus (the draft), the viewer's page,
 *  selection and click-to-fill, and the preview's slide-over stack. The view
 *  under the modal keeps its own, so an entity being edited there is not
 *  replaced by the draft opened from one of its fields. It is also the Split
 *  pane the draft was started from (`draftOriginPaneAtom`), so its forms
 *  register as that pane's. */
const SCOPED = [...ENTITY_VIEW_ATOMS, overlayEntityBase, overlayStackBase, filtersDrawerBase, libraryPaneSideAtom];

let nonce = 0;

/** The form's width beside the document, as dragged, for the session. */
const SPLIT_KEY = "create-entity:form-width";
/** The least either pane keeps: 24rem. */
const SPLIT_MIN = 384;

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
  const scope = useMemo(() => {
    const s = createScope({
      atoms: SCOPED,
      // The store `useStore` returns is jotai's internal store under its public type.
      parentStore: parent as unknown as Parameters<typeof createScope>[0]["parentStore"],
      name: "create-entity",
    });
    s.set(libraryPaneSideAtom, parent.get(draftOriginPaneAtom));
    return s;
  }, [parent]);
  return (
    <ScopeProvider scope={scope}>
      <Layers root={parent} />
    </ScopeProvider>
  );
}

const typeNameOf = (typeId: string | undefined) => getEntityType(typeId ?? "")?.name ?? "entity";
/** How a layer is named in the path and the rail. */
type LayerId = { kind: "draft" | "entity"; typeId: string | undefined; title: string };
/** How each layer is named in the path, the rail and the dialog's title:
 *  by its title when it has one, else "New <template>" (an existing entity
 *  with no title, its template). Untitled layers that would read the same
 *  take their place among them from the second on: "New Court Case",
 *  "New Court Case 2". */
export function layerNames(layers: LayerId[]): string[] {
  const seen = new Map<string, number>();
  return layers.map((l) => {
    const title = l.title.trim();
    if (title) return title;
    const base = l.kind === "draft" ? `New ${typeNameOf(l.typeId)}` : typeNameOf(l.typeId);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base} ${n}`;
  });
}

/** A draft put aside for a child stays in the dirty registry while its form
 *  is unmounted, so a reload, a closed tab and every guarded navigation still
 *  ask about it. */
function WaitingDraft({ parent }: { parent: DraftParent }) {
  useRegisterDirtyForm(
    `create-entity-waiting:${parent.id}`,
    `New ${typeNameOf(parent.typeId)}`,
    !!parent.touched,
    discardNewEntityPrompt(typeNameOf(parent.typeId)),
    parent.discardMessage,
    parent.id,
  );
  return null;
}

function Layers({ root }: { root: ReturnType<typeof useStore> }) {
  const draftId = useAtomValue(draftEntityIdAtom);
  // Re-read when the draft is rewritten in place (its template changed).
  useAtomValue(draftVersionAtom);
  const parents = useAtomValue(draftParentsAtom);
  const parent = parents[parents.length - 1];
  const liveTitle = useAtomValue(draftLiveTitleAtom);
  const language = useAtomValue(languageAtom);
  const phone = useAtomValue(breakpointAtom) === "mobile";
  const store = useStore();
  const commitDraft = useSetAtom(commitDraftAtom);
  const attachUploads = useSetAtom(attachUploadsAtom);
  const startNextDraft = useSetAtom(startNextDraftAtom);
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
  /* The guard's Discard (a navigation from under the modal, as a
     notification's Open) covered these drafts: they go with it. */
  const discarded = useAtomValue(draftsDiscardedAtom);
  const seenDiscard = useRef(discarded);
  useEffect(() => {
    if (seenDiscard.current === discarded) return;
    seenDiscard.current = discarded;
    discardStack();
  }, [discarded, discardStack]);

  /* ── Dropped files ── A file dropped anywhere on the modal (the document,
     the rail, the header, the scrim) is the open draft's: its Files section
     listens on the whole dialog (`dropHost`). What that does not take (a
     phone has no drop row; a confirm is open) is still stopped here, or the
     browser would open the file and leave the app. */
  const dropHost = useMemo(
    () => ({
      get current() {
        return panelRef.current?.closest<HTMLElement>("[data-component=CreateEntityModal]") ?? null;
      },
    }),
    [],
  );
  useEffect(() => {
    const stop = (e: DragEvent) => {
      if (dragHasFiles(e.dataTransfer)) e.preventDefault();
    };
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);

  /* ── What the last child save did ── The navbar and its Beacon are under
     this dialog, so the parent's bar says it: "Created Ana Ministerio · Undo",
     until the next save, a close or the Undo. The notification is recorded as
     always and is in the Beacon once the dialog closes. */
  /* ── The split between the document and the form ── a handle on the
     form's start edge. The width is the reader's for the session; each pane
     keeps at least 24rem. Unset, the form takes its default share. */
  const rowRef = useRef<HTMLDivElement | null>(null);
  const formRef = useRef<HTMLDivElement | null>(null);
  const [formW, setFormW] = useState<number | null>(() => {
    const v = Number(sessionStorage.getItem(SPLIT_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  });
  const [bounds, setBounds] = useState<{ min: number; max: number; room: number } | null>(null);
  /** The form's width as laid out, for the handle's value while undragged. */
  const [laidW, setLaidW] = useState(0);
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row || !beside) return;
    const measure = () => {
      const rail = row.querySelector<HTMLElement>("[data-component=LayerRail]")?.getBoundingClientRect().width ?? 0;
      const room = row.getBoundingClientRect().width - rail;
      setBounds(room >= SPLIT_MIN * 2 ? { min: SPLIT_MIN, max: room - SPLIT_MIN, room } : null);
      setLaidW(formRef.current?.getBoundingClientRect().width ?? 0);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(row);
    if (formRef.current) ro.observe(formRef.current);
    return () => ro.disconnect();
  }, [beside, parents.length]);
  const clampW = (w: number) => (bounds ? Math.round(Math.min(bounds.max, Math.max(bounds.min, w))) : w);
  const resize = (w: number) => {
    const next = clampW(w);
    setFormW(next);
    sessionStorage.setItem(SPLIT_KEY, String(next));
  };
  const currentW = () => formRef.current?.getBoundingClientRect().width ?? 0;
  const startDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!bounds) return;
    e.preventDefault();
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const x0 = e.clientX;
    const w0 = currentW();
    const move = (ev: PointerEvent) => resize(w0 + (rtl ? ev.clientX - x0 : x0 - ev.clientX));
    // A drag ends on release, on a cancelled pointer (touch, pen) and when
    // the modal goes while it is held.
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
      endDrag.current = null;
    };
    endDrag.current?.();
    endDrag.current = end;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };
  const endDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => endDrag.current?.(), []);
  /** The form's share of the split, in percent: what the handle reports. */
  const share = (w: number) => (bounds ? Math.round((w / bounds.room) * 100) : 0);
  const shownW = beside && bounds && formW !== null ? clampW(formW) : null;

  const [templateRequest, setTemplateRequest] = useState({ typeId: "", nonce: 0 });
  const [lastSaved, setLastSaved] = useState<{ parentId: string; id: string; title: string; ref: string; undone?: boolean } | null>(null);
  const savedRef = lastSaved?.ref;
  const savedUndo = useAtomValue(useMemo(() => undoStatusAtom(savedRef), [savedRef]));
  const undo = useSetAtom(undoAtom);
  const cancelUploadsOf = useSetAtom(cancelUploadsOfAtom);

  if (!draftId) return null;
  const entity = getEntity(draftId);
  const typeName = typeNameOf(entity?.typeId);
  const topTitle = liveTitle?.id === draftId ? liveTitle.title : (entity?.title ?? "");
  const names = layerNames([
    ...parents.map((p) => ({ kind: p.kind, typeId: p.typeId, title: p.title })),
    { kind: "draft" as const, typeId: entity?.typeId, title: topTitle },
  ]);
  const topName = names[names.length - 1];
  const parentName = names[names.length - 2] ?? "";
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
   *  is edited, linked, published or deleted; the files' own patch is its baseline. */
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
    setLastSaved(parent?.kind === "draft" ? { parentId: parent.id, id: draftId, title, ref } : null);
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
      // An existing entity's form holds the link until that form is saved.
      createFromDraft(
        result,
        parent.kind === "draft"
          ? `Added to ${parent.waiting.label}.`
          : `Added to ${parent.waiting.label} in the open form; saving it keeps the\u00a0link.`,
      );
      closeChild({ linked: draftId });
      return;
    }
    createFromDraft(result);
    // The Library shows what was made, unless another form there holds changes.
    // In Split, in the pane the draft was started from.
    const side = store.get(libraryPaneSideAtom);
    const pane = side === "right" ? rightPaneStore(root) : root;
    if (store.get(appViewAtom) === "library" && !forms.some((f) => f.isDirty && f.pane === side && f.draftId !== draftId))
      pane.set(libraryOpenEntityIdAtom, draftId);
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
    startNextDraft({ from: draftId, typeId, corpus, carry: result.fieldsByLang, only: pinned });
  };

  const said = lastSaved?.parentId === draftId ? lastSaved : null;
  const canUndo = !!said && !said.undone && !!savedUndo.op && savedUndo.conflicts === 0;
  const savedStatus = said ? (
    <>
      {/* In a bar too narrow for the sentence (a phone) Undo stands alone;
          the sentence is still read out. */}
      <span className="sr-only @[27rem]:not-sr-only @[27rem]:min-w-0 @[27rem]:truncate">
        {said.undone ? `Undone: ${said.title} was removed` : `Created ${said.title}`}
      </span>
      {canUndo && (
        <>
          <span aria-hidden className="hidden @[27rem]:inline text-ink-muted">·</span>
          <button
            type="button"
            data-part="undo-created"
            aria-label={`Undo creating ${said.title}`}
            onClick={() => {
              // As the notification's Undo: the entity leaves the collection,
              // its files stop uploading, and the field here lets go of it.
              if (!undo(said.ref)) return;
              cancelUploadsOf([said.id]);
              closeEntityInEveryPane([said.id]);
              // The slot says so: it is the status region a screen reader hears.
              setLastSaved({ ...said, undone: true });
            }}
            className={`shrink-0 px-1.5 py-1 -mx-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${BAR_GHOST} ${phone ? "touch-target" : ""}
              focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30`}
          >
            Undo
          </button>
        </>
      )}
    </>
  ) : null;

  const crumbs = [
    ...parents.map((_p, i) => ({ label: names[i], ...(i === parents.length - 1 ? { onClick: cancelTop } : {}) })),
    // The open layer's crumb is "New" with the template switch beside it;
    // the form answers each choice (`draft.templateRequest`). The switch is
    // the modal's, so it keeps the focus while the form mounts again over
    // the new template. A child's template is the field's: a plain name.
    parent || !entity
      ? { label: topName }
      : {
          label: topName,
          text: "New",
          aside: (
            <TemplatePicker
              entityId={draftId}
              value={entity.typeId}
              onChange={(typeId) => setTemplateRequest((r) => ({ typeId, nonce: r.nonce + 1 }))}
              quiet
              note={TEMPLATE_SWITCH_NOTE}
            />
          ),
        },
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
        title={topName}
        hideTitle
        leading={phone && parent ? <LayerBack to={parentName} onClick={cancelTop} /> : undefined}
        header={<LayerBreadcrumb crumbs={crumbs} label="Entities being created" />}
        panelProps={{ "data-layers": String(parents.length + 1) }}
      >
        {parents.map((p) => p.kind === "draft" && <WaitingDraft key={p.id} parent={p} />)}
        <div ref={rowRef} className="bleed-flush flex-1 min-h-0 flex">
          {parent && (
            <LayerRail
              label="Opened from"
              mark={<ModalTypeDot color={getEntityType(parent.typeId)?.color} />}
              kicker={typeNameOf(parent.typeId)}
              title={parentName}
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
                    Document of {names[parents.indexOf(lent.from)]}
                  </span>
                )}
              </div>
              {/* `fileOverride`: the viewer reads this file and leaves the
                  focused entity's file atoms alone (a draft has none). */}
              {override && <DocumentViewer key={override.url} fileOverride={override} showMinimap={false} />}
            </div>
          )}
          {beside && bounds && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Width of the form beside the document"
              aria-valuemin={share(bounds.min)}
              aria-valuemax={share(bounds.max)}
              aria-valuenow={share(shownW ?? laidW)}
              aria-valuetext={`Form ${share(shownW ?? laidW)}% of the width`}
              tabIndex={0}
              data-part="split-handle"
              onPointerDown={startDrag}
              onDoubleClick={() => {
                setFormW(null);
                sessionStorage.removeItem(SPLIT_KEY);
              }}
              onKeyDown={(e) => {
                const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
                const wider = rtl ? "ArrowRight" : "ArrowLeft";
                const narrower = rtl ? "ArrowLeft" : "ArrowRight";
                if (e.key === wider) resize(currentW() + 24);
                else if (e.key === narrower) resize(currentW() - 24);
                else if (e.key === "Home") resize(bounds.min);
                else if (e.key === "End") resize(bounds.max);
                else return;
                e.preventDefault();
              }}
              title="Drag to resize. Double-click to reset."
              className="group relative z-10 w-0 shrink-0 cursor-col-resize focus:outline-none"
            >
              {/* A 9px grip over the panes' shared border; the line shows on
                  hover, while dragging and on keyboard focus. */}
              <span className="absolute inset-y-0 -start-1 w-[9px] flex justify-center">
                <span className="w-px h-full bg-border group-hover:w-[3px] group-hover:bg-ink-muted group-focus-visible:w-[3px] group-focus-visible:bg-carbon transition-[width,background-color]" />
              </span>
            </div>
          )}
          <div
            ref={(el) => {
              setPaneEl(el);
              formRef.current = el;
            }}
            data-gutter-host
            data-part="form"
            // Undragged, the default share still leaves the document its 24rem.
            style={shownW !== null ? { width: shownW } : beside && bounds ? { maxWidth: bounds.max, minWidth: bounds.min } : undefined}
            className={`gutter-host-main relative min-w-0 min-h-0 flex flex-col bg-paper overflow-clip ${
              beside
                ? `${shownW !== null ? "" : parent ? "w-[min(44rem,50%)] lg:w-[min(38rem,44%)]" : "w-[min(44rem,50%)]"} shrink-0 ${bounds ? "" : "border-s border-border"}`
                : "flex-1"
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
                  draft={{
                    ...(parent ? { locked: { typeId: parent.waiting.typeId, field: parent.waiting.label } } : { onSaveAndNew: saveAndNew }),
                    beside,
                    measure: true,
                    dropHost,
                    status: savedStatus,
                    templateRequest: parent ? undefined : templateRequest,
                  }}
                />
              )}
              {/* A relationship field's pill or "Source": the connected
                  entity, over the form. */}
              <div data-part="overlay-layer" className="absolute inset-0 pointer-events-none [&>[role=dialog]]:pointer-events-auto" style={{ zIndex: 20 }}>
                <EntityPreviewSlideOver />
              </div>
              {/* On a phone the preview is a sheet on the shared stack. The
                  app's own `MobileOverlayStack` reads the stack under this
                  modal's scope; this one reads the modal's. */}
              {phone && <MobileOverlayStack />}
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
