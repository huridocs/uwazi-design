import { formatDate, type DatePattern } from "./dateFormat";

/** A file's date in the collection's pattern (`formatDate`). A file with no
 *  date (CEJIL's carry none) reads blank, never "Invalid Date". */
export function formatFileDate(iso: string, pattern?: DatePattern): string {
  return formatDate(iso, pattern);
}

/** Same UTC pinning, `MM/DD/YYYY` shape (the Import CSV tables). */
export function formatSlashDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${mm}/${dd}/${d.getUTCFullYear()}`;
}

/** Same UTC pinning, `MMM D` shape (issue/entity row dates). */
export function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** A record's created or edited date, in the collection's pattern
 *  (`formatDate`). An unparseable value is returned as it is stored rather
 *  than as "Invalid Date". */
export function formatRecordDate(iso: string, pattern?: DatePattern): string {
  return formatDate(iso, pattern) || iso;
}
