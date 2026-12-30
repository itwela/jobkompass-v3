import { Suspense } from "react";
import JkAdmin from "@/app/jk-components/jk-admin/jkAdmin";

export default function AdminPage() {
  return (
    <Suspense>
      <JkAdmin />
    </Suspense>
  );
}
