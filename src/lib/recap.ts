import { fmtRecord, fmtStat, LOWER_IS_BETTER, ordinal, winPct, type History, type Matchup } from "./history";
import type { Period } from "./live";
import { categorySplit } from "./matchup";
import { sweeps, teamWeeks, WEEK_CATS, weekHigh, type Week } from "./records";
import { cap, list, word } from "./teams";

/**
 * A finished week written up as a post for the commissioner to edit. Every sentence is a check against the results,
 * as they stood that week, so an old week's recap never knows what happened later.
 */
export type Recap = { title: string; body: string };

const NAMES: Record<string, string> = {
  R: "Runs", HR: "Home runs", RBI: "RBIs", SB: "Steals", AVG: "Batting average", OPS: "OPS", W: "Pitching wins", L: "Pitching losses", SV: "Saves", K: "Strikeouts", ERA: "ERA", WHIP: "WHIP",
};
/** The same inside a sentence: "took only saves and home runs". */
const inWords = (cats: string[]) => list(cats.map((k) => (k === "L" ? "the losses category" : k === "RBI" || k === "OPS" || k === "ERA" || k === "WHIP" ? NAMES[k] : (NAMES[k] ?? k).toLowerCase())));
const RATES = new Set(["AVG", "OPS", "ERA", "WHIP"]);
/** How many teams make the playoffs. */
const SPOTS = 4;

