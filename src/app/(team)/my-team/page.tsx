import { MyTeam } from "@/components/my-team/my-team";
import { loadFranchises, today } from "@/lib/league";
import { requireManager } from "@/lib/supabase-server";
import { dropPlayer, moveLineup, renameTeam } from "../actions";

type Props = { searchParams: Promise<{ day?: string; done?: string; error?: string }> };

export default async function MyTeamPage({ searchParams }: Props) {
  const sp = await searchParams, { supabase, team } = await requireManager(), now = today();
  const me = (await loadFranchises(supabase)).find((t) => t.id === team);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day ?? "") && !Number.isNaN(Date.parse(sp.day!)) ? sp.day! : now;
  return <MyTeam db={supabase} team={team} name={me?.name ?? ""} slug={me?.slug ?? ""} day={day} today={now} now={new Date().getTime()} said={sp} move={moveLineup} drop={dropPlayer} rename={renameTeam} />;
}
