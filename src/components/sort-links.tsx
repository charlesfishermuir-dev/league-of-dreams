import Link from "next/link";
import s from "./sort-links.module.css";

export type SortKey = { key: string; short: string; label: string; low?: boolean };

/** The stat names above a list, as buttons. Tap one to sort by it, tap it again to turn the order around. */
export function SortLinks({ keys, now, up, href }: { keys: SortKey[]; now: string; up: boolean; href: (key: string, up: boolean) => string }) {
  return keys.map((k) => {
    const on = k.key === now, lowFirst = !!k.low !== (on && up);
    return (
      <Link key={k.key} className={s.b} prefetch={false} href={`${href(k.key, on && !up)}#list`} aria-current={on ? "true" : undefined} data-low={(on && lowFirst) || undefined}>
        <span aria-hidden="true">{k.short}</span><span className="sr-only">{k.label}{on && `, ${lowFirst ? "lowest" : "highest"} first. Press to turn around`}</span>
      </Link>
    );
  });
}
