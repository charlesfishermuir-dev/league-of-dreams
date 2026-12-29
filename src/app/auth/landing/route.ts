import { NextResponse, type NextRequest } from "next/server";
import { supabaseForUser } from "@/lib/supabase-server";

// After signing in: managers go to their team, a commissioner without a team to the dashboard.
export async function GET(request: NextRequest) {
  const supabase = await supabaseForUser();
  const { data: team } = await supabase.rpc("my_franchise");
  return NextResponse.redirect(new URL(team ? "/my-team" : "/admin", new URL(request.url).origin));
}
