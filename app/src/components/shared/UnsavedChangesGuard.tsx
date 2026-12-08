import { useEffect } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  confirmPendingNavigationAtom,
  dirtyFormAtom,
  pendingNavigationAtom,
} from "../../atoms/dirtyGuard";
import { ConfirmDialog } from "./ConfirmDialog";

/** App-level mount for the dirty-form guard: renders the discard-confirm
 *  dialog whenever a navigation is parked in `pendingNavigationAtom`, and
 *  keeps a `beforeunload` listener attached only while something is dirty so
 *  a browser-level exit (reload, tab close) also warns. */
export function UnsavedChangesGuard() {
  const dirty = useAtomValue(dirtyFormAtom);
  const [pending, setPending] = useAtom(pendingNavigationAtom);
  const confirmPending = useSetAtom(confirmPendingNavigationAtom);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Chrome still requires returnValue to trigger the native prompt.
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  return (
    <ConfirmDialog
      open={pending !== null}
      // The form names what discarding it loses: the record and how many
      // values (UX audit M1), or a new entity that does not exist yet. With
      // several dirty forms the dialog names them all.
      title={pending?.prompt ?? "Discard changes?"}
      message={pending?.prompt ? (pending.message ?? "Nothing of it has been saved.") : `${pending?.label ?? "Your changes"} will be\u00a0lost.`}
      confirmLabel="Discard"
      cancelLabel="Keep editing"
      variant="danger"
      onConfirm={confirmPending}
      onCancel={() => setPending(null)}
    />
  );
}
