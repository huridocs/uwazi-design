export type RowStatusTone = "ready" | "quiet" | "fix" | "failed";

const TONES: Record<RowStatusTone, string> = {
  ready: "bg-success-light text-success-label",
  quiet: "bg-vellum text-ink-secondary",
  fix: "bg-warning-light text-warning-label",
  failed: "bg-seal-tint text-seal-label",
};

/** One row's status in a list that is reviewed before it is committed
 *  (Batch entry's grid, the phone's upload list): Ready, Incomplete, "2 to
 *  fix", Not created. The badge recipe (`text-meta font-semibold`,
 *  `rounded-md`, `w-fit`); the words carry the state, not the colour. */
export function RowStatusChip({ tone, label, title }: { tone: RowStatusTone; label: string; title?: string }) {
  return (
    <span
      data-component="RowStatusChip"
      data-tone={tone}
      title={title}
      className={`inline-flex w-fit px-2 py-0.5 text-meta font-semibold rounded-md whitespace-nowrap ${TONES[tone]}`}
    >
      {label}
    </span>
  );
}
