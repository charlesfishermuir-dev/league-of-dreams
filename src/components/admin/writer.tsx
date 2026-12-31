"use client";

import { useRef, useState } from "react";
import { Markdown } from "@/components/markdown";
import a from "./admin.module.css";

const TOOLS = [["Heading", "## ", ""], ["Bold", "**", "**"], ["Italic", "*", "*"], ["List", "- ", ""], ["Link", "[", "](https://)"]] as const;

/** A big text box with buttons for headings, bold and so on, and a look at how it will come out before it's saved. */
export function Writer({ name, label, value, rows = 16 }: { name: string; label: string; value: string; rows?: number }) {
  const [text, setText] = useState(value), [seen, setSeen] = useState(false), area = useRef<HTMLTextAreaElement>(null);
  const use = (before: string, after: string) => {
    const t = area.current!, line = !after, from = line ? text.lastIndexOf("\n", t.selectionStart - 1) + 1 : t.selectionStart, to = line ? from : t.selectionEnd;
    t.focus();
    t.setSelectionRange(from, to);
    // Typing it in, rather than swapping the text, keeps the browser's own undo working.
    if (!document.execCommand("insertText", false, before + text.slice(from, to) + after)) setText(text.slice(0, from) + before + text.slice(from, to) + after + text.slice(to));
    requestAnimationFrame(() => t.setSelectionRange(from + before.length, to + before.length));
  };
  return (
    <div className={a.writer}>
      <div>
        <label htmlFor={name}>{label}</label>
        <div role="group" aria-label="Formatting">
          {!seen && TOOLS.map(([word, before, after]) => <button key={word} type="button" onClick={() => use(before, after)}>{word}</button>)}
          <button type="button" aria-pressed={seen} onClick={() => setSeen(!seen)}>{seen ? "Keep writing" : "Preview"}</button>
        </div>
      </div>
      <textarea ref={area} id={name} name={name} rows={rows} value={text} onChange={(e) => setText(e.target.value)} hidden={seen} />
      {seen && <div className={a.paper}>{text.trim() ? <Markdown paper>{text}</Markdown> : "Nothing written yet."}</div>}
    </div>
  );
}
