import type { ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { FileCell } from "../components/shared/FileCell";

/** A file on one line inside a grid cell, with its upload's state. The cell
 *  around it is `relative` and owns the tint. */
const cell = (inner: ReactNode, tint = "") => (
  <div className={`relative flex items-center gap-1.5 h-8 w-56 px-2 text-xs text-ink border border-border-soft overflow-hidden ${tint}`}>{inner}</div>
);
const meta = {
  title: "Shared/FileCell",
  component: FileCell,
  parameters: { layout: "centered" },
  args: { name: "declaracion-testigo-14.pdf", state: "uploaded" },
  decorators: [(Story) => cell(Story())],
} satisfies Meta<typeof FileCell>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** A file that is not a document names its kind. */
export const Minimal: Story = { args: { name: "video-captura-01.mp4", kind: "Video", state: "queued" } };

export const AllStates: Story = {
  decorators: [],
  render: () => (
    <div className="flex flex-col gap-1">
      {cell(<FileCell name="ampliacion-declaracion.pdf" state="queued" />)}
      {cell(<FileCell name="acta-allanamiento.pdf" state="uploading" percent={38} />)}
      {cell(<FileCell name="declaracion-testigo-14.pdf" state="uploaded" />)}
      {cell(<FileCell name="video-captura-01.mp4" kind="Video" state="uploading" percent={12} />)}
      {cell(<FileCell name="foto-escena-3.jpg" kind="Image" state="uploaded" />)}
      {cell(<FileCell name="informe-forense.pdf" state="failed" action={{ label: "Retry", onClick: () => {} }} />, "bg-seal-tint")}
      {cell(<FileCell name="peritaje-02.pdf" state="missing" action={{ label: "Add again", onClick: () => {} }} />, "bg-seal-tint")}
    </div>
  ),
};
