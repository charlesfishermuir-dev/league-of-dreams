import Image from "next/image";
import Link from "next/link";
import { LotteryCountdown } from "@/components/lottery-countdown";
import { MatchupBar } from "@/components/matchup";
import { Trophy } from "@/components/trophy";
import { UpdatedLine } from "@/components/live";
import { champions, fmtRecord, hasPlayed, managerTotals, type History, type Matchup } from "@/lib/history";
import { bigHeadshot, fmtDateRange, fmtDay, loadCurrentSeason, loadRecentTransactions, loadRoster, standingsRows, type RosterPlayer, type Transaction } from "@/lib/live";
import { loadDraftPicks, loadLotterySchedule, MINUTE_OLD, ROUNDS, type DraftPick } from "@/lib/draft";
import { fit } from "@/lib/fit";
import { loadConfig } from "@/lib/league";
import { playerHref } from "@/lib/player-href";
import { mlbId } from "@/lib/players";
import { excerpt, fmtNewsDate, loadNews } from "@/lib/news";
import { leagueView, paint, teamLook } from "@/lib/teams";
import c from "./home.module.css";

const DAY = 86_400_000;
const PLAYOFF_SPOTS = 4;

export async function Home() {
  const cur = await loadCurrentSeason();
  const { h, season, periods } = cur;
  const week = cur.currentPeriod;
  const period = periods.find((p) => p.period === week);
  const games = cur.matchups.filter((m) => m.period === week);
  const live = games.some((m) => m.status === "live");
  const over = !live && week === periods.at(-1)?.period && games.length > 0 && games.every((m) => m.status === "final");
  const v = leagueView(h);
  const [moves, news, lottery, picks, config, roster] = await Promise.all([
    loadRecentTransactions(40).then((g) => g.slice(0, 6)),
    loadNews(3),
    loadLotterySchedule(season.year + 1, MINUTE_OLD),
    loadDraftPicks(season.year + 1, MINUTE_OLD),
    loadConfig(),
    v.champion && v.championYear ? loadRoster(v.championYear, v.champion.id) : Promise.resolve([]),
  ]);
  const lotterySoon = lottery?.status === "scheduled" && new Date(lottery.run_at).getTime() - Date.now() < 14 * DAY;
  const movesFresh = (moves[0]?.[0].occurred_at && Date.now() - new Date(moves[0][0].occurred_at).getTime() < 21 * DAY);

  return (
    <div className="wide">
      <h1 className="sr-only">League of Dreams</h1>
      {over ? <Champion h={h} matchups={cur.matchups} categories={season.categories} /> : (
        <Week games={games} h={h} categories={season.categories} title={period?.label ?? "This week"} dates={fmtDateRange(period)} week={week}>
          <UpdatedLine status={cur.sync.get("matchups")} live={live} />
        </Week>
      )}
      {lotterySoon && <div className={c.pad}><LotteryCountdown year={season.year + 1} runAt={lottery!.run_at} lastError={lottery!.last_error} /></div>}
      {news.length > 0 && (
        <section className={c.pad}>
          <h2 className={`big ${c.h2}`}>News</h2>
          <ul className={c.news}>
            {news.map((n) => (
              <li key={n.id}><Link href={`/news/${n.slug}`}><strong className="big">{n.title}</strong><span>{fmtNewsDate(n.published_at)}</span><p>{excerpt(n.body, 160)}</p></Link></li>
            ))}
          </ul>
        </section>
      )}
      {!over && <Race h={h} year={season.year} matchups={cur.matchups} />}
      {over && <NextDraft h={h} year={season.year + 1} picks={picks} keepers={config?.max_keepers} deadline={config?.keeper_deadline ?? null} />}
      <TrophyRoom h={h} roster={roster} />
      {movesFresh && moves.length > 0 && <Moves h={h} groups={moves} />}
    </div>
  );
}

function Week({ games, h, categories, title, dates, week, children }: {
  games: Matchup[]; h: History; categories: string[]; title: string; dates: string; week: number; children?: React.ReactNode;
}) {
  // Lead with the final when there is one, otherwise the closest game going.
  const rank = (m: Matchup) => (m.stage === "final" ? 0 : m.status === "live" ? 1 : 2) * 100 + Math.abs(m.home_w - m.home_l);
  const [lead, ...rest] = [...games].sort((a, b) => rank(a) - rank(b));
  return (
    <section>
      <div className={c.weekHead}>
        <h2 className="big">{title}</h2>
        <div><p>{dates}</p>{children}</div>
      </div>
      {lead ? <MatchupBar m={lead} h={h} categories={categories} lead /> : <p className={c.pad}>No matchups this week. The next ones are on the <Link href="/schedule" className="underline">schedule</Link>.</p>}
      <div className={c.games}>{rest.map((m) => <MatchupBar key={m.id} m={m} h={h} categories={categories} />)}</div>
      <p className={c.more}><Link href={`/schedule/${week}`}>Every category in every matchup</Link></p>
    </section>
  );
}

