import Link from "next/link";
import { LOGOS, type LogoKey } from "@/components/logo";

export const LOOKS = [
  { key: "wall", name: "Ballpark wall" },
  { key: "broadcast", name: "Broadcast" },
  { key: "program", name: "Sports page" },
] as const;

export type Search = Promise<{ logo?: string }>;
export async function pickLogo(search: Search, fallback: LogoKey): Promise<LogoKey> {
  const { logo } = await search;
  return LOGOS.find((l) => l.key === logo)?.key ?? fallback;
}

/** The strip along the bottom for switching between options. Not part of any design. */
export function Compare({ look, logo }: { look: string; logo: LogoKey }) {
  return (
    <nav className="cmp" aria-label="Compare design options">
      <div>
        <span>Look</span>
        {LOOKS.map((l) => (
          <Link key={l.key} href={`/design/${l.key}?logo=${logo}`} aria-current={l.key === look ? "page" : undefined}>{l.name}</Link>
        ))}
      </div>
      <div>
        <span>Logo</span>
        {LOGOS.map((l, i) => (
          <Link key={l.key} href={`/design/${look}?logo=${l.key}`} scroll={false} aria-label={`Logo ${i + 1}, ${l.name}`} aria-current={l.key === logo ? "true" : undefined}>{i + 1}</Link>
        ))}
      </div>
    </nav>
  );
}

const NAV = ["Home", "Standings", "Schedule", "Teams", "History", "Records", "Draft", "News", "Rules"];
const items = NAV.map((n) => (
  <li key={n}><Link href={n === "Home" ? "/" : `/${n.toLowerCase()}`} aria-current={n === "Teams" ? "page" : undefined}>{n}</Link></li>
));

export function DesignNav() {
  return (
    <>
      <nav aria-label="Main"><ul className="dnav">{items}</ul></nav>
      <details className="dmenu"><summary>Menu</summary><ul>{items}</ul></details>
    </>
  );
}
