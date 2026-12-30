import type { Metadata } from "next";
import { signOut } from "@/app/admin/actions";
import { TeamHeader } from "@/components/my-team/header";
import { loadConfig, loadFranchises } from "@/lib/league";
import { requireManager } from "@/lib/supabase-server";

export const metadata: Metadata = { title: "My team", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function TeamLayout({ children }: { children: React.ReactNode }) {
  const { supabase, team } = await requireManager();
  const [config, teams, { data: isAdmin }] = await Promise.all([loadConfig(supabase), loadFranchises(supabase), supabase.rpc("is_admin")]);
  const me = teams.find((t) => t.id === team);
  return (
    <>
      <TeamHeader name={me?.name ?? ""} slug={me?.slug ?? ""} keepers={!!config && !config.keepers_final} admin={!!isAdmin} trial={!!config && !config.live} signOut={signOut} />
      <div className="team-page">{children}</div>
    </>
  );
}
