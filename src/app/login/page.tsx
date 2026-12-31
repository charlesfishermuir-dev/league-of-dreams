import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { supabaseForUser } from "@/lib/supabase-server";
import c from "./login.module.css";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

const PROBLEMS: Record<string, string> = {
  "not-commissioner": "That account isn't on the commissioner list.",
  "no-team": "You're signed in, but that email isn't linked to a team. Ask the commissioner to add it.",
  "link-failed": "That sign-in link didn't work. It may have expired or been used already. Ask for a new one.",
  "send-failed": "Couldn't send the email. Wait a few minutes and try again.",
  "code-failed": "That code didn't work. Check the numbers, or ask for a new email.",
};
const FEW_MINUTES = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 3600, path: "/" } as const;

async function sendLink(formData: FormData) {
  "use server";
  const email = String(formData.get("email") ?? "").trim().toLowerCase(), jar = await cookies();
  const origin = (await headers()).get("origin") ?? "http://localhost:3000";
  if (formData.get("next") === "chat") jar.set("after-login", "chat", FEW_MINUTES);
  // "Implicit" links carry the login with them, so they work in any browser (e.g. a phone's mail
  // app), not only the one that asked for the email. /auth/confirm finishes the sign-in.
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await supabase.auth.signInWithOtp({
    email,
    // Only existing accounts can sign in; nobody can create one from this form.
    options: { shouldCreateUser: false, emailRedirectTo: `${origin}/auth/callback` },
  });
  // Same message whether or not the email is known, so the form doesn't reveal who is.
  if (error && !/signups not allowed|not found|otp_disabled/i.test(error.message)) {
    console.error("sign-in email failed:", error.message);
    redirect("/login?error=send-failed");
  }
  jar.set("signing-in", email, FEW_MINUTES); // so the code below knows whose it is
  redirect("/login?status=sent");
}

/** The code from the same email, for when the link would open in a different browser. */
async function useCode(formData: FormData) {
  "use server";
  const jar = await cookies(), email = jar.get("signing-in")?.value, token = String(formData.get("code") ?? "").replace(/\D/g, "");
  if (!email || !token) redirect("/login?error=code-failed");
  const { error } = await (await supabaseForUser()).auth.verifyOtp({ email, token, type: "email" });
  if (error) redirect("/login?status=sent&error=code-failed");
  jar.delete("signing-in");
  redirect("/auth/landing");
}

type Props = { searchParams: Promise<{ status?: string; error?: string; next?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const sp = await searchParams, problem = PROBLEMS[sp.error ?? ""], sent = sp.status === "sent";
  return (
    <div className="wide">
      <div className={c.page}>
        <h1 className="big">{sent ? "Check your email" : "Sign in"}</h1>
        {problem && <p className={c.problem} role="alert">{problem}</p>}
        {sent ? (
          <>
            <p className={c.browser}>Open the link in the email. It works once, for an hour. If it isn&apos;t there in a minute or two, look in your spam folder.</p>
            <p className={c.app}>Type the code from the email here. On an iPhone or iPad, the link would open Safari and sign you in there instead. It works once, for an hour. If it isn&apos;t there in a minute or two, look in your spam folder.</p>
            <form action={useCode}>
              <label htmlFor="code"><span className={c.browser}>If the email shows a code, you can type it here instead</span><span className={c.app}>Code</span></label>
              <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,12}" maxLength={12} required className={c.code} />
              <button>Sign in</button>
            </form>
            <p><a href="/login">Use a different email, or send it again</a></p>
          </>
        ) : (
          <>
            <p>{sp.next === "chat" ? "The chat is only for the league's managers. " : ""}Use the email the commissioner has for you. There&apos;s no password. Scores, standings and history are open to everyone.</p>
            <form action={sendLink}>
              <input type="hidden" name="next" value={sp.next === "chat" ? "chat" : ""} />
              <label htmlFor="email">Email</label>
              <input id="email" name="email" type="email" required autoComplete="email" />
              <button>Email me a way in</button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
