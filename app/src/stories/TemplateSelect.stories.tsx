import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { TemplateSelect } from "../components/shared/TemplateSelect";
import { entityTypes } from "../data/entities";

/** The template chooser: a search field over the list, recents first. As a
 *  form field it fills its row; `quiet` is the toolbar shape for a title row,
 *  sized to its value, with a line under the list. */
const meta = {
  title: "Shared/TemplateSelect",
  component: TemplateSelect,
  parameters: { layout: "padded" },
} satisfies Meta<typeof TemplateSelect>;

export default meta;
type Story = StoryObj<typeof meta>;

const base = { types: entityTypes, recent: [], value: entityTypes[0].id, onChange: () => {} };

function Held(props: Partial<React.ComponentProps<typeof TemplateSelect>>) {
  const [value, setValue] = useState(entityTypes[0].id);
  return <TemplateSelect {...base} {...props} value={value} onChange={setValue} />;
}

export const Default: Story = {
  args: { ...base, label: "Template" },
  render: (args) => (
    <div className="w-80">
      <Held label={args.label} />
    </div>
  ),
};

export const Quiet: Story = {
  args: { ...base, quiet: true, label: "Template", note: "Changing it keeps the values both templates share." },
  render: (args) => (
    <div className="flex items-center gap-2 text-sm font-semibold text-ink">
      <span>New</span>
      <Held quiet label={args.label} note={args.note} />
    </div>
  ),
};
