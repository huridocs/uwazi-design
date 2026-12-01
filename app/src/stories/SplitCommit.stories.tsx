import type { Meta, StoryObj } from "@storybook/react-vite";
import { SplitCommit } from "../components/shared/SplitCommit";

/** A bar's commit with more than one way to commit: the main segment runs
 *  the first way, the chevron opens the list. Ink fill (`COMMIT_FILL`), the
 *  bar's one solid button. */
const meta = {
  title: "Shared/SplitCommit",
  component: SplitCommit,
  parameters: { layout: "centered" },
  args: { label: "Save", onCommit: () => {} },
  decorators: [(Story) => <div className="flex items-end h-40 p-3">{Story()}</div>],
} satisfies Meta<typeof SplitCommit>;

export default meta;
type Story = StoryObj<typeof meta>;

const items = [
  { label: "Save", keys: "⌘ Enter", onSelect: () => {} },
  { label: "Save and create another", sub: "Keeps 2 pinned values", keys: "⌘ ⇧ Enter", onSelect: () => {} },
];

export const Default: Story = { args: { items } };

/** One way to commit: the same button without its chevron. */
export const Minimal: Story = {};

export const AllStates: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-3">
      <SplitCommit label="Save" onCommit={() => {}} items={items} />
      <SplitCommit label="Save" onCommit={() => {}} items={items} blocked />
      <SplitCommit label="Save" onCommit={() => {}} items={items} busy />
      <SplitCommit label="Retry" onCommit={() => {}} items={items} failed />
      <SplitCommit label="Save" onCommit={() => {}} />
    </div>
  ),
};
