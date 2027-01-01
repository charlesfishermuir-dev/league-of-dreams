"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import type { Card, Roster } from "@/lib/cards";
import { CardBody, Numbers, type Span } from "./card";
import c from "./manage.module.css";

type Send = (f: FormData) => Promise<void>;
type Item = Card & { owner: { name: string; look: React.CSSProperties; id: number; me: boolean } | null };
type Props = {
  items: Item[]; look: React.CSSProperties; year: number | null; roster: Roster; send: Send | null;
  /** The word on each player's button, what the send button says, and the form field his number goes in. */
  word: string; verb: string; field: string; closed: string;
  queue?: { ids: number[]; change: Send; back: string };
};

export function Picker({ items, look, year, roster, send, word, verb, field, closed, queue }: Props) {
  const [open, setOpen] = useState<number | null>(null), [span, setSpan] = useState<Span>("season"), p = items.find((x) => x.id === open);
  return (
    <div style={look}>
      <div className={c.bar}>
        <h2 className="big">{items.length ? "Players" : "Nobody matches"}</h2>
        <SpanSwitch span={span} set={setSpan} year={year} />
      </div>
      {!items.length && <p className={c.small}>Try part of the last name, or another position.</p>}
      <ul className={c.list}>
        {items.map((x) => (
          <li key={x.id} className={c.card} data-taken={!!x.owner || undefined}>
            <button className={c.chip} onClick={() => setOpen(x.id)} aria-label={x.owner ? `${x.name}, on ${x.owner.name}` : `${word} ${x.name}`}><b className="big">{x.owner ? "" : word}</b></button>
            <CardBody p={x} span={span} note={x.owner && <b className={c.owner} style={x.owner.look}>{x.owner.name}</b>} />
          </li>
        ))}
      </ul>
      {p && <Sheet key={p.id} p={p} look={look} year={year} roster={roster} send={send} verb={verb} field={field} closed={closed} queue={queue} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function SpanSwitch({ span, set, year }: { span: Span; set: (s: Span) => void; year: number | null }) {
  return (
    <div role="group" aria-label="Which stats to show" className={c.span}>
      <button type="button" aria-pressed={span === "season"} onClick={() => set("season")}>{year ?? "Season"}</button>
      <button type="button" aria-pressed={span === "form"} onClick={() => set("form")}>Last 15 days</button>
    </div>
  );
}

export function Send({ children, disabled }: { children: React.ReactNode; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return <button className={c.go} disabled={pending || disabled}>{pending ? "Sending" : children}</button>;
}

function Sheet({ p, look, year, roster, send, verb, field, closed, queue, onClose }: Omit<Props, "items" | "word"> & { p: Item; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), [drop, setDrop] = useState(""), full = roster.used >= roster.max;
  useEffect(() => { box.current?.showModal(); }, []);
  // A player in an IL slot takes up no room, so letting him go makes none.
  const frees = roster.cards.some((x) => String(x.id) === drop && !x.inIl);
  return (
    <dialog ref={box} className={c.sheet} style={look} onClose={onClose} onClick={(e) => e.target === box.current && box.current.close()} aria-labelledby="who">
      <header>
        <h2 id="who" className="big">{p.name}</h2><button onClick={() => box.current?.close()}>Close</button>
        <p>{p.club} {p.pos}{p.minors && ", in the minors"}{p.il && ", on the injured list"}{p.rank && `. ${p.rank}`}{p.expected && `. ${p.expected}`}</p>
      </header>
      <dl className={c.two}><dt>{year ?? "Season"}</dt><dd><Numbers p={p} span="season" /></dd><dt>Last 15 days</dt><dd><Numbers p={p} span="form" /></dd></dl>
      {queue && !p.owner && (
        <form action={queue.change} className={c.act}>
          {queue.ids.map((id) => <input key={id} type="hidden" name="queue" value={id} />)}
          <input type="hidden" name="back" value={queue.back} />
          {queue.ids.includes(p.id) ? <button className={c.plain} name="op" value={`remove:${p.id}`}>Take him off my queue</button> : <button className={send ? c.plain : c.go} name="op" value={`add:${p.id}`}>Add to my queue</button>}
        </form>
      )}
      {p.owner ? <p className={c.act}>{p.owner.me ? "He's already on your team." : <>He&apos;s on {p.owner.name}. <Link href={`/trades?with=${p.owner.id}`}>Offer a trade</Link></>}</p> : send ? (
        <form action={send} className={c.act}>
          <input type="hidden" name={field} value={p.id} /><input type="hidden" name="drop" value={drop} />
          {full ? <p><b>Your roster is full, {roster.used} of {roster.max}.</b> Choose who goes.</p> : <p>You have {roster.used} of {roster.max} roster spots filled, so nobody has to go.</p>}
          <details open={full}>
            <summary>{full ? "Who goes" : "Drop someone anyway"}</summary>
            <ul className={c.list}>
              {roster.cards.map((x) => (
                <li key={x.id} className={c.card} data-on={drop === String(x.id) || undefined}>
                  <button type="button" className={c.chip} aria-pressed={drop === String(x.id)} aria-label={`Drop ${x.name}`} onClick={() => setDrop(drop === String(x.id) ? "" : String(x.id))}><b className="big">Drop</b></button>
                  <CardBody p={x} note={x.inIl && <small>In an IL slot, so he frees no room</small>} />
                </li>
              ))}
            </ul>
          </details>
          <div className={c.foot}><Send disabled={full && !frees}>{verb} {p.name}{drop && `, drop ${roster.cards.find((x) => String(x.id) === drop)!.name}`}</Send></div>
        </form>
      ) : closed && <p className={c.act}>{closed}</p>}
      <p className={c.act}><Link href={p.href} prefetch={false}>See his full page</Link></p>
    </dialog>
  );
}
