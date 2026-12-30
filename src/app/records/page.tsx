import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { CategoryBook } from "@/components/category-book";
import { HeadToHead } from "@/components/head-to-head";
import { MatchupBar } from "@/components/matchup";
import { fit } from "@/lib/fit";
import { fmtPct, fmtRecord, headToHead, INF_SPOT_YEAR, loadHistory, managerTotals, SHORT_SEASON, type History, type TeamSeason } from "@/lib/history";
import {
  bestSeasons, blowouts, fewestWins, isLast, longestRun, longestWait, most, pctOf, recordSeasons, sweeps, teamWeeks, titleRuns, weekHigh, weekRun, type Mark, type Week,
} from "@/lib/records";
import { cap, initials, list, paint, teamLook, word } from "@/lib/teams";
import c from "./records.module.css";

export const metadata: Metadata = { title: "Records", description: "The League of Dreams record book, best and worst, since 2007." };
export const revalidate = 300;

const CATS = ["R", "HR", "RBI", "SB", "AVG", "OPS", "K", "W", "L", "SV", "ERA", "WHIP"];
const WEEK_CATS: [string, string][] = [["HR", "Home runs"], ["R", "Runs"], ["RBI", "Runs batted in"], ["SB", "Stolen bases"], ["K", "Strikeouts"], ["W", "Pitching wins"], ["SV", "Saves"]];
const span = (y: number[]) => (y.length > 1 ? `${y[0]} to ${y.at(-1)}` : `${y[0]}`);

