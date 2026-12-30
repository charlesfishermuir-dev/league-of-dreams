import type { Metadata } from "next";
import Link from "next/link";
import { FaceOff } from "@/components/rivals/face-off";
import { Picker } from "@/components/rivals/picker";
import c from "@/components/rivals/rivals.module.css";
import { fit, glue } from "@/lib/fit";
import { loadHistory } from "@/lib/history";
import { counted, meetings, missing, pairs, people, playoffStory, story, type Pair } from "@/lib/rivals";
import { rivalHref } from "@/lib/rivals-href";
import { paint } from "@/lib/teams";

export const revalidate = 300;
export const metadata: Metadata = { title: "Rivalries", description: "Pick any two League of Dreams managers and see every matchup on record between them." };

const share = (p: Pair) => (p.w + p.t / 2) / p.met;

export default async function RivalsPage() {
  const h = await loadHistory(), all = pairs(h);
  const met = all.filter((p) => p.playoffs > 0).sort((x, y) => y.playoffs - x.playoffs || y.finals - x.finals || y.met - x.met);
  const now = all.filter((p) => p.a.active && p.b.active);
  // Ten meetings is about five seasons of playing each other, enough for a record to mean something.
  const regulars = now.filter((p) => p.met >= 10);
  const even = [...regulars].sort((x, y) => Math.abs(share(x) - 0.5) - Math.abs(share(y) - 0.5) || y.met - x.met).slice(0, 6);
  const lopsided = [...regulars].sort((x, y) => Math.abs(share(y) - 0.5) - Math.abs(share(x) - 0.5) || y.met - x.met).slice(0, 6);
  const top = met.find((p) => p.a.active && p.b.active) ?? all[0];
  const ms = meetings(h, top.a.manager, top.b.manager);

  return (
    <div className="wide">
      <FaceOff a={top.a} b={top.b} w={top.w} l={top.l} met href={rivalHref(top.a.managerSlug, top.b.managerSlug)}
        line={glue(`${story(top.a.manager, top.b.manager, ms)} ${playoffStory(top.a.manager, top.b.manager, ms)}`)} since={counted(top.a, top.b, h, ms)} gap={glue(missing(top.a, top.b, h))} />
      <section className={c.choose}>
        <h2 className={`big ${c.h2}`}>Pick any two managers</h2>
        <Picker people={people(h).map((p) => ({ slug: p.managerSlug, name: p.manager, active: p.active }))} />
      </section>
      <Pairs title="Most playoff meetings" sub="Every playoff matchup since 2007." rows={met.slice(0, 6)} note={(p) => `${p.playoffs} in the playoffs${p.finals ? `, ${p.finals} for the championship` : ""}`} />
      <Pairs title="Too close to call" sub="Current managers with at least 10 meetings, closest to even first." rows={even} note={(p) => `${p.met} meetings${p.t ? `, ${p.t} tied` : ""}`} />
      <Pairs title="One-sided" sub="Current managers with at least 10 meetings, most lopsided first." rows={lopsided} note={(p) => `${p.met} meetings${p.t ? `, ${p.t} tied` : ""}`} />
      <p className={c.note}>Numbers are matchups won: regular-season meetings since 2019 and every playoff meeting since 2007. We don&apos;t have weekly results from before 2019. The 2020 regular season is left out, because every team played every other team each week.</p>
    </div>
  );
}

function Pairs({ title, sub, rows, note }: { title: string; sub: string; rows: Pair[]; note: (p: Pair) => string }) {
  if (!rows.length) return null;
  return (
    <section>
      <div className={c.pad}><h2 className={`big ${c.h2}`}>{title}</h2><p>{sub}</p></div>
      <ol className={c.pairs}>
        {rows.map((p) => (
          <li key={p.a.manager + p.b.manager}>
            <Link href={rivalHref(p.a.managerSlug, p.b.managerSlug)}>
              {([[p.a, p.w], [p.b, p.l]] as const).map(([x, n]) => (
                <span key={x.manager} className={c.end} style={paint(x.look)}>
                  <span className="fit-box"><strong className="big fit" style={fit(x.manager)}>{x.manager}</strong></span>
                  <b className="big">{n}</b>
                </span>
              ))}
              <small>{note(p)}</small>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
