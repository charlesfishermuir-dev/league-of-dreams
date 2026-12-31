"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { draftChannel } from "@/lib/chat/threads";
import type { Channel, Message, Person } from "@/lib/chat/types";
import { useChat } from "@/lib/chat/use-chat";
import { Room } from "./room";
import { MessageSheet } from "./sheets";
import c from "./chat.module.css";

// Wide enough for the chat to stand beside the draft. The same width is in chat.module.css and manage.module.css.
const WIDE = "(min-width: 1200px)";
const watch = (tell: () => void) => { const m = matchMedia(WIDE); m.addEventListener("change", tell); return () => m.removeEventListener("change", tell); };

export default function ThreadPanel({ me, team, admin, channels, game, people }: { me: string; team: number; admin: boolean; channels: Channel[]; game?: Channel; people: Person[] }) {
  const games = useMemo(() => (game ? [game] : []), [game]), chat = useChat(me, channels, games);
  const [menu, setMenu] = useState<Message | null>(null), [jump, setJump] = useState<{ id: number; n: number } | null>(null), [open, setOpen] = useState(false);
  const wide = useSyncExternalStore(watch, () => matchMedia(WIDE).matches);
  const channel = game ? chat.channels.find((x) => x.slug === game.slug) : draftChannel(chat.channels);
  if (chat.out || !channel) return null;
  // In the draft room on a phone it starts as one line, so the picks and players stay in reach.
  const title = game ? "Matchup chat" : "Draft chat", folds = !game && !wide, shown = !folds || open, unread = chat.unread[channel.id]?.unread ?? 0;
  return (
    <section className={`${c.panel} ${game ? "" : c.beside}`} aria-label={title} data-chat>
      <header>
        <h2 className="big">{title}</h2>
        <p>{folds && !open && unread > 0 ? <b>{unread} new</b> : game ? "Only managers can see this." : folds && open ? "" : `#${channel.slug}`}</p>
        {shown && channel.id > 0 && <Link href={`/chat/${channel.slug}`}>Open in Chat</Link>}
        {folds && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide" : "Show"}</button>}
      </header>
      {shown && (
        <div className={c.room}>
          <Room key={game ? channel.slug : channel.id} chat={chat} channel={channel} me={me} team={team} people={people} jump={jump} onMenu={setMenu} onJump={(_, id) => setJump((j) => ({ id, n: (j?.n ?? 0) + 1 }))} />
        </div>
      )}
      {menu && <MessageSheet m={menu} me={me} admin={admin} chat={chat} onClose={() => setMenu(null)} />}
    </section>
  );
}
