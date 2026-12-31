"use client";

import { useEffect, useRef, useState } from "react";
import { db } from "@/lib/chat/live";
import { isClosed } from "@/lib/chat/poll";
import { channelName } from "@/lib/chat/threads";
import { MESSAGE, type Channel, type Message, type Person } from "@/lib/chat/types";
import type { Chat } from "@/lib/chat/use-chat";
import { day, clock, Face, gist } from "./parts";
import c from "./chat.module.css";

const EMOJI = ["👍", "😂", "🔥", "💀", "😭", "👀", "🤡", "🏆", "❤️", "👎", "🙏", "💯", "🤣", "😤", "😱", "🤔", "🙄", "🥶", "🤝", "👏", "💩", "🗑️", "🧹", "🐐", "🍍", "🦍", "🐢", "⚾️", "🥎", "🧢", "📈", "📉", "💰", "🚨", "🎉", "🍿", "🫡", "😎", "🤮", "🧂"];

/** A box over the page: slides up from the bottom on a phone, sits in the middle on a computer. */
export function Sheet({ title, onClose, children, side = false }: { title: string; onClose: () => void; children: React.ReactNode; side?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className={`${c.sheet} ${side ? c.sideSheet : ""}`} aria-label={title} onClose={onClose} onClick={(e) => e.target === e.currentTarget && ref.current?.close()}>
      <div>
        <header><h2 className="big">{title}</h2><button type="button" onClick={() => ref.current?.close()}>Close</button></header>
        {children}
      </div>
    </dialog>
  );
}

export function MessageSheet({ m, me, admin, chat, onClose }: { m: Message; me: string; admin: boolean; chat: Chat; onClose: () => void }) {
  const [sure, setSure] = useState(false), [note, setNote] = useState(""), own = m.author_id === me;
  const act = (kind: "reply" | "edit") => { window.dispatchEvent(new CustomEvent("lod-chat-act", { detail: { kind, m } })); onClose(); };
  const run = async (name: string, args: Record<string, unknown>) => {
    const { data, error } = await chat.call(name, args);
    if (error) { setNote(error); return; }
    if (name === "chat_delete" && data) void db().storage.from("chat").remove([data as string]);
    onClose();
  };
  const mine = new Set(m.chat_reactions.filter((r) => r.user_id === me).map((r) => r.emoji));
  return (
    <Sheet title={m.author} onClose={onClose}>
      <p className={c.preview}>{gist(m)}</p>
      {note && <p className={c.note} role="alert">{note}</p>}
      {sure ? (
        <div className={c.actions}>
          <p>Delete this message for everyone? It can&apos;t be brought back.</p>
          <button type="button" className={c.danger} onClick={() => void run("chat_delete", { p_id: m.id })}>Delete it</button>
          <button type="button" onClick={() => setSure(false)}>Keep it</button>
        </div>
      ) : (
        <>
          <div className={c.actions}>
            <button type="button" onClick={() => act("reply")}>Reply</button>
            {own && !m.poll && <button type="button" onClick={() => act("edit")}>Edit</button>}
            {m.body && <button type="button" onClick={() => void navigator.clipboard.writeText(m.body).then(onClose, () => setNote("Couldn't copy that."))}>Copy text</button>}
            {admin && <button type="button" onClick={() => void run("chat_pin", { p_id: m.id, p_on: !m.pinned_at })}>{m.pinned_at ? "Unpin" : "Pin"}</button>}
            {(own || admin) && m.poll && !isClosed(m.poll) && <button type="button" onClick={() => void run("chat_close_poll", { p_id: m.id })}>Close voting</button>}
            {(own || admin) && <button type="button" className={c.danger} onClick={() => setSure(true)}>Delete</button>}
          </div>
          <div className={c.emoji} role="group" aria-label="React">
            {EMOJI.map((e) => <button key={e} type="button" aria-pressed={mine.has(e)} onClick={() => void run("chat_react", { p_id: m.id, p_emoji: e, p_on: !mine.has(e) })}>{e}</button>)}
          </div>
        </>
      )}
    </Sheet>
  );
}

const where = (x?: Channel) => (x ? `${channelName(x)}${x.week ? `, ${x.week}` : ""}, ` : "");

