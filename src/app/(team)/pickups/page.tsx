import { Pickups } from "@/components/my-team/pages";
import { requireManager } from "@/lib/supabase-server";
import { claimPlayer } from "../actions";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function Page({ searchParams }: Props) {
  const { supabase, team } = await requireManager();
  return <Pickups db={supabase} team={team} sp={await searchParams} claim={claimPlayer} />;
}
