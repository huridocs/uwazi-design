import type { Meta, StoryObj } from "@storybook/react-vite";
import { LayeredModalExample } from "../components/catalog/ModalDemo";

/** The `full` modal and its layers (`components/shared/ModalLayers.tsx`).
 *  `full` is the viewport less the scrim's 1rem inset (full screen below
 *  md), with the same 3rem header and footer as every modal. A task opened
 *  from inside it is a layer, not a second dialog: the layer under the open
 *  one folds to `LayerRail` at the start edge, the header carries the path
 *  (`LayerBreadcrumb`), Escape closes the top layer and × the dialog. */
const meta = {
  title: "Shared/ModalLayers",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => {};

/** One layer: the form at the 40rem measure, centred. */
export const Default: Story = { render: () => <LayeredModalExample onClose={noop} /> };

/** A second layer over the first: the rail names the layer under it and the
 *  field waiting for the result. */
export const Stacked: Story = { render: () => <LayeredModalExample layers={2} onClose={noop} /> };
