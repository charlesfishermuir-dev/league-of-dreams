/* eslint-disable @next/next/no-img-element -- player photos come from MLB's server, already sized */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { SavantPanel } from "@/components/savant/player";
import { fit } from "@/lib/fit";
import { fmtStat, loadHistory, ordinal } from "@/lib/history";
import { addDays, fmtDate, must, posLabel, today, type Game, type Player } from "@/lib/league";
import { bigHeadshot, fmtDay, loadCurrentSeason } from "@/lib/live";
import { addUp, cat, innings, loadCareer, loadClubs, loadGameLog, loadPhotos, loadStatSeason, oldPhoto, type GameLine, type Group, type Line, type SeasonLine } from "@/lib/mlb";
import { playerId } from "@/lib/player-href";
import { loadHeadshots, loadLeagueStory, loadOwners, loadPlayer, type LeagueStory } from "@/lib/players";
import { loadPitches, loadSavant } from "@/lib/savant-data";
import { supabase } from "@/lib/supabase";
import { cap, paint, teamLook, word, type Look } from "@/lib/teams";
import c from "./player.module.css";

export const revalidate = 300;
export const generateStaticParams = () => [];

type Props = { params: Promise<{ slug: string }> };
const FREE: Look = { color: "#24282d", ink: "#ffffff", trim: "#ffffff", pos: "50% 50%", logo: null };
const CATS: Record<Group, string[]> = { hitting: ["R", "HR", "RBI", "SB", "AVG", "OPS"], pitching: ["W", "L", "SV", "K", "ERA", "WHIP"] };
const LONG: Record<string, string> = { R: "Runs", HR: "Home runs", RBI: "Runs batted in", SB: "Stolen bases", AVG: "Average", OPS: "OPS", W: "Wins", L: "Losses", SV: "Saves", K: "Strikeouts", ERA: "ERA", WHIP: "WHIP" };

/** The player, from our own list or from MLB's when he's retired, plus who owns him. MLB being down never takes the page down. */
async function find(params: Props["params"]) {
  const id = playerId((await params).slug);
  if (!id) return null;
  const [player, h, cur, career] = await Promise.all([loadPlayer(id), loadHistory(), loadCurrentSeason(), loadCareer(id).catch(() => null)]);
  const name = player?.name ?? career?.bio.name;
  if (!name) return null;
  const [owners, story, faces, mlb] = await Promise.all([loadOwners(cur.year), loadLeagueStory(h, id, name), loadHeadshots(cur.year), loadPhotos()]);
  const face = faces.get(id), photo = !player ? { src: oldPhoto(id, 640), cut: false } : mlb ? { src: mlb(id, 900), cut: true } : face ? { src: bigHeadshot(face), cut: false } : null;
  if (!player && !story.picks.length && !story.stints.length) return null; // retired, and never ours
  const f = h.franchiseById.get(owners.get(id) ?? -1);
  return { id, player, name, h, career, story, photo, owner: f && { slug: f.slug, name: f.name, look: teamLook(f.slug) } };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await find(params);
  if (!p) return {};
  return { title: p.name, description: `${p.name}'s stats, recent games and League of Dreams history. ${p.owner ? `On ${p.owner.name}.` : p.player ? "A free agent." : "Not with an MLB club now."}`, robots: p.owner || p.story.picks.length ? undefined : { index: false } };
}

