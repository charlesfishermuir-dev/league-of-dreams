"use client";

import { useState } from "react";
import { SplitRows } from "./split-rows";
import { rivalHref } from "@/lib/rivals-href";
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
      <SplitRows me={me} rows={me.rows.map((r) => ({ key: r.opponent, label: r.opponent, href: rivalHref(me.slug, r.slug), look: r.look, w: r.w, l: r.l, t: r.t }))} />
    </div>
  );
}
