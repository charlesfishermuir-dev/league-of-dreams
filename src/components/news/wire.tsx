"use client";

import { useState } from "react";
import type { Trade } from "@/lib/trades";
import c from "./news.module.css";
import { Sides } from "./sides";

type Row = { trade: Trade; date: string };
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Every trade of the season, with a search over players, picks and teams. */
export function TradeWire({ rows }: { rows: Row[] }) {
  const [q, setQ] = useState("");
  const words = plain(q).split(/\s+/).filter(Boolean);
  const shown = rows.filter(({ trade }) => {
    const text = plain(trade.sides.map((s) => `${s.team} ${s.slug} ${s.got.map((a) => `${a.name} ${a.note ?? ""}`).join(" ")}`).join(" "));
    return words.every((w) => text.includes(w));
  });
  return (
    <>
      <div className={c.find}>
        <label htmlFor="find-trade">Find a player, pick or team</label>
        <input id="find-trade" type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
        <p role="status">{words.length ? (shown.length ? `${shown.length} of ${rows.length} trades` : `No trade matches “${q.trim()}”.`) : `${rows.length} trades`}</p>
      </div>
      <ol className={c.wire}>
        {shown.map(({ trade, date }) => <li key={trade.id}><p className={`big ${c.day}`}>{date}</p><Sides trade={trade} /></li>)}
      </ol>
    </>
  );
}
