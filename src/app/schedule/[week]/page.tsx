import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ScheduleWeek, weekName } from "@/components/schedule/week";
import { loadCurrentSeason } from "@/lib/live";

export const revalidate = 60;

type Props = { params: Promise<{ week: string }> };

export async function generateStaticParams() {
  return (await loadCurrentSeason()).periods.map((p) => ({ week: String(p.period) }));
}

async function find(params: Props["params"]) {
  const { week } = await params, { periods, matchups, season } = await loadCurrentSeason();
  const p = periods.find((x) => String(x.period) === week);
  return p && { p, year: season.year, name: weekName(p, matchups.filter((m) => m.period === p.period)) };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const x = await find(params);
  return x ? { title: `${x.name}, ${x.year}`, description: `Every ${x.name.toLowerCase()} matchup from ${x.year}, category by category.` } : {};
}

export default async function WeekPage({ params }: Props) {
  const x = await find(params);
  if (!x) notFound();
  return <ScheduleWeek week={x.p.period} />;
}
