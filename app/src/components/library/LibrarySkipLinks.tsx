import type { MouseEvent } from "react";

/** Skip links past the results (UX audit H5): the first stops after the
 *  masthead, hidden until focused. "Skip to the footer" lands on the footer
 *  bar's first control, "Skip to the side panel" on the drawer's. Targets are
 *  found from the link, so each Split pane skips within its own view. */
export function LibrarySkipLinks({ footer, drawer }: { footer: boolean; drawer: boolean }) {
  if (!footer && !drawer) return null;
  return (
    <div data-part="skip-links" className="contents">
      {footer && <SkipLink to="footer">Skip to the footer</SkipLink>}
      {drawer && <SkipLink to="drawer">Skip to the side panel</SkipLink>}
    </div>
  );
}

const TABBABLE = "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]";

function SkipLink({ to, children }: { to: "footer" | "drawer"; children: string }) {
  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    const from = e.currentTarget;
    const target =
      to === "footer"
        ? from.closest("[data-gutter-host]")?.querySelector<HTMLElement>('[data-part="library-footer"]')
        : from.closest('[data-component="SplitView"]')?.querySelector<HTMLElement>('aside[data-part="drawer"]');
    const first = [...(target?.querySelectorAll<HTMLElement>(TABBABLE) ?? [])].find(
      (el) => el.tabIndex >= 0 && el.getClientRects().length > 0,
    );
    first?.focus();
  };
  return (
    <button
      type="button"
      onClick={onClick}
      className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:z-30 focus-visible:start-0 focus-visible:top-full
        focus-visible:mt-1 focus-visible:px-3 focus-visible:py-1.5 focus-visible:rounded-md focus-visible:bg-paper focus-visible:shadow-md
        focus-visible:text-xs focus-visible:font-medium focus-visible:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40"
    >
      {children}
    </button>
  );
}
