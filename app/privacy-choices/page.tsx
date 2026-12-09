import { LegalFrame, legalMetadata } from "@/app/jk-components/jk-legal/jkLegalPage";
import { JkPrivacyChoices } from "@/app/jk-components/jk-legal/jkConsent";
import { CONSENT_COPY } from "@/lib/legal/copy";

const PAGE = { title: CONSENT_COPY.choicesTitle, description: CONSENT_COPY.choicesIntro };

export const metadata = legalMetadata(PAGE, "/privacy-choices");

export default function PrivacyChoicesPage() {
  return (
    <LegalFrame kicker="Your choices" title={PAGE.title} description={PAGE.description} path="/privacy-choices">
      <JkPrivacyChoices />
    </LegalFrame>
  );
}
