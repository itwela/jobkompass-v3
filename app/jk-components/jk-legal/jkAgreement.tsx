import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * A consent line with real links. `text` uses {terms} and {privacy} where the links go.
 * Sits directly beside the button it applies to, at a size people can read.
 */
export default function JkAgreement({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/(\{terms\}|\{privacy\})/g);
  return (
    <p className={cn("text-[12.5px] leading-[19px] text-muted-foreground", className)}>
      {parts.map((part, i) =>
        part === "{terms}" ? (
          <Link key={i} href="/terms" className="text-foreground underline decoration-border-strong underline-offset-[3px] transition-colors hover:decoration-foreground">terms of service</Link>
        ) : part === "{privacy}" ? (
          <Link key={i} href="/privacy" className="text-foreground underline decoration-border-strong underline-offset-[3px] transition-colors hover:decoration-foreground">privacy policy</Link>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </p>
  );
}
