/** A password strength estimate for the indicator under a new-password field
 *  (`components/shared/PasswordStrength.tsx`). It advises and never blocks:
 *  no surface refuses a password because of it.
 *
 *  What it is: length first, counted in Unicode code points (NIST SP 800-63B
 *  counts each code point as one character). 15 or more reads Strong, 8 to 14
 *  Fair, fewer Weak. Two checks override length: the password is on a short
 *  local list of the most common ones, or it is one character repeated.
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
  /** The reason, one short sentence. */
  detail: string;
  /** What decided the level. */
  reason: "length" | "common" | "repeat";
}

/** Length that reads Strong (NIST's single-factor minimum). */
export const STRONG_LENGTH = 15;
/** Below this a password reads Weak whatever it holds. */
export const FAIR_LENGTH = 8;

/** Shown before anything is typed. */
export const PASSWORD_GUIDANCE = `At least ${STRONG_LENGTH} characters. A short phrase works well.`;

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

const count = (n: number) => `${n.toLocaleString()} ${n === 1 ? "character" : "characters"}`;

export function estimatePassword(password: string): PasswordEstimate {
  const points = [...password];
  const length = points.length;
  if (length === 0) return { level: "empty", score: 0, length, label: "", detail: PASSWORD_GUIDANCE, reason: "length" };
  const weak = (detail: string, reason: PasswordEstimate["reason"]): PasswordEstimate => ({
    level: "weak",
    score: 1,
    length,
    label: "Weak",
    detail,
    reason,
  });
  if (COMMON.has(password.trim().toLowerCase())) return weak("One of the most common passwords.", "common");
  if (length > 1 && points.every((c) => c === points[0])) return weak("One character repeated.", "repeat");
  const more = `${count(length)}. ${STRONG_LENGTH} or more reads as strong.`;
  if (length < FAIR_LENGTH) return weak(more, "length");
  if (length < STRONG_LENGTH) return { level: "fair", score: 2, length, label: "Fair", detail: more, reason: "length" };
  return { level: "strong", score: 3, length, label: "Strong", detail: `${count(length)}.`, reason: "length" };
}
