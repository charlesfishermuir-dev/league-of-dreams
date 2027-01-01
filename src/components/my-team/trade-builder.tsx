"use client";

import { useState } from "react";
import type { Card, Roster } from "@/lib/cards";
import { CardBody, type Span } from "./card";
import { Send, SpanSwitch } from "./picker";
import c from "./manage.module.css";

export type PickLine = { id: number; label: string };
export type TradeSide = { name: string; look: React.CSSProperties; roster: Roster; picks: PickLine[] };
const flip = (s: Set<number>, id: number) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; };
const NONE = new Set<number>();
/** Names in a sentence that ends right after them: "Bobby Witt Jr." already has its period. */
const listed = (names: string[]) => (names.join(", ") || "nothing yet").replace(/\.?$/, ".");

/** Build an offer: tap what each side gives. The bar at the bottom always says what the deal is. */
export function TradeBuilder({ me, them, partner, year, send, block, want }: { me: TradeSide; them: TradeSide; partner: number; year: number | null; /** Who's on either team's trade block. */ block: number[]; /** Someone already picked out from their block. */ want?: number; send: (f: FormData) => Promise<void> }) {
  const [side, setSide] = useState(0), [span, setSpan] = useState<Span>("season"), [drops, setDrops] = useState(NONE);
  const [men, setMen] = useState([NONE, want ? new Set([want]) : NONE]), [picks, setPicks] = useState([NONE, NONE]);
  const both = [me, them], s = both[side], put = <T,>(a: T[], i: number, v: T) => a.map((x, n) => (n === i ? v : x));
  const said = (i: number) => [...both[i].roster.cards.filter((p) => men[i].has(p.id)).map((p) => p.name), ...both[i].picks.filter((p) => picks[i].has(p.id)).map((p) => p.label)];
  const active = (list: Card[], on: Set<number>) => list.filter((p) => on.has(p.id) && !p.inIl).length;
  const over = me.roster.used - active(me.roster.cards, men[0]) + active(them.roster.cards, men[1]) - active(me.roster.cards, drops) - me.roster.max;
  const give = said(0), get = said(1), ready = give.length > 0 && get.length > 0;

  return (
    <form action={send}>
      <input type="hidden" name="partner" value={partner} />
      {[["give", men[0]], ["get", men[1]], ["give_pick", picks[0]], ["get_pick", picks[1]], ["drop", drops]].flatMap(([name, ids]) => [...(ids as Set<number>)].map((id) => <input key={`${name}${id}`} type="hidden" name={name as string} value={id} />))}
      <div className={c.sides} role="group" aria-label="Whose players to show">
        {both.map((x, i) => <button type="button" key={x.name} style={x.look} aria-pressed={side === i} onClick={() => setSide(i)}><b className="big">{i ? x.name : "You"}</b><span>{i ? "Gives" : "Give"} {men[i].size + picks[i].size || "nothing yet"}</span></button>)}
      </div>
      <div style={s.look}>
        <div className={c.bar}><h2 className="big">{side ? "You get" : "You give"}</h2><SpanSwitch span={span} set={setSpan} year={year} /></div>
        <ul className={c.list}>
          {s.roster.cards.map((p) => (
            <li key={p.id} className={c.card} data-on={men[side].has(p.id) || undefined}>
              <button type="button" className={c.chip} aria-pressed={men[side].has(p.id)} aria-label={`${side ? "Get" : "Give"} ${p.name}`} onClick={() => { setMen(put(men, side, flip(men[side], p.id))); if (!side) setDrops((d) => (d.has(p.id) ? flip(d, p.id) : d)); }}><b className="big">{side ? "Get" : "Give"}</b></button>
              <CardBody p={p} span={span} note={block.includes(p.id) && <small>On the trade block</small>} />
            </li>
          ))}
        </ul>
        {s.picks.length > 0 && <><div className={c.bar}><h2 className="big">Draft picks</h2></div>
          <div className={c.picks}>{s.picks.map((p) => <button type="button" key={p.id} aria-pressed={picks[side].has(p.id)} onClick={() => setPicks(put(picks, side, flip(picks[side], p.id)))}>{p.label}</button>)}</div></>}
      </div>
      {ready && (over > 0 || drops.size > 0) && <Drops cards={me.roster.cards.filter((p) => !men[0].has(p.id))} on={drops} set={setDrops} over={over} look={me.look} />}
      {ready && <label className={c.note}>Message (you can leave it empty)<small>Only the other team sees it, and the commissioner if they say yes.</small><textarea name="note" maxLength={500} rows={2} /></label>}
      <div className={c.dock}>
        <p><b>You give</b> {listed(give)} <b>You get</b> {listed(get)}</p>
        <Send disabled={!ready || over > 0}>{over > 0 && ready ? `Drop ${over} first` : "Send offer"}</Send>
      </div>
    </form>
  );
}

export function Drops({ cards, on, set, over, look }: { cards: Card[]; on: Set<number>; set: (s: Set<number>) => void; over: number; look: React.CSSProperties }) {
  return (
    <section style={look}>
      <div className={c.bar}><h2 className="big">Who you&apos;d drop</h2></div>
      <p className={c.small}>{over > 0 ? `This trade puts you ${over} over the roster limit. Choose ${over} more to drop. They only go if the trade goes through.` : "That makes room. They only go if the trade goes through."}</p>
      <ul className={c.list}>
        {cards.map((p) => (
          <li key={p.id} className={c.card} data-on={on.has(p.id) || undefined}>
            <button type="button" className={c.chip} aria-pressed={on.has(p.id)} aria-label={`Drop ${p.name}`} onClick={() => set(flip(on, p.id))}><b className="big">Drop</b></button>
            <CardBody p={p} note={p.inIl && <small>In an IL slot, so he frees no room</small>} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Yes or no to someone's offer. If saying yes would overfill the roster, it asks who goes first. */
export function Answer({ trade, name, cards, over: start, look, send }: { trade: number; name: string; cards: Card[]; over: number; look: React.CSSProperties; send: (f: FormData) => Promise<void> }) {
  const [on, set] = useState(NONE), [choosing, choose] = useState(false), over = start - cards.filter((p) => on.has(p.id) && !p.inIl).length;
  return (
    <form action={send} className={c.answer}>
      <input type="hidden" name="trade" value={trade} />{[...on].map((id) => <input key={id} type="hidden" name="drop" value={id} />)}
      {choosing && <Drops cards={cards} on={on} set={set} over={over} look={look} />}
      <div>
        {over > 0 && !choosing ? <button type="button" className={c.go} onClick={() => choose(true)}>Accept, and choose {over} to drop</button> : <button name="answer" value="accept" className={c.go} disabled={over > 0}>{over > 0 ? `Choose ${over} more to drop` : "Accept"}</button>}
        <button name="answer" value="reject" className={c.plain} aria-label={`Turn down ${name}'s offer`}>Turn it down</button>
      </div>
    </form>
  );
}
