import { noStrayWords } from "./typography";

/** A password strength estimate for the indicator under a new-password field
 *  (`components/shared/PasswordStrength.tsx`). It advises and never blocks:
 *  no surface refuses a password because of it.
 *
 *  What it is: length first, counted in Unicode code points (NIST SP 800-63B
 *  counts each code point as one character), measured against the one policy
 *  number, `PASSWORD_POLICY.minLength`. Every boundary and every line of copy
 *  derives from it (`passwordLevels`, `passwordGuidance`); nothing else here
 *  is a length. Two checks override length: the password is on a short local
 *  list of the most common ones, or it is one character repeated. Both read
 *  Weak at any minimum ("password" is 8 characters and Weak at a minimum of 8).
 *
 *  What it is not: a measure of entropy, a breach check (nothing leaves the
 *  browser), or a composition rule (digits, capitals and symbols are neither
 *  asked for nor rewarded). A long password made of a common word repeated
 *  still reads Strong. */

export type PasswordLevel = "empty" | "weak" | "fair" | "strong";

export interface PasswordEstimate {
  level: PasswordLevel;
  /** Filled meter segments, 0 to 3. */
  score: 0 | 1 | 2 | 3;
  /** Code points. */
  length: number;
  /** "Weak", "Fair", "Strong"; empty for no password. */
  label: string;
  /** The reason or advice, one short sentence; empty for Strong. Never a
   *  character count. */
  detail: string;
  /** What decided the level. */
  reason: "length" | "common" | "repeat";
}

/** What the collection asks of a new password. Advisory: nothing enforces it.
 *  The team has not settled the number (huridocs/Internal-Issues#591 proposes
 *  15, NIST's single-factor minimum; OWASP ASVS L1 allows 8). Change it here
 *  and only here: the meter, the guidance and the reasons follow. */
export interface PasswordPolicy {
  /** Code points. 1 or more. */
  minLength: number;
}

export const PASSWORD_POLICY: PasswordPolicy = { minLength: 15 };

/** Where the levels change, from the minimum alone.
 *  - Strong: the minimum or more. The guidance says "at least N", so N reads
 *    as meeting it, at any N.
 *  - Fair: the last third of the way to the minimum (two thirds of it,
 *    rounded up). It says "nearly there" and keeps its meaning as the minimum
 *    moves: 6–7 at 8, 8–11 at 12, 10–14 at 15, 14–19 at 20.
 *  - Weak: anything shorter.
 *  A fixed Fair floor (the old 8) would make Fair start at the minimum itself
 *  when the minimum is 8, and leave Fair 12 characters wide at 20. Half the
 *  minimum would read 4 characters as Fair at a minimum of 8. */
export function passwordLevels(policy: PasswordPolicy = PASSWORD_POLICY) {
  const strong = Math.max(1, Math.round(policy.minLength));
  return { fair: Math.ceil((strong * 2) / 3), strong };
}

const count = (n: number) => `${n.toLocaleString()} ${n === 1 ? "character" : "characters"}`;

/** Shown before anything is typed: "At least 15 characters. A short phrase
 *  works well." */
export function passwordGuidance(policy: PasswordPolicy = PASSWORD_POLICY): string {
  return noStrayWords(`At least ${count(passwordLevels(policy).strong)}. A short phrase works well.`);
}

/** The guidance at the collection's policy. */
export const PASSWORD_GUIDANCE = passwordGuidance();

/** The most common passwords of the public breach lists, lower case. Compared
 *  after trimming and lowering, so "Password" and " qwerty " match. Short on
 *  purpose: it marks the obvious ones, it is not a breach corpus. */
const COMMON = new Set([
  "123456", "1234567", "12345678", "123456789", "1234567890", "12345", "1234", "111111", "000000", "123123",
  "654321", "666666", "121212", "112233", "987654321", "123321", "1q2w3e4r", "1q2w3e4r5t", "1qaz2wsx", "qazwsx",
  "password", "password1", "password12", "password123", "passw0rd", "p@ssw0rd", "p@ssword", "pass1234", "pass123",
  "qwerty", "qwerty1", "qwerty12", "qwerty123", "qwertyuiop", "qwerty12345", "asdfgh", "asdfghjkl", "zxcvbnm",
  "abc123", "abcd1234", "abcdef", "abcdefgh", "a1b2c3d4", "aa123456", "abc12345",
  "admin", "admin1", "admin123", "administrator", "root", "toor", "guest", "user", "test", "test123", "testtest",
  "changeme", "change_me", "default", "temp1234", "welcome", "welcome1", "welcome123", "letmein", "letmein123",
  "iloveyou", "iloveyou1", "monkey", "dragon", "sunshine", "princess", "football", "baseball", "superman", "batman",
  "master", "shadow", "michael", "jordan", "killer", "trustno1", "hello", "hello123", "freedom", "whatever",
  "starwars", "computer", "internet", "secret", "login", "access", "google", "lovely", "flower", "charlie",
  "uwazi", "uwazi123", "huridocs",
  "contraseña", "contrasena", "clave123", "hola1234", "motdepasse", "azerty", "azerty123", "passwort", "senha123",
]);

export function estimatePassword(password: string, policy: PasswordPolicy = PASSWORD_POLICY): PasswordEstimate {
  const points = [...password];
  const length = points.length;
  const at = passwordLevels(policy);
  if (length === 0) return { level: "empty", score: 0, length, label: "", detail: passwordGuidance(policy), reason: "length" };
  const weak = (detail: string, reason: PasswordEstimate["reason"]): PasswordEstimate => ({
    level: "weak",
    score: 1,
    length,
    label: "Weak",
    detail: noStrayWords(detail),
    reason,
  });
  if (COMMON.has(password.trim().toLowerCase())) return weak("One of the most common passwords.", "common");
  if (length > 1 && points.every((c) => c === points[0])) return weak("One character repeated.", "repeat");
  // The line names the level and what to do, never the count: strength is
  // what the reader sees, not a number to reach.
  if (length < at.fair) return weak("Make it longer. A short phrase works well.", "length");
  if (length < at.strong) return { level: "fair", score: 2, length, label: "Fair", detail: noStrayWords("A little longer reads as strong."), reason: "length" };
  return { level: "strong", score: 3, length, label: "Strong", detail: "", reason: "length" };
}
