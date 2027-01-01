/* eslint-disable @next/next/no-img-element -- player photos come from MLB's or Fantrax's server, already sized */
import type { Metadata } from "next";
import Link from "next/link";
import { SortLinks } from "@/components/sort-links";
import { fit } from "@/lib/fit";
import { loadHistory } from "@/lib/history";
import { findPlayers, posLabel, today, type Player } from "@/lib/league";
import { bigHeadshot, loadCurrentSeason } from "@/lib/live";
import { loadPhotos, loadStatSeason } from "@/lib/mlb";
import { playerHref } from "@/lib/player-href";
import { loadHeadshots, loadOwners } from "@/lib/players";
import { playsAt } from "@/lib/rank-list";
import { enough, fmtOf, fmtReal, MAIN, owed, STATS, type Group, type Savant } from "@/lib/savant";
import { loadSavant } from "@/lib/savant-data";
import { supabase } from "@/lib/supabase";
import { paint, teamLook } from "@/lib/teams";
import c from "./savant.module.css";

export const metadata: Metadata = { title: "Baseball Savant numbers", description: "Who's been lucky, who's been unlucky, and who hits it hardest, with the League of Dreams team that owns him." };

type Props = { searchParams: Promise<{ side?: string; view?: string; pos?: string; sort?: string; up?: string; free?: string; show?: string }> };
type View = "unlucky" | "lucky" | "skills";
const STEP = 50, VIEWS: [View, string][] = [["unlucky", "Unlucky"], ["lucky", "Lucky"], ["skills", "Skills"]];
const POS: Record<Group, [string, string][]> = { hitting: [["", "All hitters"], ["C", "Catchers"], ["1B", "First basemen"], ["2B", "Second basemen"], ["3B", "Third basemen"], ["SS", "Shortstops"], ["OF", "Outfielders"]], pitching: [["", "All pitchers"], ["SP", "Starting pitchers"], ["RP", "Relief pitchers"]] };
/** The six skills that fit in a row. The rest are on his page. */
const SHOWN: Record<Group, string[]> = { hitting: ["exit_velocity_avg", "hard_hit_percent", "barrel_batted_rate", "avg_swing_speed", "whiff_percent", "sprint_speed"], pitching: ["fastball_avg_speed", "k_percent", "bb_percent", "whiff_percent", "hard_hit_percent", "barrel_batted_rate"] };

