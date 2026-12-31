import { readFile } from "node:fs/promises";
import path from "node:path";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fmtStat, LOWER_IS_BETTER, type Matchup } from "./history";
import { addDays, fmtDate, must, SLOTS, type Config, type Game } from "./league";
import { addUp, cat, innings, loadSlate, type Line, type SlateGame } from "./mlb";
import { didText, gameText, mounds, OFF } from "./my-team";
import { playerHref } from "./player-href";

// A matchup player by player: who each team started every day and what he did. The rules are the scoring script's
// (scripts/scoring.py): hitting spots count hitting, pitching spots count pitching, and a true two-way player counts for both.

type Raw = Record<string, number>;
type Item = { id: number; name: string; slot: string; club: number | null; both: boolean; bat: Raw | null; pit: Raw | null };
type Db = Pick<SupabaseClient, "from">;
export type Slip = { id: number; name: string; href: string; slot: string; text: string; game: string; live: boolean };
export type Half = { slips: Slip[]; bench: Slip[]; totals: string[]; ab: number; outs: number };
export type View = { key: string; label: string; hit: { slot: string; pair: (Slip | null)[] }[]; pit: { slot: string; pair: (Slip | null)[] }[]; sides: Half[]; best: ("away" | "home" | "")[] };
export type MatchDays = { views: View[]; open: string; gap: string[] };

/** The last Fantrax season, saved by scripts/season_lineups.py. From 2027 on lineups are in the database, as they are in a dress rehearsal. */
export const FILED = process.env.REHEARSAL_MLB ? 0 : 2026;
type Saved = { names: Record<string, string>; both: number[]; weeks: Record<string, Record<string, Record<string, [number, string, (Raw | 0)?, Raw?][]>>> };
const saved = cache(async (): Promise<Saved> => JSON.parse(await readFile(path.join(process.cwd(), "data", `lineups_${FILED}.json`), "utf8")));

/** The first season run on this site. */
const OURS = FILED ? FILED + 1 : 2026;
/** Can we show who played for this season's matchups? Every season run here keeps its lineups, also after the league has moved on. */
export const hasLineups = (year: number, config: Config | null) => year === FILED || (!!config?.live && year >= OURS && year <= config.year);

const NONE: Record<string, never> = {};
const toLine = (bat: Raw | null, pit: Raw | null): Line => ({
  G: 0, AB: bat?.AB ?? 0, H: bat?.H ?? 0, R: bat?.R ?? 0, HR: bat?.HR ?? 0, RBI: bat?.RBI ?? 0, SB: bat?.SB ?? 0, BB: bat?.BB ?? 0, HBP: bat?.HBP ?? 0, SF: bat?.SF ?? 0, TB: bat?.TB ?? 0,
  OUTS: pit?.OUTS ?? 0, ER: pit?.ER ?? 0, HA: pit?.PH ?? 0, BBA: pit?.PBB ?? 0, K: pit?.K ?? 0, W: pit?.W ?? 0, L: pit?.L ?? 0, SV: pit?.SV ?? 0,
});
const sum = (list: (Raw | null)[]): Raw | null => {
  const real = list.filter((x) => x !== null);
  if (!real.length) return null;
  const out: Raw = {};
  for (const x of real) for (const [k, v] of Object.entries(x)) out[k] = (out[k] ?? 0) + v;
  return out;
};

type Book = { on: (team: number, day: string) => Item[]; games: Game[]; clubs: Map<number, string> };

async function fromFile(week: number): Promise<Book> {
  const s = await saved(), both = new Set(s.both), w = s.weeks[week] ?? NONE;
  return {
    games: [], clubs: new Map(),
    on: (team, day) => (w[team]?.[day] ?? []).map(([id, slot, bat, pit]) => ({ id, slot, name: s.names[id], club: null, both: both.has(id), bat: bat || null, pit: pit ?? null })),
  };
}

