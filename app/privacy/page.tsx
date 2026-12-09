import JkLegalPage, { legalMetadata } from "@/app/jk-components/jk-legal/jkLegalPage";
import { PRIVACY } from "@/lib/legal/privacy";

export const metadata = legalMetadata(PRIVACY, "/privacy");

export default function Page() {
  return <JkLegalPage doc={PRIVACY} />;
}
