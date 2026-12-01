import type { Meta, StoryObj } from "@storybook/react-vite";
import { IncompleteMark } from "../components/library/IncompleteMark";
import { RestrictedMark } from "../components/library/RestrictedMark";

/** An entity missing a value its template requires. `icon` sits in a Library
 *  card's footer and the List's title cell, beside the restricted padlock,
 *  and names the missing properties in its tooltip and to screen readers.
 *  `line` opens the record and names them in text. Draws nothing for a
 *  complete entity. */
const meta = {
  title: "Library/IncompleteMark",
  component: IncompleteMark,
  parameters: { layout: "padded" },
} satisfies Meta<typeof IncompleteMark>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { missing: ["Fecha", "Tipo de diligencia"] },
};

/** Both variants, the icon beside the padlock as a card footer draws them. */
export const AllStates: Story = {
  args: { missing: ["Fecha"] },
  render: () => (
    <div className="space-y-4 max-w-md">
      <div className="flex items-center gap-2 text-xs text-ink-secondary">
        <span>Card footer</span>
        <IncompleteMark missing={["Fecha", "Tipo de diligencia"]} />
        <RestrictedMark entity={{ published: false }} />
      </div>
      <IncompleteMark variant="line" missing={["Fecha"]} />
      <IncompleteMark variant="line" missing={["Fecha", "Tipo de diligencia", "Lugar de la diligencia"]} />
    </div>
  ),
};

/** A complete entity: nothing is drawn. */
export const Empty: Story = {
  args: { missing: [] },
};
