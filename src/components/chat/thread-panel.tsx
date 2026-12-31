"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Channel, Message, Person } from "@/lib/chat/types";
import { useChat } from "@/lib/chat/use-chat";
import { Room } from "./room";
import { MessageSheet } from "./sheets";
import c from "./chat.module.css";

export default function ThreadPanel({ me, team, admin, channels, game, people }: { me: string; team: number; admin: boolean; channels: Channel[]; game: Channel; people: Person[] }) {
  const games = useMemo(() => [game], [game]), chat = useChat(me, channels, games);
  const [menu, setMenu] = useState<Message | null>(null), [jump, setJump] = useState<{ id: number; n: number } | null>(null);
  const channel = chat.channels.find((x) => x.slug === game.slug)!;
  if (chat.out) return null;
  return (
    <section className={c.panel} aria-label="Matchup chat">
      <header><h2 className="big">Matchup chat</h2><p>Only managers can see this.</p>{channel.id > 0 && <Link href={`/chat/${channel.slug}`}>Open in Chat</Link>}</header>
      <div className={c.room}>
        <Room chat={chat} channel={channel} me={me} team={team} people={people} jump={jump} onMenu={setMenu} onJump={(_, id) => setJump((j) => ({ id, n: (j?.n ?? 0) + 1 }))} />
      </div>
      {menu && <MessageSheet m={menu} me={me} admin={admin} chat={chat} onClose={() => setMenu(null)} />}
    </section>
  );
}
