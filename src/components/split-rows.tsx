import Link from "next/link";
import { paint, unlike, type Look } from "@/lib/teams";
import c from "./head-to-head.module.css";

export type SplitRow = { key: string | number; label: string; note?: string; href: string; look: Look; w: number; l: number; t: number };

/** Records drawn to scale: my wins on the left, ties in the middle, theirs on the right. */
export function SplitRows({ me, rows }: { me: { manager: string; look: Look }; rows: SplitRow[] }) {
  return (
    <ol className={c.rows}>
      {rows.map((r) => (
        <li key={r.key}>
          <Link href={r.href}>{r.label}{r.note && <small>{r.note}</small>}</Link>
          <p role="img" aria-label={`${me.manager} won ${r.w}, lost ${r.l}, tied ${r.t}`}>
            {r.w > 0 && <span className="big" style={{ ...paint(me.look), flexGrow: r.w }}>{r.w}</span>}
            {r.t > 0 && <span className={`big ${c.tied}`} style={{ flexGrow: r.t }}>{r.t}</span>}
            {r.l > 0 && <span className="big" style={{ ...paint(unlike(r.look, me.look)), flexGrow: r.l }}>{r.l}</span>}
          </p>
        </li>
      ))}
    </ol>
  );
}
