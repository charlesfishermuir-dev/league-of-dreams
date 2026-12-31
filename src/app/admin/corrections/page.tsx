import Link from "next/link";
import a from "@/components/admin/admin.module.css";
import { Correction } from "@/components/admin/correction";
import { Flash, type Said } from "@/components/admin/flash";
import { Go } from "@/components/admin/go";
import { loadHistory } from "@/lib/history";
import { CATS, must } from "@/lib/league";
import { requireAdmin } from "@/lib/supabase-server";
import { deleteCorrection } from "../actions";

type Override = { id: number; year: number; franchise_id: number; field: string; value: string | null; old_value: string | null; reason: string };

const FIELDS: [string, string][] = [["wins", "Wins"], ["losses", "Losses"], ["ties", "Ties"], ["place", "Regular-season place"], ["team_name", "Team name"], ["finish", "Playoff finish"], ...CATS.map((c): [string, string] => [`stats.${c}`, `Season ${c}`])];
const FINISHES: [string, string][] = [["champion", "Won the championship"], ["runner_up", "Lost the final"], ["semifinal", "Lost in the semifinals"], ["third", "Third place"], ["fourth", "Fourth place"], ["", "Missed the playoffs"]];
const LABEL = Object.fromEntries(FIELDS), SAYS = Object.fromEntries(FINISHES);

export default async function AdminCorrections({ searchParams }: { searchParams: Promise<Said & { year?: string }> }) {
  const sp = await searchParams, { supabase } = await requireAdmin(), h = await loadHistory();
  const years = h.seasons.map((s) => s.year).reverse(), year = years.includes(Number(sp.year)) ? Number(sp.year) : years[0];
  const teams = h.teamSeasons.filter((t) => t.year === year).sort((x, y) => x.place - y.place).map((t) => ({
    id: t.franchise_id, name: t.team_name,
    now: Object.fromEntries(FIELDS.map(([k]) => { const v = k.startsWith("stats.") ? (t.stats as Record<string, unknown> | null)?.[k.slice(6)] : t[k as "wins" | "losses" | "ties" | "place" | "team_name" | "finish"]; return [k, v == null ? "" : String(v)]; })),
  }));
  const fixes = await must<Override[]>(supabase.from("record_overrides").select("*").order("year", { ascending: false }).order("id"));
  const name = (o: Override) => h.teamSeason.get(`${o.year}:${o.franchise_id}`)?.team_name ?? h.franchiseById.get(o.franchise_id)?.name;
  const says = (o: Override, v: string | null) => (o.field === "finish" ? SAYS[v ?? ""] ?? v : v ?? "nothing");
  return (
    <div className="wide">
      <Flash sp={sp} saved="Fixed. The site shows it now." deleted="The old value is back." />
      <div className={a.top}><h1 className="big">Fix a record</h1><p>A fix stays put when the site updates itself, and you can undo it at any time.</p></div>
      <section className={a.sec}>
        <h2 className="big">Which season?</h2>
        <nav className={a.years} aria-label="Seasons">{years.map((y) => <Link key={y} href={`/admin/corrections?year=${y}`} scroll={false} aria-current={y === year ? "page" : undefined}>{y}</Link>)}</nav>
        <Correction key={year} year={year} teams={teams} fields={FIELDS} finishes={FINISHES} />
      </section>
      <section className={a.sec}>
        <h2 className="big">Fixes made here</h2>
        {!fixes.length && <p>None yet. Mistakes in the original spreadsheet were fixed separately.</p>}
        {fixes.length > 0 && (
          <ul className={`${a.rows} ${a.items}`}>
            {fixes.map((o) => <li key={o.id}><div><b>{o.year} {name(o)}</b><small>{LABEL[o.field] ?? o.field}: {says(o, o.old_value)} is now {says(o, o.value)}. {o.reason}</small></div><form action={deleteCorrection}><input type="hidden" name="id" value={o.id} /><Go className={a.plain}>Undo</Go></form></li>)}
          </ul>
        )}
      </section>
    </div>
  );
}
