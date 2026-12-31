import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { UpdatedLine } from "@/components/live";
import { MatchupPeek, WeekMark } from "@/components/matchup-peek";
import { Roster } from "@/components/roster";
import { Scoreboard } from "@/components/schedule/scoreboard";
import { SplitRows } from "@/components/split-rows";
import { loadDraftPicks, MINUTE_OLD } from "@/lib/draft";
import { fit, glue } from "@/lib/fit";
import { hasLineups } from "@/lib/matchday";
import { fmtPct, fmtRecord, hasPlayed, headToHead, loadHistory, managerTotals, ordinal, SHORT_SEASON, type H2HRow, type History, type TeamSeason } from "@/lib/history";
import { loadConfig } from "@/lib/league";
import { loadCurrentSeason, loadRoster, standingsRows } from "@/lib/live";
import { peekData } from "@/lib/peek";
import { bestSeasons, pctOf } from "@/lib/records";
import { rivalHref } from "@/lib/rivals-href";
import { cap, initials, leagueView, list, paint, teamLook, word } from "@/lib/teams";
import c from "./team.module.css";

export const revalidate = 60;

type Props = { params: Promise<{ slug: string }> };

export async function generateStaticParams() {
  return (await loadHistory()).franchises.map((f) => ({ slug: f.slug }));
}

const find = async (params: Props["params"]) => {
  const { slug } = await params, h = await loadHistory(), v = leagueView(h);
  return { h, v, t: [...v.active, ...v.former].find((x) => x.slug === slug) };
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { t } = await find(params);
  return t ? { title: t.name, description: `${t.name}, ${t.manager}. ${t.fact}` } : {};
}

const ENDED: Record<string, string> = { champion: "Champion", runner_up: "Lost the final", third: "Semifinals", fourth: "Semifinals", semifinal: "Semifinals" };
const RESULT = { W: "won", L: "lost", T: "tied" };

