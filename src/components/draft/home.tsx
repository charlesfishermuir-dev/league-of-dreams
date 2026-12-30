import Image from "next/image";
import Link from "next/link";
import { LotteryCountdown } from "@/components/lottery-countdown";
import { draftTeamName, fmtChance, LOTTERY_SPOTS, loadDrafts, loadLotterySchedule, pickProbabilities, playoffSlots, ROUNDS, upcomingLottery, type Draft, type LotterySchedule } from "@/lib/draft";
import { busts, keepers, loadAllPicks, longRun, ranked, statLine, steals, THROUGH, withEarly, type Pick } from "@/lib/draft-picks";
import { fit, glue } from "@/lib/fit";
import { loadHistory, type History } from "@/lib/history";
import { cap, initials, list, paint, teamLook, word, type Look } from "@/lib/teams";
import c from "./draft.module.css";

/** `pretend` shows the page as it looks before a lottery (only for the design preview). */
export async function DraftHome({ pretend }: { pretend?: "odds" | "countdown" }) {
  const [h, { drafts, lotteries, odds }] = await Promise.all([loadHistory(), loadDrafts()]);
  const picks = await loadAllPicks(h), all = withEarly(drafts), since = picks[0]?.year;
  const up = upcomingLottery(h, odds);
  const drawn = !pretend && (lotteries.has(up.draftYear) || drafts.some((d) => d.year === up.draftYear));
  const schedule: LotterySchedule | null = drawn ? null
    : pretend === "countdown" ? { year: up.draftYear, run_at: new Date(Date.now() + 3 * 86_400_000).toISOString(), status: "scheduled", last_error: null }
    : pretend ? null : await loadLotterySchedule(up.draftYear);

  const [best, ...more] = steals(picks), missed = busts(picks).slice(0, 8), long = longRun(picks).slice(0, 8), kept = keepers(picks).slice(0, 10);
  const open = picks.filter((p) => p.year === up.draftYear && p.franchise_id && !p.player);

  return (
    <div className="wide">
      {schedule && <div className={c.soon}><LotteryCountdown year={up.draftYear} runAt={schedule.run_at} lastError={schedule.last_error} /></div>}
      {best && <Hero p={best} since={since} />}
      <nav className={c.jump} aria-label="On this page">
        {!drawn && <a href="#odds">{up.draftYear} lottery odds</a>}
        {open.length > 0 && <a href="#owners">Who owns the {up.draftYear} picks</a>}
        <a href="#keepers">Best picks overall</a><a href="#steals">Best steals</a><a href="#misses">Biggest misses</a><a href="#boards">Every draft</a><a href="#lottery">Lottery rules</a>
      </nav>

      {!drawn && <Odds h={h} up={up} />}
      {open.length > 0 && <Owners picks={open} year={up.draftYear} h={h} />}

      <Keepers picks={kept} />

      <section id="steals">
        <div className={c.pad}>
          <h2 className={`big ${c.h2}`}>Nine more steals</h2>
          <p>Players taken after the first round who gave the most that same season, compared with what a pick in that spot usually gives.</p>
        </div>
        <ol className={c.steals}>
          {more.slice(0, 9).map((p) => (
            <li key={`${p.year}-${p.pick}`} style={paint(p.look)}>
              <Link href={`/draft/${p.year}`}>
                <span className={c.at}><small>Pick</small><b className="big">{p.pick}</b></span>
                <span className={`fit-box ${c.who}`}>
                  <strong className="big fit" style={fit(p.name!)}>{p.name}</strong>
                  <span>{glue(statLine(p.out))}</span>
                  <span>{p.team}, {p.year}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
        <p className={c.note}>
          Every pick is scored on our 12 categories using full major-league stats, even if the player was traded or dropped along the way. These lists cover {since} to {THROUGH}. The 2020 season was 60 games.
        </p>
      </section>

      <section id="misses" className={c.worst}>
        <div className={c.pad}>
          <h2 className={`big ${c.h2}`}>The biggest misses</h2>
          <p>Early picks who, by our scoring, fell well short of a roster spot that season and haven&apos;t been worth one since. Rookies and prospects aren&apos;t counted, because those picks were made for later.</p>
        </div>
        <ol className={c.misses}>
          {missed.map((p) => (
            <li key={`${p.year}-${p.pick}`}>
              <Link href={`/draft/${p.year}`}>
                <b className="big">{p.pick}</b>
                <strong className="big">{p.name}</strong>
                <span className={c.how}>{glue(statLine(p.out))}</span>
                <span className={c.by} style={paint(p.look)}>{p.team}, {p.year}</span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section>
        <div className={c.pad}>
          <h2 className={`big ${c.h2}`}>Picks that kept paying</h2>
          <p>The most value from draft day through {THROUGH}, whichever team he was on. Longer bar, more value.</p>
        </div>
        <ol className={c.long}>
          {long.map((p) => (
            <li key={`${p.year}-${p.pick}`}>
              <Link href={`/draft/${p.year}`} style={{ ...paint(p.look), "--len": p.out.total / long[0].out.total } as React.CSSProperties}>
                <span className={c.bar} aria-hidden />
                <span className={c.paid}><strong className="big">{p.name}</strong><span>Pick {p.pick} in {p.year}, {p.team}. {cap(word(p.out.seasons))} good {p.out.seasons === 1 ? "season" : "seasons"}.</span></span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <Years h={h} drafts={all} picks={picks} />

      <section id="lottery" className={c.rules}>
        <h2 className={`big ${c.h2}`}>How the order is set</h2>
        <div>
          <h3>Picks 1 to 8</h3>
          <p>The eight teams that miss the playoffs go into the lottery. Worse records get more balls. Picks are drawn one at a time, and a team&apos;s balls come out once it is drawn.</p>
        </div>
        <div>
          <h3>Picks 9 to 12</h3>
          <p>The two semifinal losers go first, worse regular-season record ahead, then the runner-up. The champion picks last.</p>
        </div>
        <div>
          <h3>Every round</h3>
          <p>The order is the same in all {word(ROUNDS)} rounds. A traded pick keeps its spot and changes hands.</p>
        </div>
        <div>
          <h3>One draw, on the record</h3>
          <p>The lottery runs on this site and can only be run once. The random numbers are saved and shown with the results.</p>
        </div>
        {!drawn && up.complete && playoffSlots(h, up.basedOn).length === 4 && (
          <div><h3>Already set for {up.draftYear}</h3><p>{playoffSlots(h, up.basedOn).map((t, i) => `${9 + i}. ${t.team_name}`).join(", ")}.</p></div>
        )}
      </section>
    </div>
  );
}

function Hero({ p, since }: { p: ReturnType<typeof steals>[number]; since: number }) {
  return (
    <section className={c.hero} style={paint(p.look)}>
      <div className={c.tale}>
        <h1 className="fit-box"><span className={`big fit ${c.star}`} style={fit(p.name!)}>{p.name}</span></h1>
        <p className={c.lead}>The best steal since {since}. {p.team} waited until pick {p.pick} in {p.year}, then got the {ranked(p.out.rank!)} in baseball by our categories.</p>
        <p className={c.nums}>{statLine(p.out).split(", ").map((s) => { const [n, ...unit] = s.split(" "); return <span key={s}><b className="big">{glue(n)}</b> {unit.join(" ") || (n.includes("-") ? "record" : "average")}</span>; })}</p>
      </div>
      <div className={c.big22}><span>Pick</span><b className="big">{p.pick}</b></div>
      <Logo look={p.look} name={p.team} className={c.pic} sizes="(max-width: 1000px) 100vw, 34vw" priority />
    </section>
  );
}

/** One row per pick, with a block for each season the team kept him. */
function Keepers({ picks }: { picks: Pick[] }) {
  const from = Math.min(...picks.map((p) => p.year)), years = Array.from({ length: THROUGH - from + 1 }, (_, i) => from + i);
  return (
    <section id="keepers">
      <div className={c.pad}>
        <h2 className={`big ${c.h2}`}>The best picks overall</h2>
        <p>Judged as keepers: everything a player gave the team that drafted him, for as long as that team kept him, compared with what a pick in that spot usually brings.</p>
      </div>
      <ol className={c.kept}>
        {picks.map((p, i) => {
          const k = p.out!.kept!, last = p.year + k.seasons - 1;
          return (
            <li key={`${p.year}-${p.pick}`} style={paint(p.look)}>
              <Link href={`/draft/${p.year}`}>
                <b className="big">{i + 1}</b>
                <span className={`fit-box ${c.who}`}>
                  <strong className="big fit" style={fit(p.name!)}>{p.name}</strong>
                  <span>Pick {p.pick} in {p.year}, {p.team}</span>
                  <span>{k.still ? `Still on the team after ${word(k.seasons)} seasons` : `Kept for ${word(k.seasons)} seasons, through ${last}`}{k.good < k.seasons ? `, ${word(k.good)} of them good` : k.seasons > 1 ? ", all of them good" : ""}</span>
                </span>
              </Link>
              <span className={c.held} aria-hidden style={{ gridTemplateColumns: `repeat(${years.length}, 1fr)` }}>
                {years.map((y) => <i key={y} data-on={(y >= p.year && y <= last) || undefined}>’{String(y).slice(2)}</i>)}
              </span>
            </li>
          );
        })}
      </ol>
      <p className={c.note}>A player counts for each season in a row that he finished with the team that picked him. This list starts with the {from} draft, because earlier rosters weren&apos;t saved. A good season is one worth a roster spot by our 12 categories.</p>
    </section>
  );
}

function Logo({ look, name, className, sizes, priority }: { look: Look; name: string; className: string; sizes: string; priority?: boolean }) {
  return <div className={className}>{look.logo ? <Image src={look.logo} alt="" width={800} height={800} sizes={sizes} priority={priority} /> : <i className="big">{initials(name)}</i>}</div>;
}

/** Each team's picks for the draft that hasn't happened yet, a row per team and a column per round. */
function Owners({ picks, year, h }: { picks: Pick[]; year: number; h: History }) {
  const active = h.franchises.filter((f) => f.active);
  const rows = active.map((f) => ({ f, look: teamLook(f.slug), mine: picks.filter((p) => p.franchise_id === f.id) }))
    .sort((a, b) => b.mine.length - a.mine.length || (a.mine[0]?.pick ?? 99) - (b.mine[0]?.pick ?? 99));
  const most = rows[0].mine.length, top = rows.filter((r) => r.mine.length === most), fewest = Math.min(...rows.map((r) => r.mine.length)), low = rows.filter((r) => r.mine.length === fewest);
  return (
    <section id="owners">
      <div className={c.pad}>
        <h2 className={`big ${c.h2}`}>{list(top.map((r) => r.f.name))} {top.length > 1 ? "each own" : "own"} {most} of the {picks.length} picks in {year}</h2>
        <p>{list(low.map((r) => r.f.name))} {low.length > 1 ? "have" : "has"} the fewest, {word(fewest)}. White picks came by trade.</p>
      </div>
      <div className={c.rounds} aria-hidden><span />{Array.from({ length: ROUNDS }, (_, i) => <span key={i}>Round {i + 1}</span>)}</div>
      <ul className={c.owners}>
        {rows.map(({ f, look, mine }) => (
          <li key={f.id} style={paint(look)}>
            <Link href={`/teams/${f.slug}`} className={c.owner}>
              {look.logo && <Image src={look.logo} alt="" width={160} height={160} sizes="90px" />}
              <span className="fit-box"><strong className="big fit" style={fit(f.name)}>{f.name}</strong></span>
              <b className="big">{mine.length}</b>
            </Link>
            {Array.from({ length: ROUNDS }, (_, r) => {
              const here = mine.filter((p) => p.round === r + 1);
              return (
                <div key={r} className={c.cell} data-empty={here.length ? undefined : ""}>
                  <span className={c.rd}>Round {r + 1}</span>
                  {here.map((p) => <span key={p.pick} className={p.from ? c.got : c.own}><b className="big">{p.pick}</b>{p.from && <small>from {p.from}</small>}</span>)}
                </div>
              );
            })}
          </li>
        ))}
      </ul>
      <p className={c.more}><Link href={`/draft/${year}`}>The {year} board, round by round</Link></p>
    </section>
  );
}

function Years({ h, drafts, picks }: { h: History; drafts: Draft[]; picks: Pick[] }) {
  return (
    <section id="boards">
      <div className={c.pad}><h2 className={`big ${c.h2}`}>Every draft on record</h2><p>Who went first, and who jumped furthest in the lottery. The lottery results start in 2020.</p></div>
      <ol className={c.years}>
        {drafts.map((d) => {
          const first = picks.find((p) => p.year === d.year && p.pick === 1);
          const jump = d.order.filter((o) => o.how === "lottery" && o.seed).sort((a, b) => b.seed! - b.slot - (a.seed! - a.slot))[0];
          return (
            <li key={d.year} style={paint(first?.look ?? teamLook(""))}>
              <Link href={`/draft/${d.year}`}>
                <b className="big">{d.year}</b>
                <span className={`fit-box ${c.first}`}>
                  <strong className="big fit" style={fit(first?.name ?? first?.team ?? "")}>{first?.name ?? first?.team}</strong>
                  <span>{first?.name ? `First pick, ${first.team}${first.from ? `, from ${first.from}` : ""}` : `Own the first pick${first?.from ? `, from ${first.from}` : ""}`}</span>
                </span>
                {jump && jump.seed! > jump.slot && (
                  <span className={c.jumped}>{draftTeamName(h, d, jump.franchise_id)} jumped {word(jump.seed! - jump.slot)} {jump.seed! - jump.slot === 1 ? "spot" : "spots"} to pick {jump.slot}</span>
                )}
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Odds({ h, up }: { h: History; up: ReturnType<typeof upcomingLottery> }) {
  const probs = up.oddsSet ? pickProbabilities(up.entrants.map((e) => e.balls!)) : null;
  const total = up.entrants.reduce((s, e) => s + (e.balls ?? 0), 0);
  return (
    <section id="odds">
      <div className={c.pad}>
        <h2 className={`big ${c.h2}`}>{up.draftYear} lottery odds</h2>
        <p>{up.complete ? `From the final ${up.basedOn} standings.` : `If the season ended today. These change until the ${up.basedOn} regular season is over.`}</p>
      </div>
      {!probs ? <p className={c.note}>The commissioner hasn&apos;t posted the odds yet.</p> : (
        <>
          <div className={`table-scroll ${c.odds}`} tabIndex={0} role="region" aria-label={`${up.draftYear} lottery odds`}>
            <table>
              <thead><tr><th scope="col">Team</th><th scope="col">Balls</th>{Array.from({ length: LOTTERY_SPOTS }, (_, i) => <th key={i} scope="col">Pick {i + 1}</th>)}</tr></thead>
              <tbody>
                {up.entrants.map((e, i) => {
                  const slug = h.franchiseById.get(e.ts.franchise_id)!.slug;
                  return (
                    <tr key={e.ts.id}>
                      <th scope="row" style={paint(teamLook(slug))}><Link href={`/teams/${slug}`}>{e.ts.team_name}</Link><small>{glue(`${e.ts.wins}-${e.ts.losses}-${e.ts.ties}`)}</small></th>
                      <td>{e.balls} of {total}</td>
                      {probs[i].map((p, k) => <td key={k}><i style={{ height: `${Math.min(p, 1) * 100}%` }} aria-hidden /><span>{fmtChance(p)}</span></td>)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className={c.note}>Each team&apos;s chance of landing each pick. The worst record is listed first.</p>
        </>
      )}
    </section>
  );
}
