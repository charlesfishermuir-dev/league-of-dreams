"use client";

import { useEffect, useState } from "react";
import { isClosed, tally } from "@/lib/chat/poll";
import type { Channel, Message, Person } from "@/lib/chat/types";
import type { Chat } from "@/lib/chat/use-chat";
import { clock, day } from "./parts";
import { Sheet } from "./sheets";
import c from "./chat.module.css";

const until = (at: string) => { const d = new Date(at); return `${day(d.getTime()) === "Today" ? "today" : d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })} at ${clock(at)}`; };

/** The question, and a button for each choice with a bar for how many teams picked it. */
export function PollCard({ m, team, people, chat }: { m: Message; team: number; people: Person[]; chat: Chat }) {
  const poll = m.poll!, t = tally(poll, m.chat_votes);
  const [closed, setClosed] = useState(() => isClosed(poll)), [busy, setBusy] = useState<number | null>(null), [note, setNote] = useState("");
  // Closes on screen when its time comes, without a reload.
  useEffect(() => {
    const left = poll.closes ? Date.parse(poll.closes) - Date.now() : Infinity;
    setClosed(left <= 0);
    if (left <= 0 || left > 86_400_000) return;
    const timer = setTimeout(() => setClosed(true), left);
    return () => clearTimeout(timer);
  }, [poll.closes]);

  const vote = async (option: number, on: boolean) => {
    setBusy(option);
    setNote("");
    setNote((await chat.call("chat_vote", { p_id: m.id, p_option: option, p_on: on })).error ?? "");
    setBusy(null);
  };
  const names = (ids: number[]) => ids.map((id) => people.find((p) => p.id === id)?.name ?? "Someone").sort().join(", ");
  const missing = people.filter((p) => !t.voted.has(p.id)).map((p) => p.id);
  return (
    <div className={c.poll} role="group" aria-label={`Poll: ${m.body}`}>
      <h3>{m.body}</h3>
      <p>{closed ? "Voting is closed" : poll.multi ? "Pick as many as you like" : "Pick one"}{!closed && poll.closes && `, open until ${until(poll.closes)}`}</p>
      <ul>
        {t.options.map((o, i) => {
          const mine = o.teams.includes(team), n = o.teams.length, top = closed && n > 0 && n === t.most;
          const inside = <><span className={c.bar} style={{ width: `${t.voted.size ? (n / t.voted.size) * 100 : 0}%` }} /><span className={c.choice}>{o.text}{(mine || top) && <small>{[top && "Most votes", mine && "Your pick"].filter(Boolean).join(", ")}</small>}</span><b>{n}<span className="sr-only"> {n === 1 ? "vote" : "votes"}</span></b></>;
          return <li key={i} data-top={top || undefined}>{closed ? <div>{inside}</div> : <button type="button" aria-pressed={mine} disabled={busy !== null} onClick={() => void vote(i, !mine)}>{inside}</button>}</li>;
        })}
      </ul>
      {note && <p className={c.note} role="alert">{note}</p>}
      <details>
        <summary>{t.voted.size} of {people.length} teams voted</summary>
        <dl>
          {t.options.filter((o) => o.teams.length > 0).map((o) => <div key={o.text}><dt>{o.text}</dt><dd>{names(o.teams)}</dd></div>)}
          {missing.length > 0 && <div><dt>{closed ? "Didn't vote" : "Still to vote"}</dt><dd>{names(missing)}</dd></div>}
        </dl>
      </details>
    </div>
  );
}

const HOURS = [["", "When I close it"], ["24", "In 1 day"], ["72", "In 3 days"], ["168", "In a week"], ["336", "In 2 weeks"]];

export function PollSheet({ channel, chat, onClose, onPosted }: { channel: Channel; chat: Chat; onClose: () => void; onPosted: () => void }) {
  const [client] = useState(() => crypto.randomUUID()); // the same one on every try, so a retry can't post it twice
  const [question, setQuestion] = useState(""), [options, setOptions] = useState(["", ""]), [multi, setMulti] = useState(false), [hours, setHours] = useState(""), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  const post = async () => {
    setBusy(true);
    setNote("");
    let room = channel.id, error: string | null = null;
    if (room < 0) { const made = await chat.call("chat_open_thread", { p_matchup: -room }); error = made.error; room = made.data as number; }
    if (!error) ({ error } = await chat.call("chat_post_poll", { p_client: client, p_channel: room, p_question: question, p_options: options, p_multi: multi, p_hours: hours ? Number(hours) : null }));
    setBusy(false);
    if (error) setNote(error); else onPosted();
  };
  return (
    <Sheet title="New poll" onClose={onClose}>
      <form className={c.channelForm} onChange={() => setNote("")} onSubmit={(e) => { e.preventDefault(); void post(); }}>
        <label>Question<input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={300} required placeholder="Which day works for the draft?" /></label>
        <fieldset>
          <legend>Choices</legend>
          {options.map((o, i) => <input key={i} value={o} onChange={(e) => setOptions(options.map((x, k) => (k === i ? e.target.value : x)))} maxLength={100} required={i < 2} aria-label={`Choice ${i + 1}`} placeholder={`Choice ${i + 1}`} />)}
          {options.length < 10 && <button type="button" onClick={() => setOptions([...options, ""])}>Add another choice</button>}
        </fieldset>
        <label className={c.check}><input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} />People can pick more than one</label>
        <label>Voting ends<select value={hours} onChange={(e) => setHours(e.target.value)}>{HOURS.map(([v, words]) => <option key={v} value={v}>{words}</option>)}</select></label>
        <p>Each team gets one say, and everyone sees who picked what. A poll can&apos;t be changed once it&apos;s posted.</p>
        {note && <p className={c.note} role="alert">{note}</p>}
        <button type="submit" disabled={busy}>{busy ? "Posting" : "Post poll"}</button>
      </form>
    </Sheet>
  );
}
