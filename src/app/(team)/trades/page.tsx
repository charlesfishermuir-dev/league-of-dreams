import { Trades } from "@/components/my-team/pages";
import { requireManager } from "@/lib/supabase-server";
import { answerTrade, proposeTrade, saveBlock } from "../actions";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function Page({ searchParams }: Props) {
  const { supabase, team } = await requireManager();
  return <Trades db={supabase} team={team} sp={await searchParams} propose={proposeTrade} answer={answerTrade} block={saveBlock} />;
}
