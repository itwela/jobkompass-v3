import type { Metadata } from "next";
import { BASE_OPEN_GRAPH, SITE_URL } from "@/lib/seo/site";

// The page is a client component, so its title, description and address live here.
// Without them it would inherit the homepage's, which Google reads as a duplicate of /.
const title = "Contact · JobKompass";
const description = "Contact JobKompass about your account, billing, a bug, a feature idea or a partnership. Send a message or email myjobkompass@gmail.com; we reply within 1-2 business days.";
const url = `${SITE_URL}/contact`;

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: url },
  openGraph: { ...BASE_OPEN_GRAPH, title, description, url },
  twitter: { card: "summary_large_image", title, description, images: ["/images/jobkompass_logo.png"] },
};

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return children;
}
