import type { MetadataField } from "../data/metadata";
import { fieldIssue, valueKindOf } from "./createRules";
import { parseDateValue } from "./dateValue";
import { withGeo, withLink, withRanges } from "./typedValues";

/** A value typed into a table cell, read as its property's type: the parsers
 *  and the one-value check that Batch entry's grid and the Library List's
 *  in-place cells share, so a cell reads a value the same way in both. */

/** A link cell: a URL, or Uwazi's "label|url". */
export function linkParts(v: string): { label: string; url: string } {
  const at = v.indexOf("|");
  return at < 0 ? { label: "", url: v.trim() } : { label: v.slice(0, at).trim(), url: v.slice(at + 1).trim() };
}

/** A geolocation cell: Uwazi's "lat|lon", or "lat, lon". Null when the text
 *  is not two numbers on the globe. */
export function geoParts(v: string): { lat: number; lon: number } | null {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[|,;]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(v);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** A day as the record writes dates: dd/mm/yyyy. */
export const asRecordDate = (d: Date) => `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;

/** A date range cell: Uwazi's "from:to" (either end may be empty), or
 *  "from – to". Each end as the record writes dates; null when an end is not
 *  a date or both are empty. */
export function rangeParts(v: string): { from: string; to: string } | null {
  const sep = v.includes(":") ? ":" : v.includes("–") ? "–" : v.includes(" - ") ? " - " : null;
  const [a, b] = sep ? [v.slice(0, v.indexOf(sep)), v.slice(v.indexOf(sep) + sep.length)] : [v, ""];
  const from = a.trim() ? parseDateValue(a) : null;
  const to = b.trim() ? parseDateValue(b) : null;
  if ((a.trim() && !from) || (b.trim() && !to) || (!from && !to)) return null;
  return { from: from ? asRecordDate(from) : "", to: to ? asRecordDate(to) : "" };
}

/** The typed values a display string cannot hold, written with it: a date as
 *  the record writes dates, a link's label and address, a place, a range. */
export function typedFromText(f: MetadataField, raw: string): Partial<MetadataField> {
  if (f.type === "date" && !f.list) {
    const d = parseDateValue(raw);
    return d ? { value: asRecordDate(d) } : { value: raw };
  }
  if (f.type === "link") return withLink(linkParts(raw));
  if (f.propertyType === "geolocation") {
    const geo = geoParts(raw);
    return geo ? withGeo(geo) : { value: raw };
  }
  if (f.propertyType === "daterange") {
    const range = rangeParts(raw);
    return range ? withRanges([range], false) : { value: raw };
  }
  return { value: raw };
}

/** What is wrong with one typed value of a field that is not a select or a
 *  relationship, as a cell's line says it after "Row N, Column: ", or null.
 *  Warnings (a far-off date, an http link) are not problems here. */
export function scalarCellMessage(f: MetadataField, v: string): string | null {
  if (f.propertyType === "geolocation") return geoParts(v) ? null : `“${v}” is not a location; use latitude|longitude (14.6349|-90.5069).`;
  if (f.propertyType === "daterange") return rangeParts(v) ? null : `“${v}” is not a date range; use dd/mm/yyyy:dd/mm/yyyy.`;
  const issue = fieldIssue(f, f.type === "link" ? linkParts(v).url : v);
  if (issue?.severity !== "error") return null;
  return valueKindOf(f) === "date"
    ? `“${v}” is not a date; use dd/mm/yyyy.`
    : valueKindOf(f) === "numeric"
      ? `“${v}” is not a number.`
      : f.type === "link"
        ? `“${v}” is not a link; use label|https://… or the address alone.`
        : issue.message.charAt(0).toLowerCase() + issue.message.slice(1);
}
