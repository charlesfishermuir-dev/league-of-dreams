import { createBrowserClient } from "@supabase/ssr";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

/** The browser's own connection, signed in as whoever is using it. */
let client: SupabaseClient | null = null;
export const db = () => (client ??= createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!));

/** Is there a sign-in saved in this browser? Only decides whether to bother asking: the database checks for real. */
export const maybeSignedIn = () => /(^|;\s*)sb-[^=]+-auth-token/.test(document.cookie);

type Listener = { changed: () => void; status?: (live: boolean) => void };
const listeners = new Set<Listener>();
let room: RealtimeChannel | null = null, live = false, wait = 1000, retry: ReturnType<typeof setTimeout> | undefined, poll: ReturnType<typeof setInterval> | undefined;

const tell = () => listeners.forEach((l) => l.changed());
const setLive = (on: boolean) => { if (live !== on) { live = on; listeners.forEach((l) => l.status?.(on)); } };

async function connect() {
  clearTimeout(retry);
  if (!listeners.size) return;
  const old = room;
  room = null;
  if (old) await db().removeChannel(old);
  await db().realtime.setAuth();
  if (!listeners.size || room) return;
  const mine = (room = db().channel("chat", { config: { private: true } }));
  mine.on("broadcast", { event: "changed" }, tell).subscribe((status) => {
    if (room !== mine) return;
    if (status === "SUBSCRIBED") {
      wait = 1000;
      setLive(true);
      tell(); // whatever was said while we were away
    } else {
      setLive(false);
      clearTimeout(retry);
      retry = setTimeout(connect, wait);
      wait = Math.min(wait * 2, 30_000);
    }
  });
}

const awake = () => {
  if (document.visibilityState !== "visible") return;
  tell();
  if (!live) { wait = 1000; void connect(); }
};
const lost = () => setLive(false);

/**
 * Calls back whenever something in the chat may have changed: a live signal, a fresh connection, the phone waking up.
 * The signal carries no words, so listeners always go and ask what's new. If live updates are down it asks every 20 seconds.
 */
export function listen(l: Listener): () => void {
  listeners.add(l);
  if (listeners.size === 1) {
    void connect();
    document.addEventListener("visibilitychange", awake);
    window.addEventListener("online", awake);
    window.addEventListener("offline", lost);
    window.addEventListener("pageshow", awake);
    poll = setInterval(() => { if (!live && document.visibilityState === "visible") tell(); }, 20_000);
  } else l.status?.(live);
  return () => {
    listeners.delete(l);
    if (listeners.size) return;
    clearTimeout(retry);
    clearInterval(poll);
    document.removeEventListener("visibilitychange", awake);
    window.removeEventListener("online", awake);
    window.removeEventListener("offline", lost);
    window.removeEventListener("pageshow", awake);
    if (room) void db().removeChannel(room);
    room = null;
    live = false;
  };
}
