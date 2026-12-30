"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef, useState } from "react";
import { fit } from "@/lib/fit";
import { fmtStat, INF_SPOT_YEAR, LOWER_IS_BETTER } from "@/lib/history";
import { initials, paint, type Look } from "@/lib/teams";
import c from "./category-book.module.css";

export type BookRow = { id: number; year: number; name: string; manager: string; slug: string; look: Look; stats: (number | null)[] };

const BEST: Record<string, string> = {
  R: "Runs", HR: "Home runs", RBI: "Runs batted in", SB: "Stolen bases", AVG: "Batting average", OPS: "OPS",
  K: "Strikeouts", W: "Pitching wins", L: "Fewest losses", SV: "Saves", ERA: "Lowest ERA", WHIP: "Lowest WHIP",
};
const WORST: Record<string, string> = {
  R: "Fewest runs", HR: "Fewest home runs", RBI: "Fewest runs batted in", SB: "Fewest stolen bases", AVG: "Lowest batting average", OPS: "Lowest OPS",
  K: "Fewest strikeouts", W: "Fewest pitching wins", L: "Most losses", SV: "Fewest saves", ERA: "Highest ERA", WHIP: "Highest WHIP",
};
const ERAS = [
  { label: "All years", test: () => true },
  { label: `Before ${INF_SPOT_YEAR}`, test: (y: number) => y < INF_SPOT_YEAR },
  { label: `${INF_SPOT_YEAR} on`, test: (y: number) => y >= INF_SPOT_YEAR },
];

/** Twelve category records in team colors. Pick one to see its top ten. */
export function CategoryBook({ categories, rows, worst = false }: { categories: string[]; rows: BookRow[]; worst?: boolean }) {
  const [cat, setCat] = useState(1);
  const [era, setEra] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const label = worst ? WORST : BEST;
  const ranked = (i: number) => {
    const up = LOWER_IS_BETTER.has(categories[i]) !== worst ? 1 : -1;
    return rows.filter((r) => r.stats[i] !== null && ERAS[era].test(r.year)).sort((a, b) => up * (a.stats[i]! - b.stats[i]!) || a.year - b.year);
  };
  const order = ranked(cat), shown = order.slice(0, 10), key = categories[cat];
  const more = order.slice(10).filter((r) => r.stats[cat] === shown.at(-1)?.stats[cat]).length;
  const pick = (i: number) => {
    setCat(i);
    // On a phone the list sits below the board, so bring it into view.
    const top = list.current?.getBoundingClientRect().top ?? 0;
    if (top > window.innerHeight * 0.7) list.current?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  return (
    <div className={worst ? c.worst : ""}>
      <div className={c.eras} role="group" aria-label="Years">
        {ERAS.map((e, i) => <button key={e.label} type="button" aria-pressed={era === i} onClick={() => setEra(i)}>{e.label}</button>)}
      </div>
      <div className={c.book}>
        <ul className={c.board}>
          {categories.map((k, i) => {
            const top = ranked(i), v = top[0]?.stats[i], who = top.filter((r) => r.stats[i] === v);
            if (!top.length) return null;
            return (
              <li key={k}>
                <button type="button" aria-pressed={cat === i} onClick={() => pick(i)} style={who.length > 2 ? undefined : paint(top[0].look)}>
                  <span>{label[k] ?? k}</span>
                  <b className="big">{fmtStat(k, v ?? undefined)}</b>
                  {who.length > 2 ? <strong>{who.length} seasons</strong> : who.map((r) => <strong key={r.id}>{r.name}, {r.year}</strong>)}
                </button>
              </li>
            );
          })}
        </ul>
        <div ref={list} className={c.list}>
          <h3 className="big" aria-live="polite">{label[key] ?? key}</h3>
          <ol>
            {shown.map((r) => (
              <li key={r.id} style={paint(r.look)}>
                <span className={`big ${c.rank}`}>{order.findIndex((o) => o.stats[cat] === r.stats[cat]) + 1}</span>
                {r.look.logo ? <Image src={r.look.logo} alt="" width={120} height={120} sizes="60px" /> : <i className="big" aria-hidden>{initials(r.name)}</i>}
                <span className={`fit-box ${c.name}`}>
                  <Link href={`/teams/${r.slug}`} className="big fit" style={fit(r.name, true)}>{r.name}</Link>
                  <small>{r.year}, {r.manager}</small>
                </span>
                <b className={`big ${c.value}`}>{fmtStat(key, r.stats[cat]!)}</b>
              </li>
            ))}
          </ol>
          {more > 0 && <p>{more} more {more === 1 ? "season" : "seasons"} tied at {fmtStat(key, shown.at(-1)!.stats[cat]!)}.</p>}
        </div>
      </div>
    </div>
  );
}
