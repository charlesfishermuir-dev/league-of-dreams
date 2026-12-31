import { NextResponse } from "next/server";
import { loadUp } from "@/lib/mlb";

export const dynamic = "force-dynamic";

/** Who's up right now, in every game. The same answer for everyone, so it's shared for ten seconds however many people are watching. */
export async function GET() {
  try {
    return NextResponse.json({ games: await loadUp() }, { headers: { "Cache-Control": "public, max-age=0, s-maxage=10" } });
  } catch {
    return NextResponse.json({ games: null }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
