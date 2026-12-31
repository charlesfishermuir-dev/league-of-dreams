import { cache } from "react";
import { readUp, type RawUp, type UpGame } from "./up";

// Player stats straight from MLB's public stats feed (statsapi.mlb.com), the same one the scoring uses.
// Nothing here is saved: each answer is kept for a few minutes, then asked for again.

const BASE = "https://statsapi.mlb.com/api/v1";
async function get<T>(path: string, params: Record<string, string>, keep: number): Promise<T> {
  const r = await fetch(`${BASE}/${path}?${new URLSearchParams(params)}`, { next: { revalidate: keep }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`MLB answered ${r.status} for ${path}`);
  return r.json() as Promise<T>;
}

export type Group = "hitting" | "pitching";
type Raw = Record<string, number | string | undefined>;
type Split = { season: string; date?: string; isHome?: boolean; numTeams?: number; stat: Raw; sport?: { id: number; abbreviation?: string }; team?: { id: number; name: string }; opponent?: { id: number }; game?: { gamePk: number } };
type Stats = { stats?: { type: { displayName: string }; group: { displayName: Group }; splits: Split[] }[] };

/** Everything needed to add lines together and work out the rates again. */
export type Line = {
  G: number;
  AB: number; H: number; R: number; HR: number; RBI: number; SB: number; BB: number; HBP: number; SF: number; TB: number;
  OUTS: number; ER: number; HA: number; BBA: number; K: number; W: number; L: number; SV: number;
};
export type GameLine = Line & { pk: number; date: string; home: boolean; opp: number };
export type SeasonLine = Line & { year: number; level: string; mlb: boolean; teams: number[] };
export type Bio = { name: string; age: number | null; bats: string; throws: string; kind: Group | "both"; pos: string; team: number | null; debut: string | null };

const n = (x: number | string | undefined) => Number(x ?? 0) || 0;
function line(s: Raw, group: Group): Line {
  const hit = group === "hitting";
  return {
    G: n(s.gamesPlayed),
    AB: hit ? n(s.atBats) : 0, H: hit ? n(s.hits) : 0, R: hit ? n(s.runs) : 0, HR: hit ? n(s.homeRuns) : 0, RBI: hit ? n(s.rbi) : 0, SB: hit ? n(s.stolenBases) : 0,
    BB: hit ? n(s.baseOnBalls) : 0, HBP: hit ? n(s.hitByPitch) : 0, SF: hit ? n(s.sacFlies) : 0, TB: hit ? n(s.totalBases) : 0,
    OUTS: hit ? 0 : n(s.outs), ER: hit ? 0 : n(s.earnedRuns), HA: hit ? 0 : n(s.hits), BBA: hit ? 0 : n(s.baseOnBalls), K: hit ? 0 : n(s.strikeOuts), W: hit ? 0 : n(s.wins), L: hit ? 0 : n(s.losses), SV: hit ? 0 : n(s.saves),
  };
}

const KEYS = ["G", "AB", "H", "R", "HR", "RBI", "SB", "BB", "HBP", "SF", "TB", "OUTS", "ER", "HA", "BBA", "K", "W", "L", "SV"] as const;
export const addUp = (lines: Line[]): Line => Object.fromEntries(KEYS.map((k) => [k, lines.reduce((s, l) => s + l[k], 0)])) as Line;

const round = (x: number) => Math.round(x * 1000) / 1000;
const rate = (x: number) => (Number.isFinite(x) ? x : undefined);
/** One of the league's categories from a line. Undefined when there's nothing to divide by, like an average with no at-bats. */
export function cat(l: Line, k: string): number | undefined {
  if (k === "AVG") return rate(l.H / l.AB);
  if (k === "OPS") return l.AB ? round((l.H + l.BB + l.HBP) / (l.AB + l.BB + l.HBP + l.SF)) + round(l.TB / l.AB) : undefined; // MLB rounds both halves first
  if (k === "ERA") return rate((l.ER * 27) / l.OUTS);
  if (k === "WHIP") return rate(((l.HA + l.BBA) * 3) / l.OUTS);
  return l[k as keyof Line];
}
/** 16 outs is 5.1 innings. */
export const innings = (outs: number) => `${Math.floor(outs / 3)}.${outs % 3}`;

/** The season to show: this year's once it has started, last year's until then. */
export const loadStatSeason = cache(async (today: string) => {
  const year = Number(today.slice(0, 4));
  const read = async (y: number) => (await get<{ seasons: { regularSeasonStartDate: string; regularSeasonEndDate: string }[] }>(`seasons/${y}`, { sportId: "1" }, 86_400)).seasons[0];
  const now = await read(year), started = now && today >= now.regularSeasonStartDate, s = started ? now : await read(year - 1);
  return { year: started ? year : year - 1, end: s.regularSeasonEndDate, over: today > s.regularSeasonEndDate };
});

/** Club id -> its short name, like 119 -> LAD. */
export const loadClubs = cache(async (year: number) => {
  const { teams } = await get<{ teams: { id: number; abbreviation: string; name: string }[] }>("teams", { sportId: "1", season: String(year) }, 86_400);
  return new Map(teams.map((t) => [t.id, { abbr: t.abbreviation, name: t.name }]));
});

type Person = Stats & { fullName: string; currentAge?: number; mlbDebutDate?: string; batSide?: { code: string }; pitchHand?: { code: string }; primaryPosition?: { abbreviation: string; type: string }; currentTeam?: { id: number; parentOrgId?: number } };

/** Who he is and every season he's played, majors and minors. */
export const loadCareer = cache(async (id: number) => {
  const { people } = await get<{ people: Person[] }>(`people/${id}`, { hydrate: "currentTeam,stats(group=[hitting,pitching],type=[yearByYear],leagueListId=mlb_milb)" }, 900);
  const p = people[0], type = p.primaryPosition?.type;
  const side = (c?: string) => ({ L: "left", R: "right", S: "both ways" })[c ?? ""] ?? "";
  const bio: Bio = {
    name: p.fullName, age: p.currentAge ?? null, bats: side(p.batSide?.code), throws: side(p.pitchHand?.code), debut: p.mlbDebutDate ?? null,
    kind: type === "Two-Way Player" ? "both" : type === "Pitcher" ? "pitching" : "hitting", pos: p.primaryPosition?.abbreviation ?? "", team: p.currentTeam?.parentOrgId ?? p.currentTeam?.id ?? null,
  };
  return { bio, seasons: { hitting: seasons(p, "hitting"), pitching: seasons(p, "pitching") } };
});

/** Levels that went by other names before 2021. */
const LEVEL: Record<string, string> = { "A(Full)": "A", "A(Adv)": "A+", "A(Short)": "A-", ROK: "Rookie" };
/** One row per season in the majors and one for the minors that year, whatever number of clubs he played for. Newest first. */
function seasons(p: Stats, group: Group): SeasonLine[] {
  const splits = p.stats?.find((s) => s.group.displayName === group)?.splits ?? [], rows = new Map<string, Split[]>();
  // A split without a team is MLB's own total of the ones with a team, so it would count twice.
  for (const s of splits) if (s.team) { const k = `${s.season}:${s.sport?.id === 1}`; rows.set(k, [...(rows.get(k) ?? []), s]); }
  return [...rows.values()].map((ss) => ({
    ...addUp(ss.map((s) => line(s.stat, group))), year: Number(ss[0].season), mlb: ss[0].sport?.id === 1,
    level: [...new Set(ss.map((s) => LEVEL[s.sport?.abbreviation ?? ""] ?? s.sport?.abbreviation ?? ""))].filter(Boolean).join(", "), teams: [...new Set(ss.map((s) => s.team!.id))],
  })).sort((a, b) => b.year - a.year || Number(b.mlb) - Number(a.mlb));
}

/** Every big-league game he played that season, newest first. */
export const loadGameLog = cache(async (id: number, year: number) => {
  const fields = "stats,group,displayName,type,splits,season,date,isHome,opponent,id,game,gamePk,stat,gamesPlayed,atBats,hits,runs,homeRuns,rbi,stolenBases,baseOnBalls,hitByPitch,sacFlies,totalBases,outs,earnedRuns,strikeOuts,wins,losses,saves";
  const d = await get<Stats>(`people/${id}/stats`, { stats: "gameLog", group: "hitting,pitching", season: String(year), gameType: "R", fields }, 300);
  const of = (g: Group): GameLine[] => (d.stats?.find((s) => s.group.displayName === g)?.splits ?? [])
    .map((s) => ({ ...line(s.stat, g), pk: s.game?.gamePk ?? 0, date: s.date ?? "", home: !!s.isHome, opp: s.opponent?.id ?? 0 }))
    .sort((a, b) => b.date.localeCompare(a.date) || b.pk - a.pk);
  return { hitting: of("hitting"), pitching: of("pitching") };
});

const PHOTO = "https://img.mlbstatic.com/mlb-photos/image/upload";
const cutout = (id: number, w: number) => `${PHOTO}/w_${w},q_auto:best/v1/people/${id}/headshot/silo/current`;
/** Now and then MLB swaps every active player's photo for the same placeholder, as it did in December 2026. Two stars with the very same picture gives it away. */
const photosBlank = cache(async () => {
  const size = async (id: number) => (await fetch(cutout(id, 400), { method: "HEAD", next: { revalidate: 21_600 }, signal: AbortSignal.timeout(5000) })).headers.get("content-length");
  try { const [a, b] = await Promise.all([size(660271), size(665742)]); return !a || a === b; } catch { return true; }
});
/** Photos of active players from MLB (cut out on a clear background), or null while MLB isn't showing any. */
export const loadPhotos = async () => ((await photosBlank()) ? null : cutout);
/** A retired player's photo stays up, on a plain grey background. */
export const oldPhoto = (id: number, w: number) => `${PHOTO}/d_people:generic:headshot:67:current.png/w_${w},q_auto:best/v1/people/${id}/headshot/67/current`;

/** One MLB game on a day: the score, who's pitching, and both batting orders once the clubs post them. */
export type SlateSide = { id: number; score: number | null; lineup: number[] | null; pitcher: number | null; pitcherName: string };
export type SlateGame = { pk: number; start: string | null; state: string; detail: string; inning: string; home: SlateSide; away: SlateSide };
type RawSide = { team: { id: number }; score?: number; probablePitcher?: { id: number; fullName: string } };
type RawGame = { gamePk: number; gameDate: string; status: { abstractGameState: string; detailedState: string; startTimeTBD?: boolean }; teams: { home: RawSide; away: RawSide }; lineups?: { homePlayers?: { id: number }[]; awayPlayers?: { id: number }[] }; linescore?: { currentInningOrdinal?: string; inningState?: string } };

export async function loadSlate(day: string): Promise<Map<number, SlateGame>> {
  const fields = "dates,games,gamePk,gameDate,status,abstractGameState,detailedState,startTimeTBD,teams,home,away,team,id,fullName,score,probablePitcher,lineups,homePlayers,awayPlayers,linescore,currentInningOrdinal,inningState";
  const { dates } = await get<{ dates: { games: RawGame[] }[] }>("schedule", { sportId: "1", date: day, hydrate: "lineups,probablePitcher,linescore", fields }, 60);
  const side = (s: RawSide, order?: { id: number }[]): SlateSide => ({ id: s.team.id, score: s.score ?? null, lineup: order && order.length >= 9 ? order.map((p) => p.id) : null, pitcher: s.probablePitcher?.id ?? null, pitcherName: s.probablePitcher?.fullName ?? "" });
  return new Map(dates.flatMap((d) => d.games).map((g) => [g.gamePk, {
    pk: g.gamePk, start: g.status.startTimeTBD ? null : g.gameDate, state: g.status.abstractGameState, detail: g.status.detailedState, inning: [g.linescore?.inningState?.toLowerCase(), g.linescore?.currentInningOrdinal].filter(Boolean).join(" of the "),
    home: side(g.teams.home, g.lineups?.homePlayers), away: side(g.teams.away, g.lineups?.awayPlayers),
  }]));
}

/** Every game being played now, with who's up. After midnight the late games still belong to the day before. */
export async function loadUp(now = new Date()): Promise<UpGame[]> {
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Chicago" }), fields = "dates,games,gamePk,status,abstractGameState,detailedState,teams,home,away,team,id,abbreviation,score,linescore,currentInningOrdinal,inningState,outs,offense,defense,batter,onDeck,pitcher,broadcasts,type,name,language,availability,availabilityCode";
  const { dates } = await get<{ dates: { games: RawUp[] }[] }>("schedule", { sportId: "1", startDate: day(new Date(now.getTime() - 5 * 3600e3)), endDate: day(now), hydrate: "linescore,team,broadcasts(all)", fields }, 0);
  return readUp(dates.flatMap((d) => d.games));
}

/** What a list of players did between two days, all in one request. */
export async function loadForm(ids: number[], from: string, to: string): Promise<Map<number, Record<Group, Line | null>>> {
  if (!ids.length) return new Map();
  const { people } = await get<{ people: (Stats & { id: number })[] }>("people", {
    personIds: [...ids].sort((a, b) => a - b).join(","), hydrate: `stats(group=[hitting,pitching],type=[byDateRange],startDate=${from},endDate=${to},gameType=R)`,
    fields: "people,id,stats,group,displayName,splits,team,stat,gamesPlayed,atBats,hits,runs,homeRuns,rbi,stolenBases,baseOnBalls,hitByPitch,sacFlies,totalBases,outs,earnedRuns,strikeOuts,wins,losses,saves",
  }, 900);
  const of = (p: Stats, g: Group) => {
    const splits = p.stats?.find((s) => s.group.displayName === g)?.splits ?? [];
    // Someone who changed clubs gets a row per club and one without a club that adds them up. Everyone else gets the same row twice.
    const s = splits.find((x) => !x.team) ?? splits[0];
    return s ? line(s.stat, g) : null;
  };
  return new Map(people.map((p) => [p.id, { hitting: of(p, "hitting"), pitching: of(p, "pitching") }]));
}

/** Everyone's game-by-game lines for a season, by player: enough to add up any stretch of days. Forty players to a request. */
export async function loadLogs(ids: number[], year: number, keep: number): Promise<Map<number, Record<Group, (Line & { date: string })[]>>> {
  const all = [...new Set(ids)].sort((a, b) => a - b), chunks = Array.from({ length: Math.ceil(all.length / 40) }, (_, i) => all.slice(i * 40, i * 40 + 40));
  const answers = await Promise.all(chunks.map((c) => get<{ people: (Stats & { id: number })[] }>("people", {
    personIds: c.join(","), hydrate: `stats(group=[hitting,pitching],type=[gameLog],season=${year},gameType=R)`,
    fields: "people,id,stats,group,displayName,splits,date,stat,gamesPlayed,atBats,hits,runs,homeRuns,rbi,stolenBases,baseOnBalls,hitByPitch,sacFlies,totalBases,outs,earnedRuns,strikeOuts,wins,losses,saves",
  }, keep)));
  const of = (p: Stats, g: Group) => (p.stats?.find((s) => s.group.displayName === g)?.splits ?? []).map((s) => ({ ...line(s.stat, g), date: s.date ?? "" }));
  return new Map(answers.flatMap((a) => a.people).map((p) => [p.id, { hitting: of(p, "hitting"), pitching: of(p, "pitching") }]));
}

type RawBox = { teams: Record<"home" | "away", { players: Record<string, { person: { id: number }; stats: { batting?: Raw; pitching?: Raw } }> }> };
const BAT: [string, string][] = [["atBats", "AB"], ["hits", "H"], ["runs", "R"], ["homeRuns", "HR"], ["rbi", "RBI"], ["stolenBases", "SB"]];
const PIT: [string, string][] = [["outs", "OUTS"], ["earnedRuns", "ER"], ["strikeOuts", "K"], ["wins", "W"], ["losses", "L"], ["saves", "SV"]];
/** What everyone did in one game, by player id. A finished game is asked for again now and then, in case MLB corrects it. */
export async function loadBox(pk: number, over: boolean): Promise<Map<number, { bat: Record<string, number> | null; pit: Record<string, number> | null }>> {
  const fields = `teams,home,away,players,person,id,stats,batting,pitching,gamesPlayed,${[...BAT, ...PIT].map(([k]) => k).join(",")}`;
  const { teams } = await get<RawBox>(`game/${pk}/boxscore`, { fields }, over ? 3600 : 60);
  const pick = (s: Raw | undefined, keys: [string, string][]) => (s?.gamesPlayed ? Object.fromEntries(keys.map(([k, to]) => [to, n(s[k])])) : null);
  return new Map([teams.home, teams.away].flatMap((t) => Object.values(t.players)).map((p) => [p.person.id, { bat: pick(p.stats.batting, BAT), pit: pick(p.stats.pitching, PIT) }]));
}
