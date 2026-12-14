import type { Metadata } from "next";
import { NOINDEX } from "@/lib/seo/site";

// The signed-in workspace: kept out of search results.
export const metadata: Metadata = { robots: NOINDEX };

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return children;
}
