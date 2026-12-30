"use client";

import { ChatBadge } from "./chat/badge";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/** A line under the tapped link while its page is on the way, if that takes more than a moment. */
function Going() {
  return <i aria-hidden className="going" data-on={useLinkStatus().pending || undefined} />;
}

export function SiteNav({ items }: { items: { href: string; label: string }[] }) {
  const path = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  // The header stays put between pages, so close the phone menu after a tap.
  useEffect(() => { menu.current?.removeAttribute("open"); }, [path]);
  useEffect(() => {
    const close = (e: KeyboardEvent | PointerEvent) => {
      if (!menu.current?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.current.contains(e.target as Node)) menu.current.removeAttribute("open");
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", close);
    return () => { document.removeEventListener("keydown", close); document.removeEventListener("pointerdown", close); };
  }, []);

  const list = items.map((n) => {
    const here = n.href === "/" ? path === "/" : path === n.href || path.startsWith(`${n.href}/`);
    return <li key={n.href}><Link href={n.href} prefetch={n.href === "/chat" ? false : undefined} aria-current={here ? "page" : undefined}>{n.label}{n.href === "/chat" && <ChatBadge />}<Going /></Link></li>;
  });
  return (
    <nav aria-label="Main" className="site-nav">
      <ul className="site-nav-wide">{list}</ul>
      <details ref={menu}><summary>Menu<ChatBadge /></summary><ul>{list}</ul></details>
    </nav>
  );
}
