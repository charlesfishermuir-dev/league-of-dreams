import a from "@/components/admin/admin.module.css";
import { Flash, type Said } from "@/components/admin/flash";
import { Go } from "@/components/admin/go";
import { loadHistory, type Award } from "@/lib/history";
import { must } from "@/lib/league";
import { requireAdmin } from "@/lib/supabase-server";
import { addAward, deleteAward } from "../actions";

export default async function AdminAwards({ searchParams }: { searchParams: Promise<Said> }) {
  const { supabase } = await requireAdmin(), sp = await searchParams, h = await loadHistory();
  const awards = await must<Award[]>(supabase.from("awards").select("*").order("year", { ascending: false }).order("name"));
  const names = [...new Set(awards.map((x) => x.name))], teams = [...h.franchises].sort((x, y) => Number(y.active) - Number(x.active) || x.name.localeCompare(y.name));
  const team = (x: Award) => (x.franchise_id ? h.teamSeason.get(`${x.year}:${x.franchise_id}`)?.team_name ?? h.franchiseById.get(x.franchise_id)?.name : null);
  return (
    <div className="wide">
      <Flash sp={sp} deleted="Award removed." />
      <div className={a.top}>
        <h1 className="big">{awards.length ? `${awards.length} award${awards.length === 1 ? "" : "s"} given out` : "No awards yet"}</h1>
        <p>An award shows on the page of the team that won it. Championships are already there, so you don&apos;t need to add those.</p>
      </div>
      <section className={a.sec}>
        <h2 className="big">Give an award</h2>
        <form action={addAward} className={a.form}>
          <label>Award<input name="name" required list="award-names" autoComplete="off" /></label>
          <datalist id="award-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
          <label className={a.short}>Season<select name="year" defaultValue={h.seasons.at(-1)!.year}>{[...h.seasons].reverse().map((s) => <option key={s.year} value={s.year}>{s.year}</option>)}</select></label>
          <label>Team<select name="franchise_id" required defaultValue=""><option value="" disabled>Choose</option>{teams.map((f) => <option key={f.id} value={f.id}>{f.name}{!f.active && " (former)"}</option>)}</select></label>
          <label>Player<small>Optional</small><input name="recipient" autoComplete="off" /></label>
          <label className={a.long}>Note<small>Optional</small><input name="note" autoComplete="off" /></label>
          <Go className={a.go}>Give it</Go>
        </form>
      </section>
      {awards.length > 0 && (
        <section className={a.sec}>
          <h2 className="big">Given out</h2>
          <ul className={`${a.rows} ${a.items}`}>
            {awards.map((x) => (
              <li key={x.id}><div><b>{x.year} {x.name}</b><small>{[team(x), x.recipient].filter(Boolean).join(", ")}{x.note && `. ${x.note}`}</small></div>
                <details className={a.more}><summary aria-label={`Remove ${x.year} ${x.name}`}>Remove</summary><form action={deleteAward}><input type="hidden" name="id" value={x.id} /><Go className={a.plain}>Yes, remove it</Go></form></details></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
