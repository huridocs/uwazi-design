import { useCallback, useMemo, useState, type SetStateAction } from "react";
import { useRegisterDirtyForm } from "./useDirtyGuard";
import { deepEqual } from "../utils/deepEqual";
import { discardChangesMessage, discardChangesPrompt } from "../utils/createRules";

/** How many values differ between a draft and its save: the keys of an object
 *  draft, the items of a list. A nested change counts once, at the top. */
function changedCount<T>(draft: T, saved: T): number {
  if (Array.isArray(draft) && Array.isArray(saved)) {
    let n = Math.abs(draft.length - saved.length);
    for (let i = 0; i < Math.min(draft.length, saved.length); i++) if (!deepEqual(draft[i], saved[i])) n++;
    return n;
  }
  if (draft && saved && typeof draft === "object" && typeof saved === "object") {
    const keys = new Set([...Object.keys(draft), ...Object.keys(saved)]);
    let n = 0;
    for (const k of keys) if (!deepEqual((draft as Record<string, unknown>)[k], (saved as Record<string, unknown>)[k])) n++;
    return n;
  }
  return deepEqual(draft, saved) ? 0 : 1;
}

/** One settings form's edit session: the draft the inputs edit, and the saved
 *  value it is compared with. `dirty` is the two being structurally unequal,
 *  so undoing an edit by hand, or saving, clears it; a dialog closed with no
 *  change leaves it clear too.
 *
 *  Registers with the dirty guard while mounted (`useRegisterDirtyForm`), so
 *  the rail, the back arrow, the breadcrumb, the mobile back chevron, a corpus
 *  switch and a reload all ask before discarding. Cancel is an explicit
 *  discard and does not ask.
 *
 *  The guard's dialog asks "Discard changes to “name”?" (the record's saved
 *  `name`; without one, "Discard changes?") and says how many values would be
 *  lost, with Keep editing and Discard.
 *
 *  `saved` seeds both on mount. After a Save, call `markSaved()` (or
 *  `markSaved(stored)` when the store normalised the value) so a page that
 *  stays open reads clean again. */
export function useSettingsDraft<T>({ id, label, saved, name }: { id: string; label: string; saved: T; name?: string }) {
  const [baseline, setBaseline] = useState<T>(saved);
  const [draft, setDraftState] = useState<T>(saved);
  // Compared when the draft or baseline changes, not on every render: a long
  // editor re-renders on scroll and hover, and the walk is over every value.
  const dirty = useMemo(() => !deepEqual(draft, baseline), [draft, baseline]);
  const changed = useMemo(() => (dirty ? changedCount(draft, baseline) : 0), [dirty, draft, baseline]);
  useRegisterDirtyForm(`settings:${id}`, label, dirty, discardChangesPrompt(name), discardChangesMessage(changed));

  const setDraft = useCallback((next: SetStateAction<T>) => setDraftState(next), []);
  /** Merge fields into an object draft. */
  const update = useCallback(
    (patch: Partial<T>) => setDraftState((d) => ({ ...d, ...patch })),
    [],
  );
  /** A `useState`-style setter for one field of an object draft, so a form
   *  that kept each field in its own state reads the same. */
  const setField = useCallback(
    <K extends keyof T>(key: K) =>
      (next: SetStateAction<T[K]>) =>
        setDraftState((d) => ({
          ...d,
          [key]: typeof next === "function" ? (next as (prev: T[K]) => T[K])(d[key]) : next,
        })),
    [],
  );
  const markSaved = useCallback(
    (next?: T) => {
      const value = next === undefined ? draft : next;
      setBaseline(value);
      setDraftState(value);
    },
    [draft],
  );
  const discard = useCallback(() => setDraftState(baseline), [baseline]);

  return { draft, setDraft, update, setField, dirty, markSaved, discard, saved: baseline };
}