const gap = (m: Matchup) => Math.abs(m.home_w - m.home_l);
const score = (m: Matchup) => `${Math.max(m.home_w, m.home_l)}-${Math.min(m.home_w, m.home_l)}${m.home_t ? `-${m.home_t}` : ""}`;
const games = (n: number) => (n === 0.5 ? "half a game" : `${n} game${n === 1 ? "" : "s"}`);
const days = (p: Period) => (p.start_date && p.end_date ? Math.round((Date.parse(p.end_date) - Date.parse(p.start_date)) / 864e5) + 1 : 7);
/** Keeps a name like *Star* from turning into bold text. */
const plain = (s: string) => s.replace(/[\\*_`[\]<>|~]/g, "\\$&");

type Place = { id: number; w: number; l: number; t: number };
/** The standings after a week, by the league's rules: winning percentage, then record among the tied teams, then most wins. */
export function tableAfter(ids: number[], matchups: Matchup[], week: number): Place[] {
  const played = matchups.filter((m) => m.stage === "regular" && m.status === "final" && !m.all_play && m.period !== null && m.period <= week);
  const add = (among: Set<number>) => {
    const r = new Map([...among].map((id) => [id, { id, w: 0, l: 0, t: 0 }]));
    for (const m of played) {
      const home = r.get(m.home_id), away = r.get(m.away_id);
      if (!home || !away) continue;
      home.w += m.home_w; home.l += m.home_l; home.t += m.home_t;
      away.w += m.home_l; away.l += m.home_w; away.t += m.home_t;
    }
    return r;
  };
  const pct = (p: Place) => winPct(p.w, p.l, p.t), all = [...add(new Set(ids)).values()], same = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  const inside = new Map(all.map((p) => [p.id, pct(add(new Set(all.filter((q) => same(pct(p), pct(q))).map((q) => q.id))).get(p.id)!)]));
  return all.sort((a, b) => (same(pct(a), pct(b)) ? inside.get(b.id)! - inside.get(a.id)! || b.w - a.w || a.id - b.id : pct(b) - pct(a)));
}

/** Null until every game of that week is final. */
export function writeRecap(h: History, year: number, week: number, periods: Period[], matchups: Matchup[]): Recap | null {
  const mine = matchups.filter((m) => m.year === year), ms = mine.filter((m) => m.period === week), p = periods.find((x) => x.year === year && x.period === week);
  if (!p || !ms.length || ms.some((m) => m.status !== "final" || m.all_play)) return null;
  const raw = (id: number, y = year) => h.teamSeason.get(`${y}:${id}`)?.team_name ?? h.franchiseById.get(id)!.name, name = (id: number, y?: number) => plain(raw(id, y));
  const loser = (m: Matchup) => (m.winner_id === m.home_id ? m.away_id : m.home_id);
  const categories = h.seasons.find((s) => s.year === year)!.categories;
  return ms.some((m) => m.stage !== "regular") ? playoffs() : regular();

  function playoffs(): Recap {
    const final = ms.find((m) => m.stage === "final"), semis = ms.filter((m) => m.stage === "semifinal"), seed = (m: Matchup, id: number) => (id === m.home_id ? m.home_seed : m.away_seed), rows = final ? [final] : semis;
    const how = (m: Matchup) => {
      const s = m.home_stats && m.away_stats && categorySplit(m, categories);
      if (!s || m.winner_id === null) return "";
      const [won, lost] = m.winner_id === m.home_id ? [s.home, s.away] : [s.away, s.home];
      const line = (id: number, cats: string[]) => (cats.length ? `- **${name(id)}** took ${inWords(cats)}.` : "");
      return [line(m.winner_id, won), line(loser(m), lost), s.tied.length ? `- They tied in ${inWords(s.tied)}.` : ""].filter(Boolean).join("\n");
    };
    const told = (m: Matchup) => {
      const w = m.winner_id!, l = loser(m), a = seed(m, w), b = seed(m, l), no = (n: number | null) => (n ? `No. ${n} seed ` : "");
      return gap(m) === 0 ? `${no(a)}${name(w)} and ${no(b)}${name(l)} tied ${score(m)}, and ${name(w)} went through as the higher seed.`
        : `${no(a)}${name(w)} ${gap(m) >= 7 ? "crushed" : gap(m) <= 2 ? "edged" : "beat"} ${no(b)}${name(l)} ${score(m)}.`;
    };
    if (final) {
      const w = final.winner_id!, before = h.teamSeasons.filter((t) => t.franchise_id === w && t.finish === "champion" && t.year < year).map((t) => t.year).sort((a, b) => a - b);
      let run = 1;
      while (before.includes(year - run)) run++;
      const nth = `It's the team's ${ordinal(before.length + 1)} title`;
      const said = !before.length ? "It's the team's first title." : run > 1 ? `${nth}, and the ${ordinal(run)} in a row.` : `${nth}, and the first since ${before.at(-1)}.`;
      const tie = gap(final) === 0;
      const lead = tie ? `The championship ended tied, ${score(final)}, and ${name(w)} won it over ${name(loser(final))} as the higher seed.` : told(final);
      return { title: `${raw(w)} won the ${year} championship`, body: [`${lead} ${said}`, "## Category by category", how(final)].filter(Boolean).join("\n\n") + "\n" };
    }
    const through = rows.map((m) => m.winner_id!);
    return {
      title: `Semifinals: ${list(through.map((id) => raw(id)))} reached the championship`,
      body: [`${list(through.map((id) => name(id)))} won their semifinals and play each other for the ${year} championship.`,
        ...rows.map((m) => `## ${raw(m.winner_id!)} ${score(m)}\n\n${told(m)}\n\n${how(m)}`)].join("\n\n") + "\n",
    };
  }

  function regular(): Recap {
    const won = ms.filter((m) => m.winner_id !== null).sort((a, b) => gap(b) - gap(a) || a.id - b.id), drawn = ms.filter((m) => m.winner_id === null);
    const over = (m: Matchup) => `${name(m.winner_id!)} over ${name(loser(m))} ${score(m)}`;
    const swept = (m: Matchup) => gap(m) === m.home_w + m.home_l + m.home_t;
    const all = teamWeeks(h), before = all.filter((w) => w.year < year || (w.year === year && w.week < week)), now = all.filter((w) => w.year === year && w.week === week), season = all.filter((w) => w.year === year && w.week <= week);
    const since = all[0]?.year ?? year;

    // ---------- the lead ----------
    const lead: string[] = [], big = won.filter((m) => gap(m) === gap(won[0])), tight = won.filter((m) => gap(m) === gap(won.at(-1)!));
    if (big.length === 1) lead.push(`${name(big[0].winner_id!)} ${swept(big[0]) ? "swept" : gap(big[0]) >= 7 ? "crushed" : "beat"} ${name(loser(big[0]))} ${score(big[0])} for the biggest win of the week.`);
    else if (big.length) lead.push(`${cap(word(big.length))} teams shared the biggest win of the week: ${list(big.map(over))}.`);
    else lead.push("Every matchup ended tied.");
    if (won.length && gap(tight[0]) !== gap(big[0])) lead.push(tight.length === 1 ? `The closest win was ${over(tight[0])}.` : `The closest wins were ${list(tight.map(over))}.`);
    if (won.length && drawn.length) lead.push(`${list(drawn.map((m) => `${name(m.home_id)} and ${name(m.away_id)}`))} tied${drawn.length === 1 ? ` ${score(drawn[0])}` : ""}.`);

    // ---------- results ----------
    const results = [...won, ...drawn].map((m) => {
      if (m.winner_id === null) return `- **${name(m.home_id)}** and **${name(m.away_id)}** tied ${score(m)}.`;
      const s = categorySplit(m, categories), home = m.winner_id === m.home_id, notes: string[] = [];
      if (s) {
        const took = home ? s.home : s.away, lost = home ? s.away : s.home, [a, b] = home ? [m.home_stats, m.away_stats] : [m.away_stats, m.home_stats];
        if (gap(m) >= 5 && lost.length) notes.push(`${name(loser(m))} took only ${inWords(lost)}.`);
        const one = took.find((k) => !RATES.has(k) && Math.abs(a[k] - b[k]) === 1);
        if (gap(m) <= 2 && one) notes.push(`${NAMES[one] ?? one} came down to one, ${fmtStat(one, a[one])} to ${fmtStat(one, b[one])}.`);
      }
      return `- **${name(m.winner_id)}** beat ${name(loser(m))} ${score(m)}.${notes.length ? ` ${notes.join(" ")}` : ""}`;
    });

    // ---------- best in each stat ----------
    const best = (ws: Week[], k: string) => {
      const have = ws.filter((w) => w.stats[k] !== undefined && w.stats[k] !== null), top = have.length ? (LOWER_IS_BETTER.has(k) ? Math.min : Math.max)(...have.map((w) => w.stats[k])) : NaN;
      return { top, who: have.filter((w) => w.stats[k] === top) };
    };
    const table = categories.flatMap((k) => {
      const { top, who } = best(now, k);
      if (!who.length) return [];
      const high = week >= 4 && WEEK_CATS.some(([c]) => c === k) && best(season, k).top === top;
      return [`| ${k === "L" ? "Fewest pitching losses" : NAMES[k] ?? k} | ${fmtStat(k, top)} | ${who.length > 3 ? `${cap(word(who.length))} teams` : list(who.map((w) => name(w.franchise)))}${high ? " (season high)" : ""} |`];
    });

    // ---------- every team against every other ----------
    const field = now.map((a) => {
      let w = 0;
      for (const b of now) {
        if (a === b) continue;
        let up = 0;
        for (const k of categories) { const d = (a.stats[k] ?? 0) - (b.stats[k] ?? 0); up += Math.sign(LOWER_IS_BETTER.has(k) ? -d : d); }
        if (up > 0) w++;
      }
      return { a, w };
    });
    const others = now.length - 1, luck: string[] = [];
    if (others > 1 && now.every((w) => categories.every((k) => w.stats[k] !== undefined && w.stats[k] !== null))) {
      const top = Math.max(...field.map((f) => f.w)), first = field.filter((f) => f.w === top), sad = field.filter((f) => f.a.result === "L" && f.w >= others * 0.6), glad = field.filter((f) => f.a.result === "W" && f.w <= others * 0.3);
      const count = (n: number) => (n === others ? `all ${others} other teams` : n ? `${n} of the other ${others} teams` : "none of the other teams");
      luck.push(first.length === 1 ? `**${name(first[0].a.franchise)}** had the best week. Those numbers would have beaten ${count(top)}.` : `**${list(first.map((f) => name(f.a.franchise)))}** had the best weeks. Each set of numbers would have beaten ${count(top)}.`);
      for (const f of sad) luck.push(`**${name(f.a.franchise)}** lost with numbers that would have beaten ${count(f.w)}.`);
      for (const f of glad) luck.push(`**${name(f.a.franchise)}** won with numbers that would have beaten ${f.w > 1 || !f.w ? count(f.w) : `just 1 of the other ${others} teams`}.`);
    }

    // ---------- records and streaks ----------
    const marks: string[] = [];
    for (const [k] of WEEK_CATS) {
      const { top, who } = best(now, k), old = before.some((w) => w.stats[k] !== undefined && w.stats[k] !== null) ? weekHigh(before, k) : null;
      if (!old || !who.length || top < old.top) continue;
      const had = `**${list(who.map((w) => name(w.franchise)))}** ${top === old.top ? "tied" : "set"} the record for ${inWords([k])} in a week since ${since}, with ${fmtStat(k, top)}.`;
      const o = old.who[0], prior = `${name(o.franchise, o.year)} in week ${o.week}, ${o.year}`;
      marks.push(`${had} ${top === old.top ? `${old.who.length > 1 ? `It had been done ${old.who.length === 2 ? "twice" : `${word(old.who.length)} times`}, first by` : "It was set by"} ${prior}.` : `The old one was ${fmtStat(k, old.top)}, by ${prior}.`}`);
    }
    const clean = sweeps(now);
    clean.forEach((w, i) => { const n = sweeps(before).length + i + 1; marks.push(`**${name(w.franchise)}** won every category, ${w.w}-0. It was ${n === 1 ? "the first" : `the ${ordinal(n)}`} sweep in the regular season since weekly results began in ${since}.`); });
    const runs: [number, string][] = [], run = (n: number, line: string) => runs.push([n, line]);
    for (const w of now) {
      const past = season.filter((x) => x.franchise === w.franchise && x.week < week), back = (test: (r: Week["result"]) => boolean) => { let n = 0; while (n < past.length && test(past[past.length - 1 - n].result)) n++; return n; };
      const who = `**${name(w.franchise)}**`, wins = back((r) => r === "W"), losses = back((r) => r === "L"), dry = back((r) => r !== "W");
      const lastWin = past.findLast((x) => x.result === "W");
      if (w.result === "W" && wins >= 2) run(200 + wins, `${who} won for the ${ordinal(wins + 1)} week in a row.`);
      if (w.result === "L" && losses >= 2) run(100 + losses, `${who} lost for the ${ordinal(losses + 1)} week in a row.`);
      if (w.result === "W" && dry >= 3) run(50 + dry, `${who} won for the first time ${lastWin ? `since week ${lastWin.week}` : "this season"}.`);
      if (w.result === "L" && wins >= 3) run(150 + wins, `${who} lost after winning ${word(wins)} in a row.`);
    }
    marks.push(...runs.sort((a, b) => b[0] - a[0]).map((r) => r[1]));

    // ---------- standings ----------
    const ids = h.teamSeasons.filter((t) => t.year === year).map((t) => t.franchise_id), after = tableAfter(ids, mine, week), prev = week > 1 && mine.some((m) => m.stage === "regular" && m.status === "final" && m.period! < week) ? tableAfter(ids, mine, week - 1) : null;
    const last = !mine.some((m) => m.stage === "regular" && m.period! > week), behind = (a: Place, b: Place) => (a.w - a.l - (b.w - b.l)) / 2, stand: string[] = [], [one, two] = after, was = prev?.[0].id;
    const level = (a: Place, b: Place) => Math.abs(winPct(a.w, a.l, a.t) - winPct(b.w, b.l, b.t)) < 1e-9;
    const ahead = behind(one, two), lead1 = level(one, two) ? `, level with ${name(two.id)} but ahead on the tiebreaker` : ahead > 0 ? `, ${games(ahead)} ahead of ${name(two.id)}` : `, ahead of ${name(two.id)} on winning percentage`;
    stand.push(`**${name(one.id)}** ${last ? "finished first" : !prev ? "started in first" : was === one.id ? "stayed in first" : "moved into first"} at ${fmtRecord(one.w, one.l, one.t)}${lead1}.`);
    if (after.length > SPOTS) {
      const fifth = after[SPOTS], back = behind(after[SPOTS - 1], fifth), even = level(after[SPOTS - 1], fifth);
      stand.push(last ? `The playoff teams: ${list(after.slice(0, SPOTS).map((x) => name(x.id)))}. ${name(fifth.id)} missed ${even ? "on the tiebreaker" : back > 0 ? `by ${games(back)}` : "on winning percentage"}.`
        : `In the top four, the playoff spots: ${list(after.slice(0, SPOTS).map((x) => name(x.id)))}. ${name(fifth.id)} was next${even ? ", level with fourth but behind on the tiebreaker" : back > 0 ? `, ${games(back)} back of fourth` : ", behind fourth on winning percentage"}.`);
    }
    if (prev) {
      const moved = after.map((x, i) => ({ id: x.id, to: i + 1, from: prev.findIndex((y) => y.id === x.id) + 1 })).filter((x) => x.from !== x.to).sort((a, b) => Math.abs(b.from - b.to) - Math.abs(a.from - a.to) || a.to - b.to);
      const say = (xs: typeof moved) => list(xs.map((x) => `${name(x.id)} (${ordinal(x.from)} to ${ordinal(x.to)})`)), up = moved.filter((x) => x.to < x.from), down = moved.filter((x) => x.to > x.from);
      stand.push(moved.length ? `Moved up: ${say(up)}. Moved down: ${say(down)}.` : "Nobody changed places.");
    }

    // ---------- next ----------
    const place = new Map(after.map((x, i) => [x.id, i + 1])), next = mine.filter((m) => m.period === week + 1);
    const ahead2 = next.map((m) => [m.home_id, m.away_id].sort((a, b) => place.get(a)! - place.get(b)!)).sort((a, b) => place.get(a[0])! + place.get(a[1])! - place.get(b[0])! - place.get(b[1])!)
      .map(([a, b]) => `- ${name(a)} (${ordinal(place.get(a)!)}) against ${name(b)} (${ordinal(place.get(b)!)})`);

    const head = !won.length ? "every matchup ended tied" : `${raw(big[0].winner_id!)} ${swept(big[0]) ? "swept" : gap(big[0]) >= 7 ? "crushed" : "beat"} ${raw(loser(big[0]))}`;
    return {
      title: `Week ${week}: ${head}`,
      body: [lead.join(" "), "## Every result", results.join("\n"), "## Standings", ...stand,
        ...(table.length ? ["## Best in each stat", `| Stat | Best | Team |\n| --- | --- | --- |\n${table.join("\n")}`, ...(days(p!) > 7 ? [`This week ran ${days(p!)} days, longer than usual.`] : [])] : []),
        ...(luck.length ? ["## If everyone played everyone", luck.map((x) => `- ${x}`).join("\n")] : []),
        ...(marks.length ? ["## Records and streaks", marks.map((x) => `- ${x}`).join("\n")] : []),
        ...(ahead2.length ? [next.some((m) => m.stage !== "regular") ? "## The semifinals" : "## Next week", ahead2.join("\n")] : [])].join("\n\n") + "\n",
    };
  }
}

/** Weeks of the season that are over, newest first. */
export const finishedWeeks = (periods: Period[], matchups: Matchup[]) =>
  periods.filter((p) => { const ms = matchups.filter((m) => m.period === p.period); return ms.length > 0 && ms.every((m) => m.status === "final" && !m.all_play); }).reverse();
