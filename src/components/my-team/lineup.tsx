/* eslint-disable @next/next/no-img-element -- player photos come from Fantrax's server, already sized */
"use client";

import Link from "next/link";
import { startTransition, useEffect, useOptimistic, useRef, useState } from "react";
import { apply, choices, fill, problems, resting, takers, type Change, type Choice, type Places } from "@/lib/lineup";
import type { Row } from "@/lib/my-team";
import c from "./my-team.module.css";

type Props = {
  day: string; label: string; past: boolean; quiet: string | null; rows: Row[]; places: Places; look: React.CSSProperties; editable: boolean; closed: boolean; canDrop: boolean;
  statYear: number | null; formEnd: string | null; said: { done?: string; error?: string };
  move: (day: string, slots: Record<string, string>) => Promise<{ error?: string }>; drop: (f: FormData) => Promise<void>; score: string | null; children: React.ReactNode;
};
type Said = { text: string; bad?: boolean; undo?: Change };
type Pick = { id: number } | { slot: string };
const HIT = ["R", "HR", "RBI", "SB", "AVG", "OPS"], PIT = ["W", "L", "SV", "K", "ERA", "WHIP"];
const PLACE: Record<string, string> = { BN: "the bench", IL: "the injured list" };
const COUNT = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const last = (name: string) => name.replace(/ (Jr\.|Sr\.|II|III|IV)$/, "").split(" ").slice(1).join(" ") || name;

