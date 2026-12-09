import JkLegalPage, { legalMetadata } from "@/app/jk-components/jk-legal/jkLegalPage";
import { COOKIES } from "@/lib/legal/cookies";

export const metadata = legalMetadata(COOKIES, "/cookies");

export default function Page() {
  return <JkLegalPage doc={COOKIES} />;
}
