import { loadHistory } from "@/lib/history";
import { teamCard, titleCard } from "@/lib/og";
import { chapters } from "@/lib/story";
import { teamLook } from "@/lib/teams";

export { size, contentType } from "@/lib/og";
export const alt = "The League of Dreams champion that season";

export default async function Card({ params }: { params: Promise<{ year: string }> }) {
  const { year } = await params, h = await loadHistory(), x = chapters(h).find((k) => String(k.year) === year);
  if (!x) return titleCard(/^\d{4}$/.test(year) ? `${year} season` : "History");
  return teamCard({ look: teamLook(h.franchiseById.get(x.champ.franchise_id)!.slug, x.year), name: x.champ.team_name, over: `${x.year} champion`, under: x.champ.manager_label });
}
