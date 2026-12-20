import { createHash, createHmac } from "crypto";

type HeaderSource = { get(name: string): string | null };

/** Server-only secret that keys the IP hash. Never logged. */
export const IP_SALT_ENV = "RATE_LIMIT_IP_SALT";

let warnedMissingSalt = false;

/**
 * HMAC-SHA256 of the address keyed with `RATE_LIMIT_IP_SALT`, so the stored
 * hash cannot be reversed by hashing every IPv4 address. Without the salt it
 * falls back to a plain SHA-256 and warns once per process; it never fails.
 */
function hashIp(raw: string): string {
  const salt = process.env[IP_SALT_ENV];
  if (typeof salt === "string" && salt.trim()) {
    return createHmac("sha256", salt).update(raw).digest("hex").slice(0, 32);
  }
  if (!warnedMissingSalt) {
    warnedMissingSalt = true;
    if (process.env.NODE_ENV === "production") {
      // Unsalted, every IPv4 hash can be reversed by hashing all 2^32 addresses.
      console.error(`SECURITY: ${IP_SALT_ENV} is not set in production; rate-limit IP keys use an unsalted, reversible hash. Set it on the server.`);
    } else {
      console.warn(`${IP_SALT_ENV} is not set; rate-limit IP keys use an unsalted hash.`);
    }
  }
  return createHash("sha256").update(raw).digest("hex").slice(0, 32);
}

/**
 * Stable per-IP key. The raw address is hashed and never stored or logged.
 * Missing or oversized proxy headers share `ip:unknown`.
 */
export function anonymousKeyFromHeaders(headers: HeaderSource): string {
  const forwarded = headers.get("x-forwarded-for");
  const realIp = headers.get("x-real-ip");
  const raw = (forwarded?.split(",")[0] ?? realIp ?? "").trim();
  if (!raw || raw.length > 128) return "ip:unknown";
  return `ip:${hashIp(raw)}`;
}
