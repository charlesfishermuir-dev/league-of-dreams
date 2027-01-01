/* eslint-disable @next/next/no-img-element -- player photos come from Fantrax's server, already sized */
import type { Card } from "@/lib/cards";
import c from "./manage.module.css";

const HIT = ["R", "HR", "RBI", "SB", "AVG", "OPS"], PIT = ["W", "L", "SV", "K", "ERA", "WHIP"];
export type Span = "form" | "season";

/** Photo, name and numbers. What stands in front of them is up to the page. */
export function CardBody({ p, span = "season", note }: { p: Card; span?: Span; note?: React.ReactNode }) {
  return (
    <>
      <span className={c.face} aria-hidden>{p.photo ? <img src={p.photo} alt="" width={96} height={96} loading="lazy" /> : <i className="big">{p.pos.split("/")[0]}</i>}</span>
      <span className={c.who}><strong>{p.name}</strong><small>{p.club} {p.pos}{p.minors && ", minors"}{p.il && ", injured"}</small>{p.rank && <small className={c.rank}>{p.rank}</small>}{p.expected && <small>{p.expected}</small>}{note}</span>
      <Numbers p={p} span={span} />
    </>
  );
}

export function Numbers({ p, span }: { p: Card; span: Span }) {
  const v = p[span];
  if (!v) return <span className={c.none}>{span === "form" ? "Didn't play in the last 15 days" : "No big-league stats"}</span>;
  return <span className={c.stats}>{(p.pit ? PIT : HIT).map((k, i) => <span key={k}><b>{v[i]}</b> <small>{k}</small></span>)}</span>;
}

/** What just happened, from ?done= or ?error= in the address. */
export function Told({ sp }: { sp: { done?: string; error?: string } }) {
  if (sp.error) return <p className={c.told} data-bad role="alert">{sp.error}</p>;
  return sp.done ? <p className={c.told} role="status">{sp.done}</p> : null;
}

export function Top({ title, children }: { title: string; children?: React.ReactNode }) {
  return <section className={c.top}><h1 className="big">{title}</h1>{children}</section>;
}
