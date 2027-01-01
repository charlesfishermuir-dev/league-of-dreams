/* eslint-disable @next/next/no-img-element -- player photos come from MLB's or Fantrax's server, already sized */
import type { Metadata } from "next";
import Link from "next/link";
import { SortLinks } from "@/components/sort-links";
import { byStat, ENOUGH, LOW } from "@/lib/by-stat";
import { loadHistory } from "@/lib/history";
import { addDays, findPlayers, posLabel, today, type Player } from "@/lib/league";
import { loadCurrentSeason } from "@/lib/live";
import { loadPhotos, loadStatSeason } from "@/lib/mlb";
import { playerHref } from "@/lib/player-href";
import { loadHeadshots, loadOwners } from "@/lib/players";
import { supabase } from "@/lib/supabase";
import { paint, teamLook } from "@/lib/teams";
import c from "./players.module.css";

export const metadata: Metadata = { title: "Players", description: "Every big-league player's stats in our 12 categories, and which League of Dreams team owns him." };

type Props = { searchParams: Promise<{ q?: string; pos?: string; sort?: string; up?: string; free?: string; show?: string }> };
const HIT = ["R", "HR", "RBI", "SB", "AVG", "OPS"], PIT = ["W", "L", "SV", "K", "ERA", "WHIP"], STEP = 50;
const POS: [string, string][] = [["UT", "Hitters"], ["C", "Catchers"], ["1B", "First basemen"], ["2B", "Second basemen"], ["3B", "Third basemen"], ["SS", "Shortstops"], ["OF", "Outfielders"], ["P", "Pitchers"], ["SP", "Starting pitchers"], ["RP", "Relief pitchers"]];

export default async function Players({ searchParams }: Props) {
  const sp = await searchParams, pos = POS.some(([k]) => k === sp.pos) ? sp.pos! : "UT", q = (sp.q ?? "").slice(0, 40).trim();
  const pitching = ["P", "SP", "RP"].includes(pos), asked = (q ? [...HIT, ...PIT] : pitching ? PIT : HIT).includes(sp.sort ?? "") ? sp.sort! : "", up = !!asked && !!sp.up;
  const show = Math.min(500, Math.max(STEP, Number(sp.show) || STEP));
  const [h, cur] = await Promise.all([loadHistory(), loadCurrentSeason()]), [owners, faces, mlb, stats] = await Promise.all([loadOwners(cur.year), loadHeadshots(cur.year), loadPhotos(),
    loadStatSeason(addDays(today(), -1)).catch(() => null)]); // a new season's stats come in the night after Opening Day
  // A name search looks at everybody, minors included, whatever position is picked.
  const found = await findPlayers(supabase, { q, pos: q ? undefined : pos, owned: sp.free ? new Set(owners.keys()) : undefined, limit: 9999 });
  const arm = (p: Player) => !!p.stats.IP && (!(p.hitter && p.stats.AB) || PIT.includes(asked)); // a two-way player shows the side you sort by
  const cats = q ? [...(found.some((p) => !arm(p)) ? HIT : []), ...(found.some(arm) ? PIT : [])] : pitching ? PIT : HIT, sort = asked || (cats.includes("HR") ? "HR" : "K");
  // In a name search, nobody is ranked on a stat his row doesn't show: a reliever's blank hitting line isn't 0 home runs.
  const statsOf = (p: Player) => (q ? (arm(p) ? PIT : HIT) : cats), order = byStat(sort, up), shown = (p: Player) => (statsOf(p).includes(sort) ? p : { ...p, stats: {} });
  const all = found.sort((a, b) => order(shown(a), shown(b))), list = all.slice(0, show), link = (o: Record<string, string>) => `/players?${new URLSearchParams(Object.entries({ q, pos, sort: asked, up: up ? "1" : "", free: sp.free ?? "", ...o }).filter(([, v]) => v))}`;

  return (
    <div className="wide">
      <div className={c.head}>
        <h1 className="big">Players</h1>
        <p className={c.go}><Link href="/players/rankings">Player rankings</Link> <Link href="/players/savant">Savant numbers</Link></p>
        <form action="/players" className={c.find} role="search">
          {asked && <input type="hidden" name="sort" value={asked} />}{up && <input type="hidden" name="up" value="1" />}
          <label className={c.name}>Name<input name="q" type="search" defaultValue={q} autoComplete="off" /></label>
          <label>Position<select name="pos" defaultValue={pos}>{POS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
          <label className={c.check}><input type="checkbox" name="free" value="1" defaultChecked={!!sp.free} />Only players nobody owns</label>
          <button>Search</button>
        </form>
      </div>
      {!q && <nav className={c.tabs} aria-label="Hitters or pitchers">{[["UT", "Hitters"], ["P", "Pitchers"]].map(([k, label]) => <Link key={k} prefetch={false} scroll={false} href={link({ pos: k, sort: "", up: "" })} aria-current={(k === "P") === pitching ? "page" : undefined}>{label}</Link>)}</nav>}
      <div id="list" className={c.top} />
      <div className={c.cols}>
        <span>{q ? `${all.length > show ? `${show}+` : list.length} ${list.length === 1 ? "match" : "matches"}` : `${stats?.year ?? ""} stats${LOW.includes(sort) ? `, at least ${ENOUGH.IP} innings` : ["AVG", "OPS"].includes(sort) ? `, at least ${ENOUGH.AB} at-bats` : ""}`}<small> Tap a stat to sort. Tap it again to flip the order.</small></span>
        {found.length > 0 && <SortLinks keys={cats.map((k) => ({ key: k, short: k, label: k, low: LOW.includes(k) }))} now={sort} up={up} href={(k, turned) => link({ sort: k, up: turned ? "1" : "" })} />}
      </div>
      <ol className={c.list}>
        {list.map((p) => {
          const f = h.franchiseById.get(owners.get(p.id) ?? -1), face = mlb ? mlb(p.id, 120) : faces.get(p.id), mine = statsOf(p), played = mine.some((k) => p.stats[k] !== undefined);
          return (
            <li key={p.id}>
              <Link prefetch={false} href={playerHref(p.id, p.name)}>
                {face ? <img src={face} alt="" width={96} height={96} loading="lazy" /> : <i className={c.blank} />}
                <span className={c.who}><strong>{p.name}</strong><small>{posLabel(p).replaceAll(",", ", ")}, {p.team ?? "no team"}{p.level > 1 && " minors"}{p.on_il && ", injured"}</small></span>
                <span className={c.own}>{f ? <b style={paint(teamLook(f.slug))}>{f.name}</b> : <i>Free agent</i>}</span>
                {played ? mine.map((k) => <span key={k} className={c.n} data-on={k === sort || undefined}><small className={q ? c.tag : "sr-only"}>{k} </small>{p.stats[k] ?? "–"}</span>) : <span className={c.none}>No big-league stats</span>}
              </Link>
            </li>
          );
        })}
      </ol>
      {!list.length && <p className={c.empty}>Nobody matches. Try part of the last name{sp.free && ", or include players who are owned"}.</p>}
      {all.length > show && show < 500 && <p className={c.more}><Link prefetch={false} scroll={false} href={link({ show: String(show + STEP) })}>Show more</Link></p>}
    </div>
  );
}
