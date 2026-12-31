import type { Metadata } from "next";
import { TeamTabs } from "@/components/my-team/tabs";
import { requireAdmin } from "@/lib/supabase-server";
import a from "@/components/admin/admin.module.css";
import { signOut } from "./actions";

export const metadata: Metadata = { title: "Commissioner", robots: { index: false } };
export const dynamic = "force-dynamic";

const LINKS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/league", label: "Run the league" },
  { href: "/admin/news", label: "News" },
  { href: "/admin/rules", label: "Rules" },
  { href: "/admin/awards", label: "Awards" },
  { href: "/admin/lottery", label: "Draft lottery" },
  { href: "/admin/corrections", label: "Corrections" },
  { href: "/my-team", label: "My team" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return (
    <>
      <div className="wide">
        <div className={a.head}><p className="big">Commissioner</p><form action={signOut}><button>Sign out</button></form></div>
        <TeamTabs items={LINKS} label="Commissioner" />
      </div>
      <div className="team-page">{children}</div>
    </>
  );
}
