"use client";

import { useEffect, useRef, useState } from "react";
import c from "./rules.module.css";

export type Section = { id: string; group: string; title: string; text: string; node: React.ReactNode };
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** The rules as one long page, with a list of what's in it and a search that keeps only the rules that match. */
export function RulesReader({ sections, children }: { sections: Section[]; children: React.ReactNode }) {
  const [q, setQ] = useState("");
  const body = useRef<HTMLDivElement>(null);
  const words = plain(q).split(/\s+/).filter(Boolean), key = words.join(" ");
  const shown = sections.filter((s) => { const t = plain(`${s.group} ${s.title} ${s.text}`); return words.every((w) => t.includes(w)); });
  const groups = [...new Set(shown.map((s) => s.group))];

  // Marks the matching words without touching the page's text. Browsers without this just skip the marks.
  useEffect(() => {
    if (typeof Highlight === "undefined" || !CSS.highlights) return;
    const found: Range[] = [], list = key.split(" ").filter((w) => w.length > 1);
    if (list.length && body.current) {
      const walk = document.createTreeWalker(body.current, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const n = walk.currentNode, t = (n.textContent ?? "").toLowerCase();
        for (const w of list) for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + w.length)) { const r = new Range(); r.setStart(n, i); r.setEnd(n, i + w.length); found.push(r); }
      }
    }
    CSS.highlights.set("rule-match", new Highlight(...found));
    return () => { CSS.highlights.delete("rule-match"); };
  }, [key]);

  return (
    <>
      <section className={c.top}>
        {children}
        <div className={c.find}>
          <label htmlFor="find-rule">Search the rules</label>
          <input id="find-rule" type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
          <p role="status">{words.length ? (shown.length ? `${shown.length} of ${sections.length} rules ${shown.length === 1 ? "mentions" : "mention"} it` : `Nothing in the rules mentions “${q.trim()}”.`) : ""}</p>
        </div>
      </section>
      <div className={c.page}>
        <nav aria-label="Rules" className={c.list}>
          {groups.map((g) => (
            <div key={g}><p className="big">{g}</p><ul>{shown.filter((s) => s.group === g).map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.title}</a></li>)}</ul></div>
          ))}
        </nav>
        <div className={c.body} ref={body}>
          {groups.map((g) => (
            <section key={g}>
              <h2 className="big">{g}</h2>
              {shown.filter((s) => s.group === g).map((s) => <article key={s.id} id={s.id}><h3>{s.title}</h3>{s.node}</article>)}
            </section>
          ))}
          {!shown.length && <button type="button" onClick={() => setQ("")} className={c.clear}>Show all the rules</button>}
        </div>
      </div>
    </>
  );
}
