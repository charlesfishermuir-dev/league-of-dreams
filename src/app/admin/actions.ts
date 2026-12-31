"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { recapSlug } from "@/lib/news";
import { requireAdmin, supabaseForUser } from "@/lib/supabase-server";

// Every action re-checks the commissioner login, and the database checks it
// again on every write. After a change, the public pages refresh immediately.

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const refreshSite = () => revalidatePath("/", "layout");

function fail(path: string, message: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`);
}

// ---------- sign out ----------

export async function signOut() {
  const supabase = await supabaseForUser();
  await supabase.auth.signOut();
  redirect("/");
}

// ---------- news ----------

const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "post";

export async function saveNews(formData: FormData) {
  const { supabase, email } = await requireAdmin();
  const id = Number(formData.get("id")) || null;
  const title = text(formData, "title");
  const recap = /^(\d{4})-(\d{1,2})$/.exec(text(formData, "recap")); // a new post that began as a week's recap
  const intent = text(formData, "intent"); // 'draft' | 'publish' | 'unpublish'
  const back = id ? `/admin/news/${id}` : `/admin/news/new${recap ? `?recap=${recap[0]}` : ""}`;
  if (!title) fail(back, "A title is needed.");

  const fields: Record<string, unknown> = {
    title,
    kind: text(formData, "kind") || "announcement",
    body: String(formData.get("body") ?? ""),
    updated_at: new Date().toISOString(),
  };
  if (intent === "publish") fields.published = true;
  if (intent === "unpublish") fields.published = false;

  if (id) {
    if (intent === "publish") {
      const { data: existing } = await supabase.from("news").select("published_at").eq("id", id).single();
      if (!existing?.published_at) fields.published_at = new Date().toISOString();
    }
    const { error } = await supabase.from("news").update(fields).eq("id", id);
    if (error) fail(back, error.message);
    refreshSite();
    redirect(`/admin/news/${id}?saved=1`);
  }

  // New post: make a unique web address from the title, or from the week for a recap.
  let slug = recap ? recapSlug(Number(recap[1]), Number(recap[2])) : slugify(title);
  const { data: taken } = await supabase.from("news").select("slug").like("slug", `${slug}%`);
  if (taken?.some((r) => r.slug === slug)) slug = `${slug}-${(taken?.length ?? 0) + 1}`;
  const { data, error } = await supabase
    .from("news")
    .insert({ ...fields, slug, author_email: email, published: intent === "publish",
              published_at: intent === "publish" ? new Date().toISOString() : null })
    .select("id")
    .single();
  if (error || !data) fail(back, error?.message ?? "Couldn't save.");
  refreshSite();
  redirect(`/admin/news/${data.id}?saved=1`);
}

export async function deleteNews(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = Number(formData.get("id"));
  if (text(formData, "confirm") !== "DELETE") fail(`/admin/news/${id}`, 'Type DELETE in the box to confirm.');
  const { error } = await supabase.from("news").delete().eq("id", id);
  if (error) fail(`/admin/news/${id}`, error.message);
  refreshSite();
  redirect("/admin/news?deleted=1");
}

// ---------- rules ----------

export async function saveRules(formData: FormData) {
  const { supabase, email } = await requireAdmin();
  const body = String(formData.get("body") ?? "");
  const { error } = await supabase.from("rules_versions").insert({ body, note: text(formData, "note") || null, created_by: email });
  if (error) fail("/admin/rules", error.message);
  refreshSite();
  redirect("/admin/rules?saved=1");
}

export async function restoreRules(formData: FormData) {
  const { supabase, email } = await requireAdmin();
  const id = Number(formData.get("id"));
  const { data: old } = await supabase.from("rules_versions").select("body, created_at").eq("id", id).single();
  if (!old) fail("/admin/rules", "That version wasn't found.");
  const when = new Date(old.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const { error } = await supabase.from("rules_versions").insert({ body: old.body, note: `Restored the version from ${when}`, created_by: email });
  if (error) fail("/admin/rules", error.message);
  refreshSite();
  redirect("/admin/rules?saved=1");
}

// ---------- awards ----------

export async function addAward(formData: FormData) {
  const { supabase } = await requireAdmin();
  const year = Number(formData.get("year"));
  const name = text(formData, "name");
  const franchiseId = Number(formData.get("franchise_id")) || null;
  const recipient = text(formData, "recipient") || null;
  if (!year || !name) fail("/admin/awards", "Year and award name are needed.");
  if (!franchiseId && !recipient) fail("/admin/awards", "Choose a team or type who won it.");
  const { error } = await supabase.from("awards").insert({ year, name, franchise_id: franchiseId, recipient, note: text(formData, "note") || null });
  if (error) fail("/admin/awards", error.message);
  refreshSite();
  redirect("/admin/awards?saved=1");
}

export async function deleteAward(formData: FormData) {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.from("awards").delete().eq("id", Number(formData.get("id")));
  if (error) fail("/admin/awards", error.message);
  refreshSite();
  redirect("/admin/awards?deleted=1");
}

// ---------- record corrections ----------

const NUMBER_FIELDS = new Set(["wins", "losses", "ties", "place"]);

export async function saveCorrection(formData: FormData) {
  const { supabase, email } = await requireAdmin();
  const year = Number(formData.get("year"));
  const franchiseId = Number(formData.get("franchise_id"));
  const field = text(formData, "field");
  const value = text(formData, "value");
  const reason = text(formData, "reason");
  const back = `/admin/corrections?year=${year}`;
  if (!year || !franchiseId || !field) fail(back, "Choose a season, team and what to change.");
  if (!reason) fail(back, "Add a short reason, so everyone knows why it changed.");
  if ((NUMBER_FIELDS.has(field) || field.startsWith("stats.")) && (value === "" || Number.isNaN(Number(value)))) {
    fail(back, "That field needs a number.");
  }

  const { data: ts } = await supabase.from("team_seasons").select("*").eq("year", year).eq("franchise_id", franchiseId).single();
  if (!ts) fail(back, "That team didn't play that season.");
  const current = field.startsWith("stats.") ? ts.stats?.[field.slice(6)] : ts[field];

  // Keep the original value from the first correction, so deleting it can put things back.
  const { data: existing } = await supabase.from("record_overrides").select("old_value")
    .eq("year", year).eq("franchise_id", franchiseId).eq("field", field).maybeSingle();
  const { error } = await supabase.from("record_overrides").upsert({
    year, franchise_id: franchiseId, field, value: value === "" ? null : value, reason, created_by: email,
    old_value: existing ? existing.old_value : current == null ? null : String(current),
  }, { onConflict: "year,franchise_id,field" });
  if (error) fail(back, error.message);
  const { error: applyError } = await supabase.rpc("apply_record_overrides");
  if (applyError) fail(back, applyError.message);
  refreshSite();
  redirect(`${back}&saved=1`);
}

export async function deleteCorrection(formData: FormData) {
  const { supabase } = await requireAdmin();
  const id = Number(formData.get("id"));
  const { data: o } = await supabase.from("record_overrides").select("*").eq("id", id).single();
  if (!o) fail("/admin/corrections", "That correction wasn't found.");
  const { error } = await supabase.from("record_overrides").delete().eq("id", id);
  if (error) fail("/admin/corrections", error.message);
  const { error: undoError } = await supabase.rpc("restore_record_field", { p_year: o.year, p_franchise: o.franchise_id, p_field: o.field, p_value: o.old_value });
  if (undoError) fail(`/admin/corrections?year=${o.year}`, undoError.message);
  refreshSite();
  redirect(`/admin/corrections?year=${o.year}&deleted=1`);
}

// ---------- draft lottery ----------

export async function saveLotteryOdds(formData: FormData) {
  const { supabase } = await requireAdmin();
  const updates: { seed: number; balls: number | null }[] = [];
  for (let seed = 1; seed <= 8; seed++) {
    const raw = text(formData, `seed${seed}`);
    const balls = raw === "" ? null : Number(raw);
    if (balls !== null && !(balls > 0)) fail("/admin/lottery", `Team ${seed}: use a number above 0, or leave it blank.`);
    updates.push({ seed, balls });
  }
  for (const u of updates) {
    const { error } = await supabase.from("lottery_odds").update({ balls: u.balls }).eq("seed", u.seed);
    if (error) fail("/admin/lottery", error.message);
  }
  refreshSite();
  redirect("/admin/lottery?saved=1");
}

export async function runLottery(formData: FormData) {
  const { supabase } = await requireAdmin();
  const year = Number(formData.get("year"));
  if (text(formData, "confirm") !== String(year)) fail("/admin/lottery", `Type ${year} in the box to confirm.`);
  // The draw itself happens in the database (same code as the scheduled run).
  const { error } = await supabase.rpc("run_lottery_now", { p_year: year });
  if (error) fail("/admin/lottery", error.message);
  refreshSite();
  redirect(`/draft/${year}?reveal=1`);
}

/** Central-time wall clock ("2026-10-18" + "12:00") -> exact moment, handling daylight saving. */
function centralToUtc(day: string, time: string): Date {
  const guess = new Date(`${day}T${time}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour12: false, year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(guess);
  const v = (t: string) => Number(parts.find((x) => x.type === t)!.value);
  const asCentral = Date.UTC(v("year"), v("month") - 1, v("day"), v("hour") % 24, v("minute"));
  return new Date(guess.getTime() + (guess.getTime() - asCentral));
}

export async function scheduleLottery(formData: FormData) {
  const { supabase, email } = await requireAdmin();
  const year = Number(formData.get("year"));
  const day = text(formData, "day");
  const time = text(formData, "time") || "12:00";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) fail("/admin/lottery", "Pick a date and time.");
  const runAt = centralToUtc(day, time);
  if (runAt.getTime() < Date.now() + 60_000) fail("/admin/lottery", "Pick a time at least a minute from now.");
  const { error } = await supabase.from("lottery_schedule").upsert(
    { year, run_at: runAt.toISOString(), status: "scheduled", last_error: null, created_by: email, updated_at: new Date().toISOString() },
    { onConflict: "year" });
  if (error) fail("/admin/lottery", error.message);
  refreshSite();
  redirect("/admin/lottery?saved=1");
}

export async function cancelLotterySchedule(formData: FormData) {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.from("lottery_schedule").delete().eq("year", Number(formData.get("year"))).eq("status", "scheduled");
  if (error) fail("/admin/lottery", error.message);
  refreshSite();
  redirect("/admin/lottery?deleted=1");
}
