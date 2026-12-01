import { CircleDashed } from "lucide-react";
import { noStrayWords } from "../../utils/typography";

/** "Fecha", "Fecha and Tipo", "Fecha, Tipo and Lugar". */
export function joinLabels(labels: readonly string[]): string {
  return labels.length <= 1
    ? (labels[0] ?? "")
    : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

/** The sentence the mark stands for. */
export const incompleteNote = (missing: readonly string[]) =>
  `Incomplete: no value yet for ${joinLabels(missing)}`;

/** An entity missing a value its template requires (`missingRequired` in
 *  `utils/createRules.ts`), drawn the same way wherever the entity is.
 *
 *  - `icon` sits in a Library card's footer and the List's title cell, beside
 *    `RestrictedMark`: a dashed circle in the semantic amber, the missing
 *    properties named in its tooltip and to screen readers.
 *  - `line` opens the record, naming the missing properties.
 *
 *  Draws nothing for a complete entity. Only Upload and Import create
 *  incomplete entities; the single form and Batch entry's typed rows block
 *  on the same rule, and an edit that empties a required value is caught by
 *  the form. */
export function IncompleteMark({
  missing,
  variant = "icon",
}: {
  /** The required properties without a value, as the template labels them. */
  missing: readonly string[];
  variant?: "icon" | "line";
}) {
  if (!missing.length) return null;
  const note = incompleteNote(missing);
  if (variant === "icon")
    return (
      <span
        data-component="IncompleteMark"
        data-variant="icon"
        className="inline-flex items-center text-warning-label"
        title={note}
      >
        <CircleDashed size={11} aria-hidden />
        <span className="sr-only">{note}</span>
      </span>
    );
  return (
    <p
      data-component="IncompleteMark"
      data-variant="line"
      className="flex items-start gap-1.5 text-xs text-ink-secondary text-pretty"
    >
      <CircleDashed size={12} aria-hidden className="mt-0.5 shrink-0 text-warning-label" />
      <span>
        <span className="font-medium text-warning-label">Incomplete.</span>{" "}
        {/* "No" is bound to "value": the sentence starts after a full stop. */}
        {noStrayWords(`No\u00a0value yet for ${joinLabels(missing)}, which the template requires.`)}
      </span>
    </p>
  );
}
