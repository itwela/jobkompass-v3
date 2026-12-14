import type { Metadata } from "next";
import { NOINDEX } from "@/lib/seo/site";

// Private screen: kept out of search results. Applies to every route under /profile.
export const metadata: Metadata = { robots: NOINDEX };

export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return children;
}
