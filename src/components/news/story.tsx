import Link from "next/link";
import { Markdown } from "@/components/markdown";
import { fit } from "@/lib/fit";
import { fmtNewsDate, NEWS_KINDS, type NewsPost } from "@/lib/news";
import c from "./news.module.css";

export function Story({ post, newer, older }: { post: NewsPost; newer?: NewsPost; older?: NewsPost }) {
  return (
    <div className="wide">
      <article className={c.story}>
        <header>
          <p>{NEWS_KINDS[post.kind]}, {fmtNewsDate(post.published_at)}</p>
          <h1 className="fit-box"><span className="big fit" style={fit(post.title)}>{post.title}</span></h1>
        </header>
        <div className={c.body}><Markdown paper>{post.body}</Markdown></div>
      </article>
      <nav className={c.turn} aria-label="More news">
        {older && <Link href={`/news/${older.slug}`}>Earlier: {older.title}</Link>}
        <Link href="/news">All news</Link>
        {newer && <Link href={`/news/${newer.slug}`}>Later: {newer.title}</Link>}
      </nav>
    </div>
  );
}
