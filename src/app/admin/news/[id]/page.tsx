import Link from "next/link";
import { notFound } from "next/navigation";
import a from "@/components/admin/admin.module.css";
import { Flash, type Said } from "@/components/admin/flash";
import { Go } from "@/components/admin/go";
import { Writer } from "@/components/admin/writer";
import { NEWS_KINDS, type NewsPost } from "@/lib/news";
import { requireAdmin } from "@/lib/supabase-server";
import { deleteNews, saveNews } from "../../actions";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Said> };

export default async function EditNews({ params, searchParams }: Props) {
  const { id } = await params, sp = await searchParams, { supabase } = await requireAdmin();
  let post: NewsPost | null = null;
  if (id !== "new") {
    const { data } = await supabase.from("news").select("*").eq("id", Number(id)).maybeSingle();
    if (!data) notFound();
    post = data as NewsPost;
  }
  const live = !!post?.published;
  return (
    <div className="wide">
      <Flash sp={sp} saved={live ? "Saved. It's on the site." : "Saved. Only you can see it until you publish it."} />
      <div className={a.top}>
        <h1 className="big">{post ? "Edit this post" : "Write a post"}</h1>
        <p>{live ? "It's on the site now." : post ? "It isn't on the site yet." : "Nobody sees it until you publish it."}</p>
        <p className={a.links}><Link href="/admin/news">All posts</Link>{live && <Link href={`/news/${post!.slug}`}>See it on the site</Link>}</p>
      </div>
      <section className={a.sec} aria-label="The post">
        {/* A new key after each save, so the box always holds what was really saved. */}
        <form key={post?.updated_at ?? "new"} action={saveNews} className={a.form}>
          {post && <input type="hidden" name="id" value={post.id} />}
          <label className={a.long}>Headline<input name="title" required autoComplete="off" defaultValue={post?.title} /></label>
          <label>Kind<select name="kind" defaultValue={post?.kind ?? "announcement"}>{Object.entries(NEWS_KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
          <Writer name="body" label="Story" value={post?.body ?? ""} />
          <div className={a.buttons}>
            {live ? <><Go name="intent" value="draft" className={a.go}>Save changes</Go><Go name="intent" value="unpublish" className={a.plain}>Take it off the site</Go></>
              : <><Go name="intent" value="publish" className={a.go}>Publish</Go><Go name="intent" value="draft" className={a.plain}>Save for later</Go></>}
          </div>
        </form>
        {post && (
          <details className={a.more}>
            <summary>Delete this post</summary>
            <p><b>This can&apos;t be undone.</b>{live && " To hide it but keep it, take it off the site instead."}</p>
            <form action={deleteNews} className={a.form}><input type="hidden" name="id" value={post.id} /><label>Type DELETE<input name="confirm" required autoComplete="off" /></label><Go className={a.plain}>Delete it</Go></form>
          </details>
        )}
      </section>
    </div>
  );
}
