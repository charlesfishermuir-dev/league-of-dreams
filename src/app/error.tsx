"use client";

import { DeadEnd } from "@/components/dead-end";

/** Shown when a page can't load, usually because the league's database didn't answer. */
export default function PageError() {
  return (
    <DeadEnd title="Rain delay" action={<button type="button" onClick={() => window.location.reload()} className="bg-[#111316] px-6 py-3 text-white hover:bg-[#32383f]">Try again</button>}>
      This page didn&apos;t load. Nothing is lost, and it usually works again within a minute.
    </DeadEnd>
  );
}
