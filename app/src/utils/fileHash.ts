/** SHA-256 of an uploaded file, computed in the browser at intake, so a
 *  record can show the hash of the bytes it was given (Berkeley Protocol:
 *  hash at collection).
 *
 *  `crypto.subtle` digests a whole buffer; it has no streaming form, so the
 *  file is read into memory once. Files past `HASH_LIMIT` are not hashed
 *  here: a server would hash them as the chunks arrive. */
export const HASH_LIMIT = 512 * 1024 * 1024;

/** Hex SHA-256 of `file`, or null when it is over the limit, empty, or the
 *  browser has no `crypto.subtle` (an insecure origin). */
export async function sha256Of(file: Blob): Promise<string | null> {
  if (!file.size || file.size > HASH_LIMIT || typeof crypto === "undefined" || !crypto.subtle) return null;
  try {
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

/** Files hashed at once. Each is read whole into memory (up to `HASH_LIMIT`),
 *  so a drop of many large files is hashed two at a time, not all together. */
export const HASH_PARALLEL = 2;
let hashing = 0;
const waiting: (() => void)[] = [];

/** `sha256Of`, at most `HASH_PARALLEL` at a time; the rest wait their turn
 *  in the order they were asked. */
export async function sha256Queued(file: Blob): Promise<string | null> {
  if (hashing >= HASH_PARALLEL) await new Promise<void>((go) => waiting.push(go));
  hashing++;
  try {
    return await sha256Of(file);
  } finally {
    hashing--;
    waiting.shift()?.();
  }
}

/** A hash as a record prints it: the first and last eight characters. */
export const shortHash = (hex: string) => `${hex.slice(0, 8)}…${hex.slice(-8)}`;
