import Link from "next/link";
import a from "@/components/admin/admin.module.css";
import { Flash, type Said } from "@/components/admin/flash";
import { Go } from "@/components/admin/go";
import { Writer } from "@/components/admin/writer";
import { fmtTime, must } from "@/lib/league";
import { requireAdmin } from "@/lib/supabase-server";
import { restoreRules, saveRules } from "../actions";

type Version = { id: number; body: string; note: string | null; created_at: string };

const STARTER = `# League of Dreams Constitution

## 1. Format
12 teams, head-to-head categories. Categories: R, HR, RBI, SB, AVG, OPS, K, W, L, SV, ERA, WHIP.

## 2. Keepers

## 3. Draft

## 4. Trades

## 5. Playoffs
Top 4 teams make the playoffs.
`;

export default async function AdminRules({ searchParams }: { searchParams: Promise<Said> }) {
  const { supabase } = await requireAdmin(), sp = await searchParams;
  const versions = await must<Version[]>(supabase.from("rules_versions").select("id, body, note, created_at").order("id", { ascending: false }).limit(20)), current = versions[0];
  const when = (v: Version) => `${fmtTime(v.created_at)}, ${new Date(v.created_at).toLocaleDateString("en-US", { timeZone: "America/Chicago", year: "numeric" })}`;
  return (
    <div className="wide">
      <Flash sp={sp} saved="Saved. The Rules page shows it now." />
      <div className={a.top}>
        <h1 className="big">{current ? "Edit the rules" : "Write the rules"}</h1>
        <p>Everyone can read them. Every version is kept, so you can always go back.</p>
        <p className={a.links}><Link href="/rules">See the Rules page</Link></p>
      </div>
      <section className={a.sec} aria-label="The rules">
        <form key={current?.id ?? 0} action={saveRules} className={a.form}>
          <Writer name="body" label="Rules" value={current?.body ?? STARTER} rows={24} />
          <label className={a.long}>What changed?<small>Optional. It shows in the list of versions below.</small><input name="note" autoComplete="off" /></label>
          <Go className={a.go}>Save the rules</Go>
        </form>
      </section>
      {versions.length > 1 && (
        <section className={a.sec}>
          <h2 className="big">Earlier versions</h2>
          <p>Going back makes the old one current again. Nothing is lost.</p>
          <ul className={`${a.rows} ${a.items}`}>
            {versions.slice(1).map((v) => <li key={v.id}><div><b>{when(v)}</b>{v.note && <small>{v.note}</small>}</div><form action={restoreRules}><input type="hidden" name="id" value={v.id} /><Go className={a.plain}>Go back to this</Go></form></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
