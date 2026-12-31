"use client";

import { useState } from "react";
import type { Card } from "@/lib/cards";
import { CardBody } from "./card";
import { Send } from "./picker";
import c from "./manage.module.css";

/** Your own trade block: tap who you'd trade, say what you want, save it all at once. */
export function MyBlock({ cards, on: saved, wants, look, send }: { cards: Card[]; on: number[]; wants: string; look: React.CSSProperties; send: (f: FormData) => Promise<void> }) {
  const [on, setOn] = useState(() => new Set(saved));
  const flip = (id: number) => { const n = new Set(on); if (!n.delete(id)) n.add(id); setOn(n); };
  return (
    <form action={send} style={look}>
      {[...on].map((id) => <input key={id} type="hidden" name="block" value={id} />)}
      <label className={c.note}>What you&apos;re looking for (you can leave it empty)<input name="wants" maxLength={140} defaultValue={wants} autoComplete="off" /></label>
      <p className={c.small}>Tap the players you&apos;d trade. The other managers see them here. Someone you drop or trade comes off by himself.</p>
      <ul className={c.list}>
        {cards.map((p) => (
          <li key={p.id} className={c.card} data-on={on.has(p.id) || undefined}>
            <button type="button" className={c.chip} aria-pressed={on.has(p.id)} aria-label={`${p.name} is on the block`} onClick={() => flip(p.id)}><b className="big">{on.has(p.id) ? "On" : "Add"}</b></button>
            <CardBody p={p} />
          </li>
        ))}
      </ul>
      <div className={c.answer}><div><Send>{on.size ? `Save, with ${on.size} on the block` : "Save with nobody on it"}</Send></div></div>
    </form>
  );
}
