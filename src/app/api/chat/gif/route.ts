import { NextResponse, type NextRequest } from "next/server";
import { gif } from "@/lib/chat/text";
import { supabaseForUser } from "@/lib/supabase-server";

/** Finds the picture on a Tenor share page, which is what Tenor's Share button copies. Only ever opens tenor.com, and only for managers. */
export async function GET(request: NextRequest) {
  const no = (status: number) => NextResponse.json({ src: null }, { status });
  const { data: member } = await (await supabaseForUser()).rpc("chat_member");
  if (!member) return no(403);
  const link = gif(new URL(request.url).searchParams.get("url") ?? "");
  if (!link || !("ask" in link)) return no(400);
  try {
    const page = await fetch(link.ask, { signal: AbortSignal.timeout(5000), next: { revalidate: 86_400 } });
    if (!page.ok || new URL(page.url).hostname.replace(/^www\./, "") !== "tenor.com") return no(404);
    const html = (await page.text()).slice(0, 400_000);
    const found = html.match(/https:\/\/media\d*\.tenor\.com\/[\w/.-]+\.gif/)?.[0], safe = found && gif(found);
    if (!safe || !("src" in safe)) return no(404);
    return NextResponse.json({ src: safe.src }, { headers: { "Cache-Control": "private, max-age=86400" } });
  } catch {
    return no(502);
  }
}
