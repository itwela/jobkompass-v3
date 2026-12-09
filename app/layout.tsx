import { JkConsentBanner, JkVercelAnalytics } from "@/app/jk-components/jk-legal/jkConsent";
import { JkAccountDeletedNotice } from "@/app/jk-components/jk-legal/jkAccountData";
import type { Metadata } from "next";
import { JetBrains_Mono } from "next/font/google";
import localFont from "next/font/local";
import { JobKompassThemeProvider } from "@/providers/jkThemeProvider";
import "./globals.css";
import JsonLd from "@/lib/seo/jsonLd";
import { BLOG, PRODUCT_FACTS, SITE_URL } from "@/lib/seo/site";
import { CHROME_EXTENSION_URL, SOCIAL_LINKS } from "@/app/lib/constants";
import { LIFETIME_PRICE, PREMIUM_MONTHLY, PREMIUM_QUARTERLY } from "@/app/jk-components/jkPlanData";

const creato = localFont({
  src: [
    { path: "../public/fonts/CreatoDisplay-Regular.woff2", weight: "400", style: "normal" },
    { path: "../public/fonts/CreatoDisplay-Medium.woff2", weight: "500", style: "normal" },
    { path: "../public/fonts/CreatoDisplay-Bold.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-creato",
  display: "swap",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

// Runs before first paint so a returning dark-theme user never sees a light flash.
const themeScript = `(function(){try{var t=localStorage.getItem('theme');if(t!=='light'&&t!=='dark'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}if(t==='dark'){document.documentElement.classList.add('dark')}}catch(e){}})();`;
import { JobKompassChatWindowProvider } from "@/providers/jkChatWindowProvider";
import JobKompassResumeProvider from "@/providers/jkResumeProvider";
import { JobKompassDocumentsProvider } from "@/providers/jkDocumentsProvider";
import { JkConvexProviders } from "@/providers/jkConvexProvider";
import { ConvexAuthNextjsServerProvider } from "@convex-dev/auth/nextjs/server";
import { JkAuthProvider } from "@/providers/jkAuthProvider";
import { JkAnalyticsProvider } from "@/providers/jkAnalyticsProvider";
import { JkResourcesProvider } from "@/providers/jkResourcesProvider";
import { JkJobsProvider } from "@/providers/jkJobsProvider";
import { JkHelpProvider } from "@/providers/jkHelpProvider";
import { JkToastProvider } from "@/providers/jkToastProvider";
import { SubscriptionProvider } from "@/providers/jkSubscriptionProvider";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: BLOG.site.homeTitle, template: "%s | JobKompass" },
  description: BLOG.site.homeDescription,
  applicationName: "JobKompass",
  authors: [{ name: "JobKompass" }],
  creator: "JobKompass",
  publisher: "JobKompass",
  // Proves ownership to Google Search Console and Bing Webmaster Tools. Removing either drops that verification.
  verification: { google: "Wg21ZiHSnYqHVJHwgVSIajj1cDb--rthGMRexkG7g5g", other: { "msvalidate.01": "5356E0E498FE4C61570A28352D5CD74C" } },
  // "./" resolves against each route, so every page that sets nothing gets its own address.
  alternates: { canonical: "./" },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: SITE_URL,
    siteName: "JobKompass",
    title: BLOG.site.homeTitle,
    description: BLOG.site.homeDescription,
    images: [{ url: "/images/jobkompass_logo.png", width: 1200, height: 630, alt: "JobKompass" }],
  },
  twitter: {
    card: "summary_large_image",
    title: BLOG.site.homeTitle,
    description: BLOG.site.homeDescription,
    images: ["/images/jobkompass_logo.png"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-video-preview": -1, "max-image-preview": "large", "max-snippet": -1 },
  },
  icons: {
    icon: [{ url: "/favicon.ico", sizes: "any" }],
    shortcut: "/favicon.ico",
    apple: "/favicon.ico",
  },
};

// Who we are and what the product is, for search engines and AI assistants. On every page.
const ORG_ID = `${SITE_URL}/#organization`;
const siteJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": ORG_ID,
      name: "JobKompass",
      url: SITE_URL,
      logo: `${SITE_URL}/images/jobkompass_logo.png`,
      sameAs: [SOCIAL_LINKS.tiktok, SOCIAL_LINKS.instagram, SOCIAL_LINKS.youtube, CHROME_EXTENSION_URL],
    },
    { "@type": "WebSite", "@id": `${SITE_URL}/#website`, url: SITE_URL, name: "JobKompass", publisher: { "@id": ORG_ID } },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#app`,
      name: "JobKompass",
      url: SITE_URL,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      description: BLOG.site.homeDescription,
      featureList: PRODUCT_FACTS,
      publisher: { "@id": ORG_ID },
      offers: [
        { "@type": "Offer", name: "Free", price: "0", priceCurrency: "USD" },
        { "@type": "Offer", name: "Premium, monthly", price: PREMIUM_MONTHLY.price.replace("$", ""), priceCurrency: "USD" },
        { "@type": "Offer", name: "Premium, every 3 months", price: PREMIUM_QUARTERLY.price.replace("$", ""), priceCurrency: "USD" },
        { "@type": "Offer", name: "Lifetime", price: LIFETIME_PRICE.replace("$", ""), priceCurrency: "USD" },
      ],
    },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <>
    <JkVercelAnalytics />
    <ConvexAuthNextjsServerProvider>
      <JkConvexProviders>
        <JkAuthProvider>
          <JkAnalyticsProvider>
          <SubscriptionProvider>
            <JobKompassThemeProvider>
              <JkResourcesProvider>
                <JkJobsProvider>
                <JkHelpProvider>
                  <JobKompassResumeProvider>
                    <JobKompassDocumentsProvider>
                      <JobKompassChatWindowProvider>
                        <JkToastProvider>
                      <html lang="en" className={`${creato.variable} ${jetbrains.variable}`} suppressHydrationWarning>
                        <head>
                          <script dangerouslySetInnerHTML={{ __html: themeScript }} />
                        </head>
                        <body className={`${creato.className} antialiased min-h-screen bg-background text-foreground`}>
                          <JsonLd data={siteJsonLd} />
                          {children}
                          <JkConsentBanner />
                          <JkAccountDeletedNotice />
                        </body>
                      </html>
                        </JkToastProvider>
                      </JobKompassChatWindowProvider>
                    </JobKompassDocumentsProvider>
                  </JobKompassResumeProvider>
                </JkHelpProvider>
                </JkJobsProvider>
              </JkResourcesProvider>
            </JobKompassThemeProvider>
          </SubscriptionProvider>
          </JkAnalyticsProvider>
        </JkAuthProvider>
      </JkConvexProviders>
    </ConvexAuthNextjsServerProvider>
    </>
    );
}
