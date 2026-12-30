import Image from "next/image";
import Link from "next/link";
import { fit } from "@/lib/fit";
import { fmtSpans } from "@/lib/history";
import type { Person } from "@/lib/rivals";
import { initials, paint } from "@/lib/teams";
import c from "./rivals.module.css";

/** Two managers in their teams' colors, split down the middle, with matchups won as large as the screen allows. */
export function FaceOff({ a, b, w, l, met, line, since, gap, href }: { a: Person; b: Person; w: number; l: number; met: boolean; line: string; /** What the score covers, when it isn't everything. */ since?: string; /** Meetings the record can't count. */ gap?: string; href?: string }) {
  const names = <>{a.manager} <span className="sr-only">against</span> {b.manager}</>;
  return (
    <section className={c.face}>
      <h1 className="sr-only">{names}</h1>
      <div className={c.halves}>
        {([[a, w], [b, l]] as const).map(([p, n], i) => (
          <div key={p.manager} className={`${c.half} ${i ? c.second : ""}`} style={paint(p.look)}>
            <div className={c.pic}>{p.look.logo ? <Image src={p.look.logo} alt="" width={900} height={900} sizes="(max-width: 760px) 50vw, 30vw" priority /> : <span className="big" aria-hidden>{initials(p.teamName)}</span>}</div>
            <div className={c.who}>
              {met && <b className={`big ${c.wins}`}>{n}</b>}{met && <span className="sr-only">{n === 1 ? "win" : "wins"}</span>}
              <div className="fit-box"><Link href={`/teams/${p.team.slug}`} className="big fit" style={fit(p.manager)}>{p.manager}</Link></div>
              <small>{p.teamName}{(!p.active || p.spans.length > 1) && `, ${fmtSpans(p)}`}</small>
            </div>
          </div>
        ))}
      </div>
      <p className={c.line}>
        {since && <b className={`big ${c.since}`}>{since}</b>}
        <strong>{line}</strong>
        {gap && <span className={c.gap}>{gap}</span>}
        {href && <Link href={href}>See the whole rivalry</Link>}
      </p>
    </section>
  );
}
