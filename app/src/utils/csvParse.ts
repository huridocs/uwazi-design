/** Reading an import file in the browser: a CSV as rows of cells, and a ZIP
 *  as the files at its root. Both are small on purpose; neither needs a
 *  dependency. */

/* ── CSV ────────────────────────────────────────────────────────────────── */

export interface ParsedCsv {
  /** The first row, trimmed. */
  header: string[];
  /** Every other row that holds anything, padded to the header's length.
   *  `line[i]` is the spreadsheet row of `rows[i]` (the header is row 1). */
  rows: string[][];
  line: number[];
  delimiter: "," | ";" | "\t";
  /** The row whose quote never closes: every later row was read into one
   *  of its cells. */
  openQuote?: number;
}

/** The delimiter of a CSV, read from its first line outside quotes: the one
 *  that splits it into the most cells. Excel writes ";" where the comma is
 *  the decimal mark. */
function delimiterOf(text: string): ParsedCsv["delimiter"] {
  const counts = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) break;
    else if (!quoted && ch in counts) counts[ch as keyof typeof counts]++;
  }
  return counts[";"] > counts[","] && counts[";"] >= counts["\t"] ? ";" : counts["\t"] > counts[","] ? "\t" : ",";
}

/** RFC 4180: quoted cells may hold the delimiter, line breaks and doubled
 *  quotes. A byte order mark is dropped; rows with no value are left out. */
export function parseCsv(input: string): ParsedCsv {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const delimiter = delimiterOf(text);
  const all: string[][] = [];
  const lines: number[] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let quoteAt = 0;
  let n = 1;
  const endRow = () => {
    row.push(cell);
    cell = "";
    if (row.some((v) => v.trim())) {
      all.push(row);
      lines.push(n);
    }
    row = [];
    n++;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && !cell.trim()) {
      cell = "";
      quoted = true;
      quoteAt = n;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cell += ch;
  }
  if (cell || row.length) endRow();
  const header = (all[0] ?? []).map((h) => h.trim());
  const width = header.length;
  return {
    header,
    rows: all.slice(1).map((r) => Array.from({ length: Math.max(width, r.length) }, (_, j) => (r[j] ?? "").trim())),
    line: lines.slice(1),
    delimiter,
    ...(quoted ? { openQuote: quoteAt } : {}),
  };
}

/** One CSV cell, quoted when it has to be. */
export const csvCell = (v: string | number): string => {
  const s = String(v);
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const csvText = (rows: (string | number)[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";

/** A spreadsheet's bytes as text. UTF-8 when they are valid UTF-8 (a byte
 *  order mark is dropped); otherwise Windows-1252, what Excel's "CSV (Comma
 *  delimited)" writes on Windows. Reading those bytes as UTF-8 would turn
 *  every accented letter into "�". */
export function decodeCsv(bytes: Uint8Array): { text: string; encoding: "utf-8" | "windows-1252" } {
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "utf-8" };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(bytes), encoding: "windows-1252" };
  }
}

/** A value with a character that was not read ("�"): never a thesaurus
 *  value. */
export const garbled = (v: string) => v.includes("\uFFFD");

/** Whether a file's bytes read as text. A PDF renamed to .csv, or anything
 *  with control characters, is not a spreadsheet. */
export const looksBinary = (text: string) => /[\u0000-\u0008\u000e-\u001f]/.test(text.slice(0, 4096));

/* ── ZIP ────────────────────────────────────────────────────────────────── */

export interface ZipArchive {
  /** Paths as the archive names them ("import.csv", "docs/a.pdf"). */
  names: string[];
  /** A file at the archive's root, by name (compared NFC), typed by its
   *  extension. */
  file: (name: string) => Promise<File | null>;
}

interface ZipEntry {
  /** NFC: the same name stored decomposed (macOS) or composed matches. */
  name: string;
  method: number;
  packed: number;
  size: number;
  offset: number;
}

/** Code page 437, bytes 0x80–0xFF: the names Windows' "Send to compressed
 *  folder" writes without the UTF-8 flag. */
