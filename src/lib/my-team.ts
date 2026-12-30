import type { SupabaseClient } from "@supabase/supabase-js";
import { fmtStat } from "./history";
import { addDays, loadLineup, must, posLabel, slotsFor, type Game, type Player } from "./league";
import type { Places, Plays, Spot } from "./lineup";
import { cat, loadForm, loadPhotos, loadStatSeason, type Line, type SlateGame, type SlateSide } from "./mlb";
import { playerHref } from "./player-href";
import { loadHeadshots } from "./players";

// One team's lineup on one day, with everything the page says about each player worked out:
// his game, whether his club has him playing, how he's done lately, and what he did that day.

export type Row = Spot & {
  href: string; pos: string; club: string; photo: string | null; pit: boolean; minors: boolean;
  game: string; live: boolean; note: string; warn: string; did: string; form: string[] | null; season: string[] | null;
};
export type Day = { day: string; count: number };
const HIT = ["R", "HR", "RBI", "SB", "AVG", "OPS"], PIT = ["W", "L", "SV", "K", "ERA", "WHIP"];
export const OFF = ["Postponed", "Cancelled"];
export type Played = { player_id: number; bat: Record<string, number> | null; pit: Record<string, number> | null };
type Db = Pick<SupabaseClient, "from" | "rpc">;

