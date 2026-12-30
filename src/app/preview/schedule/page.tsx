import type { Metadata } from "next";
import { ScheduleWeek } from "@/components/schedule/week";

// Shows a real 2026 week as if it were live, and another as if it hadn't started. Removed before launch.
export const metadata: Metadata = { title: "In-season schedule preview", robots: { index: false, follow: false } };
export const revalidate = 300;

export default function SchedulePreview() {
  return <div className="wide"><ScheduleWeek week={12} pretend="live" /><ScheduleWeek week={13} pretend="upcoming" /></div>;
}
