"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { follow as next, rank, ROLES, watchUrl, type Following, type UpGame } from "@/lib/up";
import c from "./watch.module.css";

const KEY = "mlbtv", CHANGED = "mlbtv-changed";
const watchKey = (go: () => void) => { window.addEventListener("storage", go); window.addEventListener(CHANGED, go); return () => { window.removeEventListener("storage", go); window.removeEventListener(CHANGED, go); }; };
const read = () => { try { return localStorage.getItem(KEY) ?? "ask"; } catch { return "ask"; } };
const save = (v: "yes" | "no") => { try { localStorage.setItem(KEY, v); } catch { /* private browsing: it just asks again */ } window.dispatchEvent(new Event(CHANGED)); };
/** "yes", "no", or "ask" until they've said. Kept on this phone or computer only. Empty while the page loads. */
const useHasTv = () => useSyncExternalStore(watchKey, read, () => "");
const onMouse = (go: () => void) => { const m = matchMedia("(hover: hover) and (pointer: fine)"); m.addEventListener("change", go); return () => m.removeEventListener("change", go); };
/** A computer, where two windows fit side by side. A phone stops pages that aren't on screen. */
const useComputer = () => useSyncExternalStore(onMouse, () => matchMedia("(hover: hover) and (pointer: fine)").matches, () => false);

/** The setting, kept at the bottom of My Team. */
export function HasTv() {
  const has = useHasTv();
  return (
    <div className={c.setting}>
      <p>{has === "yes" ? "Watch buttons are on for this device." : "Turn on buttons that open MLB.TV when one of your players is up. You need your own MLB.TV subscription."}</p>
      <button type="button" onClick={() => save(has === "yes" ? "no" : "yes")}>{has === "yes" ? "Turn them off" : "I have MLB.TV"}</button>
    </div>
  );
}

export type WatchMan = { id: number; name: string; note: string; starts: boolean };

/** Which of these players are up right now. `follow` offers a second window that moves to each starter's game by itself. */
export function Watch({ men, follow = false }: { men: WatchMan[]; follow?: boolean }) {
  const has = useHasTv(), computer = useComputer();
  const [games, setGames] = useState<UpGame[] | null>(null), [on, setOn] = useState(false), [blocked, setBlocked] = useState(false), [seen, setSeen] = useState<number | null>(null);
  const tv = useRef<Window | null>(null), at = useRef<Following>({ pk: null, id: null, batted: 0 }), opened = useRef(0), starters = useRef<ReadonlySet<number>>(new Set());
  useEffect(() => { starters.current = new Set(men.filter((m) => m.starts).map((m) => m.id)); }, [men]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined, gone = false, asking = false;
    const ask = async () => {
      if (asking) return;
      asking = true;
      clearTimeout(timer);
      let live = false;
      if (!document.hidden || on) {
        const got: UpGame[] | null = await fetch("/api/up").then((r) => (r.ok ? r.json() : null)).then((d) => d?.games ?? null).catch(() => null);
        if (gone) return;
        setGames(got);
        live = !!got?.length;
        if (on && tv.current?.closed) { tv.current = null; setOn(false); setSeen(null); }
        // The first minute is theirs, for signing in.
        else if (on && got && tv.current && Date.now() - opened.current > 60_000) {
          const was = at.current, to = next(was, got, starters.current, Date.now());
          at.current = to;
          setSeen(to.id);
          if (to.pk !== null && to.pk !== was.pk) tv.current.location.href = watchUrl(to.pk);
        }
      }
      asking = false;
      timer = setTimeout(ask, live || on ? 15_000 : 60_000);
    };
    const back = () => { if (!document.hidden) ask(); };
    ask();
    document.addEventListener("visibilitychange", back);
    return () => { gone = true; clearTimeout(timer); document.removeEventListener("visibilitychange", back); };
  }, [on]);

  if (!games?.length) return null;
  const up = games.flatMap((g) => g.men.flatMap(([id, role]) => men.filter((m) => m.id === id).map((m) => ({ g, role, m })))).sort((a, b) => Number(b.m.starts) - Number(a.m.starts) || rank(a.role) - rank(b.role));
  const start = () => {
    const first = next({ pk: null, id: null, batted: 0 }, games, starters.current, Date.now());
    const w = window.open(first.pk ? watchUrl(first.pk) : "https://www.mlb.com/tv", "lod-mlbtv", `popup,width=${Math.min(1100, Math.round(screen.availWidth * 0.6))},height=${Math.min(720, screen.availHeight)}`);
    setBlocked(!w);
    if (!w) return;
    tv.current = w; at.current = first; opened.current = Date.now();
    setSeen(first.id); setOn(true);
  };
  const on_ = men.find((m) => m.id === seen);

  return (
    <section className={c.watch} aria-label="Up right now">
      <div className={c.head}>
        <h2 className="big">Up right now</h2>
        {has === "yes" && follow && computer && (on ? <button type="button" onClick={() => { setOn(false); setSeen(null); tv.current = null; }}>Stop switching</button> : <button type="button" onClick={start}>Follow my players</button>)}
      </div>
      {up.length ? (
        <ul>
          {up.map(({ g, role, m }) => (
            <li key={m.id} data-now={role === "bat" || role === "pitch" || undefined}>
              <b className={c.role}>{ROLES[role]}</b>
              <span><strong>{m.name}</strong><small>{[g.when, g.score, m.note].filter(Boolean).join(". ")}</small>{has === "yes" && g.national && !g.only && <small>National game on {g.national}, so MLB.TV may black it out.</small>}</span>
              {has === "yes" && (g.only ? <em>Only on {g.only}</em> : <a href={watchUrl(g.pk)} target="_blank" rel="noopener noreferrer" aria-label={`Watch ${m.name} on MLB.TV`}>Watch</a>)}
            </li>
          ))}
        </ul>
      ) : <p>Nobody at the moment. This keeps checking by itself.</p>}
      {on && <p role="status">{on_ ? `The MLB.TV window is on ${on_.name}'s game.` : "The MLB.TV window is open."} It moves when one of your starters comes up. Keep this page open beside it.</p>}
      {blocked && <p role="alert">Your browser blocked the MLB.TV window. Allow pop-ups for this site, then press the button again.</p>}
      {has === "ask" && <div className={c.ask}><p>Have MLB.TV? Add a button that opens the game.</p><button type="button" onClick={() => save("yes")}>Yes, add it</button><button type="button" onClick={() => save("no")}>No</button></div>}
    </section>
  );
}
