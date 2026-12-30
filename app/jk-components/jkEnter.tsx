'use client'

import { useEffect } from "react";

/**
 * Mount once per page. Marks every [data-enter] section with data-entered the first time
 * enough of it is on screen (12%, or 200px of a section taller than the screen), which plays the .jk-enter rise on its children (see globals.css).
 */
export default function JkEnter() {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("jk-enter-ready");
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.intersectionRatio >= 0.12 || e.intersectionRect.height >= 200) { e.target.setAttribute("data-entered", ""); io.unobserve(e.target); } }),
      { threshold: [0.01, 0.03, 0.06, 0.12], rootMargin: "0px 0px -40px 0px" },
    );
    const watch = () => document.querySelectorAll("[data-enter]:not([data-entered])").forEach((el) => io.observe(el));
    watch();
    // Sections that mount later (theme switch, client data) get picked up too.
    const mo = new MutationObserver(watch);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { io.disconnect(); mo.disconnect(); root.classList.remove("jk-enter-ready"); };
  }, []);
  return null;
}
