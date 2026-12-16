import { useState } from "react";
import { Languages, X } from "lucide-react";
import { languageName } from "../../atoms/language";
import { noStrayWords } from "../../utils/typography";

/** A small notice floating at the bottom of the document viewport when the
 *  document on screen is not in the reading language: "Showing Español. No
 *  English version." (huridocs/uwazi issue 10112).
 *
 *  It states a fact about the document, not an error: paper fill, hairline,
 *  secondary ink, no amber. It sits at the bottom so it never covers the top
 *  of a page a reference has just jumped to. It can be dismissed; the host
 *  keys it on the language and the file, so it comes back when either
 *  changes. The host positions it; this renders only the pill. */
export function LanguageFallbackLine({
  shown,
  missing,
  children,
}: {
  /** Language code of the file on screen. */
  shown: string;
  /** Language code the reader asked for. */
  missing: string;
  /** Replaces the default sentence (e.g. a passage opened in its own file). */
  children?: string;
}) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  const text =
    children ?? `Showing ${languageName(shown)}. No ${languageName(missing)} version.`;
  return (
    <div
      data-part="language-notice"
      role="status"
      className="pointer-events-auto flex items-center gap-1.5 max-w-full ps-2.5 pe-1 py-1 rounded-md bg-paper border border-border shadow-sm text-xs text-ink-secondary"
    >
      <Languages size={12} aria-hidden className="shrink-0 text-ink-tertiary" />
      {/* `dir="auto"`: an English sentence inside the Arabic (RTL) layout
          otherwise reorders its full stops. */}
      <span dir="auto">{noStrayWords(text)}</span>
      <button
        type="button"
        data-part="dismiss"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss language notice"
        className="touch-target shrink-0 p-0.5 rounded text-ink-muted hover:text-ink-secondary hover:bg-warm transition-colors cursor-pointer"
      >
        <X size={12} aria-hidden />
      </button>
    </div>
  );
}
