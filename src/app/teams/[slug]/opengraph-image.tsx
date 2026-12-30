import { notFound } from "next/navigation";
import { loadHistory } from "@/lib/history";
import { teamCard } from "@/lib/og";
import { leagueView } from "@/lib/teams";

export { size, contentType } from "@/lib/og";
export const alt = "A League of Dreams team, its manager and its championships";

export default async function Card({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params, h = await loadHistory(), v = leagueView(h), t = [...v.active, ...v.former].find((x) => x.slug === slug);
  if (!t) notFound();
  // Next to a manager's name, only the championships that manager won with this team.
  const own = t.titles.filter((y) => h.teamSeason.get(`${y}:${t.id}`)?.manager_label === t.manager);
  return teamCard({ look: t, name: t.name, under: t.manager, flags: own });
}
