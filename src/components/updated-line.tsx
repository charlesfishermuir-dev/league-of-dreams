"use client";

import { useSyncExternalStore } from "react";
import { ago, behind, clock } from "@/lib/fresh";
import type { Fresh } from "@/lib/live";

// Worked out on the visitor's own device, so a page that stopped getting new scores can't go on saying "just now".
const tick = (f: () => void) => { const id = setInterval(f, 15_000); return () => clearInterval(id); };
const now = () => Math.floor(Date.now() / 15_000) * 15_000;

/** "Updated 3 min ago". During games it says plainly when the scores are behind, and when MLB is holding some back. */
export function UpdatedLine({ fresh }: { fresh: Fresh }) {
  const t = useSyncExternalStore(tick, now, () => 0);
  if (!fresh.at) return <p className="text-sm text-mute">Not updated yet.</p>;
  const late = t > 0 && behind(fresh, t);
  return (
    <p className="text-sm text-mute" role="status">
      {late ? <strong className="inline-block bg-white px-2 py-0.5 text-ink">Scores are behind. Last updated {clock(fresh.at, t)}.</strong> : <>Updated {t ? ago(fresh.at, t) : clock(fresh.at)}</>}
      {!late && fresh.missing > 0 && <span className="ml-2 inline-block bg-white px-2 py-0.5 font-bold text-ink">MLB isn&apos;t sending stats for {fresh.missing} {fresh.missing === 1 ? "game" : "games"}. The rest are current.</span>}
    </p>
  );
}