export default async function PlayerPage({ params }: Props) {
  const p = await find(params);
  if (!p) notFound();
  const { id, player, name, career, story, photo, owner } = p, now = today();
  const season = await loadStatSeason(now).catch(() => null);
  const [log, clubs, games] = await Promise.all([
    season ? loadGameLog(id, season.year).catch(() => null) : null,
    loadClubs(season?.year ?? Number(now.slice(0, 4))).catch(() => new Map<number, { abbr: string; name: string }>()),
    player?.team_id && player.level === 1 ? must<Game[]>(supabase.from("mlb_games").select("*").gte("day", now).or(`home_team.eq.${player.team_id},away_team.eq.${player.team_id}`).order("day").order("start_at").limit(6)) : [],
  ]);
  const kind = career?.bio.kind ?? (player?.hitter ? (player.positions.some((x) => x === "SP" || x === "RP") ? "both" : "hitting") : "pitching");
  const sides: Group[] = kind === "both" ? ["hitting", "pitching"] : [kind], look = owner?.look ?? FREE;
  const savant = season && player ? (await Promise.all(sides.map(async (g) => { const s = await loadSavant(g, season.year), mine = s?.all.get(id); return mine ? { g, s: mine, year: s!.year, pitches: g === "pitching" ? (await loadPitches(s!.year))?.get(id) : undefined } : null; }))).flatMap((x) => x ?? []) : [];
  const club = (t: number) => clubs.get(t)?.abbr ?? "";
  const stats = sides.map((g) => ({ g, log: log?.[g] ?? [], seasons: career?.seasons[g] ?? [] }));
  const shown = stats.map((s) => ({ ...s, line: s.seasons.find((x) => x.mlb && x.year === season?.year) }));

  return (
    <div className="wide">
      <section className={c.hero} style={paint(look)}>
        <div className={c.pic} data-cut={photo?.cut || undefined} data-old={!player || undefined} data-none={!photo || undefined}>{photo ? <img src={photo.src} alt="" width={640} height={640} fetchPriority="high" /> : <span className="big" aria-hidden>{(player && posLabel(player).split(",")[0]) || ""}</span>}</div>
        <div className={c.tale}>
          <div className="fit-box"><h1 className="big fit" style={fit(name)}>{name}</h1></div>
          <p className={c.fact}>{ownedLine(owner?.name, !!player, story)}</p>
          <p>{about(player, career?.bio, player?.team_id ? clubs.get(player.team_id)?.name : undefined)}</p>
          {player?.on_il && <p className={c.il}>On the injured list</p>}
          {owner && <p><Link href={`/teams/${owner.slug}`} className={c.go}>{owner.name}</Link></p>}
        </div>
        {shown.map(({ g, line }) => line && (
          <dl key={g} className={c.lower} aria-label={`${season!.year} ${g}`}>
            <div className={c.when}><dt>{season!.year}</dt><dd>{line.G} {line.G === 1 ? "game" : "games"}{g === "pitching" && `, ${innings(line.OUTS)} innings`}</dd></div>
            {CATS[g].map((k) => <div key={k}><dt>{LONG[k]}</dt><dd className="big">{fmtStat(k, cat(line, k))}</dd></div>)}
          </dl>
        ))}
      </section>

      {!career && <p className={c.note}>MLB&apos;s stats aren&apos;t loading right now. They&apos;ll be back here on their own, usually within a few minutes.</p>}

      {season && stats.map(({ g, log }) => log.length > 0 && (
        <Fragment key={g}>
          <Lately g={g} log={log} end={season.over ? season.end : now} year={season.year} over={season.over} both={kind === "both"} />
          <Log g={g} log={log} club={club} />
        </Fragment>
      ))}
      {career && season && stats.every((s) => !s.log.length) && player && <p className={c.note}>No big-league games in {season.year}.</p>}

      {savant.map((x) => <SavantPanel key={x.g} {...x} id={id} both={savant.length > 1} />)}

      {games.length > 0 && (
        <section>
          <div className={c.pad}><h2 className={`big ${c.h2}`}>{games[0].day > addDays(now, 7) ? "First games of the season" : "Coming up"}</h2></div>
          <ol className={c.next}>
            {games.map((x) => {
              const home = x.home_team === player!.team_id;
              return <li key={x.pk}><strong>{fmtDate(x.day, { weekday: "short", month: "short", day: "numeric" })}</strong><b className="big">{home ? "vs" : "at"} {club(home ? x.away_team : x.home_team)}</b><span>{x.state === "Live" ? "On now" : x.state === "Final" ? "Final" : x.start_at ? new Date(x.start_at).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" }) + " CT" : "Time not set"}</span></li>;
            })}
          </ol>
        </section>
      )}

      {stats.map(({ g, seasons }) => seasons.length > 0 && <Seasons key={g} g={g} rows={seasons} club={club} both={kind === "both"} />)}
      <Ours story={story} />
    </div>
  );
}

/** Where he stands in our league, in a sentence or two. */
function ownedLine(owner: string | undefined, playing: boolean, s: LeagueStory): string {
  const p = s.picks[0], drafted = p && `Drafted by ${p.team} with pick ${p.pick} in ${p.year}`;
  if (!playing) return drafted ? `${drafted}. Not with an MLB club now.` : "Not with an MLB club now.";
  if (!owner) return `${drafted ? `${drafted}. ` : ""}Nobody owns him right now.`;
  const got = s.moves.find((m) => m.to === owner && m.type !== "drop"), stint = s.stints[0];
  if (got) return `${drafted ? `${drafted}. ` : ""}${owner} ${got.type === "trade" ? `got him from ${got.from}` : "picked him up"} on ${new Date(got.at).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric", year: "numeric" })}.`;
  if (p && stint && p.slug === stint.slug && (p.year >= stint.from || stint.from === s.firstRoster)) return `${drafted}, and still on the team.`;
  if (stint) return `${drafted ? `${drafted}. ` : ""}${stint.from === s.firstRoster ? `With ${owner} since at least ${stint.from}.` : `With ${owner} since ${stint.from}.`}`;
  return drafted ? `${drafted}.` : `On ${owner}.`;
}

function about(p: Player | null, bio: { age: number | null; bats: string; throws: string; pos: string } | undefined, club: string | undefined): string {
  const where = p && !posLabel(p).match(/\b(C|1B|2B|3B|SS|OF)\b/) && p.hitter && p.positions.length ? `${posLabel(p)},UT` : p ? posLabel(p) : bio?.pos ?? "";
  return [
    club && p!.level > 1 ? `${club} minor leagues` : club, where.replaceAll(",", "/"), bio?.age && p && `age ${bio.age}`,
    bio?.bats && bio.throws && (p?.hitter ?? true) && `bats ${bio.bats}`, bio?.throws && `throws ${bio.throws}`,
  ].filter(Boolean).join(", ") + ".";
}

/** The last 7, 15 and 30 days beside the whole season, over a bar for every game. */
function Lately({ g, log, end, year, over, both }: { g: Group; log: GameLine[]; end: string; year: number; over: boolean; both: boolean }) {
  const spans = [7, 15, 30].map((d) => ({ label: `${d} days`, lines: log.filter((x) => x.date > addDays(end, -d) && x.date <= end) }));
  const rows = [...spans, { label: "Season", lines: log }].map((s) => ({ label: s.label, total: addUp(s.lines) })), hit = g === "hitting";
  const size = (x: Line) => (hit ? x.TB : x.K), most = Math.max(...log.map(size), 1);
  return (
    <section>
      <div className={c.pad}>
        <h2 className={`big ${c.h2}`}>{both ? (hit ? "At the plate" : "On the mound") : over ? `How ${year} ended` : "Lately"}</h2>
        {over && <p>Counting back from {fmtDate(end, { month: "long", day: "numeric" })}, the last day of the {year} season.</p>}
      </div>
      <div className={c.scroll} tabIndex={0} role="region" aria-label="Recent stats">
        <table className={c.spans}>
          <thead><tr><th scope="col">Last</th><th scope="col">{hit ? "H-AB" : "IP"}</th>{CATS[g].map((k) => <th key={k} scope="col">{k}</th>)}</tr></thead>
          <tbody>{rows.map(({ label, total }) => (
            <tr key={label}><th scope="row">{label}</th>
              {total.G ? <><td>{hit ? `${total.H}-${total.AB}` : innings(total.OUTS)}</td>{CATS[g].map((k) => <td key={k}>{fmtStat(k, cat(total, k))}</td>)}</> : <td colSpan={7}>{hit ? "Didn't play" : "Didn't pitch"}</td>}
            </tr>
          ))}</tbody>
        </table>
      </div>
      {log.length > 1 && (
        <figure className={c.form}>
          <div aria-hidden style={{ gap: log.length > 60 ? 1 : 3 }}>{[...log].reverse().map((x) => <i key={x.pk} data-big={(hit ? x.HR : x.W) > 0 || undefined} style={{ height: `${Math.max(2, (size(x) / most) * 100)}%` }} />)}</div>
          <figcaption>{hit ? "Total bases in every game he batted in. White means he homered." : "Strikeouts in every game he pitched. White means he got the win."}</figcaption>
        </figure>
      )}
    </section>
  );
}

const FIRST = 10;
function Log({ g, log, club }: { g: Group; log: GameLine[]; club: (t: number) => string }) {
  const hit = g === "hitting", keys = hit ? ["R", "HR", "RBI", "SB"] : ["K", "ER"];
  const table = (rows: GameLine[], head: boolean) => (
    <table className={c.log}>
      <thead className={head ? "" : "sr-only"}><tr><th scope="col">Date</th><th scope="col">Against</th><th scope="col">{hit ? "H-AB" : "IP"}</th>{keys.map((k) => <th key={k} scope="col">{k}</th>)}{!hit && <><th scope="col">H+BB</th><th scope="col"><span className="sr-only">Decision</span></th></>}</tr></thead>
      <tbody>{rows.map((x) => (
        <tr key={x.pk}>
          <th scope="row">{fmtDate(x.date, { month: "short", day: "numeric" })}</th><td>{x.home ? "" : "at "}{club(x.opp)}</td><td>{hit ? `${x.H}-${x.AB}` : innings(x.OUTS)}</td>
          {keys.map((k) => { const v = x[k as keyof Line]; return <td key={k} data-none={v === 0 || undefined}>{v}</td>; })}
          {!hit && <><td>{x.HA + x.BBA}</td><td>{x.W ? "Won" : x.L ? "Lost" : x.SV ? "Save" : ""}</td></>}
        </tr>
      ))}</tbody>
    </table>
  );
  return (
    <section className={c.games}>
      <h3 className={`big ${c.h3}`}>Game by game</h3>
      {table(log.slice(0, FIRST), true)}
      {log.length > FIRST && <details><summary><span>Show all {log.length} games</span></summary>{table(log.slice(FIRST), false)}</details>}
    </section>
  );
}

function Seasons({ g, rows, club, both }: { g: Group; rows: SeasonLine[]; club: (t: number) => string; both: boolean }) {
  const majors = rows.filter((r) => r.mlb), total = addUp(majors), hit = g === "hitting";
  return (
    <section>
      <div className={c.pad}><h2 className={`big ${c.h2}`}>{both ? (hit ? "Every season, hitting" : "Every season, pitching") : "Every season"}</h2></div>
      <div className={c.scroll} tabIndex={0} role="region" aria-label="Season by season">
        <table className={c.seasons}>
          <thead><tr><th scope="col">Year</th><th scope="col">Team</th><th scope="col">{hit ? "G" : "IP"}</th>{CATS[g].map((k) => <th key={k} scope="col">{k}</th>)}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={`${r.year}${r.mlb}`} data-minors={!r.mlb || undefined}>
              <th scope="row">{r.year}</th><td>{r.mlb ? r.teams.map(club).filter(Boolean).join(", ") || "MLB" : r.level}</td><td>{hit ? r.G : innings(r.OUTS)}</td>
              {CATS[g].map((k) => <td key={k}>{fmtStat(k, cat(r, k))}</td>)}
            </tr>
          ))}</tbody>
          {majors.length > 1 && <tfoot><tr><th scope="row" colSpan={2}>Majors</th><td>{hit ? total.G : innings(total.OUTS)}</td>{CATS[g].map((k) => <td key={k}>{fmtStat(k, cat(total, k))}</td>)}</tr></tfoot>}
        </table>
      </div>
      {rows.some((r) => !r.mlb) && <p className={c.note}>Grey rows are minor-league seasons, by level.</p>}
    </section>
  );
}

