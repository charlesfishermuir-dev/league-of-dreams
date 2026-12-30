import { titleCard } from "@/lib/og";
import { loadPost } from "@/lib/news";

export { size, contentType } from "@/lib/og";
export const alt = "League of Dreams news";

export default async function Card({ params }: { params: Promise<{ slug: string }> }) {
  const post = await loadPost((await params).slug);
  return titleCard(post?.title ?? "News", "League of Dreams news");
}
