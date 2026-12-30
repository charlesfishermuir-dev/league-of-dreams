import type { Metadata } from "next";
import { DeadEnd } from "@/components/dead-end";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return <DeadEnd title="Foul ball">There&apos;s no page at this address. The link may be old or mistyped.</DeadEnd>;
}
