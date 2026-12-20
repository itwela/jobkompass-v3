/**
 * Chrome extension API keys: how they are made, stored and shown. Pure (Web Crypto only),
 * so vitest covers it and the Convex runtime loads it.
 *
 * A key is "jk_" + 64 hex characters (32 random bytes). Only a hash is stored, in the
 * existing `key` column of `extensionApiKeys`, as "sha256:<last 4>:<sha-256 hex>": the last
 * four characters are kept so Settings can show which key is active, and are recomputed
 * from the presented key, so the stored value is still looked up by exact match.
 *
 * Rows written before this change hold the plaintext key ("jk_" + 32 characters). They keep
 * working: a presented key that misses the hash lookup is matched against the plaintext
 * once and that row is rewritten to the hashed form (convex/extensionApiKeys.ts).
 */
export const KEY_PREFIX = "jk_";
export const HASHED_PREFIX = "sha256:";
/** Longest key accepted from a request; real keys are 67 characters. */
export const MAX_PRESENTED_KEY_LENGTH = 200;

export function newExtensionKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return KEY_PREFIX + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A string that could be a key a person was given (new or legacy), and never a stored hash. */
export function isPresentableKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > KEY_PREFIX.length + 4 &&
    value.length <= MAX_PRESENTED_KEY_LENGTH &&
    value.startsWith(KEY_PREFIX) &&
    /^[A-Za-z0-9_]+$/.test(value)
  );
}

/** The shape of a key made before hashing: "jk_" + 32 of [a-z0-9] (Math.random era). */
export function hasLegacyKeyShape(value: string): boolean {
  return /^jk_[a-z0-9]{32}$/.test(value);
}

/** True for a row still holding a plaintext key. */
export function isLegacyStoredKey(stored: string): boolean {
  return stored.startsWith(KEY_PREFIX);
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** What the database holds for a key. */
export async function storedFormOf(key: string): Promise<string> {
  return `${HASHED_PREFIX}${key.slice(-4)}:${await sha256Hex(key)}`;
}

/** The last four characters of the key a row was made from, for display. */
export function lastFourOf(stored: string): string {
  if (stored.startsWith(HASHED_PREFIX)) return stored.slice(HASHED_PREFIX.length).split(":")[0] ?? "";
  return stored.slice(-4);
}

/** What Settings shows in place of the key once it has been handed out. */
export function maskedKey(stored: string): string {
  return `${KEY_PREFIX}••••••••${lastFourOf(stored)}`;
}
