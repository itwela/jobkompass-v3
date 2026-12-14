import type { Metadata } from "next";
import { NOINDEX } from "@/lib/seo/site";

// Checkout return pages (/stripe/success and anything added under /stripe): kept out of search results.
export const metadata: Metadata = { robots: NOINDEX };

export default function StripeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
