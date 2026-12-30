"use client";

import { useState } from "react";
import type { Card } from "@/lib/cards";
import { CardBody, type Span } from "./card";
import { Send, SpanSwitch } from "./picker";
import c from "./manage.module.css";

/** The keeper list: tap a player to keep him or let him go. The count on top changes as you tap; nothing counts until it's saved. */
export function KeeperList({ cards, kept, max, year, closed, saved, look, send, children }: { cards: Card[]; kept: number[]; max: number; year: number | null; closed: boolean; saved: boolean; look: React.CSSProperties; send: (f: FormData) => Promise<void>; children: React.ReactNode }) {
  const [keep, setKeep] = useState(() => new Set(kept)), [span, setSpan] = useState<Span>("season"), full = keep.size >= max;
  const changed = keep.size !== kept.length || kept.some((id) => !keep.has(id));
  const flip = (id: number) => setKeep((k) => { const n = new Set(k); if (!n.delete(id) && n.size < max) n.add(id); return n; });
  const group = (title: string, list: Card[], first = false) => list.length > 0 && (
    <>
      <div className={c.bar}><h2 className="big">{title}</h2>{first && <SpanSwitch span={span} set={setSpan} year={year} />}</div>
      <ul className={c.list}>
        {list.map((p) => (
          <li key={p.id} className={c.card} data-on={keep.has(p.id) || undefined} data-dim={!keep.has(p.id) || undefined}>
            {closed ? <span className={c.chip}><b className="big">{keep.has(p.id) ? "Kept" : ""}</b></span>
              : <button type="button" className={c.chip} aria-pressed={keep.has(p.id)} aria-label={`Keep ${p.name}`} disabled={full && !keep.has(p.id)} onClick={() => flip(p.id)}><b className="big">Keep</b></button>}
            <CardBody p={p} span={span} />
          </li>
        ))}
      </ul>
    </>
  );
  return (
    <form action={send} style={look}>
      {[...keep].map((id) => <input key={id} type="hidden" name="keep" value={id} />)}
      <section className={c.top}><h1 className="big" aria-live="polite">{keep.size} of {max} keepers</h1>{children}</section>
      {group("Hitters", cards.filter((p) => !p.pit), true)}
      {group("Pitchers", cards.filter((p) => p.pit))}
      {!closed && (changed || !saved) && <div className={c.dock}><p>{changed ? (full ? `That's all ${max}. Not saved yet.` : "Not saved yet.") : "You haven't saved a list yet."}</p><Send>Save {keep.size} keepers</Send></div>}
    </form>
  );
}
