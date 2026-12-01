import type { Meta, StoryObj } from "@storybook/react-vite";
import { NewChip } from "../components/shared/NewChip";

/** Marks something an action will create that was not entered as a record of
 *  its own. */
const meta = {
  title: "Shared/NewChip",
  component: NewChip,
  parameters: { layout: "centered" },
} satisfies Meta<typeof NewChip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Before a value, as a grid cell draws it. */
export const AllStates: Story = {
  render: () => (
    <div className="flex flex-col gap-2 text-xs text-ink">
      <span className="flex items-center gap-1.5 h-8 px-2 border border-border-soft w-56">
        <NewChip />
        <span className="truncate">Caso 13.110</span>
      </span>
      <span className="flex items-center gap-1.5 h-8 px-2 border border-border-soft w-56 bg-parchment">
        <NewChip />
        <span className="truncate">Ocular</span>
      </span>
    </div>
  ),
};
