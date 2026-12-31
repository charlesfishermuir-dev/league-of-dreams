import Link from "next/link";
import a from "@/components/admin/admin.module.css";
import { must, today } from "@/lib/league";
import { fmtUpdated, loadCurrentSeason, type SyncStatus } from "@/lib/live";
import { isRecapOf, recapSlug } from "@/lib/news";
import { finishedWeeks } from "@/lib/recap";
import { requireAdmin } from "@/lib/supabase-server";

const count = (n: number, s: string) => `${n} ${s}${n === 1 ? "" : "s"}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric", year: "numeric" });
const FEEDS: Record<string, string> = {
  matchups: "Matchups and standings", rosters: "Rosters", transactions: "Pickups and drops", trades: "Trades", draft_picks: "Draft picks",
  history: "Past seasons", own_scoring: "Our own players and scoring",
};

/** The commissioner's front page: anything that needs doing, the way to every job, and whether the updates are working. */
export default async function AdminHome() {
  const { supabase } = await requireAdmin();
  const total = async (q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => { const { count: n, error } = await q; if (error) throw new Error(error.message); return n ?? 0; };
  const [trades, drafts, posts, awards, fixes, rules, feeds] = await Promise.all([
    total(supabase.from("trades").select("id", { count: "exact", head: true }).eq("status", "accepted")),
    total(supabase.from("news").select("id", { count: "exact", head: true }).eq("published", false)),
    total(supabase.from("news").select("id", { count: "exact", head: true }).eq("published", true)),
    total(supabase.from("awards").select("id", { count: "exact", head: true })),
    total(supabase.from("record_overrides").select("id", { count: "exact", head: true })),
    must<{ created_at: string }[]>(supabase.from("rules_versions").select("created_at").order("id", { ascending: false }).limit(1)),
    must<SyncStatus[]>(supabase.from("sync_status").select("*").order("dataset")),
  ]);
  const broken = feeds.filter((f) => f.ok === false);
  // The latest finished week, until its recap is saved or ten days have gone by.
  const { year, periods, matchups } = await loadCurrentSeason(), latest = finishedWeeks(periods, matchups)[0];
  let recap = false;
  if (latest?.end_date && (Date.parse(today()) - Date.parse(latest.end_date)) / 864e5 <= 10) {
    const saved = await must<{ slug: string }[]>(supabase.from("news").select("slug").like("slug", `${recapSlug(year, latest.period)}%`));
    recap = !saved.some((x) => isRecapOf(x.slug, year, latest.period));
  }
  const title = trades ? `${count(trades, "trade")} to approve` : broken.length ? "Updates are failing" : drafts ? `${count(drafts, "unfinished post")}` : recap ? "The weekly recap is ready" : "Nothing needs you";
  const jobs = [
    { href: "/admin/league", label: "Run the league", now: trades ? `${count(trades, "trade")} waiting for you.` : "Managers, keepers, the draft, trades and fixes." },
    { href: "/admin/news", label: "News", now: recap ? "The weekly recap is ready to read." : posts + drafts ? `${posts} on the site, ${drafts} unfinished.` : "Nothing written yet." },
    { href: "/admin/rules", label: "Rules", now: rules[0] ? `Last changed ${day(rules[0].created_at)}.` : "Not written yet." },
    { href: "/admin/awards", label: "Awards", now: awards ? `${count(awards, "award")} given out.` : "None given out yet." },
    { href: "/admin/lottery", label: "Draft lottery", now: "Odds, and when it's drawn." },
    { href: "/admin/corrections", label: "Corrections", now: fixes ? `${count(fixes, "record")} fixed here.` : "Fix a wrong record or stat from any season." },
  ];
  return (
    <div className="wide">
      <div className={a.top}><h1 className="big">{title}</h1>{broken.length > 0 && <p>The site still shows the last good numbers. Ask Claude to look at it.</p>}</div>
      <section className={a.sec} aria-label="Jobs">
        <ul className={`${a.rows} ${a.jump}`}>{jobs.map((j) => <li key={j.href}><Link href={j.href}><b className="big">{j.label}</b><span>{j.now}</span></Link></li>)}</ul>
      </section>
      <section className={a.sec}>
        <h2 className="big">Automatic updates</h2>
        <p>When each part of the site last updated by itself.</p>
        <ul className={`${a.rows} ${a.log}`}>
          {feeds.map((f) => <li key={f.dataset}><b>{FEEDS[f.dataset] ?? f.dataset}</b><span>{f.ok === false ? <><b>The last try failed.</b> It last worked {fmtUpdated(f.last_success)}.</> : `${fmtUpdated(f.last_success)}${f.dataset === "history" ? ". This one only runs when it's needed." : ""}`}</span></li>)}
        </ul>
      </section>
    </div>
  );
}
