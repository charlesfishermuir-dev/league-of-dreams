"use client";

import { createContext, useContext, useState } from "react";
import c from "./odds.module.css";

const Week = createContext<{ at: number; set: (w: number) => void }>({ at: 0, set: () => {} });
const said = (w: number) => (w ? `After week ${w}` : "Before the season");

/** One week is picked at a time, for every team at once, so their chances can be compared. */
export function ByWeek({ last, start, children }: { last: number; start: number; children: React.ReactNode }) {
  const [at, set] = useState(start);
  return (
    <Week value={{ at, set }}>
      <div className={c.pick}>
        <button type="button" onClick={() => set(at - 1)} disabled={at === 0} aria-label="A week earlier">Earlier</button>
        <p role="status"><b>{said(at)}</b></p>
        <button type="button" onClick={() => set(at + 1)} disabled={at === last} aria-label="A week later">Later</button>
      </div>
      {children}
    </Week>
  );
}

/** A team's bars with its chance in the picked week beside them. Tap or slide along the bars to pick another. */
export function Bars({ name, heights, labels }: { name: string; heights: number[]; labels: string[] }) {
  const { at, set } = useContext(Week);
  const pick = (e: React.PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    set(Math.max(0, Math.min(heights.length - 1, Math.floor(((e.clientX - box.left) / box.width) * heights.length))));
  };
  return (
    <div className={c.bars}>
      <ol aria-label={`${name}, playoff chance by week`} onPointerDown={pick} onPointerMove={(e) => (e.pointerType === "mouse" || e.buttons) && pick(e)}>
        {heights.map((x, w) => <li key={w} data-on={w === at || undefined}><i style={{ height: `${Math.max(3, x * 100)}%` }} /><span className="sr-only">{labels[w]} {said(w).toLowerCase()}</span></li>)}
      </ol>
      <b aria-hidden>{labels[at]}</b>
    </div>
  );
}
