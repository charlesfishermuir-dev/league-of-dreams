"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireManager } from "@/lib/supabase-server";

// Each action asks the database to do one thing. The database checks who is asking and every
// league rule, and answers with a plain sentence when something isn't allowed.

const num = (f: FormData, k: string) => Number(f.get(k)) || null;
const nums = (f: FormData, k: string) => f.getAll(k).map(Number).filter(Boolean);
const url = (path: string, params: Record<string, string>) => `${path}${path.includes("?") ? "&" : "?"}${new URLSearchParams(params)}`;

async function run(fn: string, args: Record<string, unknown>, back: string, done: string, message: string): Promise<never> {
  const { supabase, team } = await requireManager();
  const { error } = await supabase.rpc(fn, "p_trade" in args ? args : { p_team: team, ...args });
  if (error) {
    if (error.code !== "P0001") console.error(fn, error);
    redirect(url(back, { error: error.code === "P0001" ? error.message : "Something went wrong and nothing was changed. Try again." }));
  }
  revalidatePath("/", "layout");
  redirect(url(done, { done: message }));
}

/** Moves players on the lineup page, where an answer comes back without leaving the page. Only the players who move are sent. */
export async function moveLineup(day: string, slots: Record<string, string>): Promise<{ error?: string }> {
  const { supabase, team } = await requireManager();
  const { error } = await supabase.rpc("set_lineup", { p_team: team, p_day: day, p_slots: slots });
  if (error && error.code !== "P0001") console.error("set_lineup", error);
  revalidatePath("/my-team");
  return error ? { error: error.code === "P0001" ? error.message : "Something went wrong and nothing was changed. Try again." } : {};
}

export async function dropPlayer(f: FormData) {
  await run("drop_player", { p_player: num(f, "player") }, "/my-team", "/my-team", "Player dropped.");
}

export async function claimPlayer(f: FormData) {
  await run("claim_player", { p_add: num(f, "add"), p_drop: num(f, "drop") }, "/pickups", "/my-team", "Player added. He's on your bench.");
}

export async function renameTeam(f: FormData) {
  await run("rename_team", { p_name: String(f.get("name") ?? "") }, "/my-team", "/my-team", "Team renamed.");
}

export async function proposeTrade(f: FormData) {
  const partner = num(f, "partner");
  await run("propose_trade", {
    p_partner: partner, p_give: nums(f, "give"), p_get: nums(f, "get"), p_give_picks: nums(f, "give_pick"), p_get_picks: nums(f, "get_pick"),
    p_drops: nums(f, "drop"), p_note: String(f.get("note") ?? ""),
  }, `/trades?with=${partner}`, "/trades", "Trade offered.");
}

export async function answerTrade(f: FormData) {
  const answer = String(f.get("answer"));
  await run("answer_trade", { p_trade: num(f, "trade"), p_answer: answer, p_drops: nums(f, "drop") }, "/trades", "/trades",
    answer === "accept" ? "Accepted. The commissioner has to approve it next." : answer === "reject" ? "Trade turned down." : "Offer withdrawn.");
}

export async function saveBlock(f: FormData) {
  await run("set_trade_block", { p_players: nums(f, "block"), p_wants: String(f.get("wants") ?? "") }, "/trades", "/trades", "Your trade block is saved.");
}

export async function saveKeepers(f: FormData) {
  await run("save_keepers", { p_players: nums(f, "keep") }, "/keepers", "/keepers", "Keepers saved.");
}

export async function draftPlayer(f: FormData) {
  await run("draft_player", { p_player: num(f, "player"), p_drop: num(f, "drop") }, "/draft-room", "/draft-room", "Pick made.");
}

/** The queue is saved whole: the current order plus one change (add, remove, up). */
export async function changeQueue(f: FormData) {
  const list = nums(f, "queue");
  const [op, idText] = String(f.get("op")).split(":");
  const id = Number(idText);
  const i = list.indexOf(id);
  if (op === "add" && i < 0) list.push(id);
  if (op === "remove" && i >= 0) list.splice(i, 1);
  if (op === "up" && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
  // Back to the same search, never to another page.
  const from = String(f.get("back") ?? ""), back = /^\/draft-room(\?|$)/.test(from) ? from : "/draft-room";
  await run("save_queue", { p_players: list }, back, back, "Queue saved.");
}
