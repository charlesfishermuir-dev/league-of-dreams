import Link from "next/link";
import a from "@/components/admin/admin.module.css";
import { Flash, type Said } from "@/components/admin/flash";
import { weekName } from "@/components/schedule/week";
import { must } from "@/lib/league";
import { fmtDateRange, loadCurrentSeason } from "@/lib/live";
import { fmtNewsDate, isRecapOf, NEWS_KINDS, type NewsPost } from "@/lib/news";
import { finishedWeeks } from "@/lib/recap";
import { requireAdmin } from "@/lib/supabase-server";

export default async function AdminNewsList({ searchParams }: { searchParams: Promise<Said> }) {
  const { supabase } = await requireAdmin(), sp = await searchParams;
  const posts = await must<NewsPost[]>(supabase.from("news").select("*").order("published", { ascending: true })
    .order("published_at", { ascending: false, nullsFirst: true }).order("updated_at", { ascending: false }));
  const { year, periods, matchups } = await loadCurrentSeason(), weeks = finishedWeeks(periods, matchups);
  const drafts = posts.filter((p) => !p.published).length, live = posts.length - drafts, n = (k: number, s: string) => `${k} ${s}${k === 1 ? "" : "s"}`;
  return (
    <div className="wide">
      <Flash sp={sp} />
      <div className={a.top}>
        <h1 className="big">{drafts ? n(drafts, "unfinished post") : live ? `${n(live, "post")} on the site` : "No posts yet"}</h1>
        <Link href="/admin/news/new" className={a.go}>Write a post</Link>
      </div>
      {posts.length > 0 && (
        <section className={a.sec} aria-label="Posts">
          <ul className={`${a.rows} ${a.jump}`}>
            {posts.map((p) => <li key={p.id} data-open={!p.published || undefined}><Link href={`/admin/news/${p.id}`}><b>{p.title}</b><span>{NEWS_KINDS[p.kind]}. {p.published ? `On the site since ${fmtNewsDate(p.published_at)}.` : "Not on the site yet."}</span></Link></li>)}
          </ul>
        </section>
      )}
      {weeks.length > 0 && (
        <section className={a.sec}>
          <h2 className="big">Weekly recaps</h2>
          <p>Each finished week of {year}, written up from its results. Open one to read it, add your own touches, and publish it.</p>
          <ul className={`${a.rows} ${a.jump}`}>
            {weeks.map((p) => {
              const done = posts.find((x) => isRecapOf(x.slug, year, p.period));
              return <li key={p.period}><Link href={done ? `/admin/news/${done.id}` : `/admin/news/new?recap=${year}-${p.period}`}><b>{weekName(p, matchups.filter((m) => m.period === p.period))}</b><span>{fmtDateRange(p)}. {!done ? "Ready to read." : done.published ? "On the site." : "Saved, not on the site yet."}</span></Link></li>;
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