async function fromDatabase(db: Db, teams: number[], from: string, to: string): Promise<Book> {
  const days = await must<{ franchise_id: number; day: string }[]>(db.from("lineup_days").select("franchise_id, day").in("franchise_id", teams).lte("day", to).order("day", { ascending: false }).limit(1000));
  const inForce = (team: number, day: string) => days.find((d) => d.franchise_id === team && d.day <= day)?.day;
  const need = [...new Set(teams.flatMap((t) => between(from, to).flatMap((d) => inForce(t, d) ?? [])))];
  type Row = { franchise_id: number; day: string; slot: string; players: { id: number; name: string; team_id: number | null; level: number; primary_pos: string | null } };
  // One day at a time: a long week for two teams can pass the database's limit of 1,000 rows an answer.
  const spots = (await Promise.all(need.map((d) => must<Row[]>(db.from("lineup_spots").select("franchise_id, day, slot, players(id, name, team_id, level, primary_pos)").in("franchise_id", teams).eq("day", d))))).flat();
  const ids = [...new Set(spots.map((s) => s.players.id))];
  const [lines, games, clubs] = await Promise.all([
    Promise.all(between(from, to).map((d) => must<{ player_id: number; day: string; bat: Raw | null; pit: Raw | null }[]>(db.from("player_lines").select("player_id, day, bat, pit").eq("day", d).in("player_id", ids)))).then((x) => x.flat()),
    must<Game[]>(db.from("mlb_games").select("*").gte("day", from).lte("day", to).order("start_at").limit(1000)),
    must<{ team_id: number; team: string }[]>(db.from("players").select("team_id, team").eq("level", 1).not("team_id", "is", null).limit(1000)),
  ]);
  return {
    games, clubs: new Map(clubs.map((c) => [c.team_id, c.team])),
    on: (team, day) => {
      const use = inForce(team, day);
      return spots.filter((s) => s.franchise_id === team && s.day === use).map(({ slot, players: p }) => {
        const mine = lines.filter((l) => l.day === day && l.player_id === p.id), both = p.primary_pos === "TWP", bench = slot === "BN" || slot === "IL";
        return { id: p.id, name: p.name, slot, club: p.level === 1 ? p.team_id : null, both, bat: both || bench || !mounds(slot) ? sum(mine.map((l) => l.bat)) : null, pit: both || bench || mounds(slot) ? sum(mine.map((l) => l.pit)) : null };
      });
    },
  };
}

const between = (from: string, to: string) => { const out: string[] = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };

