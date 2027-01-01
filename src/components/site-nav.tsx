"use client";

import { ChatBadge } from "./chat/badge";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/** A line under the tapped link while its page is on the way, if that takes more than a moment. */
function Going() {
  return <i aria-hidden className="going" data-on={useLinkStatus().pending || undefined} />;
}

export function SiteNav({ items }: { items: { href: string; label: string; more?: boolean }[] }) {
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  // The header stays put between pages, so close Menu or More after a tap.
  useEffect(() => { nav.current?.querySelector("details[open]")?.removeAttribute("open"); }, [path]);
  useEffect(() => {
    const close = (e: KeyboardEvent | PointerEvent) => {
      const menu = nav.current?.querySelector<HTMLDetailsElement>("details[open]");
      if (!menu || (e instanceof KeyboardEvent ? e.key !== "Escape" : menu.contains(e.target as Node))) return;
      if (e instanceof KeyboardEvent && menu.contains(document.activeElement)) menu.querySelector("summary")?.focus();
      menu.removeAttribute("open");
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", close);
    return () => { document.removeEventListener("keydown", close); document.removeEventListener("pointerdown", close); };
  }, []);

  const isHere = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
  const link = (n: (typeof items)[number], extra?: string) => {
    const here = isHere(n.href);
    return <li key={n.href} className={extra}><Link href={n.href} prefetch={n.href === "/chat" ? false : undefined} aria-current={here ? "page" : undefined}>{n.label}{n.href === "/chat" && <ChatBadge />}<Going /></Link></li>;
  };
  const rest = items.filter((n) => n.more);
  return (
    <nav aria-label="Main" className="site-nav" ref={nav}>
      <ul className="site-nav-wide">
        {items.map((n) => link(n, n.more ? "site-nav-extra" : undefined))}
        <li className="site-nav-more"><details><summary data-here={rest.some((n) => isHere(n.href)) || undefined}>More</summary><ul>{rest.map((n) => link(n))}</ul></details></li>
      </ul>
      <details className="site-nav-menu"><summary>Menu<ChatBadge /></summary><ul>{items.map((n) => link(n))}</ul></details>
    </nav>
  );
}
