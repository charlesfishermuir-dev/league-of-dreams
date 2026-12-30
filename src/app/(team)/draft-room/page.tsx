import { DraftRoom } from "@/components/my-team/pages";
import { requireManager } from "@/lib/supabase-server";
import { changeQueue, draftPlayer } from "../actions";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function Page({ searchParams }: Props) {
  const { supabase, team } = await requireManager();
  return <DraftRoom db={supabase} team={team} sp={await searchParams} draft={draftPlayer} queue={changeQueue} />;
}
