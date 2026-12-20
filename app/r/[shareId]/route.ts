import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL || process.env.CONVEX_URL;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ shareId: string }> }
) {
  const { shareId } = await params;
  if (!convexUrl) return new Response("Not configured", { status: 500 });

  const serverSecret = process.env.RESUME_EXPORT_SECRET;
  if (!serverSecret) return new Response("Not configured", { status: 500 });
  const shared = await new ConvexHttpClient(convexUrl).query(api.resumeShares.getShared, { shareId, serverSecret });
  if (!shared) return new Response("Resume not found", { status: 404 });

  const file = await fetch(shared.url);
  if (!file.ok || !file.body) return new Response("Resume not found", { status: 404 });

  const fileName = shared.fileName.replace(/[^\w .()-]/g, "");
  return new Response(file.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${fileName}"`,
      // A shared resume holds personal details: no shared or browser cache keeps a copy
      // after sharing is turned off, and search engines must not list it.
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      // The body is always served as a PDF, never sniffed into something a browser runs.
      "X-Content-Type-Options": "nosniff",
    },
  });
}
