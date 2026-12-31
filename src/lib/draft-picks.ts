import { cache } from "react";
import saved from "../../data/draft_values.json";
import early from "../../data/early_drafts.json";
import { MINUTE_OLD, type Draft, type DraftPick } from "./draft";
import { fmtStat, ordinal, type History } from "./history";
import { teamLook, type Look } from "./teams";

/** How a pick turned out. Made by scripts/draft_values.py from MLB's public stats; that file explains the scoring. */
export type Outcome = {
  id: number; name: string; pos: string; kind: "hit" | "pit" | null; line: Record<string, number> | null;
  /** Worth that season (0 = not worth a roster spot), where that ranked among all players, and how it compares with a usual pick from that spot. */
  value: number; rank: number | null; edge: number;
  /** Fell clearly short of a roster spot that season, not just barely. */
  short: boolean;
  /** Hadn't established himself in the majors yet, so was drafted for later. */
  rookie: boolean;
  /** Worth from the draft through the latest season, and in how many seasons. */
  total: number; seasons: number;
  /** The keeper-league version, for whichever team had him, until someone drafted him again: which seasons were worth a roster spot, and whether he's still on the team that drafted him. */
  since: { value: number; edge: number; good: number[]; still: boolean };
};
export type Pick = DraftPick & { team: string; manager: string; slug: string; look: Look; from: string | null; name: string | null; out: Outcome | null };

type Pick2<T, K extends keyof T> = { [P in K]: T[P] };
const years = saved.years as unknown as Record<string, Record<string, Outcome>>;
export const THROUGH = saved.through;

export const loadAllPicks = cache(async (h: History): Promise<Pick[]> => {
  const { data, error } = await MINUTE_OLD.from("draft_picks").select("*").order("year").order("pick");
  if (error) throw new Error(`Loading draft picks: ${error.message}`);
  return [...EARLY_YEARS.flatMap((y) => earlyPicks(h, y)), ...(data as DraftPick[]).map((p) => pickView(h, p))];
});

/** Drafts from before 2020. They live in a file made by scripts/early_drafts.py, because the sheet doesn't record their traded picks or lottery. */
const earlyDrafts = early as Record<string, { player: string | null; team: string; slug: string | null }[]>;
export const EARLY_YEARS = Object.keys(earlyDrafts).map(Number).sort();

export const withEarly = (drafts: Draft[]): Draft[] =>
  [...drafts, ...EARLY_YEARS.map((year): Draft => ({ year, based_on: year - 1, source: "sheet", order: [] }))].sort((a, b) => b.year - a.year);

export function earlyPicks(h: History, year: number): Pick[] {
  return (earlyDrafts[year] ?? []).map((p, i) => {
    const pick = i + 1, f = h.franchises.find((x) => x.slug === p.slug), out = p.player ? years[year]?.[pick] ?? null : null;
    return {
      year, pick, round: Math.ceil(pick / 12), slot: ((pick - 1) % 12) + 1, player: p.player, franchise_id: f?.id ?? null, origin_franchise_id: null,
      team: p.team, manager: "", slug: p.slug ?? "", look: teamLook(p.slug ?? "", year), from: null, name: out?.name ?? p.player, out,
    };
  });
}

export function pickView(h: History, p: DraftPick): Pick {
  const f = p.franchise_id ? h.franchiseById.get(p.franchise_id) : undefined, ts = f && (h.teamSeason.get(`${p.year}:${f.id}`) ?? h.teamSeason.get(`${p.year - 1}:${f.id}`));
  const called = (id: number) => h.teamSeason.get(`${p.year}:${id}`)?.team_name ?? h.franchiseById.get(id)?.name ?? "";
  const out = p.player ? years[p.year]?.[p.pick] ?? null : null;
  return {
    ...p, team: f ? called(f.id) : "", manager: ts?.manager_label ?? "", slug: f?.slug ?? "", look: teamLook(f?.slug ?? "", p.year),
    from: p.origin_franchise_id && p.origin_franchise_id !== p.franchise_id ? called(p.origin_franchise_id) : null,
    name: out?.name ?? p.player, out,
  };
}

type Judged = Pick & { out: Outcome };
const judged = (picks: Pick[]) => picks.filter((p): p is Judged => !!p.out);

/** After the first round only: a star taken early is not a steal. */
export const steals = (picks: Pick[]) => judged(picks).filter((p) => p.round > 1 && p.out.value > 0 && p.out.edge > 0).sort((a, b) => b.out.edge - a.out.edge);
/** Early picks of established players who fell well short of a roster spot that season and never earned one since. The earliest pick is the worst miss. */
export const busts = (picks: Pick[]) => judged(picks).filter((p) => !p.out.rookie && p.out.total === 0 && p.out.short).sort((a, b) => a.pick - b.pick || a.year - b.year);
/** The best picks for a keeper league: everything the player became, compared with what a pick in that spot usually becomes. */
export const best = (picks: Pick[]) => judged(picks).filter((p) => p.out.since.edge > 0).sort((a, b) => b.out.since.edge - a.out.since.edge);
/** The most worth since being drafted. A player drafted twice counts once, for whoever took him first. */
export function longRun(picks: Pick[]) {
  const seen = new Set<number>();
  return judged(picks).sort((a, b) => b.out.total - a.out.total || a.year - b.year).filter((p) => !seen.has(p.out.id) && !!seen.add(p.out.id));
}

/** "4th most valuable player" */
export const ranked = (n: number) => `${n > 1 ? `${ordinal(n)} ` : ""}most valuable player`;

/** "60 HR, 125 RBI, 14 SB, .247", or for a pitcher "16 W, 252 K, 1.80 ERA". */
export function statLine(o: Pick2<Outcome, "line" | "kind">): string {
  const l = o.line;
  if (!l) return "Didn't play in the majors that season";
  if (o.kind === "pit") return [l.SV >= 5 ? `${l.SV} SV` : `${l.W}-${l.L}`, `${l.K} K`, `${fmtStat("ERA", l.ERA)} ERA`, `${fmtStat("WHIP", l.WHIP)} WHIP`].join(", ");
  return [`${l.HR} HR`, `${l.RBI} RBI`, `${l.SB} SB`, fmtStat("AVG", l.AVG)].join(", ");
}

/** The same in as few words as fit on a board: "60 HR, .247" or "18-5, 2.59 ERA". */
export function shortLine(o: Outcome): string {
  const l = o.line;
  if (!l) return "Didn't play that season";
  if (o.kind === "pit") return `${l.SV >= 5 ? `${l.SV} saves` : `${l.W}-${l.L}`}, ${fmtStat("ERA", l.ERA)} ERA`;
  return `${l.HR} HR, ${l.SB >= 15 ? `${l.SB} SB, ` : ""}${fmtStat("AVG", l.AVG)}`;
}
