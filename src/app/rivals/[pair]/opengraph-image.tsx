import { notFound } from "next/navigation";
import { loadHistory } from "@/lib/history";
import { rivalCard } from "@/lib/og";
import { apart, counted, meetings, people, tally } from "@/lib/rivals";

export { size, contentType } from "@/lib/og";
export const alt = "Two League of Dreams managers, head to head";

export default async function Card({ params }: { params: Promise<{ pair: string }> }) {
  const [x, y] = (await params).pair.split("-vs-"), h = await loadHistory(), all = people(h);
  const one = all.find((p) => p.managerSlug === x), two = all.find((p) => p.managerSlug === y);
  if (!one || !two || one === two) notFound();
  const [a, b] = apart(one, two), ms = meetings(h, a.manager, b.manager), n = tally(ms), met = ms.length > 0;
  const since = counted(a, b, h, ms), ties = n.t ? `, ${n.t} tied` : "";
  const line = !met ? "No meetings on record" : since ? `${since}${ties}` : `${ms.length} ${ms.length === 1 ? "meeting" : "meetings"}${ties}`;
  return rivalCard({ ...a, wins: met ? n.a : null }, { ...b, wins: met ? n.b : null }, line);
}
