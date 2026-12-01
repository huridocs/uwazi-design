import type { Meta, StoryObj } from "@storybook/react-vite";
import { RowStatusChip } from "../components/shared/RowStatusChip";

/** A row's status in a list reviewed before it is committed. */
const meta = {
  title: "Shared/RowStatusChip",
  component: RowStatusChip,
  parameters: { layout: "centered" },
  args: { tone: "ready", label: "Ready" },
} satisfies Meta<typeof RowStatusChip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const AllStates: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <RowStatusChip tone="ready" label="Ready" />
      <RowStatusChip tone="quiet" label="Incomplete" />
      <RowStatusChip tone="fix" label="2 to fix" />
      <RowStatusChip tone="failed" label="Not created" />
    </div>
  ),
};
