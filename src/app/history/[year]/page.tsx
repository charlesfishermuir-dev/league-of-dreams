import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MatchupBar } from "@/components/matchup";
import { StandingsTable } from "@/components/standings-table";
import { StatTable } from "@/components/stat-table";
import { How2020Counts } from "@/components/ui";
import { fit, glue } from "@/lib/fit";
import { fmtStat, hasPlayed, loadHistory, LOWER_IS_BETTER, SHORT_SEASON } from "@/lib/history";
import { standingsRows } from "@/lib/live";
import { chapters, nowCalled } from "@/lib/story";
import { list, paint, teamLook } from "@/lib/teams";
import c from "./season.module.css";

export const revalidate = 300;

type Props = { params: Promise<{ year: string }> };

/** Build every season ahead of time; they almost never change. */
export async function generateStaticParams() {
  return (await loadHistory()).seasons.map((s) => ({ year: String(s.year) }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const year = Number((await params).year), x = chapters(await loadHistory()).find((k) => k.year === year);
  return { title: `${year} season`, description: x ? x.lines.join(" ") : `The ${year} League of Dreams season.` };
}

const LABEL: Record<string, string> = {
  R: "Runs", HR: "Home runs", RBI: "Runs batted in", SB: "Stolen bases", AVG: "Batting average", OPS: "OPS",
  W: "Pitching wins", L: "Fewest losses", SV: "Saves", K: "Strikeouts", ERA: "ERA", WHIP: "WHIP",
};

export default async function SeasonPage({ params }: Props) {
  const year = Number((await params).year);
  const h = await loadHistory();
  const season = h.seasons.find((s) => s.year === year);
  if (!season) notFound();

  const teams = h.teamSeasons.filter((t) => t.year === year).sort((a, b) => a.place - b.place);
  const games = h.matchups.filter((m) => m.year === year);
  const slug = (id: number) => h.franchiseById.get(id)!.slug;
  const years = h.seasons.map((s) => s.year), i = years.indexOf(year);
  const x = chapters(h).find((k) => k.year === year);
  const look = x && teamLook(slug(x.champ.franchise_id), x.champ.year), now = x && nowCalled(h, x.champ);
  const rows = standingsRows(teams, games);
  const weeks = new Set(games.filter((m) => m.stage === "regular").map((m) => m.period)).size;
  const gap = rows.length > 4 ? rows[4].gb - rows[3].gb : 0;
  const leaders = !teams.some(hasPlayed) ? [] : season.categories.map((k) => {
    const have = teams.filter((t) => t.stats[k] !== undefined);
    const v = have.map((t) => t.stats[k]), best = LOWER_IS_BETTER.has(k) ? Math.min(...v) : Math.max(...v);
    return { k, best, who: have.filter((t) => t.stats[k] === best) };
  }).filter((l) => l.who.length);

  return (
    <div className="wide">
      {x && look ? (
        <section className={c.hero} style={paint(look)}>
          <div className={c.pic}>
            {look.logo ? <Image src={look.logo} alt="" width={900} height={900} sizes="(max-width: 760px) 100vw, 44vw" priority /> : <span className="big" aria-hidden>{x.champ.team_name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>}
          </div>
          <div className={`fit-box ${c.tale}`}>
            <h1 className="big">{year}</h1>
            <p className={`big fit ${c.name}`} style={fit(x.champ.team_name)}><Link href={`/teams/${slug(x.champ.franchise_id)}`}>{x.champ.team_name}</Link></p>
            <p className={c.who}>{x.champ.manager_label}{now && `. The team is now ${now}`}</p>
            <p className={c.lines}>{glue(x.lines.join(" "))}</p>
            <p>{x.notes.join(" ")}</p>
          </div>
        </section>
      ) : <h1 className={`big ${c.h2} ${c.pad}`}>{year} season</h1>}

      {(["final", "semifinal"] as const).map((stage) => {
        const g = games.filter((m) => m.stage === stage);
        return g.length > 0 && <div key={stage} className={c.games}>{g.map((m) => <MatchupBar key={m.id} m={m} h={h} categories={season.categories} />)}</div>;
      })}

      <h2 className={`big ${c.h2} ${c.pad}`}>Regular season</h2>
      <StandingsTable rows={rows} h={h} weeks={weeks} matchups={games} categories={season.categories}
        cut={rows.length > 4 && year !== SHORT_SEASON ? `${rows[4].ts.team_name} missed by ${gap === 0 ? "a tiebreaker" : `${gap === 0.5 ? "half a" : String(gap).replace(".5", "½")} ${gap > 1 ? "games" : "game"}`}` : ""} />
      {year === SHORT_SEASON && <p className={c.note}>Records are about three and a half times the usual size because every team played all 11 others each week.</p>}

      {leaders.length > 0 && (
        <>
          <h2 className={`big ${c.h2} ${c.pad}`}>Who led the league</h2>
          <ul className={c.leaders}>
            {leaders.map(({ k, best, who }) => (
              <li key={k} style={paint(teamLook(slug(who[0].franchise_id), who[0].year))}>
                <span>{LABEL[k] ?? k}</span><b className="big">{fmtStat(k, best)}</b><strong>{list(who.map((t) => t.team_name))}</strong>
              </li>
            ))}
          </ul>
          <h2 className={`big ${c.h2} ${c.pad}`}>Every category</h2>
          <StatTable categories={season.categories} rows={teams.map((t) => ({ id: t.id, name: t.team_name, slug: slug(t.franchise_id), look: teamLook(slug(t.franchise_id), t.year), stats: season.categories.map((k) => t.stats[k] ?? null) }))} />
          <p className={c.note}>
            Full regular-season totals. Pick a category to rank by it. The best number in each is in that team&apos;s color.
            {!season.categories.includes("OPS") && " The league had a 12th category before OPS, but it wasn't recorded."}
          </p>
        </>
      )}
      {year === SHORT_SEASON && <div className={c.pad}><How2020Counts /></div>}

      <nav className={c.turn} aria-label="Other seasons">
        {years[i - 1] ? <Link href={`/history/${years[i - 1]}`} className="big">{years[i - 1]}</Link> : <span />}
        <Link href={`/history#s${year}`}>All seasons</Link>
        {years[i + 1] ? <Link href={`/history/${years[i + 1]}`} className="big">{years[i + 1]}</Link> : <span />}
      </nav>
    </div>
  );
}
