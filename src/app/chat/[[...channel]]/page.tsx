import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { ChatApp } from "@/components/chat/app";
import type { Channel, Person } from "@/lib/chat/types";
import { loadHistory } from "@/lib/history";
import { supabaseForUser } from "@/lib/supabase-server";
import { teamLook } from "@/lib/teams";

export const metadata: Metadata = { title: "Chat", robots: { index: false } };
// Android shrinks the page for its keyboard when asked; iPhones are handled in the chat itself.
export const viewport: Viewport = { themeColor: "#111316", interactiveWidget: "resizes-content", viewportFit: "cover" };
export const dynamic = "force-dynamic";

export default async function ChatPage() {
  const supabase = await supabaseForUser();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=chat");
  const [{ data: team }, { data: admin }, { data: channels }, h] = await Promise.all([
    supabase.rpc("my_franchise"), supabase.rpc("is_admin"), supabase.from("chat_channels").select("id,slug,topic,archived,position").order("position"), loadHistory(),
  ]);
  if (!team) redirect("/login?error=no-team");
  if (!channels?.length) throw new Error("The chat's channels didn't load.");
  const people: Person[] = h.franchises.filter((f) => f.active).map((f) => {
    const last = h.teamSeasons.filter((t) => t.franchise_id === f.id).sort((a, b) => b.year - a.year)[0];
    return { id: f.id, name: last?.manager_label ?? f.name, team: f.name, slug: f.slug, look: teamLook(f.slug) };
  }).sort((a, b) => a.name.localeCompare(b.name));
  return <div className="wide"><ChatApp me={user.id} team={team as number} admin={!!admin} people={people} channels={channels as Channel[]} /></div>;
}
