import type { Metadata } from "next";
import JkRoadmapView from "@/app/jk-components/jk-roadmap/jkRoadmapView";

export const metadata: Metadata = {
  title: { absolute: "Roadmap · JobKompass" },
  description: "The road to 10,000 job seekers: what JobKompass has shipped since March 2025, what's live today, and what comes next.",
  openGraph: {
    title: "Roadmap · JobKompass",
    description: "The road to 10,000 job seekers: what JobKompass has shipped since March 2025, what's live today, and what comes next.",
    url: "https://www.myjobkompass.com/roadmap",
    siteName: "JobKompass",
    type: "website",
  },
  alternates: { canonical: "https://www.myjobkompass.com/roadmap" },
};

export default function RoadmapPage() {
  return <JkRoadmapView />;
}
