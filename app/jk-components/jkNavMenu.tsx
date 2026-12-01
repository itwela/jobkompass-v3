'use client'

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { NAV_MENUS, NAV_PRICING, type NavItem, type NavMenu } from "./jkNavData";

const EASE = [0.16, 1, 0.3, 1] as const;

/** The small mono tag after an item's label ("Free", "New"). */
export function JkNavTag({ tag }: { tag: NonNullable<NavItem["tag"]> }) {
  return (
    <span className="jk-eyebrow rounded-full border border-bar-4/40 bg-bar-4/10 px-2 py-[3px] text-[10px] leading-none tracking-[0.12em] text-bar-4-ink">
      {tag}
    </span>
  );
}

/** A menu link: in-site with next/link, another site in a new tab with an arrow after the label. */
export function JkNavLink({ item, onPick, className, children }: { item: NavItem; onPick: () => void; className: string; children: React.ReactNode }) {
  if (item.external) {
    return (
      <a href={item.href} target="_blank" rel="noopener noreferrer" onClick={onPick} className={className}>
        {children}
      </a>
    );
  }
  return <Link href={item.href} onClick={onPick} className={className}>{children}</Link>;
}

export function JkNavLabel({ item, className }: { item: NavItem; className: string }) {
  return (
    <span className={cn("flex items-center gap-2", className)}>
      {item.label}
      {item.external && <ArrowUpRight aria-label="opens in a new tab" className="-ml-1 size-3.5 text-subtle-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />}
      {item.tag && <JkNavTag tag={item.tag} />}
    </span>
  );
}

function PanelItem({ item, onPick }: { item: NavItem; onPick: () => void }) {
  return (
    <JkNavLink
      item={item}
      onPick={onPick}
      className="group -mx-3 block rounded-[14px] px-3 py-2.5 outline-none transition-colors hover:bg-foreground/[0.05] focus-visible:bg-foreground/[0.07]"
    >
      <JkNavLabel item={item} className="text-[16px] font-medium leading-6 tracking-[-0.2px] text-foreground" />
      <span className="block text-[13.5px] leading-5 text-muted-foreground transition-colors group-hover:text-foreground/80">{item.note}</span>
    </JkNavLink>
  );
}

function Panel({ menu, onPick }: { menu: NavMenu; onPick: () => void }) {
  const wide = menu.groups.length > 1;
  return (
    <div
      style={{ "--tone": "var(--bar-2)" } as React.CSSProperties}
      className={cn("jk-step-glow jk-menu-panel rounded-[24px] border p-6", wide ? "w-[640px]" : "w-[340px]")}
    >
      <div className={cn("grid gap-x-10", wide && "grid-cols-2")}>
        {menu.groups.map((g, gi) => (
          <div key={g.title}>
            <div className="mb-2 flex h-6 items-center justify-between">
              <p className="jk-eyebrow text-subtle-foreground">{g.title}</p>
              {menu.more && gi === menu.groups.length - 1 && (
                <Link
                  href={menu.more.href}
                  onClick={onPick}
                  className="group flex items-center gap-0.5 text-[13px] font-medium text-foreground/80 transition-colors hover:text-foreground"
                >
                  {menu.more.label}
                  <ChevronRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                </Link>
              )}
            </div>
            <ul className="space-y-0.5">
              {g.items.map((item) => (
                <li key={item.label}>
                  <PanelItem item={item} onPick={onPick} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Desktop menu bar: Product and Resources open a dropdown that lists everything inside
 * (hover with a mouse, click or keyboard otherwise); Pricing is a plain link.
 */
export default function JkNavMenu({ overlay }: { overlay: boolean }) {
  const [open, setOpen] = useState<NavMenu["id"] | null>(null);
  const reduce = useReducedMotion();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const root = useRef<HTMLDivElement>(null);
  // How the last press started: a mouse click keeps a hover-opened menu open instead of
  // toggling it shut; touch and keyboard (Enter/Space) toggle.
  const lastPointer = useRef("");

  const clear = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  const close = useCallback(() => { clear(); setOpen(null); }, []);
  const openSoon = (id: NavMenu["id"]) => { clear(); timer.current = setTimeout(() => setOpen(id), open ? 0 : 70); };
  const closeSoon = () => { clear(); timer.current = setTimeout(() => setOpen(null), 160); };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const trigger = root.current?.querySelector<HTMLButtonElement>(`[data-menu-trigger="${open}"]`);
      close();
      trigger?.focus();
    };
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) close(); };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => { window.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown); };
  }, [open, close]);

  useEffect(() => clear, []);

  const link = overlay
    ? "text-hero-ink/90 hover:text-hero-ink"
    : "text-muted-foreground hover:text-foreground";

  return (
    <div
      ref={root}
      className={cn(
        "hidden items-center",
        overlay ? "absolute left-1/2 -translate-x-1/2 gap-2 text-[15px] font-medium lg:flex" : "relative gap-1 text-sm md:flex"
      )}
    >
      {NAV_MENUS.map((menu) => {
        const isOpen = open === menu.id;
        return (
          <div
            key={menu.id}
            // The wide Product panel centres on the whole menu bar; a one-column panel on its own trigger.
            className={menu.groups.length > 1 ? undefined : "relative"}
            onPointerEnter={(e) => { if (e.pointerType === "mouse") openSoon(menu.id); }}
            onPointerLeave={(e) => { if (e.pointerType === "mouse") closeSoon(); }}
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) closeSoon(); }}
          >
            <button
              type="button"
              data-menu-trigger={menu.id}
              aria-expanded={isOpen}
              aria-controls={`jk-menu-${menu.id}`}
              onPointerDown={(e) => { lastPointer.current = e.pointerType; }}
              onClick={() => {
                clear();
                const mouse = lastPointer.current === "mouse";
                lastPointer.current = "";
                setOpen(mouse || !isOpen ? menu.id : null);
              }}
              className={cn(
                "flex items-center gap-1 rounded-full px-3.5 py-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                link,
                isOpen && (overlay ? "text-hero-ink" : "text-foreground")
              )}
            >
              {menu.label}
              <ChevronDown className={cn("size-3.5 opacity-70 transition-transform duration-300", isOpen && "rotate-180")} />
            </button>
            <AnimatePresence>
              {isOpen && (
                <motion.div
                  id={`jk-menu-${menu.id}`}
                  // pt-3 bridges the gap under the trigger so moving the mouse down keeps it open.
                  className={cn("absolute top-full z-50 pt-3", "left-1/2 -translate-x-1/2")}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.985 }}
                  animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.99, transition: { duration: 0.14 } }}
                  transition={{ duration: 0.24, ease: EASE }}
                  style={{ transformOrigin: "top center" }}
                >
                  <Panel menu={menu} onPick={close} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
      <Link href={NAV_PRICING.href} className={cn("rounded-full px-3.5 py-2 transition-colors", link)}>
        {NAV_PRICING.label}
      </Link>
    </div>
  );
}
