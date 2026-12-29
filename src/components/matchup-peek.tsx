"use client";

import Image from "next/image";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { fit } from "@/lib/fit";
import { fmtStat, LOWER_IS_BETTER } from "@/lib/history";
import type { PeekData, PeekGame } from "@/lib/peek";
import { initials, paint } from "@/lib/teams";
import c from "./matchup-peek.module.css";

type Spot = { id: number; x: number; top: number; bottom: number };
const Peek = createContext<{ hover: (s: Spot | null) => void; open: (id: number, team: number) => void } | null>(null);

/** One week in the standings. Hover (or keyboard focus) previews the matchup; a click or tap opens it. */
export function WeekMark({ id, team, className, label, children }: { id: number; team: number; className: string; label: string; children?: React.ReactNode }) {
  const peek = useContext(Peek)!;
  const show = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    peek.hover({ id, x: r.left + r.width / 2, top: r.top, bottom: r.bottom });
  };
  return (
    <button type="button" className={className} aria-label={label}
      onPointerEnter={(e) => e.pointerType === "mouse" && show(e)} onPointerLeave={() => peek.hover(null)}
      onFocus={(e) => e.currentTarget.matches(":focus-visible") && show(e)} onBlur={() => peek.hover(null)}
      onClick={() => { peek.hover(null); peek.open(id, team); }}>
      {children && <span aria-hidden>{children}</span>}
    </button>
  );
}

/** Which side takes each category, or null for all when that wouldn't add up to the official score. */
function sides(g: PeekGame, categories: string[]) {
  const who = categories.map((k, i) => {
    const a = g.a[i], h = g.h[i];
    if (a === null || h === null) return null;
    return a === h ? "tie" as const : (a > h) !== LOWER_IS_BETTER.has(k) ? "away" as const : "home" as const;
  });
  const n = (s: string) => who.filter((w) => w === s).length;
  return n("away") === g.score[0] && n("home") === g.score[1] ? who : who.map(() => null);
}

function Teams({ g, data, big = false }: { g: PeekGame; data: PeekData; big?: boolean }) {
  return (
    <div className={big ? c.teamsBig : c.teams}>
      {[g.away, g.home].map((id, i) => {
        const t = data.teams[id];
        const body = (
          <>
            {t.look.logo ? <Image src={t.look.logo} alt="" width={160} height={160} sizes="80px" /> : <i className={`big ${c.initials}`} aria-hidden>{initials(t.name)}</i>}
            <span className="fit-box"><strong className="big fit" style={fit(t.name)}>{t.name}</strong>{big && <small>{t.manager}</small>}</span>
            <b className={`big ${g.winner && g.winner !== id ? c.lost : ""}`}>{g.score[i]}</b>
          </>
        );
        return big ? <Link key={id} href={`/teams/${t.slug}`} style={paint(t.look)}>{body}</Link> : <div key={id} style={paint(t.look)}>{body}</div>;
      })}
    </div>
  );
}

export function MatchupPeek({ children, ...data }: PeekData & { children: React.ReactNode }) {
  const { games, categories, year } = data;
  const byId = useMemo(() => new Map(games.map((g) => [g.id, g])), [games]);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [picked, setPicked] = useState<{ id: number; team: number } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const open = useCallback((id: number, team: number) => setPicked({ id, team }), []);
  const api = useMemo(() => ({ hover: setSpot, open }), [open]);

  useEffect(() => { if (picked && !dialog.current?.open) dialog.current?.showModal(); }, [picked]);
  useEffect(() => {
    if (!spot) return;
    const hide = () => setSpot(null);
    window.addEventListener("scroll", hide, { passive: true });
    return () => window.removeEventListener("scroll", hide);
  }, [spot]);

  const hovered = spot && byId.get(spot.id), game = picked && byId.get(picked.id);
  const mine = picked ? games.filter((g) => g.away === picked.team || g.home === picked.team).sort((a, b) => a.week - b.week) : [];
  const at = game ? mine.indexOf(game) : -1;
  const who = game ? sides(game, categories) : [];
  const go = (step: number) => { const g = mine[at + step]; if (g && picked) setPicked({ id: g.id, team: picked.team }); };

  return (
    <Peek.Provider value={api}>
      {children}
      {hovered && spot && (
        <div className={c.tip} aria-hidden
          style={{ left: Math.min(Math.max(spot.x, 195), window.innerWidth - 195), ...(spot.top > 230 ? { bottom: window.innerHeight - spot.top + 8 } : { top: spot.bottom + 8 }) }}>
          <p>Week {hovered.week}</p>
          <Teams g={hovered} data={data} />
          <ul>
            {(["away", "tie", "home"] as const).flatMap((s) => sides(hovered, categories).map((w, i) => w === s && (
              <li key={categories[i]} style={s === "tie" ? undefined : paint(data.teams[hovered[s]].look)}>{categories[i]}</li>
            )))}
          </ul>
          <p>Click for the full score</p>
        </div>
      )}
      <dialog ref={dialog} className={c.box} aria-label="Matchup" onClose={() => setPicked(null)}
        onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
        onKeyDown={(e) => { if (e.key === "ArrowLeft") go(-1); if (e.key === "ArrowRight") go(1); }}>
        {game && picked && (
          <div>
            <header>
              <h2 className="big">Week {game.week}</h2>
              <button type="button" onClick={() => dialog.current?.close()}>Close</button>
            </header>
            <Teams g={game} data={data} big />
            {game.score[2] > 0 && <p className={c.tied}>{game.score[2]} {game.score[2] === 1 ? "category" : "categories"} tied</p>}
            <table>
              <thead className="sr-only"><tr><th>{data.teams[game.away].name}</th><th>Category</th><th>{data.teams[game.home].name}</th></tr></thead>
              <tbody>
                {categories.map((k, i) => (
                  <tr key={k}>
                    <td className={who[i] === "away" ? c.up : ""} style={paint(data.teams[game.away].look)}>{fmtStat(k, game.a[i] ?? undefined)}</td>
                    <th scope="row">{k}</th>
                    <td className={who[i] === "home" ? c.up : ""} style={paint(data.teams[game.home].look)}>{fmtStat(k, game.h[i] ?? undefined)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <footer>
              <button type="button" disabled={at <= 0} onClick={() => go(-1)}>Earlier</button>
              <span>{data.teams[picked.team].name}, week by week</span>
              <button type="button" disabled={at >= mine.length - 1} onClick={() => go(1)}>Later</button>
            </footer>
            {data.current && <Link className={c.all} href={`/schedule?week=${game.week}`}>All week {game.week} matchups, {year}</Link>}
          </div>
        )}
      </dialog>
    </Peek.Provider>
  );
}
