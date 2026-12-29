import { Libre_Franklin, Source_Serif_4 } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { fmtPct, fmtRecord, loadHistory, ordinal } from "@/lib/history";
import { leagueView, type TeamView } from "@/lib/teams";
import { Compare, DesignNav, pickLogo, type Search } from "../shared";
import c from "./program.module.css";

const head = Libre_Franklin({ subsets: ["latin"], weight: ["600", "900"], variable: "--head" });
const text = Source_Serif_4({ subsets: ["latin"], variable: "--text" });
/** White page: a team whose main color is white prints in its second color. */
const paint = (t: TeamView) => {
  const [color, ink] = t.color === "#ffffff" ? [t.trim, t.color] : [t.color, t.ink];
  return { "--c": color, "--i": ink, "--t": t.trim, "--p": t.pos, "--f": t.whole ? "contain" : "cover", "--b": t.whole ?? "transparent" } as React.CSSProperties;
};

/** Every season on one line: a pennant for a title, a block for the playoffs, a bare number otherwise. */
function Line({ t, years }: { t: TeamView; years: number[] }) {
  const by = new Map(t.years.map((y) => [y.year, y]));
  return (
    <ol className={c.years} aria-label={`${t.name} finishes by season`}>
      {years.map((y) => {
        const s = by.get(y);
        const what = !s ? "not in the league" : s.finish === "champion" ? "champion" : `${ordinal(s.place)} in the regular season${s.finish === "runner_up" ? ", lost the championship" : s.finish ? ", made the playoffs" : ""}`;
        return (
          <li key={y} title={`${y}: ${what}`}>
            <small aria-hidden>{`’${String(y).slice(2)}`}</small>
            <span aria-hidden className={!s ? c.out : s.finish === "champion" ? c.won : s.finish ? c.in : ""}>{s ? s.finish === "champion" ? "" : s.place : ""}</span>
            <span className={c.sr}>{y}: {what}</span>
          </li>
        );
      })}
    </ol>
  );
}
function Pennants({ t }: { t: TeamView }) {
  return t.titles.length ? <ul className={c.pennants} aria-label="Championships">{t.titles.map((y) => <li key={y}>{y}</li>)}</ul> : null;
}

export default async function Program({ searchParams }: { searchParams: Search }) {
  const logo = await pickLogo(searchParams, "moon");
  const v = leagueView(await loadHistory());
  const champ = v.champion;
  const rest = v.active.filter((t) => t !== champ);

  return (
    <div className={`${head.variable} ${text.variable} ${c.page}`}>
      <header className={c.head}>
        <Link href="/design" className={c.logo}><Logo kind={logo} main="#111" accent={logo === "script" ? "#c8202c" : "#111"} ground="#fff" /></Link>
        <DesignNav />
      </header>

      {champ && (
        <section className={c.lead} style={paint(champ)}>
          <Link href={`/teams/${champ.slug}`} className={c.photo}>{champ.logo && <Image src={champ.logo} alt={`${champ.name} logo`} width={800} height={1000} sizes="(max-width: 760px) 100vw, 420px" priority />}</Link>
          <div>
            <h1><Link href={`/teams/${champ.slug}`}>{champ.name} {v.streak > 1 ? "win it all again" : "win it all"}</Link></h1>
            <p className={c.deck}>{champ.fact} {champ.manager}&apos;s team has made the playoffs in {champ.playoffs} of its {champ.seasons} seasons and is {fmtRecord(champ.w, champ.l, champ.t)} all time.</p>
            <Pennants t={champ} />
            <Line t={champ} years={v.years} />
          </div>
        </section>
      )}

      <div className={c.key}>
        <h2>All twelve teams, season by season</h2>
        <p><span className={c.keyWon} aria-hidden /> Champion <span className={c.keyIn} aria-hidden>3</span> Made the playoffs <span className={c.keyNo} aria-hidden>9</span> Missed. Numbers are regular-season finishes.</p>
      </div>

      {rest.map((t) => (
        <article key={t.slug} className={c.team} style={paint(t)}>
          <Link href={`/teams/${t.slug}`} className={c.crest}>{t.logo && <Image src={t.logo} alt="" width={300} height={300} sizes="180px" />}</Link>
          <div className={c.name}>
            <h3><Link href={`/teams/${t.slug}`}>{t.name}</Link></h3>
            <p>{t.manager}. <span className={c.nb}>{fmtRecord(t.w, t.l, t.t)}</span>, {fmtPct(t.pct)}</p>
            <p className={c.fact}>{t.fact}</p>
          </div>
          <div className={c.right}><Pennants t={t} /><Line t={t} years={v.years} /></div>
        </article>
      ))}

      <section className={c.former}>
        <h2>Former teams</h2>
        <ul>
          {v.former.map((t) => (
            <li key={t.slug}>
              <Link href={`/teams/${t.slug}`}><strong>{t.name}</strong></Link>, {t.manager}, {t.first === t.last ? t.first : `${t.first}–${t.last}`}.{t.titles.length > 0 && <b> Champion in {t.titles.join(", ")}.</b>}
            </li>
          ))}
        </ul>
        <p>All-time records count 2020 as one normal season. <Link href="/history#how-2020-counts">How 2020 is counted</Link></p>
      </section>
      <Compare look="program" logo={logo} />
    </div>
  );
}
