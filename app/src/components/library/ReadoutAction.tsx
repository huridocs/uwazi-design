import { useEffect, useRef, type ReactNode } from "react";

/** A button in the Library masthead's readout slot: a short fact and the one
 *  thing to do about it ("1 new entity hidden · Show"). It is the chip's
 *  height, so the slot keeps its height whether it is there or not. */
export function ReadoutAction({
  part,
  fact,
  action,
  label,
  onClick,
  takeFocus,
}: {
  part: string;
  /** What the readout states; left out when the action says it all. */
  fact?: ReactNode;
  action: ReactNode;
  /** The accessible name: the fact in full, then the action. */
  label: string;
  onClick: () => void;
  /** Called on mount; true moves focus here. The action replaces the one the
   *  reader just pressed (Show becomes Back), which unmounted with focus. */
  takeFocus?: () => boolean;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (takeFocus?.()) ref.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on mount only
  }, []);
  return (
    <button
      ref={ref}
      type="button"
      data-component="ReadoutAction"
      data-part={part}
      aria-label={label}
      onClick={onClick}
      className="touch-target shrink-0 inline-flex items-center gap-1 h-6 px-1.5 rounded-md bg-warm whitespace-nowrap
        text-meta font-medium text-ink-secondary hover:text-ink transition-colors cursor-pointer
        focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-carbon"
    >
      {fact && (
        <>
          <span>{fact}</span>
          <span aria-hidden className="text-ink-muted">·</span>
        </>
      )}
      <span className="text-ink">{action}</span>
    </button>
  );
}
