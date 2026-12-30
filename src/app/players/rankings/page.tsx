/* eslint-disable @next/next/no-img-element -- player photos come from MLB's or Fantrax's server, already sized */
import type { Metadata } from "next";
import Link from "next/link";
import { fit } from "@/lib/fit";
import { loadHistory } from "@/lib/history";
import { posLabel } from "@/lib/league";
import { bigHeadshot, loadCurrentSeason } from "@/lib/live";
import { loadPhotos } from "@/lib/mlb";
import { playerHref } from "@/lib/player-href";
import { loadHeadshots, loadOwners } from "@/lib/players";
import { loadRankings, playsAt, type View } from "@/lib/rank-list";
import { SIDES } from "@/lib/rankings";
import { paint, teamLook } from "@/lib/teams";
import c from "./rankings.module.css";

export const metadata: Metadata = { title: "Player rankings", description: "Every big leaguer ranked by what he's worth in League of Dreams: our 12 categories, our lineup spots, our weekly matchups." };

type Props = { searchParams: Promise<{ view?: string; pos?: string; free?: string; show?: string }> };
const POS: [string, string][] = [["", "Everyone"], ["C", "Catchers"], ["1B", "First basemen"], ["2B", "Second basemen"], ["3B", "Third basemen"], ["SS", "Shortstops"], ["OF", "Outfielders"], ["P", "Pitchers"], ["SP", "Starting pitchers"], ["RP", "Relief pitchers"]], STEP = 50;
const JOB: Record<string, string> = { C: "catcher", "1B": "first baseman", "2B": "second baseman", "3B": "third baseman", SS: "shortstop", OF: "outfielder", UT: "hitter", SP: "starting pitcher", RP: "relief pitcher" };
const LEVEL: Record<number, string> = { 11: "Triple-A", 12: "Double-A", 13: "High-A", 14: "Single-A", 16: "rookie ball" };
const signed = (n: number) => { const s = Math.abs(n).toFixed(1); return s === "0.0" ? s : n < 0 ? `−${s}` : `+${s}`; };

