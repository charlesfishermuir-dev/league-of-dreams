import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { MatchupBar } from "@/components/matchup";
import { FaceOff } from "@/components/rivals/face-off";
import { Picker } from "@/components/rivals/picker";
import c from "@/components/rivals/rivals.module.css";
import { glue } from "@/lib/fit";
import { fmtPct, fmtRecord, fmtStat, loadHistory, STAGE_LABEL, type History } from "@/lib/history";
import { categorySplit } from "@/lib/matchup";
import { apart, byCategory, counted, meetings, missing, neverMet, pairs, people, playoffStory, story, tally, type Meeting, type Person } from "@/lib/rivals";
import { rivalHref } from "@/lib/rivals-href";
import { list, paint } from "@/lib/teams";

export const revalidate = 300;
type Props = { params: Promise<{ pair: string }> };

export async function generateStaticParams() {
  return pairs(await loadHistory()).map((p) => ({ pair: rivalHref(p.a.managerSlug, p.b.managerSlug).split("/").at(-1)! }));
}

const find = async (params: Props["params"]) => {
  const [x, y, more] = (await params).pair.split("-vs-"), h = await loadHistory(), all = people(h);
  const a = all.find((p) => p.managerSlug === x), b = all.find((p) => p.managerSlug === y);
  return { h, all, two: a && b && a !== b && more === undefined ? { a, b } : null };
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { h, two } = await find(params);
  if (!two) return {};
  const { a, b } = two, ms = meetings(h, a.manager, b.manager);
  return { title: `${a.manager} vs ${b.manager}`, description: ms.length ? story(a.manager, b.manager, ms) : neverMet(a, b, h) };
}

export default async function RivalryPage({ params }: Props) {
  const { h, all, two } = await find(params);
  if (!two) notFound();
  const [a, b] = apart(two.a, two.b);
  if (a.managerSlug > b.managerSlug) permanentRedirect(rivalHref(a.managerSlug, b.managerSlug));

  const ms = meetings(h, a.manager, b.manager), n = tally(ms);
  const playoffs = ms.filter((m) => m.stage !== "regular"), regular = ms.filter((m) => m.stage === "regular");
  const cats = byCategory(h, ms), catsOf = (year: number) => h.seasons.find((s) => s.year === year)!.categories;
  const years = [...new Set(regular.map((m) => m.year))];

  return (
    <div className="wide">
      <FaceOff a={a} b={b} w={n.a} l={n.b} met={ms.length > 0} line={glue(ms.length ? story(a.manager, b.manager, ms) : `No meetings on record. ${neverMet(a, b, h)}`)} since={ms.length ? counted(a, b, h, ms) : undefined} gap={ms.length ? glue(missing(a, b, h)) : undefined} />
      <section className={c.choose}>
        <h2 className="sr-only">Pick any two managers</h2>
        <Picker key={a.managerSlug + b.managerSlug} a={a.managerSlug} b={b.managerSlug} people={all.map((p) => ({ slug: p.managerSlug, name: p.manager, active: p.active }))} />
      </section>

      {playoffs.length > 0 && (
        <section>
          <div className={c.pad}>
            <h2 className={`big ${c.h2}`}>In the playoffs</h2>
            <p>{playoffStory(a.manager, b.manager, ms)}</p>
          </div>
          <ol className={c.playoffs}>
            {playoffs.map((m) => (
              <li key={m.id}>
                <h3><Link href={`/history/${m.year}`} className="big">{m.year}</Link></h3>
                <MatchupBar m={m} h={h} categories={catsOf(m.year)} />
                {m.home_w === m.home_l && m.won && <p>Tied, so {m.won === "a" ? a.manager : b.manager} {m.stage === "final" ? "won it" : "went through"} as the higher seed.</p>}
              </li>
            ))}
          </ol>
        </section>
      )}

      {regular.length > 0 && (
        <section>
          <div className={c.pad}>
            <h2 className={`big ${c.h2}`}>Regular season</h2>
            <p>{glue(regularLine(a, b, regular))} Taller bars are bigger wins.</p>
          </div>
          <Swing a={a} b={b} ms={[...regular].reverse()} />
          <div className={c.years}>
            {years.map((y) => (
              <section key={y}>
                <h3 className="big">{y}</h3>
                <ul>{regular.filter((m) => m.year === y).map((m) => <Week key={m.id} m={m} h={h} a={a} b={b} categories={catsOf(y)} />)}</ul>
              </section>
            ))}
          </div>
        </section>
      )}

      {cats.counted > 0 && (
        <section>
          <div className={c.pad}>
            <h2 className={`big ${c.h2}`}>Who wins what</h2>
            <p>Times each manager has won each category, over {cats.counted === ms.length ? (ms.length === 1 ? "their one meeting" : `all ${ms.length} meetings`) : `the ${cats.counted} of ${ms.length} meetings with full numbers`}.</p>
          </div>
          <Mirror a={a} b={b} rows={cats.rows} />
        </section>
      )}

      <section>
        <div className={c.pad}><h2 className={`big ${c.h2}`}>Careers</h2></div>
        <Careers a={a} b={b} />
      </section>
      <p className={c.note}>Meetings are regular-season matchups since 2019 and every playoff matchup since 2007. We don&apos;t have weekly results from before 2019. The 2020 regular season is left out, because every team played every other team each week. <Link href="/rivals">All rivalries</Link></p>
    </div>
  );
}

