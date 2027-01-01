import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Condensed } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import { SiteNav } from "@/components/site-nav";
import { loadConfig } from "@/lib/league";
import "./globals.css";

const display = Barlow_Condensed({ subsets: ["latin"], weight: "800", style: ["normal", "italic"], variable: "--font-barlow-condensed" });
const text = Barlow({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-barlow" });

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL
  ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: "League of Dreams", template: "%s · League of Dreams" },
  description: "Live scores, standings and 20 years of history for the League of Dreams fantasy baseball league, est. 2007.",
  openGraph: { siteName: "League of Dreams", type: "website" },
  appleWebApp: { title: "LOD", statusBarStyle: "black" },
};

export const viewport: Viewport = { themeColor: "#111316" };

/** `more` goes under More when the window is too narrow for every link. */
const NAV = [
  { href: "/", label: "Home" },
  { href: "/standings", label: "Standings" },
  { href: "/schedule", label: "Schedule" },
  { href: "/teams", label: "Teams" },
  { href: "/players", label: "Players" },
  { href: "/history", label: "History" },
  { href: "/records", label: "Records", more: true },
  { href: "/rivals", label: "Rivals", more: true },
  { href: "/draft", label: "Draft", more: true },
  { href: "/news", label: "News", more: true },
  { href: "/rules", label: "Rules", more: true },
  { href: "/chat", label: "Chat" },
];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const league = await loadConfig();
  const nav = league?.visible ? [NAV[0], { href: "/my-team", label: "My Team" }, ...NAV.slice(1)] : NAV;
  return (
    <html lang="en" className={`${display.variable} ${text.variable}`}>
      <body className="font-sans antialiased">
        <a href="#main" className="skip">Skip to content</a>
        <header className="site-head">
          <Link href="/" className="site-logo" aria-label="League of Dreams home">
            <Image src="/league-badge.png" alt="" width={496} height={244} sizes="90px" priority />
            <span className="big">League of Dreams</span>
          </Link>
          <SiteNav items={nav} />
        </header>
        <main id="main" className="mx-auto max-w-6xl px-4 pb-16 pt-6">{children}</main>
        <footer className="site-foot">
          <span>League of Dreams, since 2007</span>
          <span className="flex gap-6"><Link href="/guide">Managers&apos; guide</Link><Link href="/login">Sign in</Link></span>
        </footer>
      </body>
    </html>
  );
}