export default async function TeamPage({ params }: Props) {
  const { h, v, t } = await find(params);
  if (!t) notFound();
  const active = v.active.includes(t);
  const every = h.teamSeasons.filter((s) => s.franchise_id === t.id).sort((a, b) => b.year - a.year), begun = every.filter(hasPlayed), seasons = begun.length ? begun : every;
  const [cur, league] = await Promise.all([loadCurrentSeason(), loadConfig()]);
  const rosterYear = league?.live ? league.year : cur.year, draftYear = cur.year + 1;
  const [roster, picks] = active ? await Promise.all([loadRoster(rosterYear, t.id), loadDraftPicks(draftYear, MINUTE_OLD)]) : [[], []];

  const mine = cur.matchups.filter((m) => m.home_id === t.id || m.away_id === t.id);
  const now = mine.find((m) => m.period === cur.currentPeriod && m.status !== "final");
  const weeks = standingsRows(cur.teams, cur.matchups).find((r) => r.ts.franchise_id === t.id)?.weeks ?? [];
  const called = (year: number, id: number) => h.teamSeason.get(`${year}:${id}`)?.team_name ?? h.franchiseById.get(id)!.name;

  const ranked = bestSeasons(h).filter((s) => s.franchise_id === t.id), best = ranked[0], worst = ranked.length > 1 ? ranked.at(-1) : undefined;
  const totals = managerTotals(h), who = new Map(totals.map((m) => [m.manager, m]));
  const h2h = headToHead(h, t.manager);
  const playoffs = h.matchups.filter((m) => m.stage !== "regular" && m.status === "final" && (m.home_id === t.id || m.away_id === t.id))
    .sort((a, b) => b.year - a.year || Number(b.stage === "final") - Number(a.stage === "final"));
  const awards = h.awards.filter((a) => a.franchise_id === t.id);
  const at = v.active.indexOf(t), near = (d: number) => v.active[(at + d + v.active.length) % v.active.length];

  return (
    <div className="wide">
      <section className={c.hero} style={paint(t)}>
        <div className={c.pic}>
          {t.logo ? <Image src={t.logo} alt="" width={1000} height={1000} sizes="(max-width: 760px) 100vw, 46vw" priority /> : <span className="big" aria-hidden>{initials(t.name)}</span>}
        </div>
        <div className={c.tale}>
          <div className="fit-box"><h1 className="big fit" style={fit(t.name)}>{t.name}</h1></div>
          <p className={c.fact}>{t.fact}</p>
          {t.titles.length > 0 && <p className={c.flags} aria-label={`Championships: ${list(t.titles)}`}>{t.titles.map((y) => <Link key={y} href={`/history/${y}`} className="big">{y}</Link>)}</p>}
          <p>{tenure(seasons)}{names(seasons, t.name)}</p>
          {[...new Set(seasons.map((s) => s.manager_label))].flatMap((m) => who.get(m)!.teams.filter((x) => x.slug !== t.slug).map((x) => (
            <p key={m + x.slug}>{m} also ran <Link href={`/teams/${x.slug}`} className={c.also}>{x.name}</Link> {x.from === x.to ? `in ${x.from}` : `from ${x.from} to ${x.to}`}.</p>
          )))}
        </div>
        <dl className={c.lower}>
          <div><dt>All time</dt><dd>{fmtRecord(t.w, t.l, t.t)}</dd></div>
          <div><dt>Win pct</dt><dd>{fmtPct(t.pct)}</dd></div>
          <div><dt>Playoffs</dt><dd>{t.playoffs} of {t.seasons} {t.seasons === 1 ? "season" : "seasons"}</dd></div>
          <div><dt>{seasons[0].year}</dt><dd>{seasons[0].finish ? ENDED[seasons[0].finish] : `${ordinal(seasons[0].place)} place`}</dd></div>
        </dl>
      </section>

      {now && (
        <section>
          <h2 className={`big ${c.h2} ${c.pad}`}>This week</h2>
          <Scoreboard m={now} h={h} categories={cur.season.categories} href={hasLineups(now.year, league) ? `/schedule/${now.period}/${t.slug}` : undefined} />
        </section>
      )}

      <section>
        <div className={c.pad}>
          <h2 className={`big ${c.h2}`}>Every season</h2>
          <p>Regular-season place, taller is better. White made the playoffs, gold won the championship.</p>
        </div>
        <Timeline years={v.years} seasons={seasons} />
        {(best || worst) && (
          <div className={c.ends}>
            {best && <End label="Best season" s={best} look={paint(t)} />}
            {worst && <End label="Worst season" s={worst} />}
          </div>
        )}
        <ol className={c.years}>
          {seasons.map((s) => (
            <li key={s.id}>
              <Link href={`/history/${s.year}`}>
                <b className="big">{s.year}</b>
                <span className={c.as}>{s.team_name}{s.manager_label !== t.manager && <small>{s.manager_label}</small>}</span>
                <span className={c.rec}>{fmtRecord(s.wins, s.losses, s.ties)}</span>
                <span className={c.pct}>{fmtPct(pctOf(s))}</span>
                <span className={c.place}>{ordinal(s.place)}</span>
                <span className={c.end}>{s.finish && <span className={s.finish === "champion" ? c.won : ""}>{ENDED[s.finish]}</span>}</span>
              </Link>
            </li>
          ))}
        </ol>
        {seasons.some((s) => s.year === SHORT_SEASON) && <p className={c.note}>In {SHORT_SEASON} every team played all 11 others each week, so that record is much bigger. It counts as one normal season in the all-time total and can&apos;t be a best or worst season.</p>}
      </section>

      {weeks.length > 0 && (
        <section>
          <div className={c.pad}>
            <h2 className={`big ${c.h2}`}>{cur.year}, week by week</h2>
            <p>{weekLine(weeks)} Pick a week to see the matchup.</p>
          </div>
          <MatchupPeek {...peekData(h, cur.year, mine, cur.season.categories)}>
            <ol className={c.weeks}>
              {weeks.map((w) => (
                <li key={w.id}>
                  <span aria-hidden>{w.period}</span>
                  <WeekMark id={w.id} team={t.id} className={c[w.result]} label={`Week ${w.period}: ${RESULT[w.result]} ${w.score} against ${called(cur.year, w.opponentId)}`}>{w.result}</WeekMark>
                </li>
              ))}
            </ol>
          </MatchupPeek>
        </section>
      )}

      {roster.length > 0 && (
        <section>
          <div className={c.pad}>
            <h2 className={`big ${c.h2}`}>{rosterYear} roster</h2>
            <p>Stats are each player&apos;s full season, including time on other teams.</p>
            <UpdatedLine status={cur.sync.get("rosters")} />
          </div>
          <Roster players={roster} />
        </section>
      )}

      {picks.length > 0 && <Picks h={h} id={t.id} year={draftYear} picks={picks} />}

      {h2h.length > 0 && (
        <section>
          <div className={c.pad}>
            <h2 className={`big ${c.h2}`}>{t.manager} against everyone</h2>
            <p>{rivalLine(h2h)} Each bar is matchups won, tied and lost. Pick a name for the full rivalry. Regular-season meetings only count from 2019, because we don&apos;t have weekly results from before then.</p>
          </div>
          <SplitRows me={{ manager: t.manager, look: t }} rows={h2h.map((r) => {
            const o = who.get(r.opponent)!, slug = o.franchiseSlugs.at(-1)!;
            return { key: r.opponent, label: r.opponent, note: o.active ? h.franchises.find((f) => f.slug === slug)?.name : o.latestTeam, href: rivalHref(who.get(t.manager)!.managerSlug, o.managerSlug), look: teamLook(slug, o.last), w: r.w, l: r.l, t: r.t };
          })} />
          <p className={c.note}>Regular-season meetings since 2019 and every playoff meeting since {v.years[0]}. {SHORT_SEASON}&apos;s regular season is left out.</p>
        </section>
      )}

      {playoffs.length > 0 && (
        <section>
          <div className={c.pad}>
            <h2 className={`big ${c.h2}`}>In the playoffs</h2>
            <p>{playoffLine(playoffs.filter((m) => m.winner_id === t.id).length, playoffs.filter((m) => m.winner_id !== t.id).length)} Each bar is categories won, tied and lost.</p>
          </div>
          <SplitRows me={{ manager: t.name, look: t }} rows={playoffs.map((m) => {
            const isHome = m.home_id === t.id, other = isHome ? m.away_id : m.home_id, won = m.winner_id === t.id;
            return {
              key: m.id, label: `${m.year} ${m.stage === "final" ? "final" : m.stage === "semifinal" ? "semifinal" : "3rd place"}, ${won ? "won" : "lost"}`, note: called(m.year, other), href: `/history/${m.year}`,
              look: teamLook(h.franchiseById.get(other)!.slug, m.year), w: isHome ? m.home_w : m.home_l, l: isHome ? m.home_l : m.home_w, t: m.home_t,
            };
          })} />
          {playoffs.some((m) => m.home_w === m.home_l) && <p className={c.note}>A tied playoff matchup goes to the higher seed.</p>}
        </section>
      )}

      {awards.length > 0 && (
        <section className={c.pad}>
          <h2 className={`big ${c.h2}`}>Awards</h2>
          <ul>{awards.map((a) => <li key={a.id}><strong>{a.year} {a.name}</strong>{a.recipient && `, ${a.recipient}`}{a.note && `. ${a.note}`}</li>)}</ul>
        </section>
      )}

      <nav className={c.turn} aria-label="Other teams">
        {active ? [near(-1), near(1)].map((n) => <Link key={n.slug} href={`/teams/${n.slug}`} style={paint(n)} className="fit-box"><span className="big fit" style={fit(n.name)}>{n.name}</span></Link>)
          : <Link href="/teams" className="fit-box"><span className="big">All teams</span></Link>}
      </nav>
    </div>
  );
}

