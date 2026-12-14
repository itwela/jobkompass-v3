import JkLandingPage from "./jk-components/jkLandingPage";
import JsonLd from "@/lib/seo/jsonLd";
import { faqData } from "./jk-components/jk-landing/jkLandingData";
import type { Metadata } from "next";
import { BASE_OPEN_GRAPH, SITE_URL } from "@/lib/seo/site";

// Title and description come from the root layout; only the address is the homepage's own.
export const metadata: Metadata = { openGraph: { ...BASE_OPEN_GRAPH, url: SITE_URL } };

export default function Home() {
  return (
    <>
      {/* Mirrors the FAQ section on the page, word for word. */}
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqData.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })),
        }}
      />
      <JkLandingPage />
    </>
  );
}
