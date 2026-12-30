import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Story } from "@/components/news/story";
import { excerpt, loadNews, loadPost } from "@/lib/news";

export const revalidate = 60;

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await loadPost((await params).slug);
  return post ? { title: post.title, description: excerpt(post.body) } : { title: "News" };
}

export default async function NewsPost({ params }: Props) {
  const { slug } = await params;
  const [post, all] = await Promise.all([loadPost(slug), loadNews()]);
  if (!post) notFound();
  const at = all.findIndex((p) => p.id === post.id);
  return <Story post={post} newer={at > 0 ? all[at - 1] : undefined} older={at >= 0 ? all[at + 1] : undefined} />;
}
