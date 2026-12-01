import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { ChevronDown } from "lucide-react";
import { Dropzone } from "../shared/Dropzone";
import { BAR_GHOST } from "../shared/warmButton";
import { Modal, MODAL_BUTTON, MODAL_COMMIT, MODAL_COMMIT_DISABLED } from "../shared/Modal";
import { MODAL_LABEL, ModalSearchField } from "../shared/ModalParts";
import { FieldMessage } from "../shared/FieldMessage";
import { dataSourceAtom } from "../../atoms/dataSource";
import { templatesAtom } from "../../atoms/templates";
import { templateChoiceAtom } from "../../atoms/templateChoice";
import { consumeFailureAtom } from "../../atoms/devSwitches";
import { useSettingsNotify } from "../../hooks/useSettingsNotify";
import { readImportFile, type ImportFile } from "../../utils/csvImport";

interface NewImportModalProps {
  open: boolean;
  onClose: () => void;
  /** The file was read: its rows and the template id. Nothing is imported
   *  yet; the mapping step follows. */
  onImport: (file: ImportFile, templateId: string, source: File) => void;
  /** A file and template to start from (Back from the mapping step). */
  initial?: { file: File; templateId: string };
}

const ACCEPTED = /\.(csv|zip)$/i;

/** Import spreadsheet, step one (Uwazi's `UploadFileModal`): one file (CSV,
 *  or a ZIP with import.csv and its files) and the template its rows
 *  become. Continue reads the file in the browser; a file that cannot be
 *  used is refused here, with the reason, before any import exists. Closing
 *  discards the file; there is no dirty guard (Uwazi has none). */
export function NewImportModal({ open, onClose, onImport, initial }: NewImportModalProps) {
  if (!open) return null;
  return <ImportForm onClose={onClose} onImport={onImport} initial={initial} />;
}

/** Mounted only while open, so Cancel discards the file and the template
 *  starts over. It starts on the template every creation path takes
 *  (`templateChoiceAtom`: the Library's one filtered template, else the last
 *  used); with none it starts empty and Accept waits for a choice, as Uwazi's
 *  "Select template…" does (huridocs/uwazi issue 9729). */
