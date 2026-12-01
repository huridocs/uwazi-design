import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { DraftFilesSection } from "../components/entity/DraftFilesSection";
import type { DraftFile } from "../utils/createEntity";

/** A new entity's files on its draft form: one list and one drop row. A PDF
 *  is a document (the first is the primary one), anything else a supporting
 *  file. The meta line of a PDF is read from the file; the stories' files
 *  are not real PDFs, so theirs reads "Could not read this PDF". */
const meta = {
  title: "Entity/DraftFilesSection",
  component: DraftFilesSection,
  parameters: { layout: "padded" },
  args: { files: [], onChange: () => {} },
} satisfies Meta<typeof DraftFilesSection>;

export default meta;
type Story = StoryObj<typeof meta>;

const file = (name: string, type: string, size: number) => new File([new Uint8Array(size)], name, { type });
const seed: DraftFile[] = [
  { key: "a", file: file("declaracion-testigo-15.pdf", "application/pdf", 2400), role: "document" },
  { key: "b", file: file("anexo-fotografico.pdf", "application/pdf", 1800), role: "document" },
  { key: "c", file: file("audio-15.m4a", "audio/mp4", 4_400_000), role: "supporting" },
];

function Demo({ initial, beside = false }: { initial: DraftFile[]; beside?: boolean }) {
  const [files, setFiles] = useState(initial);
  return (
    <div className="max-w-[21rem]">
      <DraftFilesSection files={files} onChange={setFiles} onBeside={beside ? () => {} : undefined} />
    </div>
  );
}

export const Default: Story = { render: () => <Demo initial={seed.slice(0, 1)} beside /> };

export const Empty: Story = { render: () => <Demo initial={[]} /> };

/** Two documents (the second offers "Make primary"), a supporting file and
 *  "Open beside the document". */
export const AllStates: Story = { render: () => <Demo initial={seed} beside /> };
