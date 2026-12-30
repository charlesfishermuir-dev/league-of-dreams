import type { Metadata } from "next";
import { DraftHome } from "@/components/draft/home";

export const metadata: Metadata = { title: "Draft", description: "Best steals, biggest misses, who owns the next picks, and every League of Dreams draft on record, back to 2007." };
export const dynamic = "force-dynamic"; // the countdown and results must never be stale

export default function DraftPage() {
  return <DraftHome />;
}
