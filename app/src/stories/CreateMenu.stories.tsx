import type { Meta, StoryObj } from "@storybook/react-vite";
import { CreateMenu } from "../components/library/CreateMenu";
import { entityTypes } from "../data/entities";

/** The Library footer's Create menu: the template-named button, and behind
 *  its chevron the recent templates and the ways to create many at once. */
const meta = {
  title: "Library/CreateMenu",
  component: CreateMenu,
  parameters: { layout: "padded" },
  args: {
    preset: "court_case",
    recent: ["court_case", "person", "judgment"],
    types: entityTypes,
    onCreate: () => {},
    onAll: () => {},
    onBatch: () => {},
    onUpload: () => {},
    onImport: () => {},
  },
  // The menu opens upward from the bar: room above it.
  decorators: [(Story) => <div className="flex items-end h-80">{Story()}</div>],
} satisfies Meta<typeof CreateMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** No template settled: the button asks, and the menu's first group is one
 *  row. Not an admin: no Import spreadsheet. */
export const Empty: Story = {
  args: { preset: null, recent: [], onImport: undefined },
};

/** A batch draft is waiting: the last row returns to it. */
export const AllStates: Story = {
  args: { resume: { hint: "14 rows, 3 files", onSelect: () => {} } },
};
