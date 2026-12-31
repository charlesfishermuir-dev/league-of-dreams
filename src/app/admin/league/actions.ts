"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/supabase-server";

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => Number(f.get(k)) || null;

async function run(fn: string, args: Record<string, unknown>, message: string): Promise<never> {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.rpc(fn, args);
  if (error) {
    if (error.code !== "P0001") console.error(fn, error);
    redirect(`/admin/league?${new URLSearchParams({ error: error.code === "P0001" ? error.message : `Nothing was changed: ${error.message}` })}`);
  }
  revalidatePath("/", "layout");
  redirect(`/admin/league?${new URLSearchParams({ done: message })}`);
}

/** "2027-08-04T22:59" typed as Central time -> a full timestamp, right on either side of daylight saving. */
function fromCentral(value: string): string | null {
  if (!value) return null;
  const asUtc = Date.parse(`${value}:00Z`);
  const offset = (at: number) => Date.parse(`${new Date(at).toLocaleString("sv-SE", { timeZone: "America/Chicago" }).replace(" ", "T")}Z`) - Math.floor(at / 1000) * 1000;
  return new Date(asUtc - offset(asUtc - offset(asUtc))).toISOString();
}

export async function saveSettings(f: FormData) {
  const on = (k: string) => f.get(k) === "on";
  await run("save_league_config", { p: {
    visible: on("visible"), lineups_open: on("lineups_open"), claims_open: on("claims_open"), trades_open: on("trades_open"),
    trade_deadline: fromCentral(text(f, "trade_deadline")), keeper_deadline: fromCentral(text(f, "keeper_deadline")),
  } }, "Settings saved.");
}

export async function setManager(f: FormData) {
  await run("set_manager", { p_email: text(f, "email"), p_team: num(f, "team") }, num(f, "team") ? "Manager saved." : "Manager removed.");
}

export async function decideTrade(f: FormData) {
  const approve = text(f, "decision") === "approve";
  await run("decide_trade", { p_trade: num(f, "trade"), p_approve: approve }, approve ? "Trade approved and done." : "Trade not approved.");
}

function confirmed(f: FormData, word: string) {
  if (text(f, "confirm") !== word) redirect(`/admin/league?${new URLSearchParams({ error: `Type ${word} in the box to confirm.` })}`);
}

/** Building a schedule over an existing one replaces every matchup, so that needs the typed word. Checked here, not just on the page. */
export async function createSeason(f: FormData) {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.from("own_periods").select("period").eq("year", Number(text(f, "opening").slice(0, 4))).limit(1);
  if (error || data.length) confirmed(f, "REBUILD");
  await run("create_season", { p_opening: text(f, "opening"), p_break_monday: text(f, "break") }, "Schedule created.");
}

export async function startNewSeason(f: FormData) {
  const year = text(f, "year");
  confirmed(f, year);
  await run("start_new_season", { p_year: Number(year) }, `Welcome to ${year}. The checklist shows what's next.`);
}

export async function finalizeKeepers(f: FormData) {
  confirmed(f, "FINAL");
  await run("finalize_keepers", {}, "Keepers are final. Everyone else is a free agent.");
}

export async function runDraft(f: FormData) {
  await run("run_draft", { p_action: text(f, "op"), p_hours: num(f, "hours") }, "Draft updated.");
}

export async function draftForTeam(f: FormData) {
  await run("draft_for_team", { p_player: num(f, "player"), p_pick: num(f, "pick") }, "Pick made.");
}

export async function forceMove(f: FormData) {
  await run("force_move", { p_player: num(f, "player"), p_team: num(f, "team"), p_reason: text(f, "reason") }, "Player moved.");
}

export async function forceSlot(f: FormData) {
  await run("force_slot", { p_team: num(f, "team"), p_day: text(f, "day") || null, p_player: num(f, "player"), p_slot: text(f, "slot"), p_reason: text(f, "reason") },
    "Lineup fixed. Scores update on the next scoring run.");
}

export async function setPositions(f: FormData) {
  await run("set_extra_positions", { p_player: num(f, "player"), p_positions: f.getAll("position").map(String) }, "Positions saved.");
}

export async function goLive(f: FormData) {
  confirmed(f, "SWITCH");
  await run("go_live", { p_on: text(f, "on") === "1" }, text(f, "on") === "1" ? "Switched over. This site now runs the league." : "Switched back.");
}
