/** A link typed into a table cell (Batch entry's grid, the Library List):
 *  Uwazi's "label|url" or the address alone. No imports, so the checks under
 *  `scripts/` run it as the app does. */

/** The label and the address. The address follows the LAST "|", so a label
 *  may hold one ("A|B|https://…"), as the List writes a stored link back. */
export function linkParts(v: string): { label: string; url: string } {
  const at = v.lastIndexOf("|");
  return at < 0 ? { label: "", url: v.trim() } : { label: v.slice(0, at).trim(), url: v.slice(at + 1).trim() };
}

/** An address typed without its scheme ("example.org/x") reads as https,
 *  as a browser's address bar does. Anything with a scheme, a space, an "@"
 *  or no dot in its host is left as typed, for the check to refuse. */
export function withScheme(url: string): string {
  if (/^[a-z][a-z\d+.-]*:/i.test(url) || /\s/.test(url)) return url;
  const host = url.split(/[/?#]/, 1)[0];
  return host.includes(".") && !host.includes("@") && !host.startsWith(".") && !host.endsWith(".") ? `https://${url}` : url;
}

/** What a committed link cell stores: its label and the address with its
 *  scheme. */
export function linkValue(v: string): { label: string; url: string } {
  const p = linkParts(v);
  return { label: p.label, url: withScheme(p.url) };
}

/** Why a typed link is refused, as a cell's line says it, or null. An http
 *  link passes (the form warns about it; a cell does not). `stored` is the
 *  address the record holds: a commit that leaves it as it is (a label
 *  edit) is not checked, so a stored address without a scheme does not
 *  block its label. */
export function linkCellMessage(v: string, stored?: string): string | null {
  if (stored !== undefined && linkParts(v).url === stored) return null;
  const refused = `“${v}” is not a link; use label|https://… or the address alone.`;
  const { url } = linkValue(v);
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? null : refused;
  } catch {
    return refused;
  }
}
