import { titleCard } from "@/lib/og";
import { loadCareer } from "@/lib/mlb";
import { playerId } from "@/lib/player-href";
import { loadPlayer } from "@/lib/players";

export { size, contentType } from "@/lib/og";
export const alt = "A player's name over the League of Dreams teams' colors";

export default async function Card({ params }: { params: Promise<{ slug: string }> }) {
  const id = playerId((await params).slug), name = (id && ((await loadPlayer(id))?.name ?? (await loadCareer(id).catch(() => null))?.bio.name)) || "Players";
  return titleCard(name.normalize("NFKD").replace(/[\u0300-\u036f]/g, ""));
}
