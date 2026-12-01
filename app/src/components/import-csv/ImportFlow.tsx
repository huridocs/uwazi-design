import { useState } from "react";
import type { ImportPayload } from "../../atoms/csvImportRun";
import type { ImportFile } from "../../utils/csvImport";
import { ImportMappingModal } from "./ImportMappingModal";
import { NewImportModal } from "./NewImportModal";

/** Import spreadsheet, from the file to where its rows go: the file and its
 *  template (`NewImportModal`), then its columns placed and its dry run
 *  (`ImportMappingModal`). The mapping step ends in Batch entry's grid for a
 *  file of up to 1,000 rows, or hands a background import to `onStart`.
 *  Mounted by the Library and by Tools › Import CSV. */
export function ImportFlow({ open, onClose, onStart }: { open: boolean; onClose: () => void; onStart: (filename: string, templateId: string, payload: ImportPayload) => void }) {
  const [read, setRead] = useState<{ file: ImportFile; source: File; templateId: string } | null>(null);
  // Back returns to the file step with the same file and template.
  const [back, setBack] = useState<{ file: File; templateId: string } | undefined>();
  const close = () => {
    setRead(null);
    setBack(undefined);
    onClose();
  };
  if (!open) return null;
  if (read)
    return (
      <ImportMappingModal
        file={read.file}
        templateId={read.templateId}
        onBack={() => {
          setBack({ file: read.source, templateId: read.templateId });
          setRead(null);
        }}
        onClose={close}
        onStart={(templateId, payload) => {
          onStart(read.file.name, templateId, payload);
          close();
        }}
      />
    );
  return <NewImportModal open onClose={close} initial={back} onImport={(file, templateId, source) => setRead({ file, templateId, source })} />;
}
