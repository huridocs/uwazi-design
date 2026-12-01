import { useEffect, useRef, useState, type RefObject } from "react";
import { Columns2, File as FileIcon, FileText, Image, Link2, Music, Upload, Video, X } from "lucide-react";
import type { FileKind } from "../../data/files";
import { fileKindOf, type DraftFile } from "../../utils/createEntity";
import { FILE_LIMIT, FILE_LIMIT_LABEL } from "../../atoms/fileUploads";
import { droppedFiles, dragHasFiles } from "../../utils/pickFiles";
import { pdfFacts, type PdfFacts } from "../../utils/pdfFacts";
import { WARM_BUTTON } from "../shared/warmButton";

const KIND_ICON: Record<FileKind, typeof FileText> = {
  pdf: FileText,
  document: FileIcon,
  audio: Music,
  video: Video,
  image: Image,
  link: Link2,
};

const KIND_LABEL: Record<FileKind, string> = {
  pdf: "PDF",
  document: "File",
  audio: "Audio",
  video: "Video",
  image: "Image",
  link: "Link",
};

const sizeLabel = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`;

// The count is bound to its noun, so a line never ends on the number.
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "2 documents and 1 supporting file"; "no files" when both are 0. */
function countLine(documents: number, supporting: number): string {
  const parts = [documents ? plural(documents, "document") : "", supporting ? plural(supporting, "supporting file") : ""].filter(Boolean);
  return parts.join(" and ") || "no files";
}

/** Names when there are one or two, else the count: the status line holds
 *  two lines at most. */
const which = (names: string[]) => (names.length <= 2 ? names.join(" and ") : plural(names.length, "file"));

/** Documents first, in their order (the first is the primary document),
 *  then supporting files: the order the block lists and the record keeps. */
export const orderDraftFiles = (files: DraftFile[]) => [
  ...files.filter((f) => f.role === "document"),
  ...files.filter((f) => f.role === "supporting"),
];

let seq = 0;

type Facts = PdfFacts | null | undefined;

/** A file row's second line. A PDF reads "Reading the file…" until pdf.js
 *  has its page count; one it cannot open says so and still uploads. */
function metaOf(f: DraftFile, primary: boolean, facts: Facts): { text: string; bad?: boolean } {
  if (f.role === "supporting")
    return { text: `Supporting file · ${KIND_LABEL[fileKindOf(f.file.name, f.file.type)]} · ${sizeLabel(f.file.size)}` };
  if (facts === undefined) return { text: "Reading the file…" };
  if (facts === null) return { text: "Could not read this PDF. It will still upload.", bad: true };
  return {
    text: [primary ? "Primary document" : "Document", plural(facts.pages, "page"), facts.language].filter(Boolean).join(" · "),
  };
}

/** A new entity's files, on its draft form, under Title.
 *
 *  One list and one drop row. A PDF is a document: the first is the primary
 *  document, which the Document tab opens, and "Make primary" moves another
 *  up. Any other file is a supporting file. Nothing is uploaded here: the
 *  form holds the files, and they go to the upload queue once the entity is
 *  saved (`attachUploadsAtom`).
 *
 *  The drop row is a button, so the keyboard reaches it; a drop anywhere on
 *  `dropHost` (the form) lands here too, and the block is a `data-drop-owner`
 *  so the Library's own drop target does not make a second entity. An empty
 *  file, one over the limit or one already listed is left out. Each change
 *  is said in the status line, which is always mounted at two lines.
 *
 *  `onBeside` draws "Open beside the document" under the rows while a PDF is
 *  listed. `onChanged` tells the form what the list holds now and returns a
 *  sentence to add to the status line (a title it proposed). */
export function DraftFilesSection({
  files,
  onChange,
  onChanged,
  onBeside,
  dropHost,
  touch = false,
}: {
  files: DraftFile[];
  onChange: (next: DraftFile[]) => void;
  onChanged?: (next: DraftFile[]) => string | void;
  onBeside?: () => void;
  dropHost?: RefObject<HTMLElement | null>;
  /** Phones: 44px hit boxes on the row controls. */
  touch?: boolean;
}) {
  const [status, setStatus] = useState("");
  const [over, setOver] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listed = orderDraftFiles(files);
  const documents = listed.filter((f) => f.role === "document");
  const hit = touch ? "touch-target" : "";

  /* Page count and language, per PDF, read from the local file. Keyed by the
     row; `pdfFacts` caches per file object, so a form that mounts again (a
     template change, a move beside the document) does not read twice. */
  const [facts, setFacts] = useState<Record<string, Facts>>({});
  useEffect(() => {
    let live = true;
    for (const f of files) {
      if (f.role !== "document") continue;
      void pdfFacts(f.file).then((v) => {
        if (live) setFacts((prev) => (prev[f.key] === v ? prev : { ...prev, [f.key]: v }));
      });
    }
    return () => {
      live = false;
    };
  }, [files]);

  const say = (next: DraftFile[]) =>
    `Listed: ${countLine(next.filter((f) => f.role === "document").length, next.filter((f) => f.role === "supporting").length)}.`;

  const commit = (next: DraftFile[], parts: string[], withCount: boolean) => {
    onChange(next);
    const extra = onChanged?.(next) || "";
    setStatus([...parts, extra, withCount && next.length > 1 ? say(next) : ""].filter(Boolean).join(" "));
  };

  const add = (picked: { file: File; handle?: FileSystemFileHandle }[]) => {
    const taken = new Set(files.map((f) => `${f.file.name}:${f.file.size}`));
    const added: DraftFile[] = [];
    const empty: string[] = [];
    const large: string[] = [];
    const twice: string[] = [];
    for (const { file, handle } of picked) {
      const key = `${file.name}:${file.size}`;
      if (file.size === 0) empty.push(file.name);
      else if (file.size > FILE_LIMIT) large.push(file.name);
      else if (taken.has(key)) twice.push(file.name);
      else {
        taken.add(key);
        const pdf = fileKindOf(file.name, file.type) === "pdf";
        added.push({ key: `draft-file-${Date.now().toString(36)}-${++seq}`, file, ...(handle ? { handle } : {}), role: pdf ? "document" : "supporting" });
      }
    }
    const out = [
      empty.length ? `${which(empty)} (empty)` : "",
      large.length ? `${which(large)} (over ${FILE_LIMIT_LABEL})` : "",
      twice.length ? `${which(twice)} (already listed)` : "",
    ].filter(Boolean);
    const left = out.length ? `Left out: ${out.join(", ")}.` : "";
    if (!added.length) {
      setStatus(left);
      return;
    }
    const addedLine = `Added ${countLine(added.filter((f) => f.role === "document").length, added.filter((f) => f.role === "supporting").length)}.`;
    commit([...files, ...added], [addedLine, left], true);
  };

  /** After a row goes, the focus moves to the next row's Remove, else the
   *  previous one's, else the drop row: never to the page. */
  const focusAfterRemove = (index: number) => {
    requestAnimationFrame(() => {
      const root = rootRef.current;
      if (!root) return;
      const removes = root.querySelectorAll<HTMLButtonElement>('[data-part="remove-file"]');
      (removes[index] ?? removes[index - 1] ?? root.querySelector<HTMLButtonElement>('[data-part="drop-zone"]'))?.focus();
    });
  };

  const remove = (f: DraftFile) => {
    const index = listed.indexOf(f);
    const next = files.filter((x) => x !== f);
    const promoted = f === documents[0] && documents.length > 1;
    commit(next, [promoted ? `Removed ${f.file.name}. ${documents[1].file.name} is now the primary document.` : `Removed ${f.file.name}.`], !promoted);
    focusAfterRemove(index);
  };

  const makePrimary = (f: DraftFile) => {
    commit([f, ...files.filter((x) => x !== f)], [`${f.file.name} is now the primary document.`], false);
    requestAnimationFrame(() =>
      rootRef.current?.querySelector<HTMLButtonElement>(`[data-file-key="${f.key}"] [data-part="remove-file"]`)?.focus(),
    );
  };

  /* A drop anywhere on the form lands in this block. Native listeners on
     the host: it is the form's scroll lane, owned by the form. `add` is read
     through a ref so the listeners bind once. */
  const addRef = useRef(add);
  addRef.current = add;
  useEffect(() => {
    const host = dropHost?.current ?? rootRef.current;
    if (!host) return;
    let depth = 0;
    const onEnter = (e: DragEvent) => {
      if (!dragHasFiles(e.dataTransfer)) return;
      depth += 1;
      setOver(true);
    };
    const onOver = (e: DragEvent) => {
      if (!dragHasFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const onLeave = (e: DragEvent) => {
      if (!dragHasFiles(e.dataTransfer)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!dragHasFiles(e.dataTransfer)) return;
      // The Library pane is a drop target too (`useLibraryDrop`): this drop
      // is the form's, not a new upload.
      e.preventDefault();
      e.stopPropagation();
      depth = 0;
      setOver(false);
      void droppedFiles(e.dataTransfer!).then((picked) => picked.length && addRef.current(picked));
    };
    host.addEventListener("dragenter", onEnter);
    host.addEventListener("dragover", onOver);
    host.addEventListener("dragleave", onLeave);
    host.addEventListener("drop", onDrop);
    return () => {
      host.removeEventListener("dragenter", onEnter);
      host.removeEventListener("dragover", onOver);
      host.removeEventListener("dragleave", onLeave);
      host.removeEventListener("drop", onDrop);
    };
  }, [dropHost]);

  return (
    <div ref={rootRef} data-component="DraftFilesSection" data-drop-owner className="space-y-1.5">
      {listed.length > 0 && (
        <ul aria-label="Files to upload" className="space-y-1.5">
          {listed.map((f) => {
            const kind = fileKindOf(f.file.name, f.file.type);
            const Icon = KIND_ICON[kind];
            const primary = f === documents[0];
            const meta = metaOf(f, primary, facts[f.key]);
            return (
              <li
                key={f.key}
                data-file-key={f.key}
                data-role={primary ? "primary" : f.role}
                className="flex items-center gap-2.5 ps-3 pe-1.5 py-2 rounded-md bg-warm border border-border"
              >
                <Icon size={16} className={`shrink-0 ${meta.bad ? "text-seal-label" : "text-ink-tertiary"}`} aria-hidden />
                <span className="min-w-0 flex-1 flex flex-col">
                  <span className="text-xs font-medium text-ink truncate" title={f.file.name}>
                    {f.file.name}
                  </span>
                  <span data-part="file-meta" className={`text-meta truncate tabular-nums ${meta.bad ? "text-seal-label" : "text-ink-tertiary"}`} title={meta.text}>
                    {meta.text}
                  </span>
                </span>
                {f.role === "document" && !primary && (
                  <button
                    type="button"
                    data-part="make-primary"
                    onClick={() => makePrimary(f)}
                    aria-label={`Make ${f.file.name} the primary document`}
                    className={`shrink-0 px-1.5 h-6 text-meta font-medium whitespace-nowrap text-ink-secondary rounded-md hover:bg-parchment hover:text-ink transition-colors cursor-pointer
                      focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30 ${hit}`}
                  >
                    Make primary
                  </button>
                )}
                <button
                  type="button"
                  data-part="remove-file"
                  onClick={() => remove(f)}
                  aria-label={`Remove ${f.file.name}`}
                  title="Remove"
                  className={`shrink-0 flex items-center justify-center w-6 h-6 rounded-md text-ink-muted hover:bg-parchment hover:text-ink transition-colors cursor-pointer
                    focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30 ${hit}`}
                >
                  <X size={13} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {onBeside && documents.length > 0 && (
        <button
          type="button"
          data-part="open-beside"
          onClick={onBeside}
          className={`w-full h-8 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30 ${WARM_BUTTON}`}
        >
          <Columns2 size={13} className="text-ink-tertiary" aria-hidden />
          Open beside the document
        </button>
      )}
      {/* The drop row is a button: Enter or Space opens the chooser, and a
          drop anywhere on the form adds what was dropped, folders walked. */}
      <button
        type="button"
        data-part="drop-zone"
        data-state={over ? "over" : undefined}
        onClick={() => input.current?.click()}
        className={`w-full flex items-center gap-2 h-10 px-3 rounded-md text-xs text-start transition-colors cursor-pointer
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30 ${over ? "bg-parchment" : "bg-warm hover:bg-parchment"}`}
        style={{ border: "1px dashed var(--border-soft)" }}
      >
        <Upload size={14} className="shrink-0 text-ink-tertiary" aria-hidden />
        <span className="shrink-0 font-medium text-ink-secondary">
          {over ? "Drop to add" : listed.length ? "Add supporting files" : "Add a document or files"}
        </span>
        {!over && <span className="min-w-0 truncate text-ink-tertiary">or drop them here</span>}
      </button>
      <input
        ref={input}
        type="file"
        multiple
        tabIndex={-1}
        aria-label="Choose files"
        className="sr-only"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []).map((file) => ({ file }));
          // Cleared, so choosing the same file again still reports it.
          e.target.value = "";
          if (picked.length) add(picked);
        }}
      />
      <p className="text-xs text-ink-tertiary">
        {listed.length ? "Files upload after the entity is saved." : "A PDF becomes the primary document and proposes the title."}
      </p>
      {/* Always mounted at two lines' height, so no message moves anything:
          it names at most two files and counts the rest. */}
      <p role="status" aria-live="polite" className="h-8 line-clamp-2 text-xs text-ink-secondary">
        {status}
      </p>
    </div>
  );
}
