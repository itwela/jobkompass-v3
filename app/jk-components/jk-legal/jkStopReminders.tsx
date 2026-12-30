'use client'

import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { REMINDER_COPY as C } from "@/lib/legal/copy";

/** A button, not an automatic switch: mail scanners open links, and that must not unsubscribe anyone. */
export default function JkStopReminders({ token }: { token: string }) {
  const [state, setState] = useState<"ready" | "busy" | "done" | "failed">("ready");
  const stop = async () => {
    setState("busy");
    try {
      const res = await fetch(`/api/reminders/stop?t=${encodeURIComponent(token)}`, { method: "POST" });
      setState(res.ok ? "done" : "failed");
    } catch {
      setState("failed");
    }
  };
  if (!/^[0-9a-f]{32}$/.test(token)) return <p>{C.pageNoToken}</p>;
  return (
    <div role="status" aria-live="polite">
      {state === "done"
        ? <p className="flex items-center gap-2.5"><Check aria-hidden className="size-4 shrink-0 text-ok" strokeWidth={2} />{C.pageDone}</p>
        : <Button onClick={stop} disabled={state === "busy"} className="h-12 px-7 text-[15.5px]">{state === "busy" ? C.pageBusy : C.pageButton}</Button>}
      {state === "failed" && <p className="mt-4 text-destructive">{C.pageFailed}</p>}
    </div>
  );
}
