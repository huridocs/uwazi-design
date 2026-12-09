import type { Entity } from "../data/entities";

const KEY = "uwazi:session-started";

/** When this browser session started, to the second, as `intake.createdAt`
 *  is written. Kept in sessionStorage so a reload stays in the same session. */
export const SESSION_STARTED_AT: string = (() => {
  const now = new Date().toISOString().slice(0, 19) + "Z";
  try {
    const kept = sessionStorage.getItem(KEY);
    if (kept) return kept;
    sessionStorage.setItem(KEY, now);
  } catch {
    // No storage (private mode, tests): the session starts at load.
  }
  return now;
})();

/** The Status facet's "Created this session": a record whose intake was
 *  written after the session started. Seed records have no intake.
 *  Uwazi has no session; there the value would be "last 24 hours", from
 *  `creationDate` (`handoff/DATA-SEAMS.md` §10). */
export const createdThisSession = (e: Entity) => !!e.intake && e.intake.createdAt >= SESSION_STARTED_AT;

/** "Date added": the day first, then the second a record of this session was
 *  created, so records added on one day keep the order they were made in.
 *  A seed record (no intake) sorts before a created one of the same day. */
export const compareDateAdded = (a: Entity, b: Entity) =>
  (a.createdAt ?? "").localeCompare(b.createdAt ?? "") ||
  (a.intake?.createdAt ?? "").localeCompare(b.intake?.createdAt ?? "");
