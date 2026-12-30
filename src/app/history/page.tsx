import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { How2020Counts } from "@/components/ui";
import { fit, glue } from "@/lib/fit";
import { fmtPct, fmtRecord, loadHistory, managerTotals, SHORT_SEASON, type History } from "@/lib/history";
import { chapters, nowCalled, type Chapter } from "@/lib/story";
import { initials, cap, list, paint, teamLook, word } from "@/lib/teams";
import c from "./history.module.css";

export const metadata: Metadata = { title: "History", description: "Every League of Dreams season since 2007, champion by champion." };
export const revalidate = 300;

export default async function HistoryPage() {
  const h = await loadHistory();
  const all = chapters(h);
  const look = (id: number, year: number) => teamLook(h.franchiseById.get(id)!.slug, year);
  const teams = new Set(all.map((x) => x.champ.franchise_id)).size;

  return (
    <div className="wide">
      <div className={c.head}>
        <h1 className="big">{cap(word(all.length))} seasons, {word(teams)} champions</h1>
        <p>Start at the beginning, or jump to a year.</p>
      </div>
      <nav aria-label="Seasons">
        <ol className={c.wall}>
          {all.map(({ year, champ }) => {
            const l = look(champ.franchise_id, champ.year);
            return (
              <li key={year} style={paint(l)}>
                <a href={`#s${year}`} aria-label={`${year}, ${champ.team_name}`}>
                  <b className="big">{year}</b>
                  {l.logo ? <Image src={l.logo} alt="" width={160} height={160} sizes="100px" /> : <i className="big" aria-hidden>{initials(champ.team_name)}</i>}
                </a>
              </li>
            );
          })}
        </ol>
      </nav>

      {all.map((x) => <Season key={x.year} x={x} h={h} />)}
      <Everyone h={h} />
      <div className={c.pad}><How2020Counts /></div>
    </div>
  );
}


function Season({ x, h }: { x: Chapter; h: History }) {
  const { champ, runnerUp, score: [w, l, t] } = x;
  const f = h.franchiseById.get(champ.franchise_id)!, look = teamLook(f.slug, champ.year), now = nowCalled(h, champ);
  const other = runnerUp && teamLook(h.franchiseById.get(runnerUp.franchise_id)!.slug, runnerUp.year);
  return (
    <article id={`s${x.year}`} className={c.season} style={paint(look)}>
      <div className={c.pic}>
        {look.logo ? <Image src={look.logo} alt="" width={700} height={700} sizes="(max-width: 760px) 40vw, 420px" /> : <span className="big" aria-hidden>{initials(champ.team_name)}</span>}
      </div>
      <div className={`fit-box ${c.tale}`}>
        <p className={`big ${c.year}`}>{x.year} <span>{x.tag}</span></p>
        <h2 className="big fit" style={fit(champ.team_name)}><Link href={`/teams/${f.slug}`}>{champ.team_name}</Link></h2>
        <p className={c.who}>{champ.manager_label}{now && `. The team is now ${now}`}</p>
        <p className={c.lines}>{glue(x.lines.join(" "))}</p>
        <p className={c.notes}>{x.notes.join(" ")}</p>
        <Link href={`/history/${x.year}`} className={c.full}>The full {x.year} season</Link>
      </div>
      {runnerUp && other && (
        <p className={c.score} role="img" aria-label={`Championship: ${champ.team_name} ${w}, ${runnerUp.team_name} ${l}${t ? `, ${t} tied` : ""}`}>
          <span className={`big ${c.mine}`} style={{ flexGrow: w }}>{w}</span>
          {t > 0 && <span className={c.level} style={{ flexGrow: t }} />}
          <span className="big" style={{ ...paint(other), flexGrow: l }}>{l}</span>
        </p>
      )}
    </article>
  );
}

/** Everyone who has ever run a team, by all-time win percentage. */
function Everyone({ h }: { h: History }) {
  const everyone = managerTotals(h).sort((a, b) => b.pct - a.pct);
  return (
    <section>
      <div className={c.pad}>
        <h2 className={`big ${c.h2}`}>Everyone who&apos;s played</h2>
        <p>Ranked by all-time win percentage. Flags are championships.</p>
      </div>
      <ol className={c.people}>
        {everyone.map((m) => {
          const look = teamLook(m.franchiseSlugs.at(-1)!, m.last);
          return (
            <li key={m.manager} style={paint(look)} className={m.active ? "" : c.gone}>
              <Link href={`/teams/${m.franchiseSlugs.at(-1)}`}>
                <span className={c.face}>{look.logo && <Image src={look.logo} alt="" width={120} height={120} sizes="64px" />}</span>
                <span className={c.person}><strong>{m.manager}</strong><small>{m.first === m.last ? m.first : `${m.first}–${m.last}`}, {m.latestTeam}</small></span>
                <span className={`big ${c.pct}`}>{fmtPct(m.pct)}</span>
                <span className={c.rec}>{fmtRecord(m.w, m.l, m.t)}</span>
                <span className={c.trips}>{m.playoffs.length ? `Playoffs in ${m.playoffs.length} of ${m.seasons} ${m.seasons === 1 ? "season" : "seasons"}` : `No playoffs in ${m.seasons} ${m.seasons === 1 ? "season" : "seasons"}`}{m.runnerUps.length > 0 && `. Lost the final in ${list(m.runnerUps)}`}</span>
                {m.rings.length > 0 && <span className={c.flags}>{m.rings.map((y) => <b key={y} className="big">{y}</b>)}</span>}
              </Link>
            </li>
          );
        })}
      </ol>
      <p className={c.small}>{SHORT_SEASON} counts as one normal season in these totals. A tie counts as half a win.</p>
    </section>
  );
}