export default async function RecordsPage() {
  const h = await loadHistory();
  const slug = (id: number) => h.franchiseById.get(id)!.slug;
  const look = (id: number, year: number) => teamLook(slug(id), year);
  const called = (year: number, id: number) => h.teamSeason.get(`${year}:${id}`)?.team_name ?? h.franchiseById.get(id)!.name;

  const seasons = bestSeasons(h), top = seasons.slice(0, 10), bottom = seasons.slice(-10).reverse();
  const crowned = top.filter((t) => t.finish === "champion").length;
  const weeks = teamWeeks(h), perfect = sweeps(weeks).reverse(), since = weeks[0]?.year;
  const book = recordSeasons(h).map((t) => ({
    id: t.id, year: t.year, name: t.team_name, manager: t.manager_label, slug: slug(t.franchise_id), look: look(t.franchise_id, t.year), stats: CATS.map((k) => t.stats[k] ?? null),
  }));

  const hot = weekRun(weeks, (w) => w.result === "W"), cold = weekRun(weeks, (w) => w.result !== "W");
  const when = (r: Week[]) => (r[0].year === r.at(-1)!.year ? `Week ${r[0].week} to week ${r.at(-1)!.week}, ${r[0].year}` : `Week ${r[0].week} of ${r[0].year} to week ${r.at(-1)!.week} of ${r.at(-1)!.year}`);
  const weekMarks = (rs: Week[][]): Mark[] => rs.map((r) => ({ franchise: r[0].franchise, n: r.length, years: [] }));

  const low = fewestWins(h, weeks), worst = low[0];
  const same = low.filter((x) => x !== worst && x.w === worst.w), next = low.find((x) => x.w > worst.w);
  const whose = (x: (typeof low)[number]) => `${called(x.ws[0].year, x.ws[0].franchise)} in ${x.ws[0].year} (${x.w}-${x.l}-${x.t})`;

  const managers = managerTotals(h), home = new Map(managers.map((m) => [m.manager, m.franchiseSlugs.at(-1)!])), person = new Map(managers.map((m) => [m.manager, m.managerSlug])), last = new Map(managers.map((m) => [m.manager, m.last]));
  const rivals = managers.filter((m) => m.active).sort((a, b) => a.manager.localeCompare(b.manager)).map((m) => ({
    manager: m.manager, slug: m.managerSlug, look: teamLook(home.get(m.manager)!),
    rows: headToHead(h, m.manager).map(({ opponent, w, l, t }) => ({ opponent, w, l, t, slug: person.get(opponent)!, look: teamLook(home.get(opponent)!, last.get(opponent)) })),
  }));

  return (
    <div className="wide">
      <TopRecord h={h} />

      <section>
        <div className={c.pad}>
          <h2 className={`big ${c.h2}`}>Best seasons</h2>
          <p>By win percentage. {crowned === 0 ? "None of these ten" : `Only ${word(crowned)} of these ten`} won the championship.</p>
        </div>
        <Seasons rows={top} slug={slug} />
      </section>

      <section>
        <div className={c.pad}>
          <h2 className={`big ${c.h2}`}>Category records</h2>
          <p>One season, one team. Pick a record to see the ten best.</p>
        </div>
        <CategoryBook categories={CATS} rows={book} />
        <p className={c.note}>{SHORT_SEASON} is left out of single-season records. A hitting spot was added to lineups in {INF_SPOT_YEAR}, which pushed hitting totals up, so you can split the years there. OPS starts in 2012.</p>
      </section>

      <section>
        <div className={c.pad}><h2 className={`big ${c.h2}`}>More than anyone</h2></div>
        <ul className={c.marks}>
          <MarkRow h={h} title="Championships" marks={most(h, (t) => t.finish === "champion")} />
          <MarkRow h={h} title="Trips to the final" marks={most(h, (t) => t.finish === "champion" || t.finish === "runner_up")} />
          <MarkRow h={h} title="Seasons with the best record" marks={most(h, (t) => t.place === 1)} />
          <MarkRow h={h} title="Playoffs in a row" marks={longestRun(h, (t) => !!t.finish)} />
          {hot.length > 0 && <MarkRow h={h} title={`Weeks won in a row, since ${since}`} marks={weekMarks(hot)} say={hot.map(when)} />}
        </ul>
      </section>

      {perfect.length > 0 && (
        <section>
          <div className={c.pad}>
            <h2 className={`big ${c.h2}`}>{cap(word(perfect.length))} perfect {perfect.length === 1 ? "week" : "weeks"}</h2>
            <p>Every category, 12-0. It has happened {word(perfect.length)} {perfect.length === 1 ? "time" : "times"} in {(weeks.length / 2).toLocaleString("en-US")} regular-season matchups since {since}.</p>
          </div>
          <ol className={c.perfect}>
            {perfect.map((w) => (
              <li key={w.m.id} style={paint(look(w.franchise, w.year))}>
                <Face id={w.franchise} h={h} year={w.year} name={called(w.year, w.franchise)} />
                <span className="fit-box">
                  <strong className="big fit" style={fit(called(w.year, w.franchise))}>{called(w.year, w.franchise)}</strong>
                  <span>over {called(w.year, w.opponent)}</span>
                  <span>Week {w.week}, {w.year}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className={c.pad}><h2 className={`big ${c.h3}`}>Biggest single weeks</h2></div>
          <ul className={c.highs}>
            {WEEK_CATS.map(([k, label]) => {
              const { top: n, who } = weekHigh(weeks, k);
              return (
                <li key={k} style={paint(look(who[0].franchise, who[0].year))}>
                  <span>{label}</span><b className="big">{n}</b>
                  {who.slice(0, 2).map((w) => <span key={w.m.id}><strong>{called(w.year, w.franchise)}</strong> Week {w.week}, {w.year}</span>)}
                  {who.length > 2 && <span>and {who.length - 2} more</span>}
                </li>
              );
            })}
          </ul>
          <p className={c.note}>Weekly results start in {since}. {SHORT_SEASON} is left out, because every team played all 11 others each week.</p>
        </section>
      )}

      <section>
        <div className={c.pad}><h2 className={`big ${c.h2}`}>Playoff blowouts</h2></div>
        <div className={c.games}>
          {blowouts(h).slice(0, 6).map((m) => (
            <div key={m.id}>
              <Link href={`/history/${m.year}`} className="big">{m.year}</Link>
              <MatchupBar m={m} h={h} categories={h.seasons.find((s) => s.year === m.year)!.categories} />
            </div>
          ))}
        </div>
      </section>

      <section className={c.worst} aria-label="Worst records">
        {worst && (
          <div className={c.low}>
            <p className={`big ${c.zero}`} aria-hidden>{worst.w}</p>
            <div>
              <h2 className="big">{worst.w === 1 ? "week" : "weeks"} won, all season</h2>
              <p className={c.lead}>
                {called(worst.ws[0].year, worst.ws[0].franchise)} went {worst.w}-{worst.l}-{worst.t} by the week in {worst.ws[0].year}.
                {same.length > 0 ? ` Since weekly results began in ${since}, the only other ${same.length === 1 ? "team" : "teams"} to do it: ${list(same.map(whose))}.` : next && ` Next fewest: ${whose(next)}.`}
              </p>
              <ol className={c.strip} aria-label={`${worst.w} weeks won, ${worst.l} lost, ${worst.t} tied`}>
                {worst.ws.map((w) => <li key={w.m.id} className={c[w.result]} title={`Week ${w.week}`}>{w.result}</li>)}
              </ol>
              <Link href={`/history/${worst.ws[0].year}`}>The full {worst.ws[0].year} season</Link>
            </div>
          </div>
        )}
        <div className={c.pad}><h2 className={`big ${c.h2}`}>Worst seasons</h2></div>
        <Seasons rows={bottom} slug={slug} />
        <div className={c.pad}><h2 className={`big ${c.h2}`}>Worst by category</h2></div>
        <CategoryBook categories={CATS} rows={book} worst />
        <div className={c.pad}><h2 className={`big ${c.h2}`}>Longest suffering</h2></div>
        <ul className={c.marks}>
          <MarkRow h={h} title="Last-place finishes" marks={most(h, isLast(h))} />
          <MarkRow h={h} title="Last place in a row" marks={longestRun(h, isLast(h))} />
          {cold.length > 0 && <MarkRow h={h} title={`Weeks in a row without a win, since ${since}`} marks={weekMarks(cold)} say={cold.map(when)} />}
          <MarkRow h={h} title="Seasons without a championship" marks={longestWait(h)} say={longestWait(h).map((m) => (m.years.length ? `Lost the final in ${list(m.years)}` : "Never reached the final"))} />
        </ul>
      </section>

      <section id="h2h" className="pb-10">
        <div className={c.pad}>
          <h2 className={`big ${c.h2}`}>Head to head</h2>
          <p>Pick a manager. Each bar is matchups won, tied and lost against that opponent. Regular-season meetings only count from {since}, because we don&apos;t have weekly results from before then.</p>
        </div>
        <HeadToHead rivals={rivals} />
        <p className={c.note}>Regular-season meetings since {since} and every playoff meeting since {h.seasons[0].year}. {SHORT_SEASON}&apos;s regular season is left out.</p>
      </section>
    </div>
  );
}

function Face({ id, h, name, year }: { id: number; h: History; name: string; year?: number }) {
  const l = teamLook(h.franchiseById.get(id)!.slug, year);
  return l.logo ? <Image src={l.logo} alt="" width={200} height={200} sizes="110px" /> : <i className="big" aria-hidden>{initials(name)}</i>;
}

/** The record that opens the page: the most championships ever won in a row. */
function TopRecord({ h }: { h: History }) {
  const all = titleRuns(h), [best, ...rest] = all, n = best.years.length;
  const f = h.franchiseById.get(best.franchise)!, look = teamLook(f.slug, best.years[0]), ts = h.teamSeason.get(`${best.years[0]}:${f.id}`)!;
  const beaten = best.years.map((y) => h.teamSeasons.find((t) => t.year === y && t.finish === "runner_up")?.team_name).filter((x) => !!x) as string[];
  const equal = rest.filter((r) => r.years.length === n), close = rest.filter((r) => r.years.length === n - 1 && n > 2);
  const name = (r: { franchise: number; years: number[] }) => h.teamSeason.get(`${r.years.at(-1)}:${r.franchise}`)!.team_name;
  const lastYear = Math.max(...all.flatMap((r) => r.years)), chasing = close.find((r) => r.years.at(-1) === lastYear);
  return (
    <section className={c.hero} style={paint(look)}>
      <p className={`big ${c.huge}`} aria-hidden>{n}</p>
      <div className={c.tale}>
        <h1 className="big"><span className="sr-only">{n} </span>straight championships</h1>
        <p className={c.flags}>{best.years.map((y) => <Link key={y} href={`/history/${y}`} className="big">{y}</Link>)}</p>
        <p className={c.lead}>
          {ts.team_name} beat {list(beaten)} in {word(n)} finals in a row. {equal.length ? `${list(equal.map((r) => `${name(r)} (${span(r.years)})`))} matched it.` : "Nobody else has done it."}
        </p>
        <p>
          {ts.manager_label}.{close.length > 0 && ` ${cap(word(close.length))} ${close.length === 1 ? "team has" : "teams have"} won ${word(n - 1)} in a row: ${list(close.map((r) => `${name(r)} (${list(r.years)})`))}.`}
          {chasing && ` ${name(chasing)} can match it in ${lastYear + 1}.`}
        </p>
      </div>
      <div className={c.pic}>{look.logo && <Image src={look.logo} alt="" width={900} height={900} sizes="(max-width: 760px) 60vw, 36vw" priority />}</div>
    </section>
  );
}

const ENDED: Record<string, string> = { champion: "Champion", runner_up: "Lost the final", third: "Lost in the semifinals", fourth: "Lost in the semifinals", semifinal: "Lost in the semifinals" };

function Seasons({ rows, slug }: { rows: TeamSeason[]; slug: (id: number) => string }) {
  return (
    <ol className={c.seasons}>
      {rows.map((t) => {
        const s = slug(t.franchise_id), l = teamLook(s, t.year);
        return (
          <li key={t.id} style={paint(l)}>
            <Link href={`/history/${t.year}`}>
              <span className={`big ${c.pct}`}>{fmtPct(pctOf(t))}</span>
              {l.logo ? <Image src={l.logo} alt="" width={200} height={200} sizes="100px" /> : <i className="big" aria-hidden>{initials(t.team_name)}</i>}
              <span className={`fit-box ${c.name}`}>
                <strong className="big fit" style={fit(t.team_name, true)}>{t.team_name}</strong>
                <span>{t.year}, {t.manager_label}</span>
              </span>
              <span className={c.end}>
                <b>{fmtRecord(t.wins, t.losses, t.ties)}</b>
                {t.finish && <span className={t.finish === "champion" ? c.won : ""}>{ENDED[t.finish]}</span>}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

function MarkRow({ h, title, marks, say }: { h: History; title: string; marks: Mark[]; say?: string[] }) {
  if (!marks.length) return null;
  return (
    <li>
      <p><b className="big">{marks[0].n}</b> <span>{title}</span></p>
      <ul>
        {marks.map((m, i) => {
          const f = h.franchiseById.get(m.franchise)!, year = m.years.at(-1), look = teamLook(f.slug, year);
          // Set before the seat changed hands and looks: shown as it was then.
          const name = look === teamLook(f.slug) ? f.name : h.teamSeason.get(`${year}:${f.id}`)!.team_name;
          return (
            <li key={`${m.franchise}-${m.years[0] ?? i}`} style={paint(look)}>
              <Face id={f.id} h={h} year={year} name={name} />
              <span className="fit-box">
                <Link href={`/teams/${f.slug}`} className="big fit" style={fit(name)}>{name}</Link>
                <span>{say ? say[i] : list(m.years)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </li>
  );
}