const CP437 =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0";
const utf8 = new TextDecoder("utf-8", { fatal: true });
/** An entry's name. With general-purpose bit 11 set it is UTF-8. Without it
 *  the ZIP format says CP437, but macOS writes UTF-8 and does not set the
 *  bit: bytes that are valid UTF-8 are read as UTF-8, anything else as
 *  CP437 (an accented CP437 name is almost never valid UTF-8). */
function entryName(bytes: Uint8Array, flagUtf8: boolean): string {
  let name: string;
  if (flagUtf8) name = new TextDecoder().decode(bytes);
  else
    try {
      name = utf8.decode(bytes);
    } catch {
      name = Array.from(bytes, (b) => (b < 0x80 ? String.fromCharCode(b) : CP437[b - 0x80])).join("");
    }
  return name.normalize("NFC");
}

/** A file's media type from its extension: a blob URL serves it, and pdf.js
 *  refuses a document served with no type. */
const MIME: Record<string, string> = {
  pdf: "application/pdf",
  txt: "text/plain",
  csv: "text/csv",
  html: "text/html",
  htm: "text/html",
  json: "application/json",
  xml: "application/xml",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  rtf: "application/rtf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  tif: "image/tiff",
  tiff: "image/tiff",
  heic: "image/heic",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  flac: "audio/flac",
  aac: "audio/aac",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  avi: "video/x-msvideo",
  mkv: "video/x-matroska",
};
export const mimeOf = (name: string) => MIME[name.toLowerCase().split(".").pop() ?? ""] ?? "application/octet-stream";

/** The archive's directory: every entry's name and where its bytes are.
 *  Stored and deflated entries are read (what every zip tool writes); ZIP64
 *  archives, over 4 GB or 65,535 entries, are not. Throws when the bytes are
 *  not a ZIP. */
export async function openZip(blob: Blob): Promise<ZipArchive> {
  const tail = new DataView(await blob.slice(Math.max(0, blob.size - 65_557)).arrayBuffer());
  let at = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--)
    if (tail.getUint32(i, true) === 0x06054b50) {
      at = i;
      break;
    }
  if (at < 0) throw new Error("not a ZIP archive");
  const count = tail.getUint16(at + 10, true);
  const dirSize = tail.getUint32(at + 12, true);
  const dirAt = tail.getUint32(at + 16, true);
  if (dirAt === 0xffffffff || count === 0xffff) throw new Error("a ZIP64 archive");
  const dir = new DataView(await blob.slice(dirAt, dirAt + dirSize).arrayBuffer());
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < count && p + 46 <= dir.byteLength; i++) {
    if (dir.getUint32(p, true) !== 0x02014b50) break;
    const nameLen = dir.getUint16(p + 28, true);
    const name = entryName(new Uint8Array(dir.buffer, p + 46, nameLen), (dir.getUint16(p + 8, true) & 0x800) !== 0);
    entries.push({ name, method: dir.getUint16(p + 10, true), packed: dir.getUint32(p + 20, true), size: dir.getUint32(p + 24, true), offset: dir.getUint32(p + 42, true) });
    p += 46 + nameLen + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  // Folder entries and the files macOS adds are not content.
  const files = entries.filter((e) => !e.name.endsWith("/") && !e.name.startsWith("__MACOSX/") && !e.name.split("/").pop()!.startsWith("."));
  const byName = new Map(files.map((e) => [e.name, e]));
  return {
    names: files.map((e) => e.name),
    file: async (asked) => {
      const name = asked.normalize("NFC");
      const e = byName.get(name);
      if (!e) return null;
      const local = new DataView(await blob.slice(e.offset, e.offset + 30).arrayBuffer());
      const start = e.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
      const packed = blob.slice(start, start + e.packed);
      if (e.method === 0) return new File([packed], name, { type: mimeOf(name) });
      if (e.method !== 8 || typeof DecompressionStream === "undefined") return null;
      const bytes = await new Response(packed.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob();
      return new File([bytes], name, { type: mimeOf(name) });
    },
  };
}
