import type { ReactNode } from "react";
import { NativeSelect } from "./NativeSelect";
import { SectionLabel } from "./SectionLabel";

export type ColumnReportTone = "ok" | "warn" | "new" | "info" | "skip";

export interface MappingColumn {
  /** The column as its source names it: its header, or "Column 3". */
  name: string;
  /** Its first values, as they are in the source. */
  samples: string[];
  /** The target it goes to; "" leaves it out. */
  target: string;
  /** What its values would do there, said before anything is placed. */
  report?: { tone: ColumnReportTone; text: string };
  /** A choice the report offers (add unknown values to their thesaurus). */
  action?: ReactNode;
  /** A short mark beside the name ("remembered"). */
  mark?: string;
}

const TONE: Record<ColumnReportTone, string> = {
  ok: "text-ink-tertiary",
  warn: "text-warning-label",
  new: "text-carbon-label",
  info: "text-ink-secondary",
  skip: "text-ink-tertiary",
};
/** The word that carries the tone, so it does not rest on colour. */
const LEAD: Record<ColumnReportTone, string> = { ok: "", warn: "To fix: ", new: "New: ", info: "", skip: "" };

const COLS = "md:grid md:grid-cols-[minmax(0,1fr)_15rem_minmax(0,1.5fr)] md:gap-x-4";

/** Columns from somewhere else (a pasted block, a spreadsheet file) placed on
 *  the properties here. One row per source column, so every column and its
 *  report are in view without scrolling sideways: its name and first values,
 *  the property it goes to, and what its values would do there. A column
 *  left out reads struck through.
 *
 *  Rows keep one height (`md:h-14`): the report holds two lines and its full
 *  text is its `title`, so choosing another property changes the words and
 *  moves nothing. On phones the three parts stack. */
export function ColumnMapping({
  columns,
  targets,
  onTarget,
  label,
  skipLabel = "Skip this column",
}: {
  columns: MappingColumn[];
  targets: { id: string; label: string }[];
  onTarget: (column: number, target: string) => void;
  /** Names the list ("Pasted columns", "Columns of casos.csv"). */
  label: string;
  skipLabel?: string;
}) {
  return (
    <div data-component="ColumnMapping" className="border border-border rounded-md overflow-hidden">
      <div aria-hidden className={`hidden ${COLS} items-center h-8 px-3 bg-warm border-b border-border`}>
        <SectionLabel as="span">Column</SectionLabel>
        <SectionLabel as="span">Property</SectionLabel>
        <SectionLabel as="span">Its values</SectionLabel>
      </div>
      <ul aria-label={label}>
        {columns.map((c, j) => (
          <li key={j} data-part="column" data-skipped={c.target ? undefined : ""} className={`${COLS} items-center md:h-14 px-3 max-md:py-3 max-md:space-y-2 border-b border-border-soft last:border-b-0`}>
            <div className="min-w-0">
              <p className="flex items-baseline gap-2 min-w-0">
                <span className={`min-w-0 truncate text-sm font-medium ${c.target ? "text-ink" : "text-ink-tertiary line-through"}`} title={c.name}>
                  {c.name}
                </span>
                {c.mark && <span className="shrink-0 text-meta text-ink-tertiary">{c.mark}</span>}
              </p>
              <p className="truncate text-xs text-ink-tertiary" title={c.samples.join(" · ")}>
                {c.samples.length ? c.samples.join(" · ") : "No values"}
              </p>
            </div>
            <NativeSelect
              size="sm"
              aria-label={`Property for ${c.name}`}
              value={c.target}
              onChange={(e) => onTarget(j, e.target.value)}
              className="h-8 max-md:h-11 text-xs text-ink bg-paper border border-border rounded-md"
            >
              <option value="">{skipLabel}</option>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </NativeSelect>
            <div data-part="report" data-tone={c.report?.tone} className="min-w-0 flex items-center gap-3 md:h-9">
              <p className={`min-w-0 flex-1 text-xs leading-[1.125rem] line-clamp-2 text-pretty ${TONE[c.report?.tone ?? "ok"]}`} title={c.report?.text}>
                {c.report && LEAD[c.report.tone] && <span className="font-semibold">{LEAD[c.report.tone]}</span>}
                {c.report?.text}
              </p>
              {c.action && <span className="shrink-0">{c.action}</span>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
