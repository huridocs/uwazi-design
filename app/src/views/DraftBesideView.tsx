import { useEffect, useMemo, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { draftBesideAtom, draftEntityIdAtom, draftFilesAtom, draftPlaceRequestAtom } from "../atoms/entityChanges";
import { breakpointAtom } from "../atoms/viewport";
import { getEntity, getEntityType } from "../data/entities";
import { SplitView } from "../components/layout/SplitView";
import { Breadcrumb } from "../components/layout/Breadcrumb";
import { DocumentViewer } from "../components/viewer/DocumentViewer";
import { EntityDrawerPreview } from "../components/library/EntityDrawerPreview";
import { DRAWER_MIN_WIDTH } from "../hooks/useDrawerWidth";

let nonce = 0;

/** A new entity's form beside its document ("Open beside the document").
 *
 *  The draft that was in the Library's drawer, in two panes: its primary PDF
 *  in the main pane, read from the local file (nothing is uploaded until
 *  Save), and the same form in the drawer pane. The draft, its files and its
 *  pins are the same objects; nothing is saved by the move. Click-to-fill is
 *  armed on arrival (`MetadataView`'s form), and the document's floating
 *  menu offers Fill and Copy only: there is no entity to link yet.
 *
 *  There is no tab strip: a draft has no Relationships or Files tab. The
 *  breadcrumb's Library link puts the draft back in the Library's drawer and
 *  asks nothing, since nothing is lost. Cancel and × ask as they do there.
 *  After Save the entity view opens on the saved entity.
 *
 *  Shown by `App` in place of the Library while `draftBesideAtom` names the
 *  draft. Desktop and tablet only: on a phone, or once the draft or its PDF
 *  is gone, the atom is cleared and the Library comes back. */
export function DraftBesideView() {
  const id = useAtomValue(draftBesideAtom);
  const draftId = useAtomValue(draftEntityIdAtom);
  const held = useAtomValue(draftFilesAtom);
  const setBeside = useSetAtom(draftBesideAtom);
  const requestPlace = useSetAtom(draftPlaceRequestAtom);
  const phone = useAtomValue(breakpointAtom) === "mobile";
  const primary = held && held.id === id ? held.files.find((f) => f.role === "document") : undefined;
  const file = primary?.file;

  // The local file as a URL the viewer can read; revoked when the file
  // changes or the view goes.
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

  const live = !!id && id === draftId && !!file && !phone;
  useEffect(() => {
    if (id && !live) setBeside(null);
  }, [id, live, setBeside]);
  if (!live || !id) return null;

  const typeName = getEntityType(getEntity(id)?.typeId ?? "")?.name ?? "entity";
  const left = (
    <div data-gutter-host data-component="DraftBesideView" className="gutter-host flex flex-col h-full min-h-0 bg-paper">
      <div className="bleed shrink-0 flex items-center gap-2 h-10 border-b border-border">
        <Breadcrumb
          segments={[
            // The form writes what it holds into the draft, then moves.
            { label: "Library", onClick: () => requestPlace({ beside: false, nonce: ++nonce }) },
            { label: `New ${typeName}` },
          ]}
        />
        <span className="inline-flex w-fit px-2 py-0.5 text-meta font-semibold rounded-md bg-vellum text-ink-secondary whitespace-nowrap">
          Not saved
        </span>
        <span className="ms-auto min-w-0 truncate text-xs text-ink-tertiary" title={file!.name}>
          {file!.name}
        </span>
      </div>
      {/* `fileOverride`: the viewer reads this file and leaves the focused
          entity's file atoms alone (a draft has none). */}
      {override && <DocumentViewer key={override.url} fileOverride={override} showMinimap={false} />}
    </div>
  );

  return (
    <SplitView
      left={left}
      right={<EntityDrawerPreview entityId={id} closeLabel="Close" />}
      defaultRightWidth={480}
      minRightWidth={DRAWER_MIN_WIDTH}
    />
  );
}
