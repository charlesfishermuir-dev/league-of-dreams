import Link from "next/link";
import { fit } from "@/lib/fit";
import { playerHref } from "@/lib/player-href";
import { signed, type Graded, type Scored } from "@/lib/report";
import { cap, paint, word } from "@/lib/teams";
import c from "./report.module.css";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric" });

/** Who's ahead in a trade, in a few words. */
function verdict(g: Graded, over: boolean): string {
  if (g.undone) return "Undone later, so it doesn't count";
  if (g.undoes) return `Undid the trade of ${day(g.undoes)}, so neither counts`;
  if (!g.sides.some((s) => s.got.some((a) => a.points !== null))) return g.waiting.length ? "Nothing to score until the picks are used" : over ? "Nothing to score" : "Nothing to score yet";
  const name = (id: number) => g.trade.sides.find((s) => s.id === id)!.team, picks = g.waiting.length ? ", with picks to come" : "";
  const done = over && !g.waiting.length;
  return g.ahead ? `${name(g.ahead)} ${done ? "won it by" : "up"} ${g.gap.toFixed(1)}${picks}` : `${done ? "Even" : "Even so far"}${picks}`;
}

function Row({ a }: { a: Scored }) {
  const link = a.became ? playerHref(a.became.id, a.became.name) : a.href, name = a.became?.name || a.name;
  return (
    <li>
      <span><strong>{link ? <Link prefetch={false} href={link}>{name}</Link> : name}</strong>{a.became && <small>Drafted with the {a.name}</small>}<small>{a.did}</small></span>
      {a.points !== null && <b>{signed(a.points)}</b>}
    </li>
  );
}

/** One trade with a running score for each side. */
export function GradedTrade({ g, over }: { g: Graded; over: boolean }) {
  const scored = !g.undone && !g.undoes;
  return (
    <li className={c.trade}>
      <p><span>{g.trade.at && day(g.trade.at)}</span> <b>{verdict(g, over)}</b></p>
      <div>
        {g.trade.sides.map((s, i) => {
          const side = g.sides[i], later = scored ? side.got.filter((a) => a.waiting) : [], any = scored && side.got.some((a) => a.points !== null);
          return (
            <section key={s.id} style={paint(s.look)}>
              <header><span className="fit-box"><Link href={`/teams/${s.slug}`} className="big fit" style={fit(s.team)}>{s.team}</Link> <small>got</small></span>{any && <b className="big">{signed(side.total)}</b>}</header>
              <ul>{side.got.filter((a) => !later.includes(a)).map((a) => <Row key={a.key} a={scored ? a : { ...a, points: null, did: a.note ?? "" }} />)}{later.length > 0 && <li><span><strong>{later.length === 1 ? "A pick" : `${cap(word(later.length))} picks`} to come</strong><small>{later.map((a) => a.name.replace(/ pick$/, "")).join(", ")}</small></span></li>}</ul>
            </section>
          );
        })}
      </div>
    </li>
  );
}
