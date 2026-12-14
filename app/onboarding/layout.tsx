import type { Metadata } from "next";
import { NOINDEX } from "@/lib/seo/site";

// Private screen: kept out of search results. Applies to every route under /onboarding.
export const metadata: Metadata = { robots: NOINDEX };

export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return children;
}
