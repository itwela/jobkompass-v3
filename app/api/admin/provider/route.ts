import { adminRoute } from "@/lib/admin/server";
import { fetchKeyReading } from "@/lib/ai/keyReading";
import { keyFingerprint } from "@/lib/ai/meter";
import { getOpenRouterKey } from "@/lib/ai/openrouter";

/** What OpenRouter says about the key this server uses right now. The key itself is never sent. */
export const GET = adminRoute(async () => {
  const key = getOpenRouterKey();
  if (!key) return { connected: false };
  const [keyFp, reading] = await Promise.all([keyFingerprint(key), fetchKeyReading(key)]);
  return { connected: true, keyFp, reading };
});
