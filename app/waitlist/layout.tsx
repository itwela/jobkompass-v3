import type { Metadata } from "next";
import { BASE_OPEN_GRAPH, SITE_URL } from "@/lib/seo/site";

// A real page with its own signup form, so it stays indexable with its own address. It is not
// linked from the site, so it is left out of the sitemap. The page is a client component, so
// its metadata lives here; otherwise it would inherit the homepage's and read as a duplicate of /.
const title = "Join the waitlist · JobKompass";
const description = "Join the JobKompass waitlist to hear first about new features and updates. Leave your name and email and we'll let you know when they ship.";
const url = `${SITE_URL}/waitlist`;

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: url },
  openGraph: { ...BASE_OPEN_GRAPH, title, description, url },
  twitter: { card: "summary_large_image", title, description, images: ["/images/jobkompass_logo.png"] },
};

export default function WaitlistLayout({ children }: { children: React.ReactNode }) {
  return children;
}