export default async function SavantPage({ searchParams }: Props) {
  const sp = await searchParams, g: Group = sp.side === "pitching" ? "pitching" : "hitting", hit = g === "hitting", main = MAIN[g];
  const view = VIEWS.find(([k]) => k === sp.view)?.[0] ?? "unlucky", pos = POS[g].some(([k]) => k === sp.pos) ? sp.pos! : "", show = Math.min(500, Math.max(STEP, Number(sp.show) || STEP));
  const cols = SHOWN[g].map((k) => STATS[g].find((s) => s.key === k)!), sort = cols.find((s) => s.key === sp.sort) ?? cols[0], up = view === "skills" && !!sp.up;
  const [h, cur, season] = await Promise.all([loadHistory(), loadCurrentSeason(), loadStatSeason(today()).catch(() => null)]);
  const [owners, faces, mlb, data, players] = await Promise.all([loadOwners(cur.year), loadHeadshots(cur.year), loadPhotos(), season ? loadSavant(g, season.year) : null, findPlayers(supabase, { pos: hit ? "UT" : "P", limit: 5000 })]);
  const team = (id: number) => h.franchiseById.get(owners.get(id) ?? -1), least = data ? enough(data.all.values()) : 0;
  const link = (o: Record<string, string>) => { const q = new URLSearchParams(Object.entries({ side: hit ? "" : g, view: view === "unlucky" ? "" : view, pos, sort: view === "skills" && sort !== cols[0] ? sort.key : "", up: up ? "1" : "", free: sp.free ?? "", ...o }).filter(([, v]) => v)).toString(); return `/players/savant${q ? `?${q}` : ""}`; };

  type Item = { p: Player; s: Savant; gap: number };
  const all = players.flatMap((p): Item[] => { const s = data?.all.get(p.id), gap = s && owed(g, s); return s && gap !== undefined && s.n >= least && playsAt(p, pos) && !(sp.free && owners.has(p.id)) ? [{ p, s, gap }] : []; });
  const list = view === "skills" ? all.filter((x) => x.s.stats[sort.key] !== undefined).sort((a, b) => (!!sort.low !== up ? 1 : -1) * (a.s.stats[sort.key] - b.s.stats[sort.key])) : all.filter((x) => (view === "unlucky" ? x.gap > 0 : x.gap < 0)).sort((a, b) => (view === "unlucky" ? b.gap - a.gap : a.gap - b.gap));
  const top = list[0], best = top && team(top.p.id), big = top && (mlb ? mlb(top.p.id, 640) : faces.get(top.p.id) ? bigHeadshot(faces.get(top.p.id)!) : null), rows = list.slice(0, show);

  return (
    <div className="wide">
      <section className={c.hero} style={paint(best ? teamLook(best.slug) : { color: "#24282d", ink: "#ffffff", trim: "#ffffff", pos: "50% 50%", logo: null })}>
        <div className={c.pic} data-none={!big || undefined}>{big && <img src={big} alt="" width={640} height={640} fetchPriority="high" />}</div>
        <div className={c.tale}>
          <h1 className={c.h1}>Baseball Savant numbers{data && `, ${data.year}`}</h1>
          {top ? <>
            <div className="fit-box"><p className="big fit" style={fit(top.p.name)}>{top.p.name}</p></div>
            <p className={c.why}>{view === "skills" ? `${up ? "Last" : "First"} in ${sort.label.toLowerCase()}: ${fmtOf(sort, top.s.stats[sort.key])}${sort.unit ? ` ${sort.unit}` : ""}.` : `${hit ? "He hit for" : "He had"} ${hit ? `a ${fmtReal(main, top.s.real[main])} OPS` : `a ${fmtReal(main, top.s.real[main])} ERA`}. Savant expected ${fmtReal(main, top.s.fair[main])}.`} {best ? `${best.name} ${best.name.endsWith("s") ? "own" : "owns"} him.` : "Nobody owns him."}</p>
          </> : <p className={c.why}>{data ? "Nobody matches. Try another position, or include players who are owned." : "Savant's numbers aren't loading right now. They'll be back here on their own."}</p>}
        </div>
      </section>
      <nav className={c.tabs} aria-label="Hitters or pitchers">
        {(["hitting", "pitching"] as const).map((k) => <Link key={k} prefetch={false} scroll={false} href={link({ side: k === "hitting" ? "" : k, pos: "", sort: "", up: "" })} aria-current={k === g ? "page" : undefined}>{k === "hitting" ? "Hitters" : "Pitchers"}</Link>)}
      </nav>
      <nav className={c.views} aria-label="Which list">{VIEWS.map(([k, label]) => <Link key={k} prefetch={false} scroll={false} href={link({ view: k === "unlucky" ? "" : k, sort: "", up: "" })} aria-current={k === view ? "page" : undefined}>{label}</Link>)}</nav>
      <form action="/players/savant" className={c.find}>
        {!hit && <input type="hidden" name="side" value={g} />}{view !== "unlucky" && <input type="hidden" name="view" value={view} />}{view === "skills" && <input type="hidden" name="sort" value={sort.key} />}{up && <input type="hidden" name="up" value="1" />}
        <label>Position<select key={g} name="pos" defaultValue={pos}>{POS[g].map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
        <label className={c.check}><input type="checkbox" name="free" value="1" defaultChecked={!!sp.free} />Only players nobody owns</label>
        <button>Show</button>
      </form>
      <div id="list" className={c.top} />
      <div className={c.cols} data-luck={view !== "skills" || undefined}>
        <span>At least {least} {hit ? "trips to the plate" : "batters faced"}{view === "skills" && <small> Tap a stat to sort. Tap it again to flip the order.</small>}</span>
        {view === "skills" ? <SortLinks keys={cols} now={sort.key} up={up} href={(k, turned) => link({ sort: k, up: turned ? "1" : "" })} /> : <><b>{main}</b><b>Expected</b><b>Gap</b></>}
      </div>
      <ol className={c.list}>
        {rows.map(({ p, s, gap }) => {
          const f = team(p.id), face = mlb ? mlb(p.id, 120) : faces.get(p.id);
          return (
            <li key={p.id}>
              <Link prefetch={false} href={playerHref(p.id, p.name)} data-luck={view !== "skills" || undefined}>
                {face ? <img src={face} alt="" width={96} height={96} loading="lazy" /> : <i className={c.blank} />}
                <span className={c.who}><strong>{p.name}</strong><small>{posLabel(p).replaceAll(",", ", ")}, {p.team ?? "no team"}{p.on_il && ", injured"}</small></span>
                <span className={c.own}>{f ? <b style={paint(teamLook(f.slug))}>{f.name}</b> : <i>Free agent</i>}</span>
                {view === "skills" ? cols.map((x) => <span key={x.key} className={c.n} data-on={x === sort || undefined}><span className="sr-only">{x.label} </span>{fmtOf(x, s.stats[x.key]).replace("%", "")}</span>)
                  : <><span className={c.n}><span className="sr-only">{main} </span>{fmtReal(main, s.real[main])}</span><span className={c.n}><span className="sr-only">expected </span>{fmtReal(main, s.fair[main])}</span><span className={c.n} data-on><span className="sr-only">gap </span>{fmtReal(main, Math.abs(gap))}</span></>}
              </Link>
            </li>
          );
        })}
      </ol>
      {list.length > show && show < 500 && <p className={c.more}><Link prefetch={false} scroll={false} href={link({ show: String(show + STEP) })}>Show more</Link></p>}
      <section className={c.how}>
        <h2 className="big">What it means</h2>
        <div>
          {view === "skills" ? cols.map((s) => <p key={s.key}><strong>{s.label}.</strong> {s.what}{s.unit ? `, in ${s.unit === "mph" ? "miles an hour" : "feet a second"}` : ", as a percentage"}.{s.low && " Lower is better."}</p>) : <>
            <p><strong>Expected {main}</strong> is what {hit ? "a hitter's" : "the"} contact, strikeouts and walks usually lead to. A line drive right at the shortstop counts as the hit it usually is. {view === "unlucky" ? `These players did worse than that.` : `These players did better than that.`}</p>
            {hit
              ? <p><strong>How much to trust it.</strong> We checked 2015 through 2025, leaving out the short 2020 season. Of the 25 unluckiest hitters each year, 153 of 225 had a better OPS the next season. Of the luckiest, 167 of 225 got worse. But unusual seasons tend to even out anyway, and expected OPS was only slightly better than plain OPS at calling the next year.</p>
              : <p><strong>How much to trust it.</strong> We checked 2015 through 2025, leaving out the short 2020 season. Of the 25 unluckiest pitchers each year, 178 of 225 had a better ERA the next season. Of the luckiest, 190 of 225 got worse. Unusual seasons tend to even out anyway, but expected ERA called the next year better than plain ERA in all nine tries.</p>}
            <p>It doesn&apos;t know about ballparks or defense, and some players beat it year after year.</p>
          </>}
          <p>The numbers come from <a href="https://baseballsavant.mlb.com" target="_blank" rel="noopener noreferrer">Baseball Savant</a>, MLB&apos;s tracking site, which updates overnight.</p>
        </div>
      </section>
    </div>
  );
}