export function Lineup({ day, label, past, quiet, rows: saved, places, look, editable, closed, canDrop, statYear, formEnd, said: first, move, drop, score, children }: Props) {
  const [rows, change] = useOptimistic(saved, (r: Row[], x: Change) => apply(r, x));
  const [said, say] = useState<Said | null>(first.error ? { text: first.error, bad: true } : first.done ? { text: first.done } : null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [span, setSpan] = useState<"form" | "season">("form");
  const order = Object.keys(places), byId = new Map(rows.map((r) => [r.id, r]));
  const todo = editable ? problems(rows, places) : [];
  const starters = order.filter((s) => !resting(s)).flatMap((slot) => {
    const here = rows.filter((r) => r.slot === slot);
    return [...here.map((row) => ({ slot, row })), ...Array.from({ length: Math.max(0, (places[slot] ?? 0) - here.length) }, () => ({ slot, row: null as Row | null }))];
  });
  const open = starters.filter((s) => !s.row).length, playing = starters.filter((s) => s.row && s.row.plays !== "no").length;
  const filled = editable && open ? fill(rows, places) : {}, canFill = Object.keys(filled).length;

  /** Shows the move at once and saves it. If the database says no, everything goes back to how it was. */
  const save = (x: Change, text: string, undo = true) => {
    const back: Change = Object.fromEntries(Object.keys(x).map((id) => [id, byId.get(Number(id))!.slot]));
    setPick(null);
    say(null);
    startTransition(async () => {
      change(x);
      const r = await move(day, x).catch(() => ({ error: "That didn't save. Check your connection and try again." }));
      startTransition(() => say(r.error ? { text: r.error, bad: true } : { text, undo: undo ? back : undefined }));
    });
  };
  const tell = (x: Change) => {
    const parts = Object.entries(x).sort((a, b) => Number(resting(a[1])) - Number(resting(b[1]))).map(([id, slot]) => `${last(byId.get(Number(id))!.name)} to ${PLACE[slot] ?? slot}`);
    return `Saved. ${parts.join(", ")}.`;
  };
  const list = (r: Row) => <Player key={r.id} r={r} span={span} onPick={editable && !r.locked ? () => setPick({ id: r.id }) : undefined} locked={editable && r.locked} />;
  const bench = rows.filter((r) => r.slot === "BN"), hurt = rows.filter((r) => r.slot === "IL");
  const headline = quiet ?? (past ? "Final lineup" : todo.length && canFill < 4 ? `${COUNT[todo.length] ?? todo.length} ${todo.length === 1 ? "spot" : "spots"} to fix` : open && rows.length ? `${open} open ${open === 1 ? "spot" : "spots"}` : editable ? "Lineup is set" : `${playing} playing ${label}`);

  return (
    <div style={look} data-quiet={!!quiet || undefined}>
      <section className={c.top}>
        <h1 className="big">{rows.length ? headline : "No players yet"}</h1>
        {closed && !past && <p>Lineups are closed. The commissioner opens them before the season.</p>}
        {!closed && !past && rows.length > 0 && !quiet && <p>{playing} of your {starters.length} starting spots {playing === 1 ? "has" : "have"} someone expected to play {label}.{editable && open > 0 && !canFill && " Nobody on your bench can fill what's open."}</p>}
        {score && <p><a href="#week">{score}</a></p>}
        {todo.length > 0 && canFill < 4 && (
          <ul>
            {todo.slice(0, 5).map((t) => {
              const who = t.who ? byId.get(t.who)! : null, fix = byId.get(t.fix)!;
              const x: Change = { ...(who && { [who.id]: "BN" }), [fix.id]: t.slot };
              return (
                <li key={`${t.slot}${t.fix}`}>
                  <span><b>{who ? who.name : `${t.slot} is open`}</b>{who && <> {trouble(who)}</>}. {fix.name} {fix.plays === "yes" ? "is starting" : "has a game"}.</span>
                  <button onClick={() => save(x, tell(x))}>{who ? "Swap in" : "Put in"} {last(fix.name)}</button>
                </li>
              );
            })}
          </ul>
        )}
        {canFill > 1 && <button className={c.fill} onClick={() => save(filled, `Saved. Filled ${canFill} spots.`)}>Fill {canFill} open spots for me</button>}
      </section>

      {children}

      <div className={c.bar}>
        <h2 className="big">Starting</h2>
        <div role="group" aria-label="Which stats to show">
          <button aria-pressed={span === "form"} onClick={() => setSpan("form")}>Last 15 days</button>
          <button aria-pressed={span === "season"} onClick={() => setSpan("season")}>{statYear ?? "Season"}</button>
        </div>
      </div>
      {span === "form" && formEnd && <p className={c.small}>The last 15 days of the {statYear} season, through {formEnd}.</p>}
      <ul className={c.list}>
        {starters.map(({ slot, row }, i) => row ? list(row) : (
          <li key={`open${slot}${i}`} className={c.row} data-open>
            {editable ? <button className={c.slot} aria-label={`Fill the open ${slot} spot`} onClick={() => setPick({ slot })}><b className="big">{slot}</b></button> : <span className={c.slot}><b className="big">{slot}</b></span>}
            <span className={c.who}><strong>Open spot</strong></span>
          </li>
        ))}
      </ul>
      {bench.length > 0 && <><div className={c.bar}><h2 className="big">Bench</h2></div><ul className={c.list}>{bench.map(list)}</ul></>}
      {hurt.length > 0 && <><div className={c.bar}><h2 className="big">Injured list</h2></div><ul className={c.list}>{hurt.map(list)}</ul></>}
      {editable && <p className={c.small}>Every change saves right away. A lineup stays in place on later days, except days you&apos;ve already set on their own.</p>}

      {said && (
        <div className={c.said} data-bad={said.bad || undefined}>
          <p role={said.bad ? "alert" : "status"}>{said.text}</p>
          {said.undo && <button onClick={() => save(said.undo!, "Undone.", false)}>Undo</button>}
          <button onClick={() => say(null)} aria-label="Close this message">Close</button>
        </div>
      )}
      {pick && <Sheet pick={pick} rows={rows} places={places} span={span} look={look} canDrop={canDrop} drop={drop} onClose={() => setPick(null)} onMove={(x) => save(x, tell(x))} />}
    </div>
  );
}

const trouble = (r: Row) => (r.il ? "is on the injured list" : r.minors ? "is in the minors" : r.warn === "Not starting" ? "isn't starting" : r.warn === "Not pitching" ? "isn't pitching" : r.game === "Postponed" ? "has a postponed game" : "has no game");

/** His name, his game and his numbers. With `onPick` the whole row is one big button; without it his name links to his page. */
function Player({ r, span, onPick, locked }: { r: Row; span: "form" | "season"; onPick?: () => void; locked: boolean }) {
  return (
    <li className={c.row} data-off={r.plays === "no" || undefined}>
      {onPick ? <button className={c.slot} onClick={onPick} aria-label={`Move ${r.name}, now at ${r.slot}`}><b className="big">{r.slot}</b></button> : <span className={c.slot}><b className="big">{r.slot}</b>{locked && <small>Locked</small>}</span>}
      <Face r={r} />
      <span className={c.who}>
        {onPick ? <strong>{r.name}</strong> : <Link href={r.href} prefetch={false}><strong>{r.name}</strong></Link>}
        <small>{r.club} {r.pos}</small>
      </span>
      <Today r={r} loud={!resting(r.slot)} />
      <Stats r={r} span={span} />
    </li>
  );
}

const Face = ({ r }: { r: Row }) => <span className={c.face} aria-hidden>{r.photo ? <img src={r.photo} alt="" width={96} height={96} loading="lazy" /> : <i className="big">{r.pos.split("/")[0]}</i>}</span>;

/** `loud` puts a warning in a white tag. On the bench and the injured list it's only worth a word. */
function Today({ r, loud = true }: { r: Row; loud?: boolean }) {
  const note = r.note || (loud || r.slot === "IL" ? "" : r.warn);
  return (
    <span className={c.now}>
      {loud && r.warn && <b className={c.warn}>{r.warn}</b>}
      <span>{r.live && <b className={c.live}>Live </b>}{r.game}{note && <b>, {note.toLowerCase()}</b>}</span>
      {r.did && <b className={c.did}>{r.did}</b>}
    </span>
  );
}

function Stats({ r, span }: { r: Row; span: "form" | "season" }) {
  const v = r[span], keys = r.pit ? PIT : HIT;
  if (!v) return <span className={c.none}>{span === "form" ? "Didn't play in the last 15 days" : "No MLB stats"}</span>;
  return <span className={c.stats}>{keys.map((k, i) => <span key={k}><b>{v[i]}</b> <small>{k}</small></span>)}</span>;
}

/** Slides up from the bottom on a phone: who can trade places with him, or who can take an open spot. */
function Sheet({ pick, rows, places, span, look, canDrop, drop, onClose, onMove }: { pick: Pick; rows: Row[]; places: Places; span: "form" | "season"; look: React.CSSProperties; canDrop: boolean; drop: (f: FormData) => Promise<void>; onClose: () => void; onMove: (x: Change) => void }) {
  const box = useRef<HTMLDialogElement>(null), [sure, setSure] = useState(false);
  useEffect(() => { box.current?.showModal(); }, []);
  const me = "id" in pick ? rows.find((r) => r.id === pick.id) ?? null : null, slot = "slot" in pick ? pick.slot : "";
  const all: Choice[] = me ? choices(rows, places, me.id) : takers(rows, slot).map((r) => ({ to: slot, other: null, change: { [r.id]: slot } }));
  const starting = me && !resting(me.slot);
  const option = (x: Choice) => {
    const r = rows.find((o) => o.id === (x.other ?? (me ? 0 : Number(Object.keys(x.change)[0]))));
    // For a starter going to the bench the spot that matters is the one his replacement takes.
    const tag = r && x.other && x.to === "BN" ? r.slot : x.to;
    return (
      <li key={`${x.to}${x.other ?? Object.keys(x.change)[0]}`} className={c.row} data-off={r?.plays === "no" || undefined}>
        <button className={c.slot} onClick={() => onMove(x.change)} aria-label={r ? `${me ? "Swap with" : "Put in"} ${r.name}` : `Move to ${PLACE[x.to] ?? `the open ${x.to} spot`}`}><b className="big">{tag}</b></button>
        {r ? <><Face r={r} /><span className={c.who}><strong>{r.name}</strong><small>{r.club} {r.pos}</small></span><Today r={r} /><Stats r={r} span={span} /></>
          : <span className={c.who}><strong>{x.to === "BN" ? "Send to the bench" : x.to === "IL" ? "Send to the injured list" : `Take the open ${x.to} spot`}</strong></span>}
      </li>
    );
  };
  const groups = me ? [
    { title: "Open spots", list: all.filter((x) => !x.other && !resting(x.to)) },
    { title: starting ? `Bench players who can take ${me.slot}` : "Swap with a starter", list: all.filter((x) => x.other && (starting ? x.to === "BN" : true)) },
    { title: "Trade spots with a starter", list: starting ? all.filter((x) => x.other && x.to !== "BN") : [] },
    { title: "Or", list: all.filter((x) => !x.other && resting(x.to)) },
  ] : [{ title: "", list: all }];

  return (
    <dialog ref={box} className={c.sheet} style={look} onClose={onClose} onClick={(e) => e.target === box.current && box.current.close()} aria-labelledby="sheet-title">
      <div className={c.inside}>
        <header>
          <h2 id="sheet-title" className="big">{me ? me.name : `Who plays ${slot}?`}</h2>
          <button onClick={() => box.current?.close()}>Close</button>
          {me && <Today r={me} />}
          {me && <Stats r={me} span={span} />}
        </header>
        {!all.length && <p className={c.small}>{me ? "He has nowhere else to go right now." : "Nobody on your bench can play there."}</p>}
        {groups.map((g) => g.list.length > 0 && <section key={g.title}>{g.title && <h3>{g.title}</h3>}<ul className={c.list}>{g.list.map(option)}</ul></section>)}
        {me && (
          <footer>
            <Link href={me.href} prefetch={false}>See his full page</Link>
            {canDrop && !sure && <button onClick={() => setSure(true)}>Drop him</button>}
            {canDrop && sure && (
              <form action={drop}>
                <input type="hidden" name="player" value={me.id} />
                <p>Drop {me.name}? Any team can pick him up right away. If his game has started, today&apos;s stats still count for you.</p>
                <button className={c.sure}>Yes, drop him</button><button type="button" onClick={() => setSure(false)}>Keep him</button>
              </form>
            )}
          </footer>
        )}
      </div>
    </dialog>
  );
}
