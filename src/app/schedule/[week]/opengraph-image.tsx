import { notFound } from "next/navigation";
import { weekName } from "@/components/schedule/week";
import { loadHistory } from "@/lib/history";
import { loadCurrentSeason } from "@/lib/live";
import { weekCard } from "@/lib/og";
import { teamLook } from "@/lib/teams";

export { size, contentType } from "@/lib/og";
export const alt = "A week of League of Dreams matchups";

export default async function Card({ params }: { params: Promise<{ week: string }> }) {
  const { week } = await params, [{ periods, matchups, season }, h] = await Promise.all([loadCurrentSeason(), loadHistory()]);
  const p = periods.find((x) => String(x.period) === week);
  if (!p) notFound();
  const games = matchups.filter((m) => m.period === p.period), side = (id: number) => ({
    look: teamLook(h.franchiseById.get(id)!.slug, season.year),
    name: h.teamSeason.get(`${season.year}:${id}`)?.team_name ?? h.franchiseById.get(id)!.name,
  });
  // Chat apps keep the picture they first saw, so a score only goes on it once it can't change.
  return weekCard(weekName(p, games), season.year, games.map((m) => ({
    a: side(m.away_id), b: side(m.home_id), score: m.status === "final" ? `${m.home_l}-${m.home_w}${m.home_t ? `-${m.home_t}` : ""}` : null,
  })));
}