function regularLine(a: Person, b: Person, ms: Meeting[]) {
  const n = tally(ms), margin = (m: Meeting) => Math.abs(m.home_w - m.home_l), top = [...ms].filter((m) => m.won).sort((x, y) => margin(y) - margin(x))[0];
  const rec = (x: number, y: number) => `${x}-${y}${n.t ? `-${n.t}` : ""}`;
  const lead = n.a === n.b ? `Level at ${rec(n.a, n.b)}.` : n.a > n.b ? `${a.manager} leads ${rec(n.a, n.b)}.` : `${b.manager} leads ${rec(n.b, n.a)}.`;
  if (!top || ms.length < 2) return lead;
  const hi = Math.max(top.home_w, top.home_l), lo = Math.min(top.home_w, top.home_l);
  return `${lead} Biggest win: ${top.won === "a" ? a.manager : b.manager}, ${hi}-${lo}${top.home_t ? `-${top.home_t}` : ""} in week ${top.period} of ${top.year}.`;
}

/** Every regular-season meeting, oldest first. One manager's wins rise from the middle, the other's hang below it. */
function Swing({ a, b, ms }: { a: Person; b: Person; ms: Meeting[] }) {
  const most = Math.max(...ms.map((m) => Math.abs(m.home_w - m.home_l)), 1);
  const bar = (m: Meeting) => `${Math.max((Math.abs(m.home_w - m.home_l) / most) * 100, 8)}%`;
  return (
    <figure className={c.swing} role="img" aria-label={`Regular-season meetings, oldest first: ${ms.map((m) => `${m.year} week ${m.period}, ${m.won === "a" ? a.manager : m.won === "b" ? b.manager : "tied"}`).join("; ")}`}>
      <p style={paint(a.look)}>{a.manager} won</p>
      <ol aria-hidden style={{ gridTemplateColumns: `repeat(${ms.length}, minmax(0, 1fr))` }}>
        {ms.map((m, i) => (
          <li key={m.id} className={i && ms[i - 1].year !== m.year ? c.turn : ""}>
            <span>{m.won === "a" && <i style={{ ...paint(a.look), height: bar(m) }} />}</span>
            <b className={m.won ? "" : c.level} />
            <span>{m.won === "b" && <i style={{ ...paint(b.look), height: bar(m) }} />}</span>
            <small>{(!i || ms[i - 1].year !== m.year) && `’${String(m.year).slice(2)}`}</small>
          </li>
        ))}
      </ol>
      <p style={paint(b.look)}>{b.manager} won</p>
    </figure>
  );
}