/** Who has run the team, and when. */
function tenure(seasons: TeamSeason[]) {
  const runs: { who: string; from: number; to: number }[] = [];
  for (const s of [...seasons].reverse()) {
    const r = runs.at(-1);
    if (r?.who === s.manager_label) r.to = s.year; else runs.push({ who: s.manager_label, from: s.year, to: s.year });
  }
  return `Managed by ${list(runs.map((r) => (runs.length === 1 ? r.who : `${r.who} (${r.from === r.to ? r.from : `${r.from} to ${r.to}`})`)))}.`;
}
/** Every other name the team has used, oldest first. */
function names(seasons: TeamSeason[], today: string) {
  const old = [...new Set([...seasons].reverse().map((s) => s.team_name))].filter((n) => n !== today);
  return old.length ? ` Also played as ${list(old)}.` : "";
}

function weekLine(weeks: { result: string; period: number | null }[]) {
  const n = (r: string) => weeks.filter((w) => w.result === r).length;
  return `Won ${n("W")}, lost ${n("L")}${n("T") ? `, tied ${n("T")}` : ""}.`;
}

/** The opponent they beat most and the one they can't, among people they've met at least five times. */
function rivalLine(rows: H2HRow[]) {
  const pct = (r: H2HRow) => (r.w + r.t / 2) / r.meetings, rec = (r: H2HRow) => `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}`;
  const met = rows.filter((r) => r.meetings >= 5).sort((a, b) => pct(b) - pct(a) || b.meetings - a.meetings), up = met[0], down = met.at(-1);
  return glue([up && pct(up) > 0.5 && `Best against ${up.opponent}, ${rec(up)}.`, down && pct(down) < 0.5 && `Worst against ${down.opponent}, ${rec(down)}.`].filter(Boolean).join(" "));
}
const playoffLine = (w: number, l: number) => `${cap(word(w))} ${w === 1 ? "win" : "wins"} and ${word(l)} ${l === 1 ? "loss" : "losses"}.`;