const MOVED = { claim: "picked him up", drop: "dropped him" } as Record<string, string>;
function Ours({ story }: { story: LeagueStory }) {
  const { picks, stints, moves, firstRoster } = story;
  if (!picks.length && !stints.length && !moves.length) return null;
  return (
    <section>
      <div className={c.pad}>
        <h2 className={`big ${c.h2}`}>In our league</h2>
        {stints.length > 0 && <p>The team that had him when each season ended. Rosters are on record from {firstRoster}.</p>}
      </div>
      <ol className={c.stints}>
        {stints.map((s) => (
          <li key={`${s.slug}${s.from}`}><Link href={`/teams/${s.slug}`} style={paint(s.look)}><b className="big">{s.from === s.to ? s.from : `${s.from} to ${s.to}`}</b><span className="fit-box"><strong className="big fit" style={fit(s.team)}>{s.team}</strong></span><small>{cap(word(s.to - s.from + 1))} {s.to === s.from ? "season" : "seasons"}</small></Link></li>
        ))}
      </ol>
      {(picks.length > 0 || moves.length > 0) && (
        <ul className={c.moves}>
          {moves.map((m) => <li key={m.id}><b>{fmtDay(m.at)}, {new Date(m.at).getFullYear()}</b> {m.type === "trade" ? `Traded from ${m.from} to ${m.to}` : `${m.to} ${MOVED[m.type]}`}</li>)}
          {picks.map((p) => <li key={p.year}><b><Link href={`/draft/${p.year}`}>{p.year} draft</Link></b> {p.team} took him {ordinal(p.pick)}{p.out?.value && p.out.rank && p.out.rank <= 100 ? `. He was the ${p.out.rank === 1 ? "" : `${ordinal(p.out.rank)} `}most valuable player that season by our categories` : ""}.</li>)}
        </ul>
      )}
    </section>
  );
}
