import type { Metadata } from "next";
import { Home } from "@/components/home/home";

// Shows what Home looks like mid-season, using a real 2026 week as if it were live. Removed before launch.
export const metadata: Metadata = { title: "In-season preview", robots: { index: false, follow: false } };

export default function SeasonPreview() {
  return <Home pretendWeek={12} />;
}
