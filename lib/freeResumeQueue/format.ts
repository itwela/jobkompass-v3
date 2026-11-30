/**
 * Wait copy for the free generator's line. Shared by the route (server) and the
 * page (browser), so it imports nothing.
 */

/** "about 8 min". Rounds up so it never promises less than the real wait. */
export function waitPhrase(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "a moment";
  if (ms < 60_000) return "under a minute";
  return `about ${Math.ceil(ms / 60_000)} min`;
}

/** "07:42", or "1:00:00" from an hour up. Rounds up so 00:00 means it is time. */
export function formatCountdown(ms: number): string {
  const total = Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 1000)) : 0;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
