import { titleCard } from "@/lib/og";

export { size, contentType } from "@/lib/og";
export const alt = "League of Dreams standings";
export const revalidate = 3600;

export default function Card() {
  return titleCard("Standings");
}
