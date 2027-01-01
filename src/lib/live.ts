import { cache } from "react";
import { loadConfig } from "./league";
import { supabase } from "./supabase";
import { hasPlayed, loadHistory, type Matchup, type TeamSeason } from "./history";

export type Period = {
  year: number;
  period: number;
  label: string;
  start_date: string | null;
  end_date: string | null;
  is_playoffs: boolean;
};
export type SyncStatus = { dataset: string; last_attempt: string | null; last_success: string | null; ok: boolean | null; message: string | null };
export type RosterPlayer = {
  franchise_id: number;
  player_id: string;
  name: string;
  positions: string | null;
  slot: string | null;
  status: "active" | "reserve" | "injured" | "minors" | "other";
  mlb_team: string | null;
  headshot_url: string | null;
  stats: Record<string, string>; // season stats as shown on Fantrax, e.g. { HR: "27", AVG: ".275" }
};
export type Transaction = {
  id: number;
  fantrax_set_id: string;
  occurred_at: string | null;
  type: string;
  player_id: string | null;
  franchise_id: number | null;
  from_franchise_id: number | null;
  player_name: string;
  player_positions: string | null;
  player_mlb_team: string | null;
};

/** What the "Updated" line needs: when scores last came in, and when to start expecting new ones. */
export type Fresh = {
  at: string | null;
  /** First pitch of the earliest game that isn't over. Before it, or with none, old scores are nothing to worry about. */
  due: string | null;
  /** Minutes without an update, during games, before we say so. */
  limit: number;
  /** Games MLB hasn't answered for. */
  missing: number;
};

async function rows<T>(query: PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw new Error(`Loading ${what}: ${error.message}`);
  return (data ?? []) as T[];
}

/** The season shown on the live pages, with its weeks and matchups. */
export const loadCurrentSeason = cache(async () => {
  const h = await loadHistory();
  const season = h.seasons.find((s) => s.is_current) ?? h.seasons.at(-1)!;
  const year = season.year;
  const [periods, matchups, logos, sync, config] = await Promise.all([
    rows<Period>(supabase.from("periods").select("*").eq("year", year).order("period"), "periods"),
    rows<Matchup>(supabase.from("matchups").select("*").eq("year", year).order("period").order("id"), "matchups"),
    rows<{ franchise_id: number; logo_url: string | null; short_name: string | null }>(
      supabase.from("fantrax_teams").select("franchise_id, logo_url, short_name").eq("year", year), "team logos"),
    rows<SyncStatus>(supabase.from("sync_status").select("*"), "sync status"),
    loadConfig(),
  ]);
  const own = !!config?.live, status = new Map(sync.map((s) => [s.dataset, s]));
  // Once the league runs here, scores, standings and rosters all come from our own scoring. Fantrax's times stop at the switch.
  if (own) for (const k of ["matchups", "standings", "rosters"]) status.set(k, { ...(status.get("own_scoring") ?? { last_attempt: null, last_success: null, ok: null, message: null }), dataset: k });
  const currentPeriod = season.current_period ?? periods.at(-1)?.period ?? 1;
  return {
    h,
    season,
    year,
    periods,
    matchups,
    currentPeriod,
    teams: h.teamSeasons.filter((t) => t.year === year).sort((a, b) => a.place - b.place),
    logo: new Map(logos.map((l) => [l.franchise_id, l.logo_url])),
    shortName: new Map(logos.map((l) => [l.franchise_id, l.short_name])),
    sync: status,
    fresh: await loadFresh(status, own),
  };
});

/** How up to date the scores are. `own` is our own scoring, which runs every minute; Fantrax's came every five. */
export async function loadFresh(sync: Map<string, SyncStatus>, own: boolean): Promise<Fresh> {
  const now = Date.now(), day = (n: number) => new Date(now + n * 864e5).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const { data } = await supabase.from("mlb_games").select("start_at").in("day", [day(-1), day(0), day(1)]).neq("state", "Final")
    .not("start_at", "is", null).or("detail.is.null,detail.not.in.(Postponed,Cancelled)").order("start_at").limit(1);
  const missing = own ? sync.get("mlb_boxes") : undefined;
  return { at: sync.get(own ? "own_scoring" : "matchups")?.last_success ?? null, due: (data as { start_at: string }[] | null)?.[0]?.start_at ?? null, limit: own ? 6 : 25, missing: missing?.ok === false ? Number(missing.message) || 0 : 0 };
}

