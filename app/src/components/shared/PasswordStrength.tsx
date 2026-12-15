import { useEffect, useState } from "react";
import { estimatePassword, PASSWORD_POLICY, type PasswordPolicy } from "../../utils/passwordStrength";

const FILL: Record<string, string> = {
  weak: "bg-warning",
  fair: "bg-warning",
  strong: "bg-success",
};
const WORD: Record<string, string> = {
  weak: "text-warning-label",
  fair: "text-warning-label",
  strong: "text-success-label",
};

/** How strong a new password reads, under its field: three segments and one
 *  line ("Fair. A little longer reads as strong."), with no character count.
 *  Before anything is typed the line is the guidance, which names the
 *  policy's minimum.
 *  It advises only: nothing is refused.
 *
 *  The verdict is a word and a count of filled segments, never colour alone
 *  (Weak and Fair share amber; Strong is green). Always mounted at one height,
 *  so typing moves nothing below it. Point the input's `aria-describedby` at
 *  `id`; the level alone is announced, politely, once typing pauses.
 *
 *  The estimate is `utils/passwordStrength.ts`, against `PASSWORD_POLICY`;
 *  `policy` is for demos that show another minimum. Not for a field that
 *  checks an existing password (Log in, `PasswordConfirmModal`). */
export function PasswordStrength({
  value,
  id,
  className = "",
  policy = PASSWORD_POLICY,
}: {
  value: string;
  id?: string;
  className?: string;
  policy?: PasswordPolicy;
}) {
  const est = estimatePassword(value, policy);
  // "Fair." is a sentence of its own: the reason's first word is bound to the
  // next, so a wrap never leaves "11" alone after it.
  const detail = est.label ? est.detail.replace(/^(\S+)\s+/, "$1\u00a0") : est.detail;
  // Announce the level, not every keystroke's character count.
  const [announced, setAnnounced] = useState("");
  const say = est.level === "empty" ? "" : `Password strength: ${est.label}.${est.reason === "length" ? "" : ` ${est.detail}`}`;
  const sayKey = `${est.level}:${est.reason}`;
  useEffect(() => {
    const t = window.setTimeout(() => setAnnounced(say), 700);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-announce on a change of level or reason only
  }, [sayKey]);
  return (
    <div data-component="PasswordStrength" data-level={est.level} className={`flex flex-col gap-1.5 ${className}`}>
      <div data-part="meter" aria-hidden className="flex gap-1">
        {[1, 2, 3].map((n) => (
          <span
            key={n}
            data-filled={n <= est.score || undefined}
            className={`h-1 flex-1 rounded-full transition-colors ${n <= est.score ? FILL[est.level] : "bg-border"}`}
          />
        ))}
      </div>
      <p id={id} data-part="verdict" className="min-h-4 text-xs leading-4 text-ink-tertiary text-pretty">
        {est.label && <span className={`font-semibold ${WORD[est.level]}`}>{est.label}. </span>}
        {detail}
      </p>
      <span role="status" aria-live="polite" className="sr-only">
        {announced}
      </span>
    </div>
  );
}
