import { Alfa_Slab_One, Libre_Franklin } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { fmtPct, fmtRecord, loadHistory } from "@/lib/history";
import { leagueView, type TeamView } from "@/lib/teams";
import { Compare, DesignNav, pickLogo, type Search } from "../shared";
import c from "./wall.module.css";

const slab = Alfa_Slab_One({ subsets: ["latin"], weight: "400", variable: "--slab" });
const text = Libre_Franklin({ subsets: ["latin"], variable: "--text" });
const paint = (t: TeamView) => ({ "--c": t.color, "--i": t.ink, "--t": t.trim, "--p": t.pos, "--f": t.whole ? "contain" : "cover", "--b": t.whole ?? "transparent" }) as React.CSSProperties;

function Banner({ year, team }: { year: number; team: TeamView }) {
  return <span className={c.mini} style={paint(team)}>{year}</span>;
}

export default async function Wall({ searchParams }: { searchParams: Search }) {
  const logo = await pickLogo(searchParams, "script");
  const v = leagueView(await loadHistory());
  const champ = v.champion;
  const rest = v.active.filter((t) => t !== champ);

  return (
    <div className={`${slab.variable} ${text.variable} ${c.page}`}>
      <header className={c.head}>
        <Link href="/design" className={c.logo}><Logo kind={logo} main="#fff" accent={logo === "script" ? "#f2c230" : "#0a2119"} ground="#0f3d2e" /></Link>
        <DesignNav />
      </header>

      <section className={c.rafters} aria-label="Every championship">
        <ol>
          {v.banners.map(({ year, team }) => (
            <li key={year}>
              <Link href={`/history/${year}`} style={paint(team)} className={c.banner} aria-label={`${year} champion: ${team.name}`}>
                <b>{year}</b>
                {team.logo ? <Image src={team.logo} alt="" width={96} height={96} sizes="72px" /> : <i>{team.name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</i>}
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <h1 className={c.h1}>Teams</h1>

      {champ && (
        <Link href={`/teams/${champ.slug}`} className={c.champ} style={paint(champ)}>
          {champ.logo && <Image src={champ.logo} alt="" width={700} height={700} sizes="(max-width: 760px) 100vw, 520px" priority />}
          <div>
            <p className={c.reign}>{v.championYear} champions{v.streak > 1 && `, ${v.streak} in a row`}</p>
            <h2>{champ.name}</h2>
            <p>{champ.manager}</p>
            <p className={c.fact}>{champ.fact}</p>
            <p>{fmtRecord(champ.w, champ.l, champ.t)} all time, {fmtPct(champ.pct)}</p>
          </div>
        </Link>
      )}

      <div className={c.wall}>
        {rest.map((t) => (
          <Link key={t.slug} href={`/teams/${t.slug}`} style={paint(t)} className={`${c.sign} ${t.titles.length >= 3 ? c.big : t.titles.length ? c.mid : c.small}`}>
            {t.logo && <Image src={t.logo} alt="" width={420} height={420} sizes="(max-width: 760px) 40vw, 300px" />}
            <div>
              <h2>{t.name}</h2>
              <p>{t.manager}, since {t.first}</p>
              <p className={c.fact}>{t.fact}</p>
              {t.titles.length > 0 && <p className={c.minis} aria-label={`Championships: ${t.titles.join(", ")}`}>{t.titles.map((y) => <Banner key={y} year={y} team={t} />)}</p>}
            </div>
          </Link>
        ))}
      </div>

      <section className={c.track}>
        <h2>Former teams</h2>
        <ul>
          {v.former.map((t) => (
            <li key={t.slug}>
              <Link href={`/teams/${t.slug}`}>
                <strong>{t.name}</strong>
                <span>{t.manager}, {t.first === t.last ? t.first : `${t.first}–${t.last}`}{t.titles.length > 0 && `. Champion in ${t.titles.join(", ")}`}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p>All-time records count 2020 as one normal season. <Link href="/history#how-2020-counts">How 2020 is counted</Link></p>
      </section>
      <Compare look="wall" logo={logo} />
    </div>
  );
}
