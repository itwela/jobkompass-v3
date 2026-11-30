import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Cream primary action, the frame's 180x46 (desktop) / full-width 50 (phone) pill. */
export function CreamButton({ className, ...props }: React.ComponentProps<typeof Button>) {
  return <Button size="lg" {...props} className={cn("jk-fx jk-fx-cream h-[50px] w-full rounded-full text-[15.5px] md:h-[46px] md:w-auto md:px-[38px] md:text-[15px]", className)} />;
}
