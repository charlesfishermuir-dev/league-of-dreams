"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import c from "./header.module.css";

export function TeamTabs({ items, label = "My team" }: { items: { href: string; label: string }[]; label?: string }) {
  const path = usePathname(), bar = useRef<HTMLElement>(null);
  // On a phone the tabs run off the side, so bring the one you're on into view.
  useEffect(() => {
    const nav = bar.current, tab = nav?.querySelector<HTMLElement>("[aria-current]");
    if (nav && tab) nav.scrollLeft += tab.getBoundingClientRect().left - nav.getBoundingClientRect().left - (nav.clientWidth - tab.offsetWidth) / 2;
  }, [path]);
  // A page inside a section, such as one news post, keeps its section lit. The first tab is the front page, so only an exact match counts.
  const on = (href: string, i: number) => (path === href ? "page" : i && path.startsWith(`${href}/`) ? "true" : undefined);
  return <nav ref={bar} className={c.tabs} aria-label={label}>{items.map((x, i) => <Link key={x.href} href={x.href} aria-current={on(x.href, i)}>{x.label}</Link>)}</nav>;
}
