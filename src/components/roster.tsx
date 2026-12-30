/* eslint-disable @next/next/no-img-element -- player photos come from Fantrax's server */
import Link from "next/link";
import type { RosterPlayer } from "@/lib/live";
import { playerHref } from "@/lib/player-href";
import { mlbId } from "@/lib/players";
import c from "./roster.module.css";

const HIT = ["R", "HR", "RBI", "SB", "AVG", "OPS"], PITCH = ["W", "L", "SV", "K", "ERA", "WHIP"];
const GROUPS: [RosterPlayer["status"], string][] = [["active", "Starters"], ["reserve", "Bench"], ["injured", "Injured list"], ["minors", "Minors"], ["other", "Other"]];

/** A roster split into hitters and pitchers, each with the six categories they count in. */
export function Roster({ players }: { players: RosterPlayer[] }) {
  // Pitchers are the ones whose stat line has innings; a two-way player shows up by the line the league gives them.
  const pitches = (p: RosterPlayer) => p.stats?.IP !== undefined || (!p.stats?.AB && /\b(SP|RP|P)\b/.test(p.positions ?? ""));
  return (
    <div className={c.roster}>
      <Side title="Hitters" stats={HIT} players={players.filter((p) => !pitches(p))} />
      <Side title="Pitchers" stats={PITCH} players={players.filter(pitches)} />
    </div>
  );
}

function Side({ title, stats, players }: { title: string; stats: string[]; players: RosterPlayer[] }) {
  if (!players.length) return null;
  return (
    <div>
      <h3 className="big">{title}</h3>
      {GROUPS.map(([status, label]) => {
        const group = players.filter((p) => p.status === status);
        if (!group.length) return null;
        return (
          <div key={status}>
            <div className={c.cols}><h4>{label}</h4>{stats.map((k) => <span key={k} aria-hidden>{k}</span>)}</div>
            <ul>
              {group.map((p) => {
                const played = Number(p.stats?.GP ?? 0) > 0, id = mlbId(p.player_id);
                return (
                  <li key={p.player_id}>
                    {p.headshot_url ? <img src={p.headshot_url} alt="" width={96} height={96} loading="lazy" /> : <span className={c.blank} />}
                    <p><strong>{id ? <Link prefetch={false} href={playerHref(id, p.name)}>{p.name}</Link> : p.name}</strong><small>{status === "active" && p.slot ? p.slot : p.positions?.split(",").filter((x) => x !== "INF").join(", ")}{p.mlb_team && `, ${p.mlb_team}`}</small></p>
                    {played ? stats.map((k) => <span key={k} className={c.n}><span className="sr-only">{k} </span>{p.stats[k] ?? "–"}</span>) : <span className={c.none}>Hasn&apos;t played</span>}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
