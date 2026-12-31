"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { channelName } from "@/lib/chat/threads";
import type { Channel, Message, Person } from "@/lib/chat/types";
import { useChat } from "@/lib/chat/use-chat";
import { Room } from "./room";
import { ChannelSheet, MessageSheet, PinSheet, SearchSheet } from "./sheets";
import c from "./chat.module.css";

type Open = { kind: "message"; m: Message } | { kind: "search" } | { kind: "pins" } | { kind: "channel"; channel: Channel | null } | null;

export function ChatApp({ me, team, admin, people, channels: first, games, shown }: {
  me: string; team: number; admin: boolean; people: Person[]; channels: Channel[];
  /** This week's matchups, and the season whose matchup pages are open to the public, if any. */
  games: Channel[]; shown: number | null;
}) {
  const chat = useChat(me, first, games), path = usePathname();
  const [open, setOpen] = useState<Open>(null), [jump, setJump] = useState<{ id: number; n: number; channel: number } | null>(null), [slow, setSlow] = useState(false);
  const app = useRef<HTMLDivElement>(null);

  // Moving between channels only changes the address, so nothing reloads and the back button works.
  const slug = decodeURIComponent(path.split("/")[2] ?? ""), listing = !slug;
  const channel = chat.channels.find((x) => x.slug === slug) ?? chat.channels.find((x) => !x.archived) ?? chat.channels[0];
  const go = (to: string, replace = false) => { if (`/chat${to && `/${to}`}` !== path) window.history[replace ? "replaceState" : "pushState"](null, "", `/chat${to && `/${to}`}`); };
  const show = (id: number, message: number) => {
    const to = chat.channels.find((x) => x.id === id);
    if (!to) return;
    setOpen(null);
    setJump((j) => ({ id: message, channel: id, n: (j?.n ?? 0) + 1 }));
    go(to.slug);
  };

  // The part of the screen that's really visible. On an iPhone the keyboard covers the page instead of shrinking it,
  // so the chat is sized to what's left and the message box always sits right above the keys.
  useEffect(() => {
    const v = window.visualViewport;
    if (!v) return;
    const fit = () => {
      app.current?.style.setProperty("--vh", `${v.height}px`);
      app.current?.style.setProperty("--vt", `${v.offsetTop}px`);
      app.current?.toggleAttribute("data-keys", window.innerHeight - v.height > 120 || document.documentElement.clientHeight - v.height > 120);
    };
    fit();
    v.addEventListener("resize", fit);
    v.addEventListener("scroll", fit);
    return () => { v.removeEventListener("resize", fit); v.removeEventListener("scroll", fit); };
  }, []);

  // A blip shouldn't flash a warning, so it only shows when the connection has been down for a few seconds.
  useEffect(() => {
    if (chat.live !== false) { setSlow(false); return; }
    const t = setTimeout(() => setSlow(true), 3000);
    return () => clearTimeout(t);
  }, [chat.live]);

  const waiting = Object.values(chat.unread).reduce((n, u) => n + u.unread, 0);
  useEffect(() => { document.title = `${waiting ? `(${waiting}) ` : ""}${listing ? "Chat" : channelName(channel)} · League of Dreams`; }, [waiting, listing, channel]);

  if (chat.out) return <div className={c.out}><h1 className="big">Signed out</h1><p>The chat is only for managers in the league now. Sign in again, or ask the commissioner to add you.</p><Link href="/login?next=chat">Sign in</Link></div>;

  const now = (x: Channel) => games.some((g) => g.slug === x.slug);
  const row = (x: Channel) => {
    const u = chat.unread[x.id];
    return (
      <li key={x.id}>
        <a href={`/chat/${x.slug}`} aria-current={x.id === channel.id && !listing ? "page" : undefined} data-first={(x.id === channel.id && listing) || undefined} data-unread={!!u?.unread || undefined} data-thread={x.year ? "" : undefined}
          onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); setJump(null); go(x.slug); }}>
          <span><b>{channelName(x)}</b>{x.year ? !now(x) && <small>{x.week}, {x.year}</small> : x.topic && <small>{x.topic}</small>}</span>
          {!!u?.unread && <i className={u.mentions ? c.named : ""}>{u.mentions ? `@ ${u.unread}` : u.unread}<span className="sr-only"> unread{u.mentions ? ", and you were mentioned" : ""}</span></i>}
        </a>
      </li>
    );
  };
  const closed = chat.channels.filter((x) => x.archived);
  // This week's matchups with your own first, then any older one with something new for you, then the rest folded away.
  const threads = chat.channels.filter((x) => x.year), mine = (x: Channel) => x.home_id === team || x.away_id === team;
  const week = threads.filter(now).sort((a, b) => +mine(b) - +mine(a) || a.topic.localeCompare(b.topic));
  const rest = threads.filter((x) => !now(x)).sort((a, b) => b.year! - a.year! || b.period! - a.period! || a.topic.localeCompare(b.topic));
  const fresh = rest.filter((x) => chat.unread[x.id]?.unread), old = rest.filter((x) => !chat.unread[x.id]?.unread);
  const score = !channel.year ? null : channel.year === shown ? `/schedule/${channel.period}/${people.find((p) => p.id === channel.home_id)?.slug}` : now(channel) && mine(channel) ? "/my-team/matchup" : null;
  return (
    <div className={c.app} ref={app} data-listing={listing || undefined}>
      <aside className={c.channels} aria-label="Channels">
        <header><h1 className="big">Chat</h1><Link href="/" className={c.home}>Back to the site</Link></header>
        <button type="button" className={c.find} onClick={() => setOpen({ kind: "search" })}>Search messages</button>
        <nav aria-label="Channels"><ul>{chat.channels.filter((x) => !x.archived && !x.year).map(row)}</ul></nav>
        {week.length + fresh.length > 0 && <nav aria-label="Matchup threads"><h2 className={`big ${c.group}`}>{games[0]?.week ?? "Matchups"}</h2><ul>{[...week, ...fresh].map(row)}</ul></nav>}
        {old.length > 0 && <details><summary>{games.length ? "Other matchups" : "Past matchups"}</summary><ul>{old.map(row)}</ul></details>}
        {closed.length > 0 && <details><summary>Archived channels</summary><ul>{closed.map(row)}</ul></details>}
        {admin && <button type="button" className={c.find} onClick={() => setOpen({ kind: "channel", channel: null })}>Add a channel</button>}
      </aside>
      <section className={c.room} aria-label={channelName(channel)}>
        <header className={c.top} data-thread={channel.year ? "" : undefined}>
          <button type="button" className={c.back} onClick={() => go("")}>Channels{waiting > 0 && ` (${waiting})`}</button>
          <div><h2 className="big">{channelName(channel)}</h2><p>{channel.year ? `${channel.week}, ${channel.year}` : channel.topic}</p></div>
          {score && <Link href={score}>Score</Link>}
          <button type="button" onClick={() => setOpen({ kind: "pins" })}>Pinned</button>
          {admin && !channel.year && <button type="button" onClick={() => setOpen({ kind: "channel", channel })}>Edit</button>}
        </header>
        {slow && <p className={c.offline} role="status">Reconnecting. Anything you send will go out when you&apos;re back online.</p>}
        <Room key={channel.slug} chat={chat} channel={channel} me={me} team={team} people={people} jump={jump?.channel === channel.id ? jump : null} onMenu={(m) => setOpen({ kind: "message", m })} onJump={show} />
      </section>
      {open?.kind === "message" && <MessageSheet m={open.m} me={me} admin={admin} chat={chat} onClose={() => setOpen(null)} />}
      {open?.kind === "search" && <SearchSheet people={people} channels={chat.channels} onPick={(m) => show(m.channel_id, m.id)} onClose={() => setOpen(null)} />}
      {open?.kind === "pins" && <PinSheet channel={channel} people={people} onPick={(m) => show(m.channel_id, m.id)} onClose={() => setOpen(null)} />}
      {open?.kind === "channel" && <ChannelSheet channel={open.channel} chat={chat} onClose={() => setOpen(null)} onSaved={(_, s) => { setOpen(null); setTimeout(() => go(s, !!open.channel), 400); }} />}
    </div>
  );
}
