"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { IMAGE_TYPES, prepare } from "@/lib/chat/image";
import { channelName } from "@/lib/chat/threads";
import type { Channel, Message, Person } from "@/lib/chat/types";
import { Face, gist } from "./parts";
import c from "./chat.module.css";

export type Picked = { blob: Blob; ext: string; w: number; h: number; preview: string };
const LIMIT = 2000;

/** The message box. What's typed is kept per channel, so switching away or closing the page doesn't lose it. */
export function Composer({ me, channel, people, reply, editing, onCancel, onSend, onEdit, onPoll }: {
  me: string; channel: Channel; people: Person[]; reply: Message | null; editing: Message | null;
  onCancel: () => void; onSend: (body: string, image: Picked | null) => void; onEdit: (m: Message, body: string) => Promise<string | null>; onPoll: () => void;
}) {
  const key = `lod-chat-draft:${me}:${channel.year ? channel.slug : channel.id}`;
  const [text, setText] = useState(""), [image, setImage] = useState<Picked | null>(null), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  const [at, setAt] = useState<{ from: number; word: string } | null>(null), [pick, setPick] = useState(0), [more, setMore] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null), file = useRef<HTMLInputElement>(null);

  useEffect(() => { try { setText(localStorage.getItem(key) ?? ""); } catch { /* no storage: starts empty */ } }, [key]);
  useEffect(() => {
    if (editing) setText(editing.body);
    if (editing || reply) area.current?.focus();
  }, [editing, reply]);
  useLayoutEffect(() => {
    const a = area.current!;
    a.style.height = "0";
    a.style.height = `${Math.min(a.scrollHeight, 160)}px`;
  }, [text]);

  const write = (v: string) => {
    setText(v);
    setNote("");
    if (!editing) try { if (v) localStorage.setItem(key, v); else localStorage.removeItem(key); } catch { /* fine */ }
  };
  const cancel = () => {
    if (editing) { let old = ""; try { old = localStorage.getItem(key) ?? ""; } catch { /* fine */ } setText(old); }
    onCancel();
  };
  const found = at ? people.filter((p) => p.name.toLowerCase().split(" ").some((_, i, w) => w.slice(i).join(" ").startsWith(at.word.toLowerCase()))).slice(0, 6) : [];
  const look = (a: HTMLTextAreaElement) => {
    const m = a.value.slice(0, a.selectionStart).match(/(^|\s)@([\p{L}/]*(?: [\p{L}/]*)?)$/u);
    setAt(m ? { from: a.selectionStart - m[2].length - 1, word: m[2] } : null);
    setPick(0);
  };
  const name = (p: Person) => {
    const end = at!.from + 1 + at!.word.length, next = `${text.slice(0, at!.from)}@${p.name} ${text.slice(end).replace(/^ /, "")}`, spot = at!.from + p.name.length + 2;
    write(next);
    setAt(null);
    requestAnimationFrame(() => { area.current?.focus(); area.current?.setSelectionRange(spot, spot); });
  };
  const add = async (f?: File | null) => {
    if (!f || editing) return;
    setBusy(true);
    setNote("");
    try {
      const p = await prepare(f);
      setImage({ ...p, preview: URL.createObjectURL(p.blob) });
      area.current?.focus();
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    const body = text.trim();
    if (busy || (!body && !image && !editing?.image_path)) return;
    if (body.length > LIMIT) return setNote(`That's ${(body.length - LIMIT).toLocaleString()} characters too long.`);
    if (editing) {
      setBusy(true);
      const no = await onEdit(editing, body);
      setBusy(false);
      if (no) setNote(no); else cancel();
      return;
    }
    onSend(body, image);
    write("");
    setImage(null);
    setAt(null);
  };

  if (channel.archived) return <p className={c.closed}>This channel is archived. You can read it, but not post in it.</p>;
  return (
    <form className={c.composer} onSubmit={(e) => { e.preventDefault(); void send(); }}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void add([...e.dataTransfer.files].find((f) => IMAGE_TYPES.includes(f.type)) ?? e.dataTransfer.files[0]); }}>
      {found.length > 0 && (
        <ul className={c.names} id="chat-names" role="listbox" aria-label="Managers">
          {found.map((p, i) => (
            <li key={p.id} id={`chat-name-${i}`} role="option" aria-selected={i === pick} onPointerDown={(e) => { e.preventDefault(); name(p); }}><Face who={p} name={p.name} /><b>{p.name}</b><span>{p.team}</span></li>
          ))}
        </ul>
      )}
      {(reply || editing) && (
        <p className={c.about}><span>{editing ? <b>Editing your message</b> : <><b>Replying to {reply!.author}</b> {gist(reply!)}</>}</span><button type="button" onClick={cancel}>Cancel</button></p>
      )}
      {image && (
        // eslint-disable-next-line @next/next/no-img-element
        <p className={c.attached}><img src={image.preview} alt="Picture ready to send" /><button type="button" onClick={() => setImage(null)}>Remove picture</button></p>
      )}
      {note && <p className={c.note} role="alert">{note}</p>}
      {more && !editing && (
        <p className={c.extras} id="chat-extras">
          <button type="button" onClick={() => { setMore(false); file.current?.click(); }}>Add a picture</button>
          <button type="button" onClick={() => { setMore(false); onPoll(); }}>Make a poll</button>
        </p>
      )}
      <div className={c.line}>
        {!editing && <button type="button" className={c.add} disabled={busy} onClick={() => setMore(!more)} aria-label="Add a picture or a poll" aria-expanded={more} aria-controls="chat-extras">+</button>}
        <input ref={file} type="file" accept={IMAGE_TYPES.join(",")} hidden onChange={(e) => { void add(e.target.files?.[0]); e.target.value = ""; }} />
        <textarea ref={area} rows={1} value={text} aria-label={`Message ${channelName(channel)}`} placeholder={channel.year ? "Message this matchup" : `Message #${channel.slug}`} enterKeyHint={"enter"}
          role="combobox" aria-expanded={found.length > 0} aria-controls="chat-names" aria-autocomplete="list" aria-activedescendant={found.length ? `chat-name-${pick}` : undefined}
          onChange={(e) => { write(e.target.value); look(e.target); }} onBlur={() => setAt(null)}
          onPaste={(e) => { const f = [...e.clipboardData.files][0]; if (f) { e.preventDefault(); void add(f); } }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (found.length) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setPick((pick + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length); return; }
              if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); name(found[pick]); return; }
              if (e.key === "Escape") { e.stopPropagation(); setAt(null); return; }
            }
            if (e.key === "Escape" && (reply || editing)) cancel();
            // On a phone, return starts a new line and the Send button sends, like any messaging app.
            if (e.key === "Enter" && !e.shiftKey && matchMedia("(hover: hover)").matches) { e.preventDefault(); void send(); }
          }} />
        {/* Not letting the button take focus keeps the phone's keyboard open. */}
        <button type="submit" className={c.send} onPointerDown={(e) => e.preventDefault()} disabled={busy || (!text.trim() && !image && !editing?.image_path)}>{editing ? "Save" : "Send"}</button>
      </div>
      {text.length > LIMIT - 200 && <p className={c.count}>{(LIMIT - text.length).toLocaleString()} left</p>}
    </form>
  );
}