/** The same for managers' own pages, which show our scoring in practice mode too. */
export async function loadOwnFresh(): Promise<Fresh> {
  const sync = await rows<SyncStatus>(supabase.from("sync_status").select("*").in("dataset", ["own_scoring", "mlb_boxes"]), "sync status");
  return loadFresh(new Map(sync.map((s) => [s.dataset, s])), true);
}

export async function loadRoster(year: number, franchiseId: number) {
  return rows<RosterPlayer>(
    supabase.from("rosters").select("*").eq("year", year).eq("franchise_id", franchiseId).order("id"), "roster");
}

/** Specific players on this season's rosters, by name (for spotlights). */
export async function loadPlayersByName(year: number, names: string[]) {
  return rows<RosterPlayer>(supabase.from("rosters").select("*").eq("year", year).in("name", names), "players");
}

/** Fantrax's large headshot (the roster gives the 96px one). */
export const bigHeadshot = (url: string) => url.replace(/_96_/, "_400_");

/** The most recent transactions, grouped so a claim and its drop show together. */
export async function loadRecentTransactions(limit = 40) {
  // Moves made here during the trial stay off the public pages until the league is switched over.
  const live = (await loadConfig())?.live;
  let query = supabase.from("transactions").select("*").neq("type", "lineup_change");
  if (!live) query = query.not("fantrax_set_id", "like", "site:%");
  const list = await rows<Transaction>(
    query
      .order("occurred_at", { ascending: false }).order("id").limit(limit),
    "transactions",
  );
  const groups = new Map<string, Transaction[]>();
  for (const t of list) groups.set(t.fantrax_set_id, [...(groups.get(t.fantrax_set_id) ?? []), t]);
  return [...groups.values()];
}

// ---------- standings helpers ----------

export type StandingRow = {
  ts: TeamSeason;
  gb: number;
  streak: string;
  catFor: number;
  catAgainst: number;
  lastWeek: WeekResult | null;
  /** Every finished regular-season week, in order. */
  weeks: WeekResult[];
};
export type WeekResult = { id: number; period: number | null; result: "W" | "L" | "T"; score: string; opponentId: number };

export function standingsRows(teams: TeamSeason[], matchups: Matchup[]): StandingRow[] {
  const regular = matchups.filter((m) => m.stage === "regular" && m.status === "final" && !m.all_play);
  // Nobody has a place before the first week ends, so go by name.
  if (!teams.some(hasPlayed)) teams = [...teams].sort((a, b) => a.team_name.localeCompare(b.team_name));
  const leader = teams[0];
  const leaderNet = leader ? leader.wins - leader.losses : 0;
  return teams.map((ts) => {
    const mine = regular
      .filter((m) => m.home_id === ts.franchise_id || m.away_id === ts.franchise_id)
      .sort((a, b) => (a.period ?? 0) - (b.period ?? 0));
    const results = mine.map((m) => {
      const isHome = m.home_id === ts.franchise_id;
      const [w, l] = isHome ? [m.home_w, m.home_l] : [m.home_l, m.home_w];
      return {
        id: m.id,
        period: m.period,
        result: (m.winner_id === null ? "T" : m.winner_id === ts.franchise_id ? "W" : "L") as "W" | "L" | "T",
        score: `${w}-${l}${m.home_t ? `-${m.home_t}` : ""}`,
        opponentId: isHome ? m.away_id : m.home_id,
      };
    });
    let streak = "";
    if (results.length) {
      const last = results.at(-1)!.result;
      let n = 0;
      for (let i = results.length - 1; i >= 0 && results[i].result === last; i--) n++;
      streak = `${last}${n}`;
    }
    return {
      ts,
      gb: (leaderNet - (ts.wins - ts.losses)) / 2,
      streak,
      catFor: ts.wins + ts.ties / 2,
      catAgainst: ts.losses + ts.ties / 2,
      lastWeek: results.at(-1) ?? null,
      weeks: results,
    };
  });
}

// ---------- formatting ----------

const CENTRAL = "America/Chicago";

export function fmtUpdated(iso: string | null | undefined): string {
  if (!iso) return "never";
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  return d.toLocaleString("en-US", { timeZone: CENTRAL, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " CT";
}

export function fmtDateRange(p: Period | undefined): string {
  if (!p?.start_date || !p.end_date) return "";
  const f = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${f(p.start_date)} – ${f(p.end_date)}`;
}

export function fmtDay(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { timeZone: CENTRAL, month: "short", day: "numeric" });
}
