import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { GradedTrade } from "@/components/news/graded";
import r from "@/components/news/report.module.css";
import c from "@/components/odds/odds.module.css";
import { fit } from "@/lib/fit";
import { loadHistory } from "@/lib/history";
import { played, signed, totals } from "@/lib/report";
import { loadReport } from "@/lib/report-data";
import { initials, paint, teamLook } from "@/lib/teams";

export const metadata: Metadata = { title: "Trade report card", description: "Every League of Dreams trade this season, and who's getting more out of it." };
export const revalidate = 900;

export default async function ReportPage() {
  const [{ year, over, graded }, h] = await Promise.all([loadReport(), loadHistory()]);
  const teams = totals(graded), scored = graded.filter(played).sort((a, b) => b.gap - a.gap), rest = graded.filter((g) => !played(g));
  const name = (id: number) => h.teamSeason.get(`${year}:${id}`)?.team_name ?? h.franchiseById.get(id)!.name;
  const top = teams[0], net = top ? top.got - top.gave : 0, done = over && !graded.some((g) => g.waiting.length);
  return (
    <div className="wide">
      <div className={c.head}>
        <h1 className="big">{scored.length ? `Who${done ? " won" : "'s winning"} the trades` : "Trade report card"}</h1>
        <p>{!graded.length ? `No trades yet in ${year}. Each one gets a running score here once it's made.` : !scored.length ? "The scores start once the traded players play for their new teams." : net >= 1 ? `${name(top.id)} ${done ? "came out" : "are"} furthest ahead, by ${net.toFixed(1)} category wins.${done ? "" : " Future picks don't count until they're used."}` : "Nobody has pulled away yet."}</p>
      </div>

      {scored.length > 0 && <>
        <table className={c.table}>
          <thead><tr><th scope="col">Team</th><th scope="col">Ahead by</th><th scope="col">What they got</th><th scope="col">What they gave up</th><th scope="col">Trades</th></tr></thead>
          <tbody>
            {teams.map((t) => {
              const slug = h.franchiseById.get(t.id)!.slug, l = teamLook(slug, year), called = name(t.id);
              return (
                <tr key={t.id} className={r.row}>
                  <th scope="row" style={paint(l)}><Link href={`/teams/${slug}`}>{l.logo ? <Image src={l.logo} alt="" width={120} height={120} sizes="60px" /> : <i className="big" aria-hidden>{initials(called)}</i>}<span className="fit-box"><strong className="big fit" style={fit(called)}>{called}</strong></span></Link></th>
                  <td><b className="big">{signed(t.got - t.gave)}</b><small className={c.tag}>ahead by</small></td>
                  <td>{signed(t.got)}<small className={c.tag}>got</small></td>
                  <td>{signed(t.gave)}<small className={c.tag}>gave up</small></td>
                  <td className={c.end}>{t.trades}<small className={c.tag}>{t.trades === 1 ? "trade" : "trades"}</small></td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <section className={c.sec}><h2 className="big">Trade by trade</h2><p>The most one-sided first.</p></section>
        <ol className={r.list}>{scored.map((g) => <GradedTrade key={g.trade.id} g={g} over={over} />)}</ol>
      </>}

      {rest.length > 0 && <>
        <section className={c.sec}><h2 className="big">Not scored</h2></section>
        <ol className={r.list}>{rest.map((g) => <GradedTrade key={g.trade.id} g={g} over={over} />)}</ol>
      </>}

      <section className={c.sec}>
        <h2 className="big">How it works</h2>
        <p>A category win is winning one of the 12 categories in a week. A player&apos;s score is about how many more of those his stats were worth than a free pickup&apos;s at his position. It&apos;s the same measure the player rankings use. Below zero means a pickup would have done more.</p>
        <p>He counts only for the days he was on the team that traded for him, whether he started or sat. A traded draft pick counts once it&apos;s used, as the player taken with it. Later picks score nothing yet, so a team that traded for the future will look behind until then.</p>
      </section>
    </div>
  );
}
