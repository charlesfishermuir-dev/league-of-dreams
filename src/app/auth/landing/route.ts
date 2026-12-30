import { NextResponse, type NextRequest } from "next/server";
import { supabaseForUser } from "@/lib/supabase-server";

// After signing in: managers go to their team, a commissioner without a team to the dashboard.
export async function GET(request: NextRequest) {
  const supabase = await supabaseForUser();
  const { data: team } = await supabase.rpc("my_franchise");
  // Someone who came here to read the chat goes back to it.
  const chat = team && request.cookies.get("after-login")?.value === "chat", go = NextResponse.redirect(new URL(chat ? "/chat" : team ? "/my-team" : "/admin", new URL(request.url).origin));
  go.cookies.delete("after-login");
  return go;
}