/** One week's score. Opens to show every category. */
function Week({ m, h, a, b, categories }: { m: Meeting; h: History; a: Person; b: Person; categories: string[] }) {
  const winner = m.won === "a" ? a : m.won === "b" ? b : null, split = categorySplit(m, categories);
  const name = (id: number) => h.teamSeason.get(`${m.year}:${id}`)!.team_name;
  return (
    <li>
      <details>
        <summary>
          <span>{m.stage === "regular" ? `Week ${m.period}` : STAGE_LABEL[m.stage]}</span>
          <strong>{winner ? `${winner.manager} won` : "Tied"}</strong>
          <b className="big" style={winner ? paint(winner.look) : undefined}>{glue(winner === b ? `${m.home_w}-${m.home_l}` : `${m.home_l}-${m.home_w}`)}{m.home_t > 0 && glue(`-${m.home_t}`)}</b>
        </summary>
        <table>
          <thead><tr><th scope="col">{name(m.away_id)}</th><th scope="col"><span className="sr-only">Category</span></th><th scope="col">{name(m.home_id)}</th></tr></thead>
          <tbody>
            {categories.map((k) => (
              <tr key={k}>
                <td style={paint(a.look)} className={split?.away.includes(k) ? c.up : ""}>{fmtStat(k, m.away_stats[k])}</td>
                <th scope="row">{k}</th>
                <td style={paint(b.look)} className={split?.home.includes(k) ? c.up : ""}>{fmtStat(k, m.home_stats[k])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </li>
  );
}

function Mirror({ a, b, rows }: { a: Person; b: Person; rows: { cat: string; a: number; t: number; b: number }[] }) {
  const most = Math.max(...rows.flatMap((r) => [r.a, r.b]), 1);
  return (
    <table className={c.mirror}>
      <thead><tr><th scope="col">{a.manager}</th><th scope="col"><span className="sr-only">Category</span></th><th scope="col">{b.manager}</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.cat}>
            {([[a, r.a], [b, r.b]] as const).map(([p, n], i) => {
              const cell = <td key={p.manager}><span className="big" style={{ ...paint(p.look), width: `max(38px, ${(n / most) * 100}%)` }} data-none={n === 0 || undefined}>{n}</span></td>;
              return i ? [<th key="cat" scope="row">{r.cat}{r.t > 0 && <small>{r.t} tied</small>}</th>, cell] : cell;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Careers({ a, b }: { a: Person; b: Person }) {
  const flags = (p: Person) => p.rings.length ? <span className={c.flags} style={paint(p.look)}>{p.rings.map((y) => <Link key={y} href={`/history/${y}`} className="big">{y}</Link>)}</span> : "None";
  const rows: [string, (p: Person) => React.ReactNode][] = [
    ["Championships", flags],
    ["Lost in the final", (p) => (p.runnerUps.length ? list(p.runnerUps) : "Never")],
    ["Playoffs", (p) => `${p.playoffs.length} of ${p.seasons} ${p.seasons === 1 ? "season" : "seasons"}`],
    ["All-time record", (p) => glue(fmtRecord(p.w, p.l, p.t))],
    ["Win pct", (p) => fmtPct(p.pct)],
  ];
  return (
    <table className={c.careers}>
      <thead><tr><th scope="col" style={paint(a.look)}>{a.manager}</th><th scope="col"><span className="sr-only">Career</span></th><th scope="col" style={paint(b.look)}>{b.manager}</th></tr></thead>
      <tbody>{rows.map(([label, show]) => <tr key={label}><td>{show(a)}</td><th scope="row">{label}</th><td>{show(b)}</td></tr>)}</tbody>
    </table>
  );
}
