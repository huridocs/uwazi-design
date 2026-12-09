import { SectionLabel } from "../shared/SectionLabel";

export interface OutlineItem {
  id: string;
  label: string;
  required: boolean;
  filled: boolean;
}

/** The form's fields in template order: which are required, which hold a
 *  value. A row jumps to its field and puts the focus in it. The filled mark
 *  is a shape (a solid dot against a ring), with the state in words for a
 *  screen reader; rows keep their size whatever the state. */
export function FormOutline({ items, onJump }: { items: OutlineItem[]; onJump: (id: string) => void }) {
  const filled = items.filter((i) => i.filled).length;
  return (
    <nav data-component="FormOutline" aria-label="Fields of this entity">
      <div className="flex items-baseline justify-between gap-2 pb-1.5">
        <SectionLabel as="p">Fields</SectionLabel>
        <span className="text-xs text-ink-tertiary tabular-nums">
          {filled} of {items.length} filled
        </span>
      </div>
      <ul className="space-y-px">
        {items.map((i) => (
          <li key={i.id}>
            <button
              type="button"
              data-part="outline-item"
              data-filled={i.filled}
              onClick={() => onJump(i.id)}
              className="w-full flex items-center gap-2 h-7 px-1.5 -mx-1.5 rounded-md text-start text-xs text-ink-secondary hover:bg-warm hover:text-ink transition-colors cursor-pointer
                focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30"
            >
              <span
                aria-hidden
                className={`shrink-0 w-1.5 h-1.5 rounded-full ${i.filled ? "bg-ink-secondary" : "ring-1 ring-inset ring-ink-muted"}`}
              />
              <span className="min-w-0 truncate">
                {i.label}
                {i.required && <span aria-hidden>*</span>}
              </span>
              <span className="sr-only">
                {i.required ? ", required" : ""}, {i.filled ? "filled" : "empty"}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
