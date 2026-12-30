"use client";

import Link from "next/link";
import { useState } from "react";
import { paint, type Look } from "@/lib/teams";
import c from "./head-to-head.module.css";

export type Rival = { manager: string; slug: string; look: Look; rows: { opponent: string; slug: string; look: Look; w: number; l: number; t: number }[] };

/** One manager's matchups against everyone they've faced, each drawn to scale as a split bar. */
export function HeadToHead({ rivals }: { rivals: Rival[] }) {
  const [at, setAt] = useState(0);
  const me = rivals[at];
  return (
    <div>
      <div className={c.pick} role="group" aria-label="Manager">
        {rivals.map((r, i) => <button key={r.manager} type="button" aria-pressed={i === at} style={paint(r.look)} onClick={() => setAt(i)}>{r.manager}</button>)}
      </div>
      <ol className={c.rows}>
        {me.rows.map((r) => (
          <li key={r.opponent}>
            <Link href={`/teams/${r.slug}`}>{r.opponent}</Link>
            <p role="img" aria-label={`${me.manager} won ${r.w}, lost ${r.l}, tied ${r.t}`}>
              {r.w > 0 && <span className="big" style={{ ...paint(me.look), flexGrow: r.w }}>{r.w}</span>}
              {r.t > 0 && <span className={`big ${c.tied}`} style={{ flexGrow: r.t }}>{r.t}</span>}
              {r.l > 0 && <span className="big" style={{ ...paint(r.look), flexGrow: r.l }}>{r.l}</span>}
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}