function ImportForm({ onClose, onImport, initial }: Omit<NewImportModalProps, "open">) {
  const corpus = useAtomValue(dataSourceAtom);
  const templates = useAtomValue(templatesAtom(corpus));
  const consumeFailure = useSetAtom(consumeFailureAtom);
  const { fail } = useSettingsNotify();
  const [file, setFile] = useState<File | null>(initial?.file ?? null);
  const [refused, setRefused] = useState<string | null>(null);
  const choice = useAtomValue(templateChoiceAtom);
  const [templateId, setTemplateId] = useState<string>(() => initial?.templateId ?? choice ?? "");
  const [listOpen, setListOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [uploading, setUploading] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (!listOpen) return;
    const onDown = (e: MouseEvent) => {
      if (listRef.current && !listRef.current.contains(e.target as Node)) setListOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [listOpen]);

  // With the template list open, Escape closes the list first and puts focus
  // back on its trigger; the modal leaves a prevented Escape alone.
  const onListKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !listOpen) return;
    e.preventDefault();
    setListOpen(false);
    triggerRef.current?.focus();
  };

  const template = templates.find((t) => t.id === templateId);
  const filtered = templates.filter((t) => t.name.toLowerCase().includes(search.trim().toLowerCase()));
  const canImport = !!file && !!template && !uploading;

  const pick = (f: File) => {
    if (!ACCEPTED.test(f.name)) {
      setRefused(`“${f.name}” is not a CSV or ZIP file.`);
      return;
    }
    setRefused(null);
    setFile(f);
  };

  const accept = async () => {
    if (!canImport || !file) return;
    setUploading(true);
    const read = await readImportFile(file);
    if (!alive.current) return;
    setUploading(false);
    const failure = consumeFailure("import");
    if (failure) {
      // The file and template stay, so Continue can be pressed again.
      fail(undefined, failure);
      return;
    }
    if (!read.ok) {
      setRefused(read.error);
      return;
    }
    onImport(read.file, templateId, file);
  };

  return (
    <Modal
      component="NewImportModal"
      size="lg"
      // Not dismissed by the scrim: a chosen file isn't thrown away by a stray click.
      dismissOnScrim={false}
      onClose={() => !uploading && onClose()}
      title="Import spreadsheet"
      subtitle="choose the file and its template"
      titleId="import-modal-title"
      bodyClassName="py-4 space-y-5"
      footer={
        <>
          <button
            type="button"
            data-part="cancel"
            onClick={onClose}
            disabled={uploading}
            className={`${MODAL_BUTTON} ${BAR_GHOST} ${uploading ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
          >
            Cancel
          </button>
          <button
            type="button"
            data-part="submit"
            onClick={() => void accept()}
            disabled={!canImport}
            aria-busy={uploading || undefined}
            className={`${canImport ? MODAL_COMMIT : MODAL_COMMIT_DISABLED} min-w-[7.5rem] tabular-nums`}
          >
            {uploading ? "Reading the file…" : "Continue"}
          </button>
        </>
      }
    >
      {/* The label names the group, not a control: the picker is a button. */}
      <div data-part="file" role="group" aria-labelledby="import-modal-file-label" aria-describedby={refused ? "import-modal-file-error" : undefined}>
        <span id="import-modal-file-label" className={`${MODAL_LABEL} mb-1`}>
          File
        </span>
        <Dropzone
          onFile={pick}
          accept=".csv,.zip,text/csv,application/zip"
          title="Select a file"
          hint="CSV, or a ZIP with import.csv and its files"
          labelledBy="import-modal-file-label"
          file={file ? { name: file.name, detail: `${Math.max(1, Math.round(file.size / 1024)).toLocaleString()} KB` } : null}
          onRemove={
            uploading
              ? undefined
              : () => {
                  setFile(null);
                  setRefused(null);
                }
          }
        />
        <FieldMessage id="import-modal-file-error" issue={refused ? { severity: "error", message: refused } : null} />
      </div>

      <div ref={listRef} data-part="template" data-state={listOpen ? "open" : "closed"} onKeyDown={onListKeyDown}>
        <span id="import-modal-template-label" className={`${MODAL_LABEL} mb-1`}>
          Template
        </span>
        {/* A disclosure, not a listbox: the popup is a search field and a list
            of pressed buttons, with no arrow-key selection. */}
        <button
          ref={triggerRef}
          type="button"
          data-part="template-trigger"
          disabled={uploading}
          aria-labelledby="import-modal-template-label import-modal-template-value"
          aria-expanded={listOpen}
          aria-controls={listOpen ? "import-modal-template-list" : undefined}
          onClick={() => setListOpen((o) => !o)}
          className="flex items-center justify-between w-full h-8 px-2.5 rounded-md border border-border bg-paper text-xs text-ink transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-carbon/20 focus:border-carbon/40"
        >
          <span id="import-modal-template-value" className={template ? undefined : "text-ink-tertiary"}>
            {template?.name ?? (templates.length ? "Select template…" : "No templates")}
          </span>
          <ChevronDown size={14} aria-hidden className={`text-ink-tertiary transition-transform ${listOpen ? "rotate-180" : ""}`} />
        </button>

        {listOpen && (
          <div
            id="import-modal-template-list"
            data-part="template-popover"
            className="mt-1 w-full bg-paper border border-border rounded-lg shadow-lg overflow-hidden z-50"
          >
            <div data-part="search" role="search" className="flex px-2 py-2 border-b border-border">
              <ModalSearchField value={search} onChange={setSearch} placeholder="Search templates…" ariaLabel="Search templates" autoFocus />
            </div>
            <div data-part="options" className="max-h-48 overflow-y-auto py-1">
              {filtered.length > 0 ? (
                <ul>
                  {filtered.map((t) => (
                    <li key={t.id} data-part="option">
                      <button
                        type="button"
                        aria-pressed={templateId === t.id}
                        onClick={() => {
                          setTemplateId(t.id);
                          setListOpen(false);
                          setSearch("");
                          triggerRef.current?.focus();
                        }}
                        className={`flex items-center w-full h-9 px-3 text-start text-xs text-ink transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-carbon/40 ${
                          templateId === t.id ? "bg-parchment" : "hover:bg-parchment"
                        }`}
                      >
                        {t.name}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p data-part="empty" className="px-3 py-6 text-center text-xs text-ink-secondary">
                  No templates match “{search.trim()}”
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
