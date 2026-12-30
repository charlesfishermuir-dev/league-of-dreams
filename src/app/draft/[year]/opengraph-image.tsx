import { titleCard } from "@/lib/og";

export { size, contentType } from "@/lib/og";
export const alt = "A League of Dreams draft";

export default async function Card({ params }: { params: Promise<{ year: string }> }) {
  const { year } = await params;
  return titleCard(/^\d{4}$/.test(year) ? `${year} draft` : "Draft");
}
