import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { patient } from "./patient";

/** A Supabase client acting as the signed-in visitor (used by the commissioner pages). */
export async function supabaseForUser() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: { fetch: patient() },
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Called from a page render, where cookies are read-only; the middleware refreshes them instead.
        }
      },
    },
  });
}

/** True when the sign-in service itself is in trouble. Being signed out isn't that. */
export const down = (e: { name?: string; status?: number } | null) => !!e && (e.name === "AuthRetryableFetchError" || (e.status ?? 0) >= 500);

/** Who's visiting, and the answer to one question about them, asked together. If the league's data doesn't answer, say that: never that they're signed out. */
async function visitor(ask: "is_admin" | "my_franchise") {
  const supabase = await supabaseForUser();
  const [{ data, error }, answer] = await Promise.all([supabase.auth.getUser(), supabase.rpc(ask)]);
  if (down(error)) throw new Error("The sign-in service didn't answer");
  if (!data.user) redirect("/login");
  if (answer.error) throw new Error(`Asking the league: ${answer.error.message}`);
  return { supabase, answer: answer.data as unknown, email: data.user.email ?? "" };
}

/**
 * For commissioner pages and actions: returns the client and email, or sends
 * the visitor to the login page. The database checks admin rights again on
 * every write, so this is a convenience, not the only lock.
 */
export const requireAdmin = cache(async () => {
  const { supabase, answer, email } = await visitor("is_admin");
  if (!answer) redirect("/login?error=not-commissioner");
  return { supabase, email };
});

/** For managers' pages and actions: the client and the team this person runs. Without one, off to the login page. Asked once per page. */
export const requireManager = cache(async () => {
  const { supabase, answer, email } = await visitor("my_franchise");
  if (!answer) redirect("/login?error=no-team");
  return { supabase, team: answer as number, email };
});
