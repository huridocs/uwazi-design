import { pdfjs } from "react-pdf";
import "./pdfWorker";

/** What the draft form says about an attached PDF before it is uploaded:
 *  its page count, and the language its first pages are written in when
 *  that can be told. Read in the browser from the local file. */
export interface PdfFacts {
  pages: number;
  /** English name of the language, absent when the text does not say. */
  language?: string;
  /** The start of page 1's text, for a preview; absent when the page has
   *  none (a scan). */
  firstLines?: string;
}

/** The commonest words of each language the collections hold. A page is
 *  taken to be in the language whose words it uses most. */
const WORDS: Record<string, string[]> = {
  English: ["the", "and", "of", "to", "in", "that", "is", "was", "for", "with", "by", "on", "this", "which"],
  Spanish: ["de", "la", "el", "que", "en", "los", "del", "las", "por", "con", "una", "para", "se", "su"],
  French: ["de", "la", "le", "les", "et", "des", "du", "que", "dans", "est", "pour", "une", "au", "sur"],
  Portuguese: ["de", "que", "não", "em", "uma", "os", "do", "da", "para", "com", "dos", "pela", "ao", "são"],
};

/** The language of a text sample, or undefined when it is too short or no
 *  language leads clearly. Arabic is told by its script. */
export function guessLanguage(text: string): string | undefined {
  const letters = text.replace(/[^\p{L}]/gu, "");
  if (letters.length < 40) return undefined;
  const arabic = (letters.match(/[؀-ۿ]/g) ?? []).length;
  if (arabic > letters.length / 2) return "Arabic";
  const tokens = text.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  const scores = Object.entries(WORDS)
    .map(([name, words]) => [name, tokens.filter((t) => words.includes(t)).length] as const)
    .sort((a, b) => b[1] - a[1]);
  const [best, second] = scores;
  // A clear lead: enough hits, and ahead of the runner-up (Spanish, French
  // and Portuguese share "de", "la", "que").
  return best[1] >= 5 && best[1] >= second[1] * 1.25 ? best[0] : undefined;
}

const cache = new WeakMap<File, Promise<PdfFacts | null>>();

/** The facts of a local PDF, read once per file object; null when pdf.js
 *  cannot open it (the file still uploads). */
export function pdfFacts(file: File): Promise<PdfFacts | null> {
  const hit = cache.get(file);
  if (hit) return hit;
  const p = read(file).catch(() => null);
  cache.set(file, p);
  return p;
}

async function read(file: File): Promise<PdfFacts> {
  // The bytes, not a blob URL: pdf.js reads a URL through its network
  // stream, which fails on a blob's empty response headers in Chromium
  // ("Failed to construct 'Headers'") and on a URL revoked mid-read.
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    let text = "";
    let firstLines = "";
    for (let n = 1; n <= Math.min(2, doc.numPages) && text.length < 4000; n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      const page = content.items.map((i) => ("str" in i ? i.str : "")).join(" ");
      if (n === 1) firstLines = page.replace(/\s+/g, " ").trim().slice(0, 420);
      text += ` ${page}`;
    }
    return { pages: doc.numPages, language: guessLanguage(text), ...(firstLines ? { firstLines } : {}) };
  } finally {
    void task.destroy();
  }
}
