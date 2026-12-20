/**
 * Links stored on jobs and resources are opened by the app (window.open, <a href>), so only
 * web links are accepted. A `javascript:`, `data:`, `vbscript:` or `file:` link is refused,
 * including the spellings a browser would still run (leading spaces, a tab or newline inside
 * the scheme, mixed case). Plain module: no Convex imports, so tests can load it.
 */

/** C0 controls and DEL: a URL parser drops tabs and newlines anywhere, so "java\tscript:" runs. */
const CONTROL = /[\u0000-\u001F\u007F]/;
/** A scheme as a URL parser reads it: letters, digits, "+", "-", "." before the first ":". */
const SCHEME = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
export const MAX_LINK_LENGTH = 2048;

export class UnsafeLinkError extends Error {
  constructor() {
    super("Links must start with http:// or https://");
  }
}

/**
 * The link to store, or throws. Empty stays empty (no link). A link without a scheme
 * ("linkedin.com/jobs/1") is stored with https:// in front, so it opens as a web page.
 */
export function checkedLink(raw: string): string;
export function checkedLink(raw: string | undefined): string | undefined;
export function checkedLink(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.length > MAX_LINK_LENGTH || CONTROL.test(trimmed)) throw new UnsafeLinkError();
  const scheme = SCHEME.exec(trimmed)?.[1]?.toLowerCase();
  let candidate = trimmed;
  if (scheme === "http" || scheme === "https") {
    candidate = trimmed;
  } else if (scheme && !scheme.includes(".")) {
    // A real scheme that is not the web (javascript:, data:, mailto:, file: ...).
    throw new UnsafeLinkError();
  } else {
    // No scheme, or "host.name:port": a web address typed without https://.
    if (trimmed.startsWith("/") || trimmed.startsWith("\\")) throw new UnsafeLinkError();
    candidate = `https://${trimmed}`;
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new UnsafeLinkError();
  }
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) throw new UnsafeLinkError();
  // Typed without a scheme, it must at least look like a web address. Placeholder text
  // ("N/A", "none") is not dangerous, only not a link: store no link rather than fail the save.
  if (candidate !== trimmed && !parsed.hostname.includes(".")) return "";
  return candidate;
}

/** For updates: undefined means "not changing the link". */
export function checkedOptionalLink(raw: string | undefined): string | undefined {
  return raw === undefined ? undefined : checkedLink(raw);
}

/**
 * For links the server derived itself (an extension page URL, an email snippet): an unsafe
 * one is dropped instead of failing the whole save.
 */
export function linkOrEmpty(raw: string): string {
  try {
    return checkedLink(raw);
  } catch {
    return "";
  }
}
