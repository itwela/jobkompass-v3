"use client";

import { useEffect, useState } from "react";

/** The thin bar at the top of an article that fills as you read. */
export function BlogProgress() {
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>(".jk-blog-progress");
    if (!bar) return;
    const update = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.transform = `scaleX(${max > 0 ? Math.min(1, window.scrollY / max) : 0})`;
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => { window.removeEventListener("scroll", update); window.removeEventListener("resize", update); };
  }, []);
  return <div className="jk-blog-progress" aria-hidden />;
}

/** "In this guide" links. The section you are reading is marked. */
export function BlogTocLinks({ items }: { items: { id: string; label: string }[] }) {
  const [on, setOn] = useState(items[0]?.id);
  useEffect(() => {
    const update = () => {
      let current = items[0]?.id;
      for (const it of items) {
        const el = document.getElementById(it.id);
        if (el && el.getBoundingClientRect().top <= 140) current = it.id;
      }
      setOn(current);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [items]);
  return (
    <ol>
      {items.map((it) => (
        <li key={it.id}>
          <a href={`#${it.id}`} data-on={on === it.id ? "" : undefined}>{it.label}</a>
        </li>
      ))}
    </ol>
  );
}