function Champion({ h, matchups, categories }: { h: History; matchups: Matchup[]; categories: string[] }) {
  const v = leagueView(h), champ = v.champion;
  if (!champ) return null;
  const final = matchups.find((m) => m.stage === "final");
  const loserId = final && (final.winner_id === final.home_id ? final.away_id : final.home_id);
  const loser = loserId && h.teamSeason.get(`${final.year}:${loserId}`)?.team_name;
  const [w, l] = final ? [Math.max(final.home_w, final.home_l), Math.min(final.home_w, final.home_l)] : [0, 0];
  const semis = matchups.filter((m) => m.stage === "semifinal");
  return (
    <section>
      <Link href={`/teams/${champ.slug}`} className={c.champ} style={paint(champ)}>
        {champ.logo && <Image src={champ.logo} alt="" width={900} height={900} sizes="(max-width: 760px) 100vw, 46vw" priority />}
        <div>
          <div className="fit-box">
          <p className={`big ${c.year}`}>{v.championYear} champions</p>
          <p className={`big fit ${c.champName}`} style={fit(champ.name)}>{champ.name}</p>
          </div>
          <p className={c.how}>
            {loser && <>{champ.manager}&apos;s team beat {loser} <span className="whitespace-nowrap">{w}-{l}{final.home_t ? `-${final.home_t}` : ""}</span> in the championship. </>}
            {v.streak > 1 && `That makes ${v.streak} in a row.`}
          </p>
        </div>
      </Link>
      {final && <MatchupBar m={final} h={h} categories={categories} />}
      <div className={c.games}>{semis.map((m) => <MatchupBar key={m.id} m={m} h={h} categories={categories} />)}</div>
    </section>
  );
}

const joinNames = (n: string[]) => (n.length < 2 ? n.join("") : `${n.slice(0, -1).join(", ")} and ${n.at(-1)}`);

function NextDraft({ h, year, picks, keepers, deadline }: { h: History; year: number; picks: DraftPick[]; keepers?: number; deadline: string | null }) {
  const first = picks.filter((p) => p.round === 1 && p.franchise_id);
  if (!first.length) return null;
  const owned = new Map<number, number>();
  for (const p of first) owned.set(p.franchise_id!, (owned.get(p.franchise_id!) ?? 0) + 1);
  const most = Math.max(...owned.values());
  const top = [...owned].filter(([, n]) => n === most).map(([id]) => h.franchiseById.get(id)!.name);
  const days = deadline ? Math.ceil((new Date(deadline).getTime() - Date.now()) / DAY) : -1;
  return (
    <section className={c.draft}>
      <div className={c.pad}>
        <h2 className={`big ${c.h2}`}>
          {most > 1 && top.length <= 2 ? `${joinNames(top)} ${top.length > 1 ? `each own ${most}` : `own ${most}`} of the first ${first.length} picks` : `The ${year} first round`}
        </h2>
        <p>
          The {year} draft is {ROUNDS} rounds.{keepers ? ` Every team can keep up to ${keepers} players.` : ""}
          {days > 0 && <strong> Keepers are due in {days} {days === 1 ? "day" : "days"}.</strong>}
        </p>
      </div>
      <ol className={c.picks}>
        {first.map((p) => {
          const f = h.franchiseById.get(p.franchise_id!)!, look = teamLook(f.slug);
          const via = p.origin_franchise_id && p.origin_franchise_id !== p.franchise_id ? h.franchiseById.get(p.origin_franchise_id)?.name : null;
          return (
            <li key={p.pick} style={paint(look)}>
              <Link href={`/teams/${f.slug}`}>
                <b className="big">{p.pick}</b>
                {look.logo && <Image src={look.logo} alt="" width={240} height={240} sizes="200px" />}
                <span className="fit-box"><strong className="big fit" style={fit(f.name)}>{f.name}</strong>{via && <small>from {via}</small>}</span>
              </Link>
            </li>
          );
        })}
      </ol>
      <p className={c.more}><Link href={`/draft/${year}`}>All {ROUNDS} rounds of the {year} draft</Link></p>
    </section>
  );
}

/** The best of the champion's own roster in the categories that carry a team, straight from the season stats. */
function leaders(roster: RosterPlayer[]) {
  const best = (stat: string) => roster.filter((p) => Number(p.stats?.[stat]) > 0).sort((a, b) => Number(b.stats[stat]) - Number(a.stats[stat]))[0];
  return ([["HR", "home runs"], ["SB", "stolen bases"], ["K", "strikeouts"], ["SV", "saves"]] as const).flatMap(([k, label]) => {
    const p = best(k);
    return p ? [{ p, value: p.stats[k], label }] : [];
  });
}

