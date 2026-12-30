import settings from "../../data/league_settings.json";
import type { Config } from "./league";
import { supabase } from "./supabase";
import { list, word } from "./teams";

export type Rule = { id: string; group: string; title: string; body: string };

export async function loadRules(): Promise<{ body: string; created_at: string } | null> {
  const { data, error } = await supabase.from("rules_versions").select("body, created_at").order("id", { ascending: false }).limit(1);
  if (error) throw new Error(`Loading rules: ${error.message}`);
  return data?.[0] ?? null;
}

const slugify = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f']/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");

/** Splits the written rules at their headings: ## starts a group, ### a rule in it. The document's own # title is dropped. */
export function splitRules(body: string): Rule[] {
  const out: Rule[] = [], used = new Set<string>();
  let group = "", title = "", text: string[] = [], fenced = false;
  const push = () => {
    const b = text.join("\n").trim();
    if (b) {
      const base = slugify(title || group) || "rules";
      let id = base;
      for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
      used.add(id);
      out.push({ id, group: group || "League rules", title: title || "Overview", body: b });
    }
    text = [];
  };
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const m = fenced ? null : /^(#{1,3})\s+(.+?)\s*#*$/.exec(line);
    if (!m) { text.push(line); continue; }
    push();
    if (m[1].length === 3) title = m[2]; else { group = m[1].length === 2 ? m[2] : ""; title = ""; }
  }
  push();
  return out;
}

const SPOT: Record<string, string> = { C: "catcher", "1B": "first baseman", "2B": "second baseman", "3B": "third baseman", SS: "shortstop", INF: "extra infielder", OF: "outfielders", UT: "utility hitters", SP: "starting pitchers", RP: "relief pitchers", P: "pitchers of either kind" };

/** How the league is set up, in sentences, from the settings the site itself runs on. */
export function setupRules(config: Config | null, categories: string[], teams: number): Rule[] {
  const s = settings, keepers = config?.max_keepers ?? s.keepers.max, roster = config?.max_roster ?? s.roster.max_players, injured = config?.max_injured ?? s.roster.max_injured, pickups = config?.max_weekly_claims ?? s.claims.max_per_week;
  const slots = Object.entries(s.slots).map(([k, n]) => (n > 1 ? `${word(n)} ${SPOT[k] ?? k}` : `one ${SPOT[k] ?? k}`));
  const e = s.eligibility, group = "League setup";
  const rule = (id: string, title: string, body: string): Rule => ({ id, group, title, body });
  return [
    rule("format", "Format", `${teams} teams play head-to-head every week in ${categories.length} categories: ${list(categories)}. For losses, ERA and WHIP, the lower number wins.`),
    rule("rosters", "Rosters", `- Up to **${roster} players**, plus up to **${injured} on the injured list**. Injured players don't count toward the ${roster}, but they must be on a major-league injured list.\n- A full lineup is ${s.roster.max_active} players: ${list(slots)}.`),
    rule("lineups", "Lineups", `Lineups can be changed every day. A player locks ${s.lineups.lock_minutes_before_game === 1 ? "one minute" : `${s.lineups.lock_minutes_before_game} minutes`} before his game starts.`),
    rule("positions", "Who can play where", `| To play as a | Last season | Or this season |\n|---|---|---|\n| Hitter at a position | ${e.hitter_games.previous} games there | ${e.hitter_games.current} games there |\n| Starting pitcher | ${e.sp_starts.previous} starts | ${e.sp_starts.current} starts |\n| Relief pitcher | ${e.rp_relief_games.previous} relief games | ${e.rp_relief_games.current} relief games |`),
    rule("minimums", "Weekly minimums", `Each matchup, a team needs at least **${s.scoring.min_at_bats} at-bats** and **${s.scoring.min_innings} innings pitched**. Missing the at-bats loses every hitting category. Missing the innings loses every pitching category.`),
    rule("pickups", "Pickups", `First come, first served, with no waivers. Each team gets up to **${pickups} pickups a week**, and the count starts over on ${s.claims.week_starts}.`),
    rule("trades", "Trades", `The ${s.trades.approval} approves every trade. Draft picks can be traded.${config?.trade_deadline ? ` The ${config.year} trade deadline is ${new Date(config.trade_deadline).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric" })}.` : ""}`),
    rule("playoffs", "Playoffs", `The top ${word(s.playoffs.teams)} teams make it, for ${word(s.playoffs.rounds)} rounds${s.playoffs.reseed ? "" : " with no reseeding"}. If a playoff matchup ends in a tie, the ${s.playoffs.tie} moves on.\n\nTeams tied in the standings are separated by ${s.standings_ties.join(", then ")}.`),
    rule("keepers", "Keepers", `Each team can keep up to **${keepers} players** for the next season.${config?.keeper_deadline ? ` Keepers for ${config.year} are due ${new Date(config.keeper_deadline).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric" })}.` : ""}`),
    rule("draft", "The draft", `${s.draft.rounds} rounds, in the same order every round. Each pick has ${s.draft.hours_per_pick} hours. The clock stops overnight, from 10 PM to 7 AM Central.`),
  ];
}
