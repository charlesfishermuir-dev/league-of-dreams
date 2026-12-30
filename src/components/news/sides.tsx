import Link from "next/link";
import { fit } from "@/lib/fit";
import { paint } from "@/lib/teams";
import type { Trade } from "@/lib/trades";
import c from "./news.module.css";

/** Both ends of a trade, each in its team's colors, with what that team received. */
export function Sides({ trade, big = false }: { trade: Trade; big?: boolean }) {
  return (
    <div className={big ? c.bigSides : c.sides}>
      {trade.sides.map((s) => (
        <div key={s.slug} style={paint(s.look)}>
          <p className="fit-box"><Link href={`/teams/${s.slug}`} className="big fit" style={fit(s.team)}>{s.team}</Link> <span>got</span></p>
          <ul>{s.got.map((a, i) => <li key={i} data-pick={a.pick || undefined}><strong>{a.href ? <Link prefetch={false} href={a.href}>{a.name}</Link> : a.name}</strong>{a.note && <small>{a.note}</small>}</li>)}</ul>
        </div>
      ))}
    </div>
  );
}