export const mounds = (slot: string) => ["SP", "RP", "P"].includes(slot);
const nth = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 10 > 3 ? 0 : n % 10]}`;
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" });

/** `slate` is MLB's own page for the day. Without it (MLB down) the page still works, with no word on who's starting. */
export async function loadMyDay(db: Db, team: number, day: string, now: number, today: string, slate: Map<number, SlateGame> | null) {
  const first = day < today ? day : today, last = addDays(first, 7);
  const [lineup, slots, games, lines, clubs, season, next] = await Promise.all([
    loadLineup(db, team, day),
    must<{ slot: string; places: number | null }[]>(db.from("lineup_slots").select("slot, places").order("sort")),
    must<Game[]>(db.from("mlb_games").select("*").gte("day", day < first ? day : first).lte("day", day > last ? day : last).order("start_at").limit(1000)),
    must<Played[]>(db.from("player_lines").select("player_id, bat, pit").eq("day", day).limit(2000)),
    must<{ team_id: number; team: string }[]>(db.from("players").select("team_id, team").eq("level", 1).not("team_id", "is", null).limit(1000)),
    loadStatSeason(today).catch(() => null),
    must<{ day: string }[]>(db.from("mlb_games").select("day").gt("day", day).order("day").limit(1)),
  ]);
  const places: Places = Object.fromEntries(slots.map((s) => [s.slot, s.places])), abbr = new Map(clubs.map((c) => [c.team_id, c.team]));
  const until = season?.over ? season.end : day < today ? day : today;
  const [mlb, form, faces] = await Promise.all([
    loadPhotos(),
    season ? loadForm(lineup.map((l) => l.player.id), addDays(until, -14), until).catch(() => null) : null,
    loadHeadshots(Number(today.slice(0, 4))).then((m) => (m.size ? m : loadHeadshots(Number(today.slice(0, 4)) - 1))),
  ]);
  const that = games.filter((g) => g.day === day), at = (g: Game, p: Player) => p.level === 1 && !!p.team_id && (g.home_team === p.team_id || g.away_team === p.team_id);

  const rows: Row[] = lineup.map(({ slot, player: p }) => {
    const mine = that.filter((g) => at(g, p)), on = mine.filter((g) => !OFF.includes(g.detail ?? ""));
    const pitcher = !p.hitter || mounds(slot), seen = on.map((g) => side(slate?.get(g.pk), p.team_id!));
    const stat = (l: Line | null | undefined) => (l ? (pitcher ? PIT : HIT).map((k) => fmtStat(k, cat(l, k))) : null);
    const s = status(p, pitcher, seen);
    const locked = day < today || on.some((g) => g.state !== "Preview" || (!!g.start_at && Date.parse(g.start_at) - 60_000 <= now));
    const line = lines.filter((l) => l.player_id === p.id);
    return {
      id: p.id, name: p.name, slot, fits: slotsFor(p), locked, il: p.on_il, plays: p.on_il ? "no" : s.plays,
      href: playerHref(p.id, p.name), pos: posLabel(p).replaceAll(",", "/"), club: p.team ?? "No team", photo: mlb ? mlb(p.id, 120) : faces.get(p.id) ?? null, pit: pitcher, minors: p.level > 1,
      game: on.length ? on.map((g) => gameText(g, slate?.get(g.pk), p.team_id!, abbr)).join(". Then ") : mine.length ? "Postponed" : "No game",
      live: on.some((g) => (slate?.get(g.pk)?.state ?? g.state) === "Live"),
      note: p.on_il || s.bad ? "" : s.note, warn: p.on_il ? "Injured list" : p.level > 1 ? "In the minors" : s.bad ? s.note : "",
      did: line.map((l) => didText(l, p.hitter, pitcher || p.positions.includes("SP"))).filter(Boolean).join(". "),
      form: stat(form?.get(p.id)?.[pitcher ? "pitching" : "hitting"]),
      season: Object.keys(p.stats).length ? (pitcher ? PIT : HIT).map((k) => p.stats[k] ?? "–") : null,
    };
  });
  const days: Day[] = Array.from({ length: 8 }, (_, i) => addDays(first, i)).map((d) => {
    const g = games.filter((x) => x.day === d && !OFF.includes(x.detail ?? ""));
    return { day: d, count: lineup.filter(({ player: p }) => !p.on_il && g.some((x) => at(x, p))).length };
  });
  return { rows, places, days, games: that.length, live: that.some((g) => g.state !== "Final"), next: next[0]?.day ?? null, statYear: season?.year ?? null, formEnd: season?.over ? season.end : null };
}

const side = (g: SlateGame | undefined, club: number): SlateSide | null => (g ? (g.home.id === club ? g.home : g.away.id === club ? g.away : null) : null);

/** Is his club playing him? Clubs post batting orders a few hours before a game and name starting pitchers days ahead. */
function status(p: Player, pitcher: boolean, games: (SlateSide | null)[]): { plays: Plays; note: string; bad: boolean } {
  if (!games.length || p.level > 1) return { plays: "no", note: "", bad: false };
  if (games.some((g) => g?.pitcher === p.id)) return { plays: "yes", note: "Starting pitcher", bad: false };
  if (pitcher) {
    // Relievers can come in any day. A starter whose club has named someone else won't pitch.
    const starter = p.positions.includes("SP") && !p.positions.includes("RP");
    return starter && games.every((g) => g?.pitcher) ? { plays: "no", note: "Not pitching", bad: true } : { plays: "likely", note: "", bad: false };
  }
  const spot = Math.max(...games.map((g) => g?.lineup?.indexOf(p.id) ?? -1));
  if (spot >= 0) return { plays: "yes", note: `Bats ${nth(spot + 1)}`, bad: false };
  return games.every((g) => g?.lineup) ? { plays: "no", note: "Not starting", bad: true } : { plays: "likely", note: "", bad: false };
}

export function gameText(g: Game, s: SlateGame | undefined, club: number, abbr: Map<number, string>): string {
  const home = g.home_team === club, them = abbr.get(home ? g.away_team : g.home_team) ?? "", state = s?.state ?? g.state, vs = `${home ? "vs" : "at"} ${them}`;
  const us = s && (home ? s.home : s.away).score, they = s && (home ? s.away : s.home).score;
  const score = us == null || they == null ? "" : us === they ? `tied ${us}-${they}` : state === "Final" ? `${us > they ? "won" : "lost"} ${us}-${they}` : `${us > they ? "up" : "down"} ${us}-${they}`;
  if (state === "Live") return [vs, score, s?.inning].filter(Boolean).join(", ");
  if (state === "Final") return `${vs}, ${score || "final"}`;
  return `${vs}, ${g.start_at ? clock(g.start_at) : "time not set"}`;
}

export function didText(l: Pick<Played, "bat" | "pit">, hitter: boolean, pitched: boolean): string {
  const some = (o: Record<string, number>, keys: string[]) => keys.filter((k) => o[k]).map((k) => (o[k] > 1 ? `${o[k]} ${k}` : k));
  const b = hitter && l.bat && [`${l.bat.H ?? 0} for ${l.bat.AB ?? 0}`, ...some(l.bat, ["R", "HR", "RBI", "SB"])].join(", ");
  const outs = l.pit?.OUTS ?? 0, q = pitched && l.pit && [`${Math.floor(outs / 3)}.${outs % 3} IP`, `${l.pit.ER ?? 0} ER`, `${l.pit.K ?? 0} K`, ...some(l.pit, ["W", "L", "SV"])].join(", ");
  return [b, q].filter(Boolean).join(". ");
}