export async function loadMatchDays(o: { db: Db; m: Matchup; from: string; to: string; today: string; categories: string[]; places: Record<string, number | null> }): Promise<MatchDays> {
  const { m, from, to, today, categories, places } = o, teams = [m.away_id, m.home_id], days = between(from, to);
  const [book, slate] = await Promise.all([
    m.year === FILED ? fromFile(m.period!) : fromDatabase(o.db, teams, from, to),
    m.year !== FILED && today >= from && today <= to ? loadSlate(today).catch(() => null) : null,
  ]);
  const slip = (i: Item, day: string): Slip => {
    const g = i.club ? book.games.filter((x) => x.day === day && !OFF.includes(x.detail ?? "") && (x.home_team === i.club || x.away_team === i.club)) : [];
    const text = didText(i, !!i.bat, !!i.pit), s = (x: Game): SlateGame | undefined => slate?.get(x.pk);
    return {
      id: i.id, name: i.name, href: playerHref(i.id, i.name), slot: i.slot, text,
      game: day < today ? (text ? "" : "Didn't play") : g.length ? g.map((x) => gameText(x, s(x), i.club!, book.clubs)).join(". Then ") : "No game",
      live: day === today && g.some((x) => (s(x)?.state ?? x.state) === "Live"),
    };
  };
  const half = (items: Item[], day: string): Half => {
    const active = items.filter((i) => i.slot !== "BN" && i.slot !== "IL"), t = addUp(active.map((i) => toLine(i.bat, i.pit)));
    return {
      slips: active.map((i) => slip(i, day)), bench: items.filter((i) => i.slot === "BN" && (i.bat || i.pit)).map((i) => slip(i, day)),
      totals: categories.map((k) => fmtStat(k, cat(t, k))), ab: t.AB, outs: t.OUTS,
    };
  };
  const rows = (sides: Half[], pitching: boolean) => SLOTS.filter((s) => s !== "BN" && s !== "IL" && mounds(s) === pitching).flatMap((slot) => {
    const two = sides.map((h) => h.slips.filter((x) => x.slot === slot));
    return Array.from({ length: Math.max(places[slot] ?? 0, two[0].length, two[1].length) }, (_, i) => ({ slot, pair: two.map((x) => x[i] ?? null) }));
  });
  const best = (sides: Half[]): View["best"] => categories.map((k, i) => {
    const [a, b] = sides.map((s) => (s.totals[i] === "–" ? null : Number(s.totals[i].replace(",", ""))));
    if (a === b) return "";
    if (a === null || b === null) return a === null ? "home" : "away";
    return a > b !== LOWER_IS_BETTER.has(k) ? "away" : "home";
  });
  const daily = days.map((day): View => {
    const sides = teams.map((t) => half(book.on(t, day), day));
    return { key: day, label: `${fmtDate(day, { weekday: "short" })} ${Number(day.slice(8))}`, hit: rows(sides, false), pit: rows(sides, true), sides, best: best(sides) };
  });

  // The whole week: everything a player did while he was in the lineup, the biggest contributors first.
  const past = days.filter((d) => d <= today);
  const week = teams.map((t) => {
    const by = new Map<number, Item[]>();
    for (const d of past) for (const i of book.on(t, d)) if (i.slot !== "BN" && i.slot !== "IL" && (i.bat || i.pit)) by.set(i.id, [...(by.get(i.id) ?? []), i]);
    const men = [...by.values()].map((x) => ({ ...x[0], bat: sum(x.map((i) => i.bat)), pit: sum(x.map((i) => i.pit)) })), total = addUp(men.map((i) => toLine(i.bat, i.pit)));
    const plain = (i: Item): Slip => ({ id: i.id, name: i.name, href: playerHref(i.id, i.name), slot: "", text: didText(i, !!i.bat, !!i.pit), game: "", live: false });
    return {
      hit: men.filter((i) => i.bat).sort((a, b) => worth(b.bat!) - worth(a.bat!)).map(plain), pit: men.filter((i) => i.pit && !i.bat).sort((a, b) => (b.pit!.K ?? 0) - (a.pit!.K ?? 0) || (b.pit!.OUTS ?? 0) - (a.pit!.OUTS ?? 0)).map(plain),
      side: { slips: [], bench: [], totals: categories.map((k) => fmtStat(k, cat(total, k))), ab: total.AB, outs: total.OUTS } as Half,
    };
  });
  const zip = (a: Slip[], b: Slip[]) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => ({ slot: "", pair: [a[i] ?? null, b[i] ?? null] }));
  const whole: View = { key: "week", label: "Whole week", hit: zip(week[0].hit, week[1].hit), pit: zip(week[0].pit, week[1].pit), sides: week.map((w) => w.side), best: best(week.map((w) => w.side)) };
  // Where the players don't add up to the official number, MLB has changed a box score since the week closed.
  const gap = m.status !== "final" ? [] : categories.filter((k, i) => [m.away_stats, m.home_stats].some((s, n) => s[k] !== undefined && fmtStat(k, s[k]) !== whole.sides[n].totals[i] && Math.abs(s[k] - Number(whole.sides[n].totals[i].replace(",", ""))) > 0.006));
  return { views: [whole, ...daily], open: m.status === "final" ? "week" : today < from ? days[0] : today > to ? "week" : today, gap };
}
const worth = (b: Raw) => (b.TB ?? 0) + (b.R ?? 0) + (b.RBI ?? 0) + (b.SB ?? 0);

/** The league's weekly minimums. Falling short loses that whole side. */
export const NEED = { AB: 100, OUTS: 75 };
export function minimums(names: string[], sides: Half[], over: boolean): string {
  const short = sides.map((s, i) => {
    const parts = [s.ab < NEED.AB && `${NEED.AB - s.ab} at-bats`, s.outs < NEED.OUTS && `${innings(NEED.OUTS - s.outs).replace(".0", "")} innings`].filter(Boolean);
    return parts.length ? `${names[i]} ${over ? "fell short by" : "still need"} ${parts.join(" and ")}` : "";
  }).filter(Boolean);
  return short.length ? `${short.join(". ")}. A team needs 100 at-bats and 25 innings in a week.` : "Both teams reached the minimum of 100 at-bats and 25 innings.";
}
