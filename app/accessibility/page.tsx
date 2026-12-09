import JkLegalPage, { legalMetadata } from "@/app/jk-components/jk-legal/jkLegalPage";
import { ACCESSIBILITY } from "@/lib/legal/accessibility";

export const metadata = legalMetadata(ACCESSIBILITY, "/accessibility");

export default function Page() {
  return <JkLegalPage doc={ACCESSIBILITY} />;
}
