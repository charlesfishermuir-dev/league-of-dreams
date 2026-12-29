import { fmtRecord, SHORT_SEASON, type History, type Matchup, type TeamSeason } from "./history";
import { cap, list, word } from "./teams";

export type Chapter = {
  year: number;
  champ: TeamSeason;
  runnerUp?: TeamSeason;
  final?: Matchup;
  /** The championship from the winner's side: won, lost, tied. */
  score: [number, number, number];
  /** What kind of title it was: "First title", "Back to back", "Title number four". */
  tag: string;
  /** The season in sentences, most important first. */
  lines: string[];
  /** Smaller news: who finished last, who joined. */
  notes: string[];
};

/**
 * Each finished season told from its results. Every sentence is a check against the data, in year
 * order, so "first", "again" and "in a row" are always true as of that season.
 */
export function chapters(h: History): Chapter[] {
  const seasons = h.seasons.map((s) => s.year).sort((a, b) => a - b);
  const of = (y: number) => h.teamSeasons.filter((t) => t.year === y);
  const lastPlace = (y: number) => of(y).reduce<TeamSeason | undefined>((a, b) => (!a || b.place > a.place ? b : a), undefined);
  const wins = new Map<number, number[]>();
  const seen = new Set<number>();
  const out: Chapter[] = [];

  for (const year of seasons) {
    const teams = of(year), champ = teams.find((t) => t.finish === "champion");
    const fresh = teams.filter((t) => !seen.has(t.franchise_id));
    const back = teams.filter((t) => seen.has(t.franchise_id) && !of(year - 1).some((p) => p.franchise_id === t.franchise_id));
    teams.forEach((t) => seen.add(t.franchise_id));
    if (!champ) continue;
    const runnerUp = teams.find((t) => t.finish === "runner_up"), best = teams.find((t) => t.place === 1), last = lastPlace(year);
    const final = h.matchups.find((m) => m.year === year && m.stage === "final");
    const score: Chapter["score"] = !final ? [0, 0, 0] : final.winner_id === final.home_id ? [final.home_w, final.home_l, final.home_t] : [final.home_l, final.home_w, final.home_t];
    const before = wins.get(champ.franchise_id) ?? [];
    let streak = 1;
    while (before.includes(year - streak)) streak++;
    const n = before.length + 1, isFirst = year === seasons[0];
    wins.set(champ.franchise_id, [...before, year]);

    const tag = isFirst ? "The first champions" : streak > 2 ? `${cap(word(streak))} in a row` : streak === 2 ? "Back to back" : n === 1 ? "First title" : `Title number ${word(n)}`;

    const lines: string[] = [], notes: string[] = [];
    if (runnerUp && final) {
      const [w, l, t] = score, s = `${w}-${l}${t ? `-${t}` : ""}`;
      lines.push(w === l
        ? `The championship ended tied, ${s}. ${champ.team_name} won it as the higher seed over ${runnerUp.team_name}.`
        : `${champ.team_name} ${w - l === 1 ? "edged" : w - l >= 7 ? "crushed" : "beat"} ${runnerUp.team_name} ${s} in the championship.`);
    }
    if (lastPlace(year - 1)?.franchise_id === champ.franchise_id) lines.push("They had finished last the year before.");
    if (champ.place === 4) lines.push("They were the last team into the playoffs.");
    else if (champ.place === 1) lines.push(year === SHORT_SEASON ? "They also had the best record." : `They also had the best record, ${fmtRecord(champ.wins, champ.losses, champ.ties)}.`);
    if (before.length && year - before.at(-1)! >= 4) lines.push(`It was their first title since ${before.at(-1)}.`);
    if (best && best.id !== champ.id) {
      const rec = year === SHORT_SEASON ? "" : `, ${fmtRecord(best.wins, best.losses, best.ties)},`;
      lines.push(best.id === runnerUp?.id ? `${best.team_name} came in with the best record${rec.replace(/,$/, "")}.` : `${best.team_name} had the best record${rec || ""} but lost in the semifinals.`);
    }
    if (year === SHORT_SEASON) lines.unshift("The 60-game COVID season. Every week, every team played all 11 others.");

    if (last) {
      let run = 1;
      while (lastPlace(year - run)?.franchise_id === last.franchise_id) run++;
      notes.push(`${last.team_name} finished last${run > 1 ? `, ${word(run)} years running` : ""}.`);
    }
    if (!isFirst && fresh.length) notes.push(`New to the league: ${list(fresh.map((t) => t.team_name))}.`);
    if (back.length) notes.push(`Back after time away: ${list(back.map((t) => t.team_name))}.`);
    out.push({ year, champ, runnerUp, final, score, tag, lines, notes });
  }
  return out;
}

/** What a team is called today, when that differs from its name back then. */
export function nowCalled(h: History, t: TeamSeason): string | null {
  const f = h.franchiseById.get(t.franchise_id);
  return f?.active && f.name !== t.team_name ? f.name : null;
}
