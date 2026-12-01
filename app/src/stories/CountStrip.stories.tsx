import type { Meta, StoryObj } from "@storybook/react-vite";
import { CountStrip } from "../components/shared/CountStrip";

/** The counts that say what a commit will do, on the warm ground above the
 *  bar that holds it. */
const meta = {
  title: "Shared/CountStrip",
  component: CountStrip,
  parameters: { layout: "padded" },
  args: {
    label: "What Create will do",
    className: "px-4",
    items: [
      { id: "ready", value: 11, label: "ready" },
      { id: "incomplete", value: 2, label: "incomplete", onClick: () => {} },
      { id: "fix", value: 3, label: "to fix", onClick: () => {} },
      { id: "entities", value: 1, label: "new related entity", onClick: () => {}, expanded: false },
      { id: "values", value: 0, label: "new thesaurus values" },
      { id: "files", value: 17, label: "files, 9 uploaded" },
    ],
  },
} satisfies Meta<typeof CountStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Minimal: Story = {
  args: {
    items: [
      { id: "ready", value: 4, label: "ready" },
      { id: "fix", value: 1, label: "to fix", onClick: () => {} },
    ],
  },
};

/** Nothing yet: every figure is tertiary. */
export const Empty: Story = {
  args: { items: ["ready", "incomplete", "to fix", "new related entities", "new thesaurus values", "files"].map((label) => ({ id: label, value: 0, label })) },
};

export const AllStates: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      <CountStrip
        label="Loading"
        className="px-4"
        items={["ready", "incomplete", "to fix", "files"].map((label) => ({ id: label, value: "–", label }))}
      />
      <CountStrip
        label="With a failure"
        className="px-4"
        items={[
          { id: "ready", value: 6, label: "ready" },
          { id: "fix", value: 5, label: "to fix", onClick: () => {} },
          { id: "files", value: 13, label: "files, 1 failed", onClick: () => {}, failed: true },
        ]}
      />
      <div className="pt-24">
        <CountStrip
          label="A list open"
          className="px-4"
          items={[
            { id: "ready", value: 11, label: "ready" },
            {
              id: "entities",
              value: 1,
              label: "new related entity",
              onClick: () => {},
              expanded: true,
              popover: (
                <div role="dialog" aria-label="New related entities" className="absolute bottom-full start-0 mb-3 z-30 w-72 p-1 bg-paper rounded-md border border-border shadow-lg text-xs text-ink">
                  <p className="px-2.5 py-1.5">Caso 13.110 · Causa · row 3</p>
                </div>
              ),
            },
          ]}
        />
      </div>
    </div>
  ),
};
