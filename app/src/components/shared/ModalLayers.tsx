import { SectionLabel } from "./SectionLabel";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, Link2 } from "lucide-react";

/* Layers inside one `Modal` (size `full`): a task opened from inside another
   without a second dialog. The layer under the open one folds to a rail at
   the modal's start edge, the header shows the path, and only the top layer
   is live. The modal's Escape closes the top layer (`onEscape`), its × the
   whole dialog. Used by the Create entity modal; nothing here knows about
   entities. */

export interface LayerCrumb {
  label: string;
  /** A layer the reader can return to. The open layer has none. */
  onClick?: () => void;
  /** The open layer's crumb when its visible text is not its label ("New"
   *  before a control that names the rest). */
  text?: string;
  /** A control beside the open layer's crumb (the template switch). It sits
   *  after the `aria-current` text, never inside it. */
  aside?: ReactNode;
}

/** The path of open layers, for the modal's header (`header`, with
 *  `hideTitle`). Past three it keeps the first and the last two and puts the
 *  ones between behind "…", whose `title` names them. The last crumb is the
 *  open layer. */
export function LayerBreadcrumb({ crumbs, label = "Layers" }: { crumbs: LayerCrumb[]; label?: string }) {
  const folded = crumbs.length > 3;
  const shown: (LayerCrumb | { gap: string })[] = folded
    ? [crumbs[0], { gap: crumbs.slice(1, -2).map((c) => c.label).join(", ") }, ...crumbs.slice(-2)]
    : crumbs;
  return (
    <nav data-component="LayerBreadcrumb" aria-label={label} className="min-w-0 flex-1">
      <ol className="flex items-center gap-1.5 min-w-0 text-sm">
        {shown.map((c, i) => {
          const last = i === shown.length - 1;
          return (
            <li key={i} className={`flex items-center gap-1.5 ${last ? "min-w-0" : "shrink-0 max-md:hidden"}`}>
              {i > 0 && <ChevronRight size={12} aria-hidden className="shrink-0 text-ink-muted max-md:hidden rtl:rotate-180" />}
              {"gap" in c ? (
                <span data-part="folded" title={c.gap} className="text-ink-tertiary">
                  <span aria-hidden>…</span>
                  <span className="sr-only">{c.gap}</span>
                </span>
              ) : last ? (
                <>
                  <span data-part="current" aria-current="page" className={`font-semibold text-ink ${c.aside ? "shrink-0" : "truncate"}`}>
                    {c.text ?? c.label}
                  </span>
                  {c.aside && <span data-part="aside" className="min-w-0 flex items-center ms-0.5">{c.aside}</span>}
                </>
              ) : c.onClick ? (
                <button
                  type="button"
                  data-part="link"
                  onClick={c.onClick}
                  className="max-w-[14rem] truncate rounded-sm text-ink-tertiary hover:text-ink hover:underline transition-colors cursor-pointer
                    focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30"
                >
                  {c.label}
                </button>
              ) : (
                <span data-part="ancestor" className="max-w-[14rem] truncate text-ink-tertiary">
                  {c.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Back to the layer under the open one, for a phone's header (`leading`):
 *  there is no rail there, and the breadcrumb shows only the open layer. */
export function LayerBack({ to, onClick }: { to: string; onClick: () => void }) {
  return (
    <button
      type="button"
      data-part="layer-back"
      data-gutter-align="box"
      onClick={onClick}
      aria-label={`Back to ${to}`}
      className="relative after:absolute after:-inset-2.5 after:content-[''] shrink-0 p-1 rounded-md text-ink-tertiary hover:bg-warm hover:text-ink transition-colors cursor-pointer"
    >
      <ChevronLeft size={16} aria-hidden className="rtl:rotate-180" />
    </button>
  );
}

/** The layer under the open one, as a rail at the modal's start edge: what
 *  it is (`kicker`, with its `mark`), its title, one line of progress, and
 *  the field that waits for what the open layer makes. The card is one
 *  button, back to that layer; what it asks before going is the caller's.
 *  `above` counts the layers under this one, which the breadcrumb names.
 *  Not drawn on phones. */
export function LayerRail({
  label,
  mark,
  kicker,
  title,
  progress,
  waiting,
  note,
  above = 0,
  narrowHidden = false,
  onBack,
}: {
  /** The nav's accessible name. */
  label: string;
  mark?: ReactNode;
  kicker: string;
  title: string;
  progress?: string;
  /** The field waiting for the open layer's result. */
  waiting?: string;
  /** What ending the open layer does here, in one sentence. */
  note?: string;
  above?: number;
  /** Also left out on tablets, where the panes beside it need the width;
   *  the breadcrumb's parent crumb is then the way back. */
  narrowHidden?: boolean;
  onBack: () => void;
}) {
  return (
    <nav
      data-component="LayerRail"
      data-gutter-host
      aria-label={label}
      className={`gutter-host ${narrowHidden ? "max-lg:hidden" : "max-md:hidden"} w-48 lg:w-56 shrink-0 flex flex-col gap-2 py-3 bg-vellum border-e border-border overflow-y-auto`}
    >
      <SectionLabel as="p">{label}</SectionLabel>
      <button
        type="button"
        data-part="back"
        onClick={onBack}
        className="w-full flex flex-col gap-1.5 p-2.5 text-start rounded-md bg-paper hover:bg-warm transition-colors cursor-pointer
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/30"
        style={{ border: "1px solid var(--border-soft)" }}
      >
        <span className="flex items-center gap-1.5 min-w-0 text-meta font-semibold uppercase tracking-wider text-ink-tertiary">
          {mark}
          {/* The card's name is its content, so the waiting field is read too. */}
          <span className="truncate">
            <span className="sr-only">Back to </span>
            {kicker}
          </span>
        </span>
        <span data-part="title" className="text-sm font-medium text-ink line-clamp-3 break-words">
          {title}
        </span>
        {progress && (
          <span data-part="progress" className="text-xs text-ink-tertiary tabular-nums">
            {progress}
          </span>
        )}
        {waiting && (
          <span data-part="waiting" className="mt-0.5 flex items-start gap-1.5 w-fit max-w-full px-1.5 py-1 rounded-md bg-carbon-tint text-carbon-label text-xs font-medium">
            <Link2 size={12} aria-hidden className="shrink-0 mt-0.5" />
            <span className="min-w-0 break-words">
              {waiting}
              <span className="sr-only">, waiting for this entity</span>
            </span>
          </span>
        )}
      </button>
      {note && <p className="text-xs text-ink-tertiary">{note}</p>}
      {above > 0 && (
        <p data-part="above" className="text-xs text-ink-tertiary">
          {above === 1 ? "1 more layer under it." : `${above} more layers under it.`}
        </p>
      )}
    </nav>
  );
}
