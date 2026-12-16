import { Languages } from "lucide-react";
import { languageName } from "../../atoms/language";
import { noStrayWords } from "../../utils/typography";

/** A caption above the pages when the document on screen is not in the
 *  reading language: "Showing Español. No English version."
 *
 *  It states a fact about the document, so it reads as a caption (tertiary
 *  ink, no fill, no shadow, nothing to dismiss), not as a warning laid over
 *  the page. huridocs/uwazi issue 10112. */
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
  const text =
    children ?? `Showing ${languageName(shown)}. No ${languageName(missing)} version.`;
  return (
    <p
      data-part="language-notice"
      role="status"
      className="shrink-0 flex items-center justify-center gap-1.5 py-1.5 text-xs text-ink-tertiary"
    >
      <Languages size={12} aria-hidden className="shrink-0 text-ink-muted" />
      {/* `dir="auto"`: an English sentence inside the Arabic (RTL) layout
          otherwise reorders its full stops. */}
      <span dir="auto">{noStrayWords(text)}</span>
    </p>
  );
}
