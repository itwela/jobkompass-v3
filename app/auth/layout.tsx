import type { Metadata } from "next";
import { NOINDEX } from "@/lib/seo/site";

// Sign-in screens (/auth, /auth/reset and anything added under /auth): kept out of search results.
export const metadata: Metadata = { robots: NOINDEX };

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return children;
}
