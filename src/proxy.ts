import { createServerClient } from "@supabase/ssr";
import { patient } from "@/lib/patient";
import { NextResponse, type NextRequest } from "next/server";

// Keeps people's logins fresh. Only runs on the pages that need a login,
// so the public site stays fully cacheable.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: { fetch: patient() },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  // Only renews a sign-in that has run out; one that hasn't costs nothing. Who it is gets checked by the page and by the database, never here.
  await supabase.auth.getSession().catch(() => null);
  return response;
}

export const config = { matcher: ["/admin/:path*", "/login", "/auth/:path*", "/my-team/:path*", "/pickups/:path*", "/trades/:path*", "/keepers/:path*", "/draft-room/:path*", "/chat/:path*", "/api/chat/:path*"] };
