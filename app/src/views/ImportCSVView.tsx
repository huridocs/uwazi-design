import { useEffect, useState } from "react";
import { useAtom, useAtomValue } from "jotai";
import { ImportCSVLayout } from "../components/import-csv/ImportCSVLayout";
import { ImportList } from "../components/import-csv/ImportList";
import { ImportStatusPage } from "../components/import-csv/ImportStatusPage";
import { ImportFlow } from "../components/import-csv/ImportFlow";
import { csvImports } from "../atoms/csvImports";
import { useRegisterCsvImport } from "../hooks/useRegisterCsvImport";
import { openNewImportOnArrivalAtom, type AppView } from "../atoms/navigation";

/** Tools › Import CSV (Uwazi's `/settings/csv` and `/settings/csv/:id`): the
 *  imports list, one import's status page, and the import flow (file, then
 *  columns). A file of up to 1,000 rows ends in the Library's batch grid and
 *  leaves no entry here; larger files and ZIPs run in the background
 *  (`atoms/csvImports.ts`), so leaving the view does not stop them. */
export function ImportCSVView({ onNavigate }: { onNavigate?: (view: AppView) => void }) {
  const imports = useAtomValue(csvImports.listAtom);
  const [openId, setOpenId] = useState<string | null>(null);
  // Arriving from the Library's "Import CSV" opens the modal straight away.
  const [openNewOnArrival, setOpenNewOnArrival] = useAtom(openNewImportOnArrivalAtom);
  const [modalOpen, setModalOpen] = useState(openNewOnArrival);
  useEffect(() => {
    if (openNewOnArrival) setOpenNewOnArrival(false);
  }, [openNewOnArrival, setOpenNewOnArrival]);
  const register = useRegisterCsvImport();

  const open = imports.find((i) => i.id === openId) ?? null;

  return (
    <ImportCSVLayout onNavigate={onNavigate}>
      {open ? (
        <ImportStatusPage entry={open} onBack={() => setOpenId(null)} />
      ) : (
        <ImportList imports={imports} onView={setOpenId} onNewImport={() => setModalOpen(true)} />
      )}
      <ImportFlow open={modalOpen} onClose={() => setModalOpen(false)} onStart={(filename, templateId, payload) => register(filename, templateId, payload)} />
    </ImportCSVLayout>
  );
}
