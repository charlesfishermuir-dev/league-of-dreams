"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { channelName } from "@/lib/chat/threads";
import type { Channel, Message, Person } from "@/lib/chat/types";
import type { Chat } from "@/lib/chat/use-chat";
import { paint } from "@/lib/teams";
import { Composer } from "./composer";
import { clock, day, Face, gist, MoveCard, Picture, Reactions, Words } from "./parts";
import { PollCard, PollSheet } from "./poll";
import c from "./chat.module.css";

const NEAR = 90;
/** Messages in a row from one person within a few minutes share one name and logo. */
const follows = (a: Message | undefined, b: Message) => !!a && !a.move && !b.move && !a.poll && !b.poll && a.author_id === b.author_id && a.author === b.author && !b.reply_to && Date.parse(b.created_at) - Date.parse(a.created_at) < 300_000 && day(a.created_at) === day(b.created_at);

export function Room({ chat, channel, me, team, people, jump, onMenu, onJump }: {
  chat: Chat; channel: Channel; me: string; team: number; people: Person[]; jump: { id: number; n: number } | null;
  onMenu: (m: Message) => void; onJump: (channel: number, id: number) => void;
}) {
  const shelf = chat.shelves[channel.id], unread = chat.unread[channel.id];
  const mine = useMemo(() => chat.waiting.filter((w) => w.channel_id === channel.id), [chat.waiting, channel.id]);
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLOListElement>(null);
  const stuck = useRef(true), before = useRef({ first: 0, height: 0, top: 0 }), busy = useRef(false), shown = useRef(false), started = useRef(false);
  const [away, setAway] = useState(false), [trouble, setTrouble] = useState(false), [from, setFrom] = useState<number | null>(null), [glow, setGlow] = useState(0);
  const [reply, setReply] = useState<Message | null>(null), [editing, setEditing] = useState<Message | null>(null), [polling, setPolling] = useState(false);
  const { latest, more, read, around } = chat;
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  const load = useCallback(() => { setTrouble(false); latest(channel.id).catch(() => setTrouble(true)); }, [latest, channel.id]);
  useEffect(() => { if (!shelf && !jump) load(); }, [shelf, jump, load]);
  // Where the "New" line goes: wherever they'd read up to when they opened the channel.
  useEffect(() => { if (from === null && unread) setFrom(unread.unread ? unread.last_read : Infinity); }, [unread, from]);

  const bottom = () => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; };
  useLayoutEffect(() => {
    const b = box.current, first = shelf?.list[0]?.id ?? 0;
    if (!b || !shelf) return;
    if (!started.current && from !== null) {
      started.current = true;
      const line = b.querySelector("[data-new]");
      if (line && !jump) { b.scrollTop += line.getBoundingClientRect().top - b.getBoundingClientRect().top; stuck.current = b.scrollHeight - b.scrollTop - b.clientHeight < NEAR; } else if (!jump) bottom();
    } else if (before.current.first && first < before.current.first) b.scrollTop = before.current.top + b.scrollHeight - before.current.height;
    else if (stuck.current && !jump) bottom();
    before.current = { first, height: b.scrollHeight, top: b.scrollTop };
  }, [shelf, mine, from, jump]);

  // A keyboard opening or a picture arriving changes the height: stay at the newest message if that's where they were.
  useEffect(() => {
    const watch = new ResizeObserver(() => { if (stuck.current) bottom(); if (box.current) before.current.height = box.current.scrollHeight; });
    if (box.current) watch.observe(box.current);
    if (inner.current) watch.observe(inner.current);
    return () => watch.disconnect();
  }, [shelf === undefined]); // eslint-disable-line react-hooks/exhaustive-deps

  const seen = useCallback(() => {
    const last = shelf?.list.at(-1)?.id;
    if (last && shown.current && stuck.current && !shelf.newer && document.visibilityState === "visible" && unread && last > unread.last_read) void read(channel.id, last);
  }, [shelf, unread, read, channel.id]);
  // Under a matchup's score the chat can be further down the page, and then nothing in it has been read yet.
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => { shown.current = e.isIntersecting; if (e.isIntersecting) seen(); }, { threshold: 0.5 });
    if (box.current) watch.observe(box.current);
    return () => watch.disconnect();
  }, [seen]);
  useEffect(() => {
    seen();
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [seen]);

  const scrolled = () => {
    const b = box.current!;
    stuck.current = !shelf?.newer && b.scrollHeight - b.scrollTop - b.clientHeight < NEAR;
    before.current.top = b.scrollTop;
    before.current.height = b.scrollHeight;
    setAway(!stuck.current);
    seen();
    if (busy.current || !shelf) return;
    const side = b.scrollTop < 500 && shelf.older ? "older" : b.scrollHeight - b.scrollTop - b.clientHeight < 500 && shelf.newer ? "newer" : null;
    if (side) { busy.current = true; more(channel.id, side).catch(() => {}).finally(() => { busy.current = false; }); }
  };

  useEffect(() => {
    if (!jump) return;
    let on = true;
    stuck.current = false;
    around(channel.id, jump.id).then(() => setTimeout(() => {
      if (!on) return;
      const b = box.current, m = b?.querySelector(`[data-id="${jump.id}"]`)?.getBoundingClientRect();
      if (b && m) b.scrollTop += m.top - b.getBoundingClientRect().top - (b.clientHeight - m.height) / 2;
      setGlow(jump.id);
      setTimeout(() => on && setGlow(0), 2500);
    }, 60)).catch(() => on && setTrouble(true));
    return () => { on = false; };
  }, [jump, around, channel.id]);

  const toLatest = () => {
    stuck.current = true;
    if (shelf?.newer) load(); else bottom();
    setAway(false);
  };
  const react = (m: Message) => (emoji: string, on: boolean) => void chat.call("chat_react", { p_id: m.id, p_emoji: emoji, p_on: on });

  useEffect(() => {
    const act = (e: Event) => { const { kind, m } = (e as CustomEvent<{ kind: "reply" | "edit"; m: Message }>).detail; setReply(kind === "reply" ? m : null); setEditing(kind === "edit" ? m : null); };
    window.addEventListener("lod-chat-act", act);
    return () => window.removeEventListener("lod-chat-act", act);
  }, []);

  const list = shelf?.list ?? [];
  const newAt = from !== null && from !== Infinity ? list.find((m) => m.id > from && m.author_id !== me && !m.deleted_at && (!m.move || m.move.type === "trade"))?.id : undefined;
  return (
    <>
      <div className={c.scroll} ref={box} onScroll={scrolled} tabIndex={0} role="log" aria-label={`Messages in ${channelName(channel)}`}>
        {trouble && !shelf ? <p className={c.empty}>Couldn&apos;t load the messages. <button type="button" onClick={load}>Try again</button></p>
          : !shelf ? <p className={c.empty}>Loading messages</p> : (
            <ol ref={inner} className={c.messages}>
              {shelf.older ? <li className={c.hint}>Loading earlier messages</li>
                : <li className={c.start}><h2 className="big">{channelName(channel)}</h2><p>{channel.year ? `${channel.week}, ${channel.year}. ` : channel.topic && `${channel.topic}. `}{list.length ? "This is where it starts." : channel.archived ? "Nothing was ever posted here." : "Nobody has posted here yet. Go first."}</p></li>}
              {list.map((m, i) => {
                const prev = list[i - 1], newDay = !prev || day(prev.created_at) !== day(m.created_at), joined = !newDay && m.id !== newAt && follows(prev, m), who = byId.get(m.franchise_id);
                return (
                  <li key={m.id} data-id={m.id} className={`${c.message} ${joined ? c.joined : ""} ${glow === m.id ? c.glow : ""} ${m.chat_reactions.length ? c.hasReactions : ""}`} style={who && paint(who.look)}>
                    {newDay && <p className={c.day}><span>{day(m.created_at)}</span></p>}
                    {m.id === newAt && <p className={c.new} data-new><span>New</span></p>}
                    {m.reply_to && m.reply && !m.deleted_at && (
                      <button type="button" className={c.quoted} onClick={() => onJump(channel.id, m.reply!.id)}><b>{m.reply.author}</b> {gist(m.reply)}</button>
                    )}
                    <div className={c.row}>
                      {joined ? <time className={c.side} dateTime={m.created_at}>{clock(m.created_at).replace(/ [AP]M/, "")}</time> : m.move?.type === "trade" ? <span /> : <Face who={who} name={m.author} />}
                      <div className={c.said}>
                        {!joined && <p className={`${c.by} ${m.move?.type === "trade" ? c.plain : ""}`}><b>{m.move && m.move.type !== "trade" ? m.move.teams[0].name : m.author}</b> <time dateTime={m.created_at}>{clock(m.created_at)}</time>{m.pinned_at && <span>Pinned</span>}</p>}
                        {m.deleted_at ? <p className={c.deleted}>Message deleted</p> : (
                          <>
                            {m.move ? <MoveCard move={m.move} people={people} /> : m.poll ? <PollCard m={m} team={team} people={people} chat={chat} /> : m.body && <Words body={m.body} people={people} me={team} />}
                            {m.image_path && <Picture path={m.image_path} w={m.image_w!} h={m.image_h!} from={m.author} />}
                            {(m.edited_at || (joined && m.pinned_at)) && <small className={c.edited}>{[m.edited_at && "Edited", joined && m.pinned_at && "Pinned"].filter(Boolean).join(", ")}</small>}
                            <Reactions m={m} me={me} people={people} onReact={react(m)} />
                          </>
                        )}
                      </div>
                      {!m.deleted_at && <button type="button" className={c.dots} onClick={() => onMenu(m)} aria-label={`Reply, react and more: ${m.author}, ${gist(m).slice(0, 40)}`}><span aria-hidden>•••</span></button>}
                    </div>
                  </li>
                );
              })}
              {!shelf.newer && mine.map((w) => {
                const who = byId.get(team);
                return (
                  <li key={w.client_id} className={c.message} style={who && paint(who.look)}>
                    <div className={c.row}>
                      <Face who={who} name={who?.name ?? ""} />
                      <div className={c.said}>
                        <p className={c.by}><b>{who?.name}</b> <span className={w.error ? c.failed : ""} role="status">{w.error ? "Not sent" : chat.live === false ? "Waiting for a connection" : "Sending"}</span></p>
                        <div className={c.pending}>
                          {w.body && <Words body={w.body} people={people} me={team} />}
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {w.image?.preview && <img src={w.image.preview} alt="" style={{ width: Math.min(220, w.image.w), aspectRatio: `${w.image.w} / ${w.image.h}` }} />}
                        </div>
                        {w.error && <p className={c.retry}>{w.error} <button type="button" onClick={() => chat.retry(w.client_id)}>Try again</button> <button type="button" onClick={() => chat.drop(w.client_id)}>Remove</button></p>}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
      </div>
      {away && shelf && <button type="button" className={c.latest} onClick={toLatest}>{unread?.unread ? `${unread.unread} new, go to latest` : "Go to latest"}</button>}
      <Composer key={channel.slug} me={me} channel={channel} people={people} reply={reply} editing={editing}
        onCancel={() => { setReply(null); setEditing(null); }}
        onPoll={() => setPolling(true)}
        onEdit={async (m, body) => (await chat.call("chat_edit", { p_id: m.id, p_body: body })).error}
        onSend={(body, image) => {
          chat.post({ channel_id: channel.id, body, reply_to: reply?.id ?? null, image: image && { path: null, w: image.w, h: image.h, preview: image.preview } }, image ? { blob: image.blob, ext: image.ext } : undefined);
          setReply(null);
          toLatest();
        }} />
      {polling && <PollSheet channel={channel} chat={chat} onClose={() => setPolling(false)} onPosted={() => { setPolling(false); toLatest(); }} />}
    </>
  );
}
