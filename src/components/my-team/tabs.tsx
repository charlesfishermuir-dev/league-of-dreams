"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import c from "./header.module.css";

export function TeamTabs({ items, label = "My team" }: { items: { href: string; label: string }[]; label?: string }) {
  const path = usePathname();
  return <nav className={c.tabs} aria-label={label}>{items.map((i) => <Link key={i.href} href={i.href} aria-current={path === i.href ? "page" : undefined}>{i.label}</Link>)}</nav>;
}
