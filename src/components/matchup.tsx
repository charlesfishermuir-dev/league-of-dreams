import Image from "next/image";
import Link from "next/link";
import { STAGE_LABEL, type History, type Matchup } from "@/lib/history";
import { fit } from "@/lib/fit";
import { categorySplit, leaderOf } from "@/lib/matchup";
import { paint, teamLook } from "@/lib/teams";
import c from "./matchup.module.css";

/**
 * A matchup in the two teams' colors. The strip underneath is a tug-of-war:
 * each category sits on the side of whoever is winning it.
 */
export function MatchupBar({ m, h, categories, lead = false }: { m: Matchup; h: History; categories: string[]; lead?: boolean }) {
  const side = (id: number, score: number) => {
    const f = h.franchiseById.get(id)!, ts = h.teamSeason.get(`${m.year}:${id}`);
    return { id, score, look: teamLook(f.slug, m.year), slug: f.slug, name: ts?.team_name ?? f.name, manager: ts?.manager_label };
  };
  const away = side(m.away_id, m.home_l), home = side(m.home_id, m.home_w);
  const ahead = leaderOf(m), split = m.status === "upcoming" ? null : categorySplit(m, categories);
  const status = m.status === "live" ? "Live" : m.status === "final" ? "Final" : "Upcoming";

  return (
    <article className={`${c.bar} ${lead ? c.lead : ""}`}>
      {(m.stage !== "regular" || lead) && (
        <p className={c.stage}>{m.stage === "regular" ? "" : STAGE_LABEL[m.stage]} <b className={m.status === "live" ? c.live : ""}>{status}</b></p>
      )}
      <div className={c.teams}>
        {[away, home].map((t, i) => (
          <Link key={t.id} href={`/teams/${t.slug}`} style={paint(t.look)} className={`${c.side} ${i ? c.right : ""} ${ahead && ahead !== t.id ? c.behind : ""}`}>
            {t.look.logo && <Image src={t.look.logo} alt="" width={240} height={240} sizes={lead ? "240px" : "110px"} />}
            <span className={`fit-box ${c.name}`}><strong className="big fit" style={fit(t.name)}>{t.name}</strong><span>{t.manager}</span></span>
            <span className={`big ${c.score}`}>{m.status === "upcoming" ? "" : t.score}</span>
          </Link>
        ))}
      </div>
      {split && (
        <ul className={c.tug} aria-label="Who is winning each category">
          {split.away.map((k) => <li key={k} style={paint(away.look)}>{k}<span className="sr-only">: {away.name}</span></li>)}
          {split.tied.map((k) => <li key={k} className={c.tied}>{k}<span className="sr-only">: tied</span></li>)}
          {split.home.map((k) => <li key={k} style={paint(home.look)}>{k}<span className="sr-only">: {home.name}</span></li>)}
        </ul>
      )}
    </article>
  );
}
