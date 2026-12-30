"use client";

import Link from "next/link";
import { useState } from "react";
import { fmtStat, LOWER_IS_BETTER } from "@/lib/history";
import { paint, type Look } from "@/lib/teams";
import c from "./stat-table.module.css";

export type StatRow = { id: number; name: string; slug: string; look: Look; stats: (number | null)[] };

/** Every team's category totals. Pick a category to rank the league by it. The best number in each wears its team's color. */
export function StatTable({ categories, rows }: { categories: string[]; rows: StatRow[] }) {
  const [by, setBy] = useState<number | null>(null);
  const best = categories.map((k, i) => {
    const v = rows.flatMap((r) => (r.stats[i] === null ? [] : [r.stats[i]!]));
    return LOWER_IS_BETTER.has(k) ? Math.min(...v) : Math.max(...v);
  });
  const order = by === null ? rows : [...rows].sort((a, b) => ((b.stats[by] ?? 0) - (a.stats[by] ?? 0)) * (LOWER_IS_BETTER.has(categories[by]) ? -1 : 1));
  return (
    <div className={c.scroll} tabIndex={0} role="region" aria-label="Category totals">
      <table className={c.table}>
        <thead>
          <tr>
            <th scope="col"><button type="button" onClick={() => setBy(null)} aria-pressed={by === null}>Team</button></th>
            {categories.map((k, i) => <th key={k} scope="col"><button type="button" onClick={() => setBy(i)} aria-pressed={by === i}>{k}</button></th>)}
          </tr>
        </thead>
        <tbody>
          {order.map((r) => (
            <tr key={r.id} style={paint(r.look)}>
              <th scope="row"><Link href={`/teams/${r.slug}`}>{r.name}</Link></th>
              {r.stats.map((v, i) => <td key={i} className={v !== null && v === best[i] ? c.best : ""}>{fmtStat(categories[i], v ?? undefined)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
