import type { Meta, StoryObj } from "@storybook/react-vite";
import { FormOutline } from "../components/metadata/FormOutline";

/** A form's fields in order, each required or not and filled or empty. A row
 *  jumps to its field. Drawn beside a form in a pane of 80rem or more. */
const meta = {
  title: "Metadata/FormOutline",
  component: FormOutline,
  parameters: { layout: "padded" },
  decorators: [(Story) => <div className="w-56"><Story /></div>],
} satisfies Meta<typeof FormOutline>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    onJump: () => {},
    items: [
      { id: "title", label: "Title", required: true, filled: true },
      { id: "files", label: "Files", required: false, filled: false },
      { id: "description", label: "Description", required: false, filled: true },
      { id: "date", label: "Date of judgment", required: true, filled: false },
      { id: "country", label: "Country", required: false, filled: false },
      { id: "people", label: "People involved in the proceedings before the court", required: false, filled: true },
    ],
  },
};
