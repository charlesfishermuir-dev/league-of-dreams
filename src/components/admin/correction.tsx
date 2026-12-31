"use client";

import { useState } from "react";
import { saveCorrection } from "@/app/admin/actions";
import { Go } from "./go";
import a from "./admin.module.css";

export type Row = { id: number; name: string; now: Record<string, string> };

/** Picks a team and what's wrong, shows what the site says now, and asks for the right value in the right kind of box. */
export function Correction({ year, teams, fields, finishes }: { year: number; teams: Row[]; fields: [string, string][]; finishes: [string, string][] }) {
  const [team, setTeam] = useState(teams[0]?.id), [field, setField] = useState(fields[0][0]);
  const raw = teams.find((t) => t.id === team)?.now[field] ?? "", words = field === "finish";
  const now = words ? finishes.find(([k]) => k === raw)?.[1] ?? raw : raw || "Nothing";
  return (
    <form action={saveCorrection} className={a.form}>
      <input type="hidden" name="year" value={year} />
      <label>Team<select name="franchise_id" value={team} onChange={(e) => setTeam(Number(e.target.value))}>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      <label>What&apos;s wrong<select name="field" value={field} onChange={(e) => setField(e.target.value)}>{fields.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
      <p className={a.now} role="status">The site says <b>{now}</b></p>
      <label key={`${team}${field}`}>It should be{words ? <select name="value" defaultValue={raw}>{finishes.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
        : <input name="value" required autoComplete="off" inputMode={field === "team_name" ? "text" : "decimal"} />}</label>
      <label>Reason<input name="reason" required autoComplete="off" /></label>
      <Go className={a.go}>Save the fix</Go>
    </form>
  );
}
