import type { Metadata } from "next";
import { ScheduleWeek } from "@/components/schedule/week";

export const metadata: Metadata = { title: "Schedule", description: "This week's matchups in the League of Dreams, category by category." };
export const revalidate = 60;

/** The current week. Every other week has its own address, /schedule/12. */
export default function SchedulePage() {
  return <ScheduleWeek />;
}
