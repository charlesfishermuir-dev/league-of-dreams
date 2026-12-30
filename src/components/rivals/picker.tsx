"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { rivalHref } from "@/lib/rivals-href";
import c from "./rivals.module.css";

type Option = { slug: string; name: string; active: boolean };

/** Two managers, one button. Whoever is picked on one side can't be picked on the other. */
export function Picker({ people, a = "", b = "" }: { people: Option[]; a?: string; b?: string }) {
  const [left, setLeft] = useState(a), [right, setRight] = useState(b);
  const router = useRouter();
  const box = (label: string, value: string, other: string, set: (v: string) => void) => (
    <label>
      <span>{label}</span>
      <select value={value} required onChange={(e) => set(e.target.value)}>
        <option value="" disabled>Pick a manager</option>
        {([["In the league now", true], ["Former managers", false]] as const).map(([group, active]) => (
          <optgroup key={group} label={group}>
            {people.filter((p) => p.active === active).map((p) => <option key={p.slug} value={p.slug} disabled={p.slug === other}>{p.name}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  );
  return (
    <form className={c.picker} onSubmit={(e) => { e.preventDefault(); if (left && right) router.push(rivalHref(left, right)); }}>
      {box("First manager", left, right, setLeft)}
      {box("Second manager", right, left, setRight)}
      <button type="submit">Show rivalry</button>
    </form>
  );
}
