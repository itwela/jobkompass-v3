import JkLandingPage from "./jk-components/jkLandingPage";
import JsonLd from "@/lib/seo/jsonLd";
import { faqData } from "./jk-components/jk-landing/jkLandingData";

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
