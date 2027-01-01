import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { ChatApp } from "@/components/chat/app";
import { chatPeople } from "@/lib/chat/people";
import { emptyThread } from "@/lib/chat/threads";
import { CHANNEL, type Channel } from "@/lib/chat/types";
import { loadHistory, type Matchup } from "@/lib/history";
import { loadConfig, must, today } from "@/lib/league";
import type { Period } from "@/lib/live";
import { hasLineups } from "@/lib/matchday";
import { weekName } from "@/components/schedule/week";
import { down, supabaseForUser } from "@/lib/supabase-server";

export const metadata: Metadata = { title: "Chat", robots: { index: false } };
// Android shrinks the page for its keyboard when asked; iPhones are handled in the chat itself.
export const viewport: Viewport = { themeColor: "#111316", interactiveWidget: "resizes-content", viewportFit: "cover" };
export const dynamic = "force-dynamic";

export default async function ChatPage() {
  const supabase = await supabaseForUser();
  const { data: { user }, error: trouble } = await supabase.auth.getUser();
  if (down(trouble)) throw new Error("The sign-in service didn't answer");
  if (!user) redirect("/login?next=chat");
  const [{ data: team, error: lost }, { data: admin }, { data: channels }, h, config] = await Promise.all([
    supabase.rpc("my_franchise"), supabase.rpc("is_admin"), supabase.from("chat_channels").select(CHANNEL).order("position").order("id", { ascending: false }), loadHistory(), loadConfig(supabase),
  ]);
  if (lost) throw new Error("The league's data didn't answer");
  if (!team) redirect("/login?error=no-team");
  if (!channels?.length) throw new Error("The chat's channels didn't load.");
  // This week's matchups, or the first week's before the season starts: the same week My Team shows.
  const periods = await must<Period[]>(supabase.from("own_periods").select("*").eq("year", config?.year ?? 0).order("period"));
  const p = periods.findLast((x) => x.start_date! <= today()) ?? periods[0];
  const week = p ? await must<Matchup[]>(supabase.from("own_matchups").select("*").eq("year", p.year).eq("period", p.period).order("id")) : [];
  const games = week.map((m) => emptyThread(m.id, m, weekName(p, week), h.franchiseById));
  const season = h.seasons.find((s) => s.is_current)?.year ?? 0, shown = season === config?.year && hasLineups(season, config) ? season : null;
  return <div className="wide"><ChatApp me={user.id} team={team as number} admin={!!admin} people={chatPeople(h)} channels={channels as Channel[]} games={games} shown={shown} /></div>;
}
