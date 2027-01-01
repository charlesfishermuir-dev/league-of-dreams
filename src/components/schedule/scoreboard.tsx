import Image from "next/image";
import Link from "next/link";
import { fit, glue } from "@/lib/fit";
import { fmtRecord, fmtStat, headToHead, type History, type Matchup } from "@/lib/history";
import { categorySplit, leaderOf } from "@/lib/matchup";
import { counted, meetings, people } from "@/lib/rivals";
import { initials, paint, teamLook } from "@/lib/teams";
import c from "./scoreboard.module.css";

/** One matchup as a line score: a row per team, a column per category, each category filled in with the color of the team winning it. */
export function Scoreboard({ m, h, categories, href }: { m: Matchup; h: History; categories: string[]; href?: string }) {
  const side = (id: number, score: number) => {
    const f = h.franchiseById.get(id)!, ts = h.teamSeason.get(`${m.year}:${id}`);
    return { id, score, slug: f.slug, look: teamLook(f.slug, m.year), name: ts?.team_name ?? f.name, manager: ts?.manager_label ?? "", ts };
  };
  const away = side(m.away_id, m.home_l), home = side(m.home_id, m.home_w);
  const upcoming = m.status === "upcoming", ahead = leaderOf(m), split = upcoming ? null : categorySplit(m, categories);
  const wins = (k: string) => (split?.away.includes(k) ? away : split?.home.includes(k) ? home : null);
  const lead = ahead === away.id ? away : ahead === home.id ? home : null, trail = lead === away ? home : away;
  const score = lead && `${lead.score}-${trail.score}${m.home_t ? `-${m.home_t}` : ""}`;
  const level = away.score === home.score;
  const story = upcoming ? series(h, away.manager, home.manager)
    : lead ? (m.status === "live" ? `${lead.name} lead ${score}` : level ? `Tied ${score}. ${lead.name} advanced as the higher seed` : `${lead.name} won ${score}`)
    : `${m.status === "live" ? "Level at" : "Tied"} ${away.score}-${home.score}${m.home_t ? `-${m.home_t}` : ""}`;

  return (
    <article className={`${c.game} ${upcoming ? c.upcoming : ""}`} aria-label={`${away.name} against ${home.name}`}>
      <p className={c.status}>
        <b className={m.status === "live" ? c.live : ""}>{m.status === "live" ? "Live" : upcoming ? "Upcoming" : "Final"}</b> <span>{glue(story)}</span>{href && <Link href={href} prefetch={false} aria-label={`Player by player, ${away.name} against ${home.name}`}>Player by player</Link>}
      </p>
      <div className={c.board}>
        {[away, home].map((t, i) => (
          <Link key={t.id} href={`/teams/${t.slug}`} style={paint(t.look)} className={`${c.team} ${i ? c.second : ""} ${ahead && ahead !== t.id ? c.behind : ""}`}>
            {t.look.logo ? <Image src={t.look.logo} alt="" width={200} height={200} sizes="100px" /> : <i className="big" aria-hidden>{initials(t.name)}</i>}
            <span className={`fit-box ${c.name}`}><strong className="big fit" style={fit(t.name)}>{t.name}</strong><span>{t.manager}</span></span>
            {upcoming ? t.ts && <span className={c.record}>{fmtRecord(t.ts.wins, t.ts.losses, t.ts.ties)}</span> : <b className={`big ${c.score}`}>{t.score}</b>}
          </Link>
        ))}
        {!upcoming && (
          <ul className={c.cats}>
            {categories.map((k) => {
              const w = wins(k);
              return (
                <li key={k} style={w ? paint(w.look) : undefined}>
                  <b>{k}</b>
                  {[away, home].map((t, i) => (
                    <span key={t.id} className={w === t ? c.won : split && !w ? c.even : ""}>
                      <span className="sr-only">{t.name} </span>{fmtStat(k, (i ? m.home_stats : m.away_stats)[k])}<span className="sr-only">{w === t ? ", ahead" : ""}</span>
                    </span>
                  ))}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </article>
  );
}

/** How two managers have done against each other, for games that haven't started. */
function series(h: History, a: string, b: string) {
  const r = headToHead(h, a).find((x) => x.opponent === b), all = people(h), one = all.find((p) => p.manager === a), two = all.find((p) => p.manager === b);
  const since = one && two ? counted(one, two, h, meetings(h, a, b)) : "";
  if (!r) return since ? "First meeting on record" : "First meeting";
  const say = (w: number, l: number) => `${w}-${l}${r.t ? `-${r.t}` : ""}`;
  const lead = r.w === r.l ? `Level at ${say(r.w, r.l)}` : r.w > r.l ? `${a} leads ${say(r.w, r.l)}` : `${b} leads ${say(r.l, r.w)}`;
  return `${lead} ${since ? since[0].toLowerCase() + since.slice(1) : "all time"}`;
}
