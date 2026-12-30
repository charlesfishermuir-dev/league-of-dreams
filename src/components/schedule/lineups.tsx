"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Slip, View } from "@/lib/matchday";
import c from "./match.module.css";

type Props = { views: View[]; open: string; started: boolean; names: string[]; looks: React.CSSProperties[]; categories: string[] };

export function Lineups({ views, open, started, names, looks, categories }: Props) {
  const [key, setKey] = useState(open), v = views.find((x) => x.key === key) ?? views[0], week = v.key === "week";
  const tabs = useRef<HTMLDivElement>(null), played = v.sides.some((s) => s.ab || s.outs);
  // On a phone the day being shown can be off to the side.
  useEffect(() => { const row = tabs.current, on = row?.querySelector<HTMLElement>("[aria-pressed=true]"); if (row && on) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2; }, [key]);
  const block = (title: string, rows: View["hit"], cats: string[]) => rows.length > 0 && (
    <section aria-label={title}>
      <h2 className={`big ${c.h2}`}>{title}</h2>
      {!week && played && <div className={c.sum}>
        {cats.map((k) => {
          const i = categories.indexOf(k), won = v.best[i];
          return (
            <div key={k} style={won ? looks[won === "away" ? 0 : 1] : undefined}>
              <span className={won === "away" ? c.won : ""}><span className="sr-only">{names[0]} </span>{v.sides[0].totals[i]}</span><b>{k}</b><span className={won === "home" ? c.won : ""}><span className="sr-only">{names[1]} </span>{v.sides[1].totals[i]}</span>
            </div>
          );
        })}
      </div>}
      <ul className={c.rows} data-week={week || undefined}>
        {rows.map((r, i) => <li key={i}><Man s={r.pair[0]} week={week} />{!week && <b className={`big ${c.slot}`}>{r.slot}</b>}<Man s={r.pair[1]} week={week} right /></li>)}
      </ul>
    </section>
  );
  const sat = Array.from({ length: Math.max(...v.sides.map((s) => s.bench.length)) }, (_, i) => v.sides.map((s) => s.bench[i] ?? null));

  return (
    <>
      <div ref={tabs} className={c.tabs} role="group" aria-label="Day">
        {views.filter((x) => started || x.key !== "week").map((x) => <button key={x.key} aria-pressed={x === v} onClick={() => setKey(x.key)}>{x.label}</button>)}
      </div>
      <div className={c.teams} aria-hidden>{names.map((n, i) => <span key={n} style={looks[i]} className="big">{n}</span>)}</div>
      {block(week ? "Hitters" : "Hitting", v.hit, categories.slice(0, 6))}
      {block(week ? "Pitchers" : "Pitching", v.pit, categories.slice(6))}
      {sat.length > 0 && (
        <section aria-label="Left on the bench">
          <h2 className={`big ${c.h2}`}>Left on the bench</h2>
          <ul className={c.rows} data-week>{sat.map((p, i) => <li key={i} className={c.sat}><Man s={p[0]} week /><Man s={p[1]} week right /></li>)}</ul>
        </section>
      )}
    </>
  );
}

function Man({ s, week, right = false }: { s: Slip | null; week: boolean; right?: boolean }) {
  if (!s) return <span className={`${c.man} ${right ? c.right : ""}`}>{!week && <i>Open spot</i>}</span>;
  return (
    <Link href={s.href} prefetch={false} className={`${c.man} ${right ? c.right : ""}`}>
      <strong>{s.name}</strong>
      {s.text && <span>{s.text}</span>}
      {s.game && <small>{s.live && <b className={c.live}>Live </b>}{s.game}</small>}
    </Link>
  );
}
