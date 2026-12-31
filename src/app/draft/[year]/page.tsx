import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { Board } from "@/components/draft/board";
import { LotteryReveal, type RevealPick } from "@/components/lottery-reveal";
import { draftTeamName, fmtChance, loadDraftPicks, loadDrafts, pickProbabilities, ROUNDS } from "@/lib/draft";
import { busts, earlyPicks, EARLY_YEARS, longRun, pickView, ranked, statLine, steals, THROUGH, withEarly, type Pick } from "@/lib/draft-picks";
import { fit, glue } from "@/lib/fit";
import { loadHistory } from "@/lib/history";
import { cap, initials, paint, teamLook, word } from "@/lib/teams";
import c from "@/components/draft/draft.module.css";

export const dynamic = "force-dynamic"; // results appear the moment the lottery is drawn

type Props = { params: Promise<{ year: string }>; searchParams: Promise<{ reveal?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { year } = await params;
  return { title: `${year} draft`, description: `Every pick of the ${year} League of Dreams draft.` };
}

export default async function DraftYearPage({ params, searchParams }: Props) {
  const year = Number((await params).year);
  if (!Number.isInteger(year)) notFound();
  const early = EARLY_YEARS.includes(year);
  const [h, { drafts: recent, lotteries }, raw] = await Promise.all([loadHistory(), loadDrafts(), early ? [] : loadDraftPicks(year)]), drafts = withEarly(recent);
  const draft = drafts.find((d) => d.year === year);
  if (!draft) notFound();
  const picks = early ? earlyPicks(h, year) : raw.map((p) => pickView(h, p)), lottery = lotteries.get(year);
  const name = (id: number) => draftTeamName(h, draft, id), look = (id: number) => teamLook(h.franchiseById.get(id)!.slug, draft.year);
  const ahead = picks.length > 0 && picks.every((p) => !p.player); // the draft hasn't happened yet
  const fresh = !ahead && !early && picks.every((p) => !p.out), made = picks.filter((p) => p.player).length; // going on now, or no games since
  const traded = picks.filter((p) => p.from).length;
  const years = drafts.map((d) => d.year).sort(), at = years.indexOf(year), prev = years[at - 1], next = years[at + 1];

  let reveal: RevealPick[] | null = null;
  if (lottery) {
    const probs = pickProbabilities(lottery.entrants.map((e) => Number(e.balls)));
    reveal = lottery.draws.map((d) => {
      const i = lottery.entrants.findIndex((e) => e.franchise_id === d.franchise_id);
      return {
        pick: d.pick, teamName: name(d.franchise_id), manager: h.teamSeason.get(`${draft.based_on}:${d.franchise_id}`)?.manager_label ?? "",
        look: look(d.franchise_id), seed: lottery.entrants[i].seed, chance: fmtChance(probs[i][d.pick - 1]),
        owner: picks.find((p) => p.pick === d.pick && p.from)?.team ?? null,
      };
    });
  }
  const last4 = draft.order.filter((o) => o.how === "playoffs");

  const rest = (
    <>
      {ahead && last4.length === 4 && (
        <p className={c.last4}>
          The playoff teams pick after the lottery: {last4.map((o, i) => <Fragment key={o.slot}>{i > 0 && ", "}<span><b>{o.slot}</b> {name(o.franchise_id)}</span></Fragment>)}.
        </p>
      )}
      {picks.length > 0 && (
        <section>
          <div className={c.pad}>
            <h2 className={`big ${c.h2}`}>{ahead ? `Who owns each pick in ${year}` : "The board"}</h2>
            <p>
              {ahead ? `${traded} of the ${picks.length} picks have changed hands. This updates as trades happen.`
                : `${cap(word(ROUNDS))} rounds. ${early ? "Our records don't say which picks were traded." : `${traded} picks were traded.`}${fresh ? (made < picks.length ? ` ${made} of the ${picks.length} picks ${made === 1 ? "is" : "are"} in. The rest fill in as they're made.` : "") : " Under each player is that season's stat line. A steal came after the first round and gave far more than that spot usually does. A miss was an established player who, by our scoring, fell well short of a roster spot and never earned one since."}`}
            </p>
          </div>
          <Board picks={picks} ahead={ahead} going={fresh} />
        </section>
      )}
      {draft.order.length > 0 && <section className={c.order}>
        <h2 className={`big ${c.h3}`}>{lottery ? "The lottery numbers" : `How the ${year} order came out`}</h2>
        {lottery ? (
          <>
            <p>
              Drawn {new Date(lottery.run_at).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric", year: "numeric" })}. For each pick, a random number was drawn from 0 up to the balls left, times 1,000.
              Teams fill that range from the worst record to the best, each taking a share the size of its balls. The team whose share holds the number gets the pick.
            </p>
            <ol className={c.draws}>
              {lottery.draws.map((d) => <li key={d.pick}><b className="big">{d.pick}</b><strong>{name(d.franchise_id)}</strong><span>{d.roll.toLocaleString("en-US")} of {d.out_of.toLocaleString("en-US")}</span></li>)}
            </ol>
            <p>Balls at the start, worst record first: {lottery.entrants.map((e) => `${e.team_name} ${e.balls}`).join(", ")}.</p>
          </>
        ) : (
          <ol className={c.draws}>
            {draft.order.map((o) => {
              const moved = o.seed ? o.seed - o.slot : 0;
              return <li key={o.slot}><b className="big">{o.slot}</b><strong>{name(o.franchise_id)}</strong><span>{o.how === "lottery" ? (moved > 0 ? `Lottery, up ${moved}` : moved < 0 ? `Lottery, down ${-moved}` : "Lottery, held its spot") : ["Lost in the semifinals", "Lost in the semifinals", "Runner-up", "Champion"][o.slot - 9]}</span></li>;
            })}
          </ol>
        )}
        <p className={c.mute}>Order from the {draft.based_on} season. Shown before trades.</p>
      </section>}
      <nav className={c.turn} aria-label="Other drafts">
        {prev && <Link href={`/draft/${prev}`} className="big">{prev} draft</Link>}
        <Link href="/draft" className="big">All drafts</Link>
        {next && <Link href={`/draft/${next}`} className="big">{next} draft</Link>}
      </nav>
    </>
  );

  return (
    <div className="wide">
      {reveal ? <LotteryReveal year={year} picks={reveal} autoStart={(await searchParams).reveal === "1"}>{rest}</LotteryReveal> : <><First year={year} picks={picks} />{rest}</>}
    </div>
  );
}

/** A finished draft opens with its first pick, then the best and worst of it. */
function First({ year, picks }: { year: number; picks: Pick[] }) {
  const p = picks[0];
  if (!p) return <div className={c.pad}><h1 className={`big ${c.h2}`}>{year} draft</h1><p>No picks are recorded for this draft yet.</p></div>;
  const steal = steals(picks)[0], miss = busts(picks)[0], long = year < THROUGH ? longRun(picks)[0] : undefined;
  return (
    <section className={c.one} style={paint(p.look)}>
      <div className={c.oneText}>
        <h1><span className={`big ${c.oneYear}`}>{year} draft</span>{p.name && <span className="fit-box"><span className={`big fit ${c.oneName}`} style={fit(p.name)}>{p.name}</span></span>}</h1>
        <p className={c.lead}>First pick, by {p.team}{p.from ? ` with a pick from ${p.from}` : ""}. {p.out && (p.out.line ? `${glue(statLine(p.out))} that season.` : "No major-league games that season.")}{p.out && p.out.rank && p.out.value > 0 && p.out.rank <= 100 ? ` The ${ranked(p.out.rank)} by our categories.` : ""}</p>
      </div>
      <div className={c.pic}>{p.look.logo ? <Image src={p.look.logo} alt="" width={800} height={800} sizes="(max-width: 1000px) 100vw, 34vw" priority /> : <i className="big">{initials(p.team)}</i>}</div>
      <dl className={c.lower}>
        {steal && <div><dt>Best steal</dt><dd>{steal.name}, pick {steal.pick}</dd><dd>{glue(statLine(steal.out))}. {steal.team}.</dd></div>}
        {long && long.out.total > 0 && <div><dt>Most value since</dt><dd>{long.name}, pick {long.pick}</dd><dd>{cap(word(long.out.seasons))} good {long.out.seasons === 1 ? "season" : "seasons"} through {THROUGH}. {long.team}.</dd></div>}
        {miss && <div><dt>Biggest miss</dt><dd>{miss.name}, pick {miss.pick}</dd><dd>{glue(statLine(miss.out))}. {miss.team}.</dd></div>}
      </dl>
    </section>
  );
}