/** One bar per league season, as tall as the finish. Years out of the league stay empty. */
function Timeline({ years, seasons }: { years: number[]; seasons: TeamSeason[] }) {
  return (
    <ol className={c.line} style={{ gridTemplateColumns: `repeat(${years.length}, minmax(0, 1fr))` }}>
      {years.map((y) => {
        const s = seasons.find((x) => x.year === y);
        return (
          <li key={y} aria-label={s ? `${y}: ${ordinal(s.place)} place${s.finish ? `, ${ENDED[s.finish].toLowerCase()}` : ""}` : `${y}: not in the league`}>
            <span className={c.space}>{s && <b className={`big ${s.finish === "champion" ? c.gold : s.finish ? c.in : ""}`} style={{ height: `${((14 - s.place) / 13) * 100}%` }}>{s.place}</b>}</span>
            <span className={c.yr} aria-hidden><i>{Math.floor(y / 100)}</i>{String(y).slice(2)}</span>
          </li>
        );
      })}
    </ol>
  );
}

function End({ label, s, look }: { label: string; s: TeamSeason; look?: React.CSSProperties }) {
  return (
    <Link href={`/history/${s.year}`} style={look}>
      <span>{label}</span>
      <b className="big">{s.year}</b>
      <span><strong>{fmtRecord(s.wins, s.losses, s.ties)}, {fmtPct(pctOf(s))}</strong> {ordinal(s.place)} place{s.finish && `. ${s.finish === "champion" ? "Won the championship" : s.finish === "runner_up" ? "Lost the final" : "Lost in the semifinals"}`}</span>
    </Link>
  );
}

/** What this team owns in the next draft, and which of its own picks it traded away. */
function Picks({ h, id, year, picks }: { h: History; id: number; year: number; picks: Awaited<ReturnType<typeof loadDraftPicks>> }) {
  const own = picks.filter((p) => p.franchise_id === id), gone = picks.filter((p) => p.origin_franchise_id === id && p.franchise_id !== id);
  const name = (x: number | null) => (x ? h.franchiseById.get(x)!.name : "");
  return (
    <section>
      <div className={c.pad}>
        <h2 className={`big ${c.h2}`}>{year} draft picks</h2>
        {gone.length > 0 && <p>Traded away: {list(gone.map((p) => `round ${p.round} to ${name(p.franchise_id)}`))}.</p>}
      </div>
      {own.length === 0 ? <p className={c.note}>No picks in this draft.</p> : (
        <ol className={c.picks}>
          {own.map((p) => (
            <li key={p.pick}><b className="big">{p.pick}</b><span>Round {p.round}{p.origin_franchise_id && p.origin_franchise_id !== id && <small>from {name(p.origin_franchise_id)}</small>}</span></li>
          ))}
        </ol>
      )}
      <p className={c.note}><Link href={`/draft/${year}`}>The whole {year} draft board</Link></p>
    </section>
  );
}
