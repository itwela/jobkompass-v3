import { LegalFrame, legalMetadata } from "@/app/jk-components/jk-legal/jkLegalPage";
import JkStopReminders from "@/app/jk-components/jk-legal/jkStopReminders";
import { REMINDER_COPY as C } from "@/lib/legal/copy";

export const metadata = { ...legalMetadata({ title: C.pageTitle, description: C.pageIntro }, "/reminders"), robots: { index: false, follow: false }, referrer: "no-referrer" as const };

/** Where the "Stop these emails" link in a reminder lands. */
export default async function RemindersPage({ searchParams }: { searchParams: Promise<{ t?: string | string[] }> }) {
  const { t } = await searchParams;
  return (
    <LegalFrame kicker="Emails" title={C.pageTitle} description={C.pageIntro} path="/reminders" effective={null}>
      <JkStopReminders token={typeof t === "string" ? t : ""} />
    </LegalFrame>
  );
}
