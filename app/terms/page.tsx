import JkLegalPage, { legalMetadata } from "@/app/jk-components/jk-legal/jkLegalPage";
import { TERMS } from "@/lib/legal/terms";

export const metadata = legalMetadata(TERMS, "/terms");

export default function Page() {
  return <JkLegalPage doc={TERMS} />;
}
