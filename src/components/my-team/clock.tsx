"use client";

import { useEffect, useState } from "react";

/** Counts down to the end of a pick, by the second in the last hour. */
export function Clock({ until }: { until: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { const tick = () => setNow(Date.now()), first = setTimeout(tick), t = setInterval(tick, 1000); return () => { clearTimeout(first); clearInterval(t); }; }, []);
  if (now === null) return <span>&nbsp;</span>;
  const s = Math.max(0, Math.floor((Date.parse(until) - now) / 1000)), two = (n: number) => String(n).padStart(2, "0");
  return <span role="timer">{s >= 3600 ? `${Math.floor(s / 3600)}h ${two(Math.floor((s % 3600) / 60))}m` : `${Math.floor(s / 60)}:${two(s % 60)}`}</span>;
}
