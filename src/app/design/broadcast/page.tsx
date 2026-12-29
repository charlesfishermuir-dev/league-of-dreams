import { Barlow, Barlow_Condensed } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { fmtPct, fmtRecord, loadHistory } from "@/lib/history";
import { leagueView, type TeamView } from "@/lib/teams";
import { Compare, DesignNav, pickLogo, type Search } from "../shared";
import c from "./broadcast.module.css";

const big = Barlow_Condensed({ subsets: ["latin"], weight: "800", style: "italic", variable: "--big" });
const text = Barlow({ subsets: ["latin"], weight: ["500", "700"], variable: "--text" });
const paint = (t: TeamView) => ({ "--c": t.color, "--i": t.ink, "--t": t.trim, "--p": t.pos, "--f": t.whole ? "contain" : "cover", "--b": t.whole ?? "transparent" }) as React.CSSProperties;

function Flags({ t }: { t: TeamView }) {
  if (!t.titles.length) return null;
  return <ul className={c.flags} aria-label="Championships">{t.titles.map((y) => <li key={y}>{y}</li>)}</ul>;
}

export default async function Broadcast({ searchParams }: { searchParams: Search }) {
  const logo = await pickLogo(searchParams, "plate");
  const v = leagueView(await loadHistory());
  const champ = v.champion;
  const winners = v.active.filter((t) => t !== champ && t.titles.length);
  const hungry = v.active.filter((t) => t !== champ && !t.titles.length);

  return (
    <div className={`${big.variable} ${text.variable} ${c.page}`}>
      <header className={c.head}>
        <Link href="/design" className={c.logo}><Logo kind={logo} main="#fff" accent={logo === "script" ? "#e0262e" : "#111316"} ground="#111316" /></Link>
        <DesignNav />
      </header>

      <h1 className={c.sr}>Teams</h1>
      {champ && (
        <Link href={`/teams/${champ.slug}`} className={c.champ} style={paint(champ)}>
          {champ.logo && <Image src={champ.logo} alt="" width={900} height={900} sizes="(max-width: 760px) 100vw, 50vw" priority />}
          <div className={c.lead}>
            <p className={c.reign}>{v.streak > 1 ? `Champions ${v.streak} years running` : `${v.championYear} champions`}</p>
            <h2>{champ.name}</h2>
            <p className={c.fact}>{champ.fact}</p>
            <Flags t={champ} />
          </div>
          <dl className={c.lower}>
            <div><dt>Manager</dt><dd>{champ.manager}</dd></div>
            <div><dt>All time</dt><dd>{fmtRecord(champ.w, champ.l, champ.t)}</dd></div>
            <div><dt>Win pct</dt><dd>{fmtPct(champ.pct)}</dd></div>
            <div><dt>Playoffs</dt><dd>{champ.playoffs} of {champ.seasons} seasons</dd></div>
          </dl>
        </Link>
      )}

      <h2 className={c.break}>Champions</h2>
      {winners.map((t) => (
        <Link key={t.slug} href={`/teams/${t.slug}`} className={`${c.bar} ${t.titles.length >= 3 ? c.tall : ""}`} style={paint(t)}>
          {t.logo && <Image src={t.logo} alt="" width={420} height={420} sizes="(max-width: 760px) 34vw, 300px" />}
          <div className={c.body}>
            <h3>{t.name}</h3>
            <p className={c.who}>{t.manager} <span>{fmtRecord(t.w, t.l, t.t)}, {fmtPct(t.pct)}</span></p>
            <p className={c.line}>{t.fact}</p>
          </div>
          <Flags t={t} />
        </Link>
      ))}

      <h2 className={c.break}>No title yet</h2>
      <div className={c.pairs}>
        {hungry.map((t) => (
          <Link key={t.slug} href={`/teams/${t.slug}`} className={`${c.bar} ${c.half}`} style={paint(t)}>
            {t.logo && <Image src={t.logo} alt="" width={420} height={420} sizes="(max-width: 760px) 34vw, 240px" />}
            <div className={c.body}>
              <h3>{t.name}</h3>
              <p className={c.who}>{t.manager} <span>{fmtRecord(t.w, t.l, t.t)}, {fmtPct(t.pct)}</span></p>
              <p className={c.line}>{t.fact}</p>
            </div>
          </Link>
        ))}
      </div>

      <h2 className={c.break}>Former teams</h2>
      <ul className={c.former}>
        {v.former.map((t) => (
          <li key={t.slug}>
            <Link href={`/teams/${t.slug}`}>
              <strong>{t.name}</strong> <span>{t.manager}</span> <span>{t.first === t.last ? t.first : `${t.first}–${t.last}`}</span>
              {t.titles.length > 0 && <em>Champion {t.titles.join(", ")}</em>}
            </Link>
          </li>
        ))}
      </ul>
      <p className={c.note}>All-time records count 2020 as one normal season. <Link href="/history#how-2020-counts">How 2020 is counted</Link></p>
      <Compare look="broadcast" logo={logo} />
    </div>
  );
}
