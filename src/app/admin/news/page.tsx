import Link from "next/link";
import a from "@/components/admin/admin.module.css";
import { Flash, type Said } from "@/components/admin/flash";
import { must } from "@/lib/league";
import { fmtNewsDate, NEWS_KINDS, type NewsPost } from "@/lib/news";
import { requireAdmin } from "@/lib/supabase-server";

export default async function AdminNewsList({ searchParams }: { searchParams: Promise<Said> }) {
  const { supabase } = await requireAdmin(), sp = await searchParams;
  const posts = await must<NewsPost[]>(supabase.from("news").select("*").order("published", { ascending: true })
    .order("published_at", { ascending: false, nullsFirst: true }).order("updated_at", { ascending: false }));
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
    </div>
  );
}