function TrophyRoom({ h, roster }: { h: History; roster: RosterPlayer[] }) {
  const champs = champions(h).filter((x) => x.champion);
  const v = leagueView(h), best = leaders(roster);
  const stars = [...new Map(best.filter((b) => b.p.headshot_url).map((b) => [b.p.name, { name: b.p.name, photo: bigHeadshot(b.p.headshot_url!) }])).values()].slice(0, 2);
  const rings = managerTotals(h).filter((m) => m.rings.length > 1).sort((a, b) => b.rings.length - a.rings.length || b.rings.at(-1)! - a.rings.at(-1)!);
  return (
    <section className={c.trophy}>
      <div className={c.cup}><Trophy champions={champs.map((x) => ({ year: x.season.year, team: x.champion!.team_name }))} stars={stars} /></div>
      <div className={c.room}>
        <h2 className={`big ${c.h2}`}>{champs.length} champions on one trophy</h2>
        <p>Every winner since {champs[0]?.season.year} is engraved on the barrel. Drag to spin it.</p>
        <ol className={c.rings}>
          {rings.map((m) => (
            <li key={m.manager} style={paint(teamLook(m.franchiseSlugs.at(-1)!, m.last))}>
              <span className="big">{m.manager}</span>
              <span className={c.flags}>{m.rings.map((y) => <b key={y} className="big">{y}</b>)}</span>
            </li>
          ))}
        </ol>
        <p className={c.moreIn}><Link href="/history">The full history</Link></p>
      </div>
      {v.champion && best.length > 0 && (
        <div className={c.stars} style={paint(v.champion)}>
          <h2 className="big">Who carried the {v.championYear} {v.champion.name}</h2>
          <ul>
            {best.map(({ p, value, label }) => (
              <li key={label}>
                {/* eslint-disable-next-line @next/next/no-img-element -- headshots come from Fantrax's server */}
                {p.headshot_url && <img src={bigHeadshot(p.headshot_url)} alt="" width={120} height={120} loading="lazy" />}
                <span><b className="big">{value}</b> {label}<strong>{mlbId(p.player_id) ? <Link prefetch={false} href={playerHref(mlbId(p.player_id)!, p.name)}>{p.name}</Link> : p.name}</strong></span>
              </li>
            ))}
          </ul>
          <p>Full-season totals for players on the final roster.</p>
        </div>
      )}
    </section>
  );
}

function Race({ h, year, matchups }: { h: History; year: number; matchups: Matchup[] }) {
  const teams = h.teamSeasons.filter((t) => t.year === year).sort((a, b) => a.place - b.place);
  if (!teams.some(hasPlayed)) return null; // no race until the first week ends
  return (
    <section className={c.pad}>
      <h2 className={`big ${c.h2}`}>The playoff race</h2>
      <ol className={c.race}>
        {standingsRows(teams, matchups).map((r, i) => {
          const f = h.franchiseById.get(r.ts.franchise_id)!;
          return (
            <li key={r.ts.id} style={paint(teamLook(f.slug))} className={i === PLAYOFF_SPOTS ? c.cut : ""}>
              <Link href={`/teams/${f.slug}`}>
                <b className="big">{r.ts.place}</b><strong>{r.ts.team_name}</strong>
                <span className="num">{fmtRecord(r.ts.wins, r.ts.losses, r.ts.ties)}</span><span>{r.streak}</span>
              </Link>
            </li>
          );
        })}
      </ol>
      <p className={c.moreIn}><Link href="/standings">Full standings</Link> <Link href="/standings/odds">Playoff odds</Link></p>
    </section>
  );
}

const MOVE: Record<string, string> = { claim: "Added", drop: "Dropped", trade: "Traded" };
function Moves({ h, groups }: { h: History; groups: Transaction[][] }) {
  const team = (id: number | null) => (id ? h.franchiseById.get(id)?.name : undefined);
  return (
    <section className={c.pad}>
      <h2 className={`big ${c.h2}`}>Latest moves</h2>
      <ul className={c.moves}>
        {groups.map((g) => (
          <li key={g[0].fantrax_set_id}>
            <p><strong>{g.some((t) => t.type === "trade") ? "Trade" : team(g[0].franchise_id)}</strong> <span>{fmtDay(g[0].occurred_at)}</span></p>
            {g.map((t) => <p key={t.id}><span>{MOVE[t.type] ?? t.type}</span> {(() => { const id = mlbId(t.player_id); return id ? <Link prefetch={false} href={playerHref(id, t.player_name)}>{t.player_name}</Link> : t.player_name; })()}{t.type === "trade" && ` to ${team(t.franchise_id)}`}</p>)}
          </li>
        ))}
      </ul>
    </section>
  );
}
