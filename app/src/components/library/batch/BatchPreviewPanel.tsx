import { useEffect, useState } from "react";
import { uploadFileOf } from "../../../atoms/fileUploads";
import { KIND_LABEL, type BatchRow } from "../../../utils/batchGrid";
import { pdfFacts, type PdfFacts } from "../../../utils/pdfFacts";
import { PdfPageThumb } from "../../shared/PdfPageThumb";
import { SectionLabel } from "../../shared/SectionLabel";

const sizeOf = (n: number) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** One object URL per local file, kept while the page has the file: the
 *  page thumbnail is cached by URL (`utils/pdfThumb.ts`), and a URL revoked
 *  when the focus moves on would cut a read that is still running. The URL
 *  holds no copy of the bytes. */
const urls = new WeakMap<File, string>();
function urlOf(file: File): string {
  let url = urls.get(file);
  if (!url) urls.set(file, (url = URL.createObjectURL(file)));
  return url;
}

/** The row preview: what the focused row's document is, without leaving the
 *  grid. Page 1 at the panel's width, one line of facts ("Page 1 of 34 ·
 *  Spanish · 2.1 MB") and the first lines of its text, read in the browser
 *  from the local file (`utils/pdfFacts.ts`). An image shows itself; any
 *  other file says there is no preview. The panel is 20rem at the grid's
 *  end and takes the width from the grid, which scrolls. */
export function BatchPreviewPanel({ row, n }: { row: BatchRow | null; n: number }) {
  const ref = row?.doc;
  const file = ref ? uploadFileOf(ref.key) : undefined;
  const url = file && (ref?.kind === "pdf" || ref?.kind === "image") ? urlOf(file) : null;
  const [facts, setFacts] = useState<{ of: File; facts: PdfFacts | null } | null>(null);
  useEffect(() => {
    if (!file || ref?.kind !== "pdf") return;
    let live = true;
    void pdfFacts(file).then((f) => live && setFacts({ of: file, facts: f }));
    return () => {
      live = false;
    };
  }, [file, ref?.kind]);
  const read = facts && facts.of === file ? facts : null;
  const quiet = "text-xs text-ink-tertiary text-pretty";

  return (
    <aside data-component="BatchPreviewPanel" aria-label="Row preview" className="w-[20rem] shrink-0 border-s border-border bg-paper flex flex-col min-h-0 overflow-y-auto px-3 pb-3">
      <div className="flex items-center gap-2 h-10 shrink-0">
        <h3 className="text-sm font-semibold text-ink">{row ? `Row ${n}` : "Row preview"}</h3>
        {ref && <span className="min-w-0 truncate text-xs text-ink-tertiary" title={ref.name}>{ref.name}</span>}
      </div>
      {!row ? (
        <p className={quiet}>Focus a row to see its&nbsp;document.</p>
      ) : !ref ? (
        <p className={quiet}>This row has no&nbsp;document. Drop a PDF on the row to attach&nbsp;one.</p>
      ) : !file ? (
        <p className={quiet}>The browser no longer has this&nbsp;file, so there is no&nbsp;preview.</p>
      ) : ref.kind === "pdf" ? (
        <>
          {/* The box has its size before the page is drawn. */}
          <div className="flex justify-center py-2 bg-warm rounded-md">
            <PdfPageThumb url={url} fill className="w-[11rem] aspect-[3/4] rounded-sm overflow-hidden border border-border-soft bg-paper" />
          </div>
          <p className="mt-2 text-xs text-ink-tertiary" role="status">
            {!read
              ? "Reading page 1…"
              : !read.facts
                ? "This file could not be read. It will still upload."
                : [`Page 1 of ${read.facts.pages.toLocaleString()}`, read.facts.language, sizeOf(ref.size)].filter(Boolean).join(" · ")}
          </p>
          {read?.facts?.firstLines && (
            <>
              <SectionLabel className="mt-2">First lines</SectionLabel>
              <p className="mt-1 text-xs leading-relaxed text-ink-secondary line-clamp-4">{read.facts.firstLines}</p>
            </>
          )}
        </>
      ) : ref.kind === "image" && url ? (
        <>
          <div className="flex justify-center py-2 bg-warm rounded-md">
            <img src={url} alt="" className="max-w-[11rem] max-h-[14.5rem] rounded-sm border border-border-soft" />
          </div>
          <p className="mt-2 text-xs text-ink-tertiary">{KIND_LABEL[ref.kind]} · {sizeOf(ref.size)}</p>
        </>
      ) : (
        <p className={quiet}>
          {KIND_LABEL[ref.kind]} · {sizeOf(ref.size)}. No&nbsp;preview for {ref.kind === "document" ? "this kind of" : ref.kind} files.
        </p>
      )}
    </aside>
  );
}