export default async function Rankings({ searchParams }: Props) {
  const sp = await searchParams, data = await loadRankings();
  const tabs: [View, string][] = data.next ? [["next", data.on ? `Rest of ${data.next}` : `${data.next} forecast`], ["season", data.on ? `${data.year} so far` : `${data.year} season`], ["three", "Three years"], ["prospects", "Prospects"]] : [["season", `${data.year} season`]];
  const view = tabs.find(([k]) => k === sp.view)?.[0] ?? tabs[0][0], pos = POS.some(([k]) => k === sp.pos) ? sp.pos! : "", show = Math.min(600, Math.max(STEP, Number(sp.show) || STEP));
  const [h, cur] = await Promise.all([loadHistory(), loadCurrentSeason()]), [owners, faces, mlb] = await Promise.all([loadOwners(cur.year), loadHeadshots(cur.year), loadPhotos()]);
  const team = (id: number) => h.franchiseById.get(owners.get(id) ?? -1), face = (id: number, w: number) => (mlb ? mlb(id, w) : faces.get(id));
  const all = data.views[view].filter((r) => playsAt(r.player, pos) && !(sp.free && owners.has(r.id))), list = all.slice(0, show), top = all[0], best = top && team(top.id);
  const link = (o: Record<string, string>) => { const q = new URLSearchParams(Object.entries({ view: view === tabs[0][0] ? "" : view, pos, free: sp.free ?? "", ...o }).filter(([, v]) => v)).toString(); return `/players/rankings${q ? `?${q}` : ""}`; };
  const big = top && (mlb ? mlb(top.id, 640) : faces.get(top.id) ? bigHeadshot(faces.get(top.id)!) : null);
  const when = view === "three" ? `from ${data.next} through ${data.next! + 2}` : view === "next" ? (data.on ? `over a full season at the pace we expect from here` : `in ${data.next}`) : data.on ? `so far in ${data.year}` : `in ${data.year}`;

  return (
    <div className="wide">
      {top && (
        <section className={c.hero} style={paint(best ? teamLook(best.slug) : { color: "#24282d", ink: "#ffffff", trim: "#ffffff", pos: "50% 50%", logo: null })}>
          <div className={c.pic} data-none={!big || undefined}>{big && <img src={big} alt="" width={640} height={640} fetchPriority="high" />}</div>
          <div className={c.tale}>
            <h1 className={c.h1}>Player rankings</h1>
            <div className="fit-box"><p className="big fit" style={fit(top.player.name)}>{top.player.name}</p></div>
            {view === "prospects"
              ? <p className={c.why}>The {sp.free ? "best" : "No. 1"} prospect{pos && ` among ${POS.find(([k]) => k === pos)![1].toLowerCase()}`}{sp.free ? " nobody owns" : best ? `, owned by ${best.name}` : ", and nobody owns him"}. Players like him went on to be worth {top.value.toFixed(1)} category wins over five seasons, on average.</p>
              :             <p className={c.why}>The {sp.free ? "best " : "No. 1 "}{pos === "P" ? "pitcher" : pos ? JOB[pos] : "player"}{sp.free ? " nobody owns" : best ? `, owned by ${best.name}` : ", and nobody owns him"}. {view === "season" ? "He was" : "We expect him to be"} worth {top.value.toFixed(1)} more category wins {when} than the usual pickup at his position.</p>}
          </div>
        </section>
      )}
      <nav className={c.tabs} aria-label="Which ranking">{tabs.map(([k, label]) => <Link key={k} prefetch={false} scroll={false} href={link({ view: k === tabs[0][0] ? "" : k })} aria-current={k === view ? "page" : undefined}>{label}</Link>)}</nav>
      <form action="/players/rankings" className={c.find}>
        {view !== tabs[0][0] && <input type="hidden" name="view" value={view} />}
        <label>Position<select name="pos" defaultValue={pos}>{POS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
        <label className={c.check}><input type="checkbox" name="free" value="1" defaultChecked={!!sp.free} />Only players nobody owns</label>
        <button>Show</button>
        <Link href="/players" className={c.stats}>Player stats</Link>
      </form>
      <ol className={c.list}>
        {list.map((r) => {
          const p = r.player, f = team(p.id), src = face(p.id, 120), two = "R" in r.cats && "W" in r.cats, cats = (["hit", "pit"] as const).flatMap((s) => (SIDES[s][0] in r.cats ? [SIDES[s]] : []));
          return (
            <li key={p.id}>
              <Link prefetch={false} href={playerHref(p.id, p.name)} data-two={two || undefined}>
                <b className={`big ${c.rank}`}>{r.rank}</b>
                {src ? <img src={src} alt="" width={96} height={96} loading="lazy" /> : <i className={c.blank} />}
                <span className={c.who}><strong>{p.name}</strong><small>{posLabel(p).replaceAll(",", ", ")}, {p.team ?? "no team"}{p.on_il && ", injured"}</small><small>No. {r.posRank} {JOB[r.pos]}</small></span>
                <span className={c.own}>{f ? <b style={paint(teamLook(f.slug))}>{f.name}</b> : <i>Free agent</i>}</span>
                <span className={c.value}><b className="big">{r.value < 0 ? "−" : ""}{Math.abs(r.value).toFixed(1)}</b><span className="sr-only"> category wins</span></span>
                {r.prospect ? <span className={c.young}>{r.player.stats.AB || r.player.stats.IP ? "Has played in the majors" : `Reached ${LEVEL[r.prospect.level]}`}, age {Math.floor(r.prospect.age)}{r.prospect.drafted && `, pick ${r.prospect.drafted[1]} in ${r.prospect.drafted[0]}`}</span> : view !== "three" && <span className={c.cats}>{cats.map((row) => <span key={row[0]}>{row.map((k) => {
                  const v = r.cats[k], size = Math.min(1, Math.abs(v) / 3);
                  return <span key={k} className={c.cat}><small>{k}</small>{signed(v)}<i aria-hidden data-low={v < 0 || undefined} style={{ width: `${size * 100}%` }} /></span>;
                })}</span>)}</span>}
              </Link>
            </li>
          );
        })}
      </ol>
      {!list.length && <p className={c.empty}>Nobody matches. Try another position, or include players who are owned.</p>}
      {all.length > show && show < 600 && <p className={c.more}><Link prefetch={false} scroll={false} href={link({ show: String(show + STEP) })}>Show more</Link></p>}
      <section className={c.how}>
        <h2 className="big">How it works</h2>
        <div>
          <p>The big number is category wins: how many more of our weekly categories a team would win with him than with the usual pickup at his position, the best players left once every roster is full. The numbers beside it show where those wins come from, and they add up to it.</p>
          <p><strong>Our matchups set the prices.</strong> A stat is worth more when our weekly matchups are usually close in it. Those gaps come from every regular week the league played from 2023 to 2026. Average, OPS, ERA and WHIP count for more the more a player plays.</p>
          <p><strong>Position counts.</strong> A catcher is compared with the catchers left over once twelve teams have filled their rosters, a shortstop with the leftover shortstops. Someone who plays several positions counts where he helps most.</p>
          {data.next && <p><strong>The forecast</strong> uses each player&apos;s last three big-league seasons, his age and his playing time, and expects unusual years to even out.{data.on && " This season counts for more every week."} We tested it on 2022 through 2026: it ordered players better than their previous season did every year. It doesn&apos;t know about injuries, trades or new jobs, and rookies are rated the way prospects are.</p>}
          {data.next && <p><strong>Three years</strong> adds how players of the same age and worth have held up over the two seasons after. It&apos;s there for keeper and trade decisions.</p>}
          {data.next && <p><strong>Prospects</strong> are compared with every minor leaguer since 2006: age for the level, numbers against that league, position, and where MLB clubs drafted them. The number is what players like that went on to be worth here over five seasons, busts included, so it&apos;s an average. Most prospects end up worth nothing and a few end up worth far more. It hasn&apos;t read a scouting report: on the prospects we drafted from 2018 to 2024, our own managers were better at finding the big ones.</p>}
        </div>
      </section>
    </div>
  );
}
