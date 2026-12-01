import { Check, CircleX, FileText } from "lucide-react";

export type FileCellState = "queued" | "uploading" | "uploaded" | "failed" | "missing";

/** A file inside a grid cell, on one line at the cell's height: its kind (an
 *  icon for a document, a chip naming any other kind), its name, and where
 *  its upload stands. Progress is a percent at the end and a 2px carbon bar
 *  on the cell's bottom edge, so no state changes the cell's size. The cell
 *  that holds it is `relative` and owns the tint; a failed or missing file's
 *  way out (Retry, Add again) is the caller's `action`. */
export function FileCell({
  name,
  kind,
  state,
  percent = 0,
  action,
}: {
  name: string;
  /** A word for a file that is not a document ("Video"); absent draws the
   *  document icon. */
  kind?: string;
  state: FileCellState;
  /** 0–100, while uploading. */
  percent?: number;
  action?: { label: string; onClick: () => void };
}) {
  const bad = state === "failed" || state === "missing";
  return (
    <span data-component="FileCell" data-state={state} className="flex items-center gap-1.5 min-w-0 flex-1">
      {bad ? (
        <CircleX size={13} aria-hidden className="shrink-0 text-seal-label" />
      ) : kind ? (
        <span className="shrink-0 px-1.5 text-meta font-medium rounded-md bg-vellum text-ink-secondary">{kind}</span>
      ) : (
        <FileText size={13} aria-hidden className="shrink-0 text-ink-tertiary" />
      )}
      <span className={`min-w-0 flex-1 truncate text-start ${state === "missing" ? "text-seal-label" : ""}`} title={name}>
        {state === "missing" ? "File missing" : name}
      </span>
      {state === "uploaded" && (
        <>
          <Check size={12} aria-hidden className="shrink-0 text-success" />
          <span className="sr-only">Uploaded</span>
        </>
      )}
      {state === "queued" && <span className="shrink-0 text-meta text-ink-tertiary">Queued</span>}
      {state === "uploading" && (
        <>
          <span className="shrink-0 text-meta tabular-nums text-ink-tertiary">{percent}%</span>
          <span aria-hidden className="absolute bottom-0 start-0 h-0.5 bg-carbon" style={{ width: `${percent}%` }} />
        </>
      )}
      {bad && action && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            action.onClick();
          }}
          className="shrink-0 px-1.5 h-6 text-meta font-medium text-ink-secondary bg-paper/70 border border-border-soft rounded-md hover:bg-paper cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40"
        >
          {action.label}
        </button>
      )}
    </span>
  );
}