function Found({ list, people, channels, onPick }: { list: Message[]; people: Person[]; channels?: Channel[]; onPick: (m: Message) => void }) {
  return (
    <ul className={c.found}>
      {list.map((m) => (
        <li key={m.id}>
          <button type="button" onClick={() => onPick(m)}>
            <Face who={people.find((p) => p.id === m.franchise_id)} name={m.author} />
            <span><b>{m.author}</b> <small>{channels && where(channels.find((x) => x.id === m.channel_id))}{day(m.created_at)}, {clock(m.created_at)}</small><span>{gist(m)}</span></span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function SearchSheet({ people, channels, onPick, onClose }: { people: Person[]; channels: Channel[]; onPick: (m: Message) => void; onClose: () => void }) {
  const [q, setQ] = useState(""), [list, setList] = useState<Message[] | null>(null), [bad, setBad] = useState(false);
  const word = q.trim();
  useEffect(() => {
    if (word.length < 2) { setList(null); return; }
    let on = true;
    const t = setTimeout(async () => {
      const { data, error } = await db().from("chat_messages").select(MESSAGE).ilike("body", `%${word.replace(/[\\%_]/g, "\\$&")}%`).order("id", { ascending: false }).limit(50);
      if (on) { setBad(!!error); setList((data as unknown as Message[]) ?? []); }
    }, 250);
    return () => { on = false; clearTimeout(t); };
  }, [word]);
  return (
    <Sheet title="Search" onClose={onClose} side>
      <input className={c.search} type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search messages" placeholder="Search every channel and matchup" />
      <p className={c.result} role="status">{bad ? "Search didn't work. Check your connection." : !list ? "Type at least two letters." : !list.length ? `Nothing says "${word}".` : list.length === 50 ? "The 50 most recent matches" : `${list.length} ${list.length === 1 ? "match" : "matches"}`}</p>
      {list && <Found list={list} people={people} channels={channels} onPick={onPick} />}
    </Sheet>
  );
}

export function PinSheet({ channel, people, onPick, onClose }: { channel: Channel; people: Person[]; onPick: (m: Message) => void; onClose: () => void }) {
  const [list, setList] = useState<Message[] | null>(null), [bad, setBad] = useState(false);
  useEffect(() => {
    void db().from("chat_messages").select(MESSAGE).eq("channel_id", channel.id).not("pinned_at", "is", null).order("pinned_at", { ascending: false })
      .then(({ data, error }) => { setBad(!!error); setList((data as unknown as Message[]) ?? []); });
  }, [channel.id]);
  return (
    <Sheet title="Pinned" onClose={onClose} side>
      {bad ? <p className={c.result}>Couldn&apos;t load the pins. Check your connection.</p> : !list ? <p className={c.result}>Loading</p> : !list.length ? <p className={c.result}>Nothing is pinned in {channel.year ? "this thread" : `#${channel.slug}`}. The commissioner can pin a message from its menu.</p>
        : <Found list={list} people={people} onPick={onPick} />}
    </Sheet>
  );
}

export function ChannelSheet({ channel, chat, onClose, onSaved }: { channel: Channel | null; chat: Chat; onClose: () => void; onSaved: (id: number, slug: string) => void }) {
  const [name, setName] = useState(channel?.slug ?? ""), [topic, setTopic] = useState(channel?.topic ?? ""), [note, setNote] = useState("");
  const save = async (archived: boolean) => {
    const { data, error } = await chat.call("chat_save_channel", { p_id: channel?.id ?? null, p_name: name, p_topic: topic, p_archived: archived });
    if (error) return setNote(error);
    onSaved(data as number, name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30).replace(/-$/, ""));
  };
  return (
    <Sheet title={channel ? "Edit channel" : "New channel"} onClose={onClose}>
      <form className={c.channelForm} onSubmit={(e) => { e.preventDefault(); void save(channel?.archived ?? false); }}>
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} required placeholder="hot-takes" /></label>
        <label>What it&apos;s for<input value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={120} placeholder="Optional" /></label>
        {note && <p className={c.note} role="alert">{note}</p>}
        <button type="submit">{channel ? "Save" : "Add channel"}</button>
        {channel && <button type="button" className={channel.archived ? "" : c.danger} onClick={() => void save(!channel.archived)}>{channel.archived ? "Reopen channel" : "Archive channel"}</button>}
        {channel && !channel.archived && <p>Archiving stops new posts. Everyone can still read what was said.</p>}
      </form>
    </Sheet>
  );
}
