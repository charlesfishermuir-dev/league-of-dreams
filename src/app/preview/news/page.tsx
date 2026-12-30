import type { Metadata } from "next";
import { News } from "@/components/news/page";
import { Story } from "@/components/news/story";
import type { NewsPost } from "@/lib/news";

/** Design preview only: News once something has been posted. The words are filler, not league news. Remove before launch. */
export const metadata: Metadata = { title: "Preview: news with posts", robots: { index: false } };

const post = (id: number, kind: NewsPost["kind"], title: string, day: string): NewsPost => ({
  id, slug: "sample", kind, title, published: true, published_at: `2026-12-${day}T18:00:00Z`, updated_at: "",
  body: `This is a sample post so you can see how your writing will look. The first paragraph is used as the preview on the News page and on Home.\n\n## A heading\n\nPosts can have **bold words**, [links](/standings), lists and tables.\n\n- First thing\n- Second thing\n\n> A quoted line stands out like this.\n\n| Rank | Team |\n|---|---|\n| 1 | Sample team |\n| 2 | Another sample |\n\nAnd a last paragraph to finish.`,
});
const posts = [post(1, "announcement", "Sample announcement headline", "28"), post(2, "power_rankings", "Sample power rankings", "20"), post(3, "trade", "Sample trade breakdown", "12")];

export default async function Preview({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  return (await searchParams).show === "story" ? <Story post={posts[1]} newer={posts[0]} older={posts[2]} /> : <News posts={posts} />;
}
