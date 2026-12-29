import type { Metadata } from "next";
import Link from "next/link";
import { signOut } from "@/app/admin/actions";
import { loadConfig, loadFranchises } from "@/lib/league";
import { requireManager } from "@/lib/supabase-server";

export const metadata: Metadata = { title: "My team", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function TeamLayout({ children }: { children: React.ReactNode }) {
  const { supabase, team, email } = await requireManager();
  const [config, teams, { data: isAdmin }] = await Promise.all([loadConfig(supabase), loadFranchises(supabase), supabase.rpc("is_admin")]);
  const links = [
    { href: "/my-team", label: "Lineup" },
    { href: "/players", label: "Players" },
    { href: "/trades", label: "Trades" },
    ...(config && !config.keepers_final ? [{ href: "/keepers", label: "Keepers" }] : []),
    { href: "/draft-room", label: "Draft room" },
    ...(isAdmin ? [{ href: "/admin/league", label: "Commissioner" }] : []),
  ];
  return (
    <>
      <div className="mb-6 rounded-lg border border-line bg-navy-900/80 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 truncate text-sm">
            <span className="font-display text-lg font-bold uppercase tracking-wide">{teams.find((t) => t.id === team)?.name}</span>
            <span className="text-mute"> · {email}</span>
          </p>
          <form action={signOut}><button className="text-sm font-semibold text-mute hover:text-chalk">Sign out</button></form>
        </div>
        <nav className="mt-2 flex flex-wrap gap-1.5" aria-label="My team">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="rounded-full bg-navy-800 px-3 py-1 text-sm font-semibold text-mute hover:text-chalk">{l.label}</Link>
          ))}
        </nav>
        {config && !config.live && (
          <p className="mt-2 text-xs text-gold">Trial mode: nothing you do here counts yet. Fantrax is still the real league.</p>
        )}
      </div>
      {children}
    </>
  );
}
