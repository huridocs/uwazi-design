import type { RefPeriod, Verification } from "../../../data/references";
import { VERIFICATION_LABEL, periodLabel } from "../../../utils/relationships";

/** Status tones, as `StatusBadge` draws them: confirmed green, single source
 *  neutral, disputed amber. Mixed (an aggregate whose references disagree) is
 *  neutral too; the facet says which. */
const TONE: Record<Verification | "mixed", string> = {
  confirmed: "bg-success-light text-success-label",
  "single-source": "bg-warm text-ink-secondary",
  disputed: "bg-warning-light text-warning-label",
  mixed: "bg-warm text-ink-secondary",
};

const DOT: Record<Verification, string> = {
  confirmed: "var(--success)",
  "single-source": "var(--text-muted)",
  disputed: "var(--warning)",
};

/** The facet row's marker: the status colour as a track dot. */
export function VerificationDot({ status }: { status: Verification }) {
  return (
    <span
      aria-hidden
      data-component="VerificationDot"
      className="w-1.5 h-1.5 rounded-full shrink-0"
      style={{ backgroundColor: DOT[status] ?? "var(--text-muted)" }}
    />
  );
}

/** The statuses behind a `mixed` chip, each with how many references carry
 *  it, in the order the evidence bar draws them. */
export type StatusMix = { status: Verification; n: number }[];
const MIX_ORDER: Verification[] = ["confirmed", "single-source", "disputed"];
const MIX_WORD: Record<Verification, string> = { confirmed: "confirmed", "single-source": "single", disputed: "disputed" };

export function statusMix(refs: { verification?: Verification }[]): StatusMix {
  return MIX_ORDER.map((status) => ({ status, n: refs.filter((r) => r.verification === status).length })).filter((m) => m.n > 0);
}

/** The mix in words: "1 confirmed, 2 single source". */
export const mixWords = (mix: StatusMix) => mix.map((m) => `${m.n} ${VERIFICATION_LABEL[m.status].toLowerCase()}`).join(", ");

/** Two statuses print their words; three print their counts beside the
 *  status dots, so the chip keeps to its column (the words are its title). */
function MixParts({ mix }: { mix: StatusMix }) {
  return (
    <>
      {mix.map((m) => (
        <span key={m.status} data-status={m.status} className="inline-flex items-center gap-1 tabular-nums">
          <VerificationDot status={m.status} />
          {mix.length > 2 ? m.n : `${m.n} ${MIX_WORD[m.status]}`}
        </span>
      ))}
    </>
  );
}

/** A link's status chip and, when it is dated, the years it held. Renders
 *  nothing for a link with neither (every Sample and CEJIL row), so those rows
 *  are unchanged. */
export function RefStatus({
  verification,
  period,
  mix,
}: {
  verification?: Verification | "mixed";
  period?: RefPeriod;
  /** For `mixed`: what the mix is, so the chip says it ("1 confirmed,
   *  2 single"). Without it the chip reads "Mixed". */
  mix?: StatusMix;
}) {
  const years = period ? periodLabel(period) : "";
  if (!verification && !years) return null;
  return (
    <span data-component="RefStatus" className="inline-flex items-center gap-1.5 shrink-0">
      {years && (
        <span data-part="period" className="text-meta text-ink-tertiary tabular-nums whitespace-nowrap">
          {years}
        </span>
      )}
      {verification && (
        <span
          data-part="verification"
          data-status={verification}
          title={verification === "mixed" && mix?.length ? mixWords(mix) : undefined}
          className={`inline-flex items-center gap-2 w-fit px-1.5 py-px rounded-md text-meta font-medium whitespace-nowrap ${TONE[verification]}`}
        >
          {verification === "mixed" ? mix?.length ? <MixParts mix={mix} /> : "Mixed" : VERIFICATION_LABEL[verification]}
        </span>
      )}
    </span>
  );
}
