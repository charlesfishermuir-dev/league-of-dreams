import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Match } from "@/components/schedule/match";
import { weekName } from "@/components/schedule/week";
import { loadConfig } from "@/lib/league";
import { loadCurrentSeason } from "@/lib/live";
import { hasLineups } from "@/lib/matchday";
import { supabase } from "@/lib/supabase";

export const revalidate = 60;
export const generateStaticParams = () => [];

type Props = { params: Promise<{ week: string; team: string }> };

/** /schedule/12/kame: the matchup that team plays that week. Either team's name leads to the same one. */
async function find(params: Props["params"]) {
  const { week, team } = await params, { h, season, periods, matchups, sync } = await loadCurrentSeason();
  const f = h.franchises.find((x) => x.slug === team), p = periods.find((x) => String(x.period) === week);
  const m = f && p && matchups.find((x) => x.period === p.period && (x.home_id === f.id || x.away_id === f.id));
  if (!m || !hasLineups(season.year, await loadConfig())) return null;
  const called = (id: number) => h.teamSeason.get(`${m.year}:${id}`)?.team_name ?? h.franchiseById.get(id)!.name;
  return { h, m, p, season, sync, home: h.franchiseById.get(m.home_id)!.slug, name: weekName(p, matchups.filter((x) => x.period === p.period)), teams: `${called(m.away_id)} vs ${called(m.home_id)}` };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const x = await find(params);
  return x ? { title: `${x.teams}, ${x.name}`, description: `${x.teams}, ${x.name} of ${x.season.year}: both lineups side by side, day by day.`, alternates: { canonical: `/schedule/${x.p.period}/${x.home}` } } : {};
}

export default async function MatchPage({ params }: Props) {
  const x = await find(params);
  if (!x) notFound();
  return <Match db={supabase} m={x.m} h={x.h} period={x.p} name={x.name} categories={x.season.categories} sync={x.sync.get("matchups")} game={Number(x.m.fantrax_matchup_id?.match(/^site:(\d+)$/)?.[1]) || undefined} />;
}
