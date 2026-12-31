"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { db } from "@/lib/chat/live";
import { gif, isJumbo, pieces } from "@/lib/chat/text";
import type { Message, Move, Moved, Person, Poll } from "@/lib/chat/types";
import { playerHref } from "@/lib/player-href";
import { initials, paint } from "@/lib/teams";
import c from "./chat.module.css";

export function Face({ who, name }: { who?: Person; name: string }) {
  return (
    <span className={c.face} style={who && paint(who.look)} aria-hidden>
      {who?.look.logo ? <Image src={who.look.logo} alt="" width={88} height={88} sizes="44px" /> : <i className="big">{initials(who?.team ?? name)}</i>}
    </span>
  );
}

export const clock = (at: string | number) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
export function day(at: string | number) {
  const d = new Date(at), now = new Date(), gap = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  return gap === 0 ? "Today" : gap === 1 ? "Yesterday" : d.toLocaleDateString("en-US", { weekday: gap < 7 ? "long" : undefined, month: "long", day: "numeric", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

/** What a message says in a few words, for reply lines, search and pins. */
export const gist = (m: { body: string; image_path: string | null; deleted_at?: string | null; poll?: Poll | null }) => (m.deleted_at ? "Message deleted" : (m.poll ? `Poll: ${m.body}` : m.body) || (m.image_path ? "Picture" : ""));

/** A message's words. Links open safely in a new tab, and only plain web addresses become links. */
export function Words({ body, people, me }: { body: string; people: Person[]; me: number }) {
  const list = pieces(body, people), picture = list.find((p) => p.kind === "link" && gif(p.href!));
  const only = picture && list.every((p) => p === picture || !p.text.trim());
  return (
    <>
      {!only && (
        <p className={`${c.words} ${isJumbo(body) ? c.jumbo : ""}`}>
          {list.map((p, i) => p.kind === "link" ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer nofollow ugc">{p.text}</a>
            : p.kind === "mention" ? <b key={i} className={p.id === me ? c.meTag : c.tag}>{p.text}</b> : p.text)}
        </p>
      )}
      {picture && <Gif href={picture.href!} label={picture.text} />}
    </>
  );
}

function Gif({ href, label }: { href: string; label: string }) {
  const found = gif(href)!;
  const [src, setSrc] = useState("src" in found ? found.src : null), [bad, setBad] = useState(false), [still, setStill] = useState(false);
  useEffect(() => { setStill(matchMedia("(prefers-reduced-motion: reduce)").matches); }, []);
  useEffect(() => {
    if (src) return;
    let on = true;
    fetch(`/api/chat/gif?url=${encodeURIComponent(href)}`).then((r) => r.json()).then((d) => { if (on) { if (d.src) setSrc(d.src); else setBad(true); } }).catch(() => on && setBad(true));
    return () => { on = false; };
  }, [href, src]);
  if (bad) return <p className={c.words}><a href={href} target="_blank" rel="noopener noreferrer nofollow ugc">{label}</a></p>;
  return (
    <div className={c.gif}>
      {still ? <button type="button" onClick={() => setStill(false)}>Play GIF</button>
        // eslint-disable-next-line @next/next/no-img-element
        : src && <img src={src} alt="GIF" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} />}
    </div>
  );
}

const Players = ({ list }: { list: Moved[] }) => (
  <ul>{list.map((p) => <li key={p.id ?? p.name}>{p.id ? <Link href={playerHref(p.id, p.name)}>{p.name}</Link> : <b>{p.name}</b>}{p.note && <small> {p.note}</small>}</li>)}</ul>
);

/** A move that posted itself: a trade is each team's color with what it gets, a pickup is a line or two. */
export function MoveCard({ move, people }: { move: Move; people: Person[] }) {
  const look = (id: number) => { const who = people.find((p) => p.id === id); return who && paint(who.look); };
  if (move.type !== "trade") return (
    <div className={c.pickup}>
      {move.teams.map((t) => [["Added", t.in], ["Dropped", t.out]].map(([word, list]) => (list as Moved[]).length > 0 && <div key={word as string}><span>{word as string}</span><Players list={list as Moved[]} /></div>))}
    </div>
  );
  return (
    <div className={c.trade}>
      {move.teams.map((t) => (
        <section key={t.id} style={look(t.id)}>
          <h3 className="big">{t.name}</h3>
          {t.in.length > 0 && <><p>Gets</p><Players list={t.in} /></>}
          {t.out.length > 0 && <><p>Drops</p><Players list={t.out} /></>}
        </section>
      ))}
    </div>
  );
}

// Pictures are private, so each needs a link that works for an hour. Links are asked for in groups and reused.
const links = new Map<string, { url: string; until: number }>();
let asked: { path: string; done: (url: string | null) => void }[] = [];
function linkFor(path: string, fresh = false): Promise<string | null> {
  const have = links.get(path);
  if (have && !fresh && have.until > Date.now()) return Promise.resolve(have.url);
  return new Promise((done) => {
    asked.push({ path, done });
    if (asked.length > 1) return;
    setTimeout(async () => {
      const group = asked;
      asked = [];
      const { data } = await db().storage.from("chat").createSignedUrls([...new Set(group.map((g) => g.path))], 3600);
      for (const d of data ?? []) if (d.path && d.signedUrl) links.set(d.path, { url: d.signedUrl, until: Date.now() + 3_300_000 });
      group.forEach((g) => g.done(data?.find((d) => d.path === g.path)?.signedUrl || null));
    }, 30);
  });
}

export function Picture({ path, w, h, from }: { path: string; w: number; h: number; from: string }) {
  const [url, setUrl] = useState<string | null>(null), [bad, setBad] = useState(false), tries = useRef(0), box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let on = true;
    void linkFor(path).then((u) => { if (on) { if (u) setUrl(u); else setBad(true); } });
    return () => { on = false; };
  }, [path]);
  const again = () => { if (tries.current++) return setBad(true); void linkFor(path, true).then((u) => (u ? setUrl(u) : setBad(true))); };
  const k = Math.min(1, 340 / w, 320 / h);
  return (
    <>
      <button type="button" className={c.picture} style={{ width: Math.round(w * k), aspectRatio: `${w} / ${h}` }} onClick={() => box.current?.showModal()} aria-label={`Picture from ${from}. Open it larger`}>
        {bad ? <span>Picture unavailable</span>
          // eslint-disable-next-line @next/next/no-img-element
          : url && <img src={url} alt="" loading="lazy" onError={again} />}
      </button>
      <dialog ref={box} className={c.viewer} aria-label={`Picture from ${from}`} onClick={() => box.current?.close()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url && <img src={url} alt={`Picture from ${from}`} />}
        <button type="button">Close</button>
      </dialog>
    </>
  );
}

/** Each emoji once, with how many people picked it. Yours are outlined. */
export function Reactions({ m, me, people, onReact }: { m: Message; me: string; people: Person[]; onReact: (emoji: string, on: boolean) => void }) {
  if (!m.chat_reactions.length) return null;
  const by = new Map<string, Message["chat_reactions"]>();
  for (const r of m.chat_reactions) by.set(r.emoji, [...(by.get(r.emoji) ?? []), r]);
  return (
    <ul className={c.reactions}>
      {[...by].map(([emoji, rs]) => {
        const mine = rs.some((r) => r.user_id === me), names = rs.map((r) => people.find((p) => p.id === r.franchise_id)?.name ?? "Someone").join(", ");
        return <li key={emoji}><button type="button" aria-pressed={mine} title={names} aria-label={`${emoji} from ${names}`} onClick={() => onReact(emoji, !mine)}>{emoji} <b>{rs.length}</b></button></li>;
      })}
    </ul>
  );
}
