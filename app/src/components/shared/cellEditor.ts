/** A table cell's text editor, as Batch entry's grid draws it and the Library
 *  List's in-place cells reuse it: a borderless input that fills the cell,
 *  and a frame that draws the focus ring inside the cell (`ring-inset`, so a
 *  scroll lane never clips it). The type size is the host's: the grid is
 *  `text-xs`, a List row `text-sm`. */
export const CELL_FRAME = "has-[:focus]:ring-2 has-[:focus]:ring-inset has-[:focus]:ring-carbon/40";
/** The frame of a cell whose value is refused: the ring is seal. */
export const CELL_FRAME_INVALID = "ring-2 ring-inset ring-seal-label";
/** The input; its height is the host's (`h-8` in the grid, the row's in the
 *  List). */
export const CELL_INPUT = "min-w-0 flex-1 bg-transparent border-0 focus:outline-none placeholder:text-ink-muted";
