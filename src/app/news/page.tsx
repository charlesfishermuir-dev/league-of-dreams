import type { Metadata } from "next";
import { News } from "@/components/news/page";
import { loadNews } from "@/lib/news";

export const metadata: Metadata = { title: "News", description: "Posts from the commissioner and every League of Dreams trade this season." };
export const revalidate = 60;

export default async function NewsPage() {
  return <News posts={await loadNews()} />;
}
