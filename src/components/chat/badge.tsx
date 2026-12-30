"use client";

import { useEffect, useState } from "react";

/** How many unread messages, on the Chat link. Only loads the chat code for someone with a saved sign-in. */
export function ChatBadge() {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!/(^|;\s*)sb-[^=]+-auth-token/.test(document.cookie)) return;
    let stop = () => {}, on = true;
    void import("@/lib/chat/live").then(({ db, listen }) => {
      if (!on) return;
      const count = async () => {
        const { data } = await db().rpc("chat_unread");
        if (on && data) setN((data as { unread: number }[]).reduce((s, u) => s + u.unread, 0));
      };
      const off = listen({ changed: () => void count() }), read = () => void count();
      void count();
      window.addEventListener("lod-chat-read", read);
      stop = () => { off(); window.removeEventListener("lod-chat-read", read); };
    });
    return () => { on = false; stop(); };
  }, []);
  return n > 0 ? <span className="chat-badge">{n > 99 ? "99+" : n}<span className="sr-only"> unread</span></span> : null;
}
