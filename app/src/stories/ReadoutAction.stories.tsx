import type { Meta, StoryObj } from "@storybook/react-vite";
import { ReadoutAction } from "../components/library/ReadoutAction";

/** A fact and the one thing to do about it, as a button the height of a
 *  filter chip, for a count readout's fixed slot. */
const meta = {
  title: "Library/ReadoutAction",
  component: ReadoutAction,
  parameters: { layout: "padded" },
} satisfies Meta<typeof ReadoutAction>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    part: "new-hidden",
    fact: "3 new entities hidden",
    action: "Show",
    label: "3 entities created this session are hidden by the search or the filters. Show them",
    onClick: () => {},
  },
};

export const Minimal: Story = {
  args: { part: "set-aside-back", action: "Back to search", label: "Back to the search and filters as they were", onClick: () => {} },
};
