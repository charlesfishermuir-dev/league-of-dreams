import type { Metadata } from "next";
import { DraftHome } from "@/components/draft/home";

/** Design preview only: the Draft page as it looks before a lottery. Remove before launch. */
export const metadata: Metadata = { title: "Preview: before the lottery", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function Preview({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  return <DraftHome pretend={(await searchParams).show === "countdown" ? "countdown" : "odds"} />;
}
