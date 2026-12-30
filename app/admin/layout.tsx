import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NOINDEX } from "@/lib/seo/site";
import { currentAdmin } from "@/lib/admin/server";

export const metadata: Metadata = { title: "Admin", robots: NOINDEX };
export const dynamic = "force-dynamic";

/** Anyone who is not an admin gets the ordinary "not found" page. The data has its own lock (convex/adminAuth.ts). */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  if (!(await currentAdmin())) notFound();
  return children;
}
