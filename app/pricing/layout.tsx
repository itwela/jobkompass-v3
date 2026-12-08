import type { Metadata } from "next";
import JsonLd from "@/lib/seo/jsonLd";
import { SITE_URL } from "@/lib/seo/site";
import { LIFETIME_PRICE, PREMIUM_MONTHLY, PREMIUM_QUARTERLY } from "@/app/jk-components/jkPlanData";
import { PLAN_SPECS } from "@/convex/plans";

const description = `JobKompass pricing: Free with ${PLAN_SPECS.free.documentsPerMonth} AI documents a month, Premium at ${PREMIUM_MONTHLY.price} a month or ${PREMIUM_QUARTERLY.price} every 3 months, or Lifetime for ${LIFETIME_PRICE} once.`;

export const metadata: Metadata = {
  title: { absolute: "Pricing · JobKompass" },
  description,
  alternates: { canonical: `${SITE_URL}/pricing` },
  openGraph: { title: "Pricing · JobKompass", description, url: `${SITE_URL}/pricing`, siteName: "JobKompass", type: "website" },
};

const num = (p: string) => p.replace("$", "");

export default function PricingLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Product",
          name: "JobKompass",
          description,
          url: `${SITE_URL}/pricing`,
          brand: { "@type": "Brand", name: "JobKompass" },
          offers: [
            { "@type": "Offer", name: "Free", price: "0", priceCurrency: "USD", url: `${SITE_URL}/pricing` },
            { "@type": "Offer", name: "Premium, monthly", price: num(PREMIUM_MONTHLY.price), priceCurrency: "USD", url: `${SITE_URL}/pricing` },
            { "@type": "Offer", name: "Premium, every 3 months", price: num(PREMIUM_QUARTERLY.price), priceCurrency: "USD", url: `${SITE_URL}/pricing` },
            { "@type": "Offer", name: "Lifetime", price: num(LIFETIME_PRICE), priceCurrency: "USD", url: `${SITE_URL}/pricing` },
          ],
        }}
      />
      {children}
    </>
  );
}
