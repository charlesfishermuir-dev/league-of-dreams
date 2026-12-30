"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { fit } from "@/lib/fit";
import { initials, paint, type Look } from "@/lib/teams";
import c from "./draft/reveal.module.css";

export type RevealPick = {
  pick: number;
  teamName: string;
  manager: string;
  look: Look;
  seed: number;
  owner: string | null; // who holds the pick now, when it was traded
  chance: string; // chance this team had of landing this exact pick
};

const WAIT = 2200, SHOW = 2400; // the top two picks wait longer

/**
 * The lottery draw as a show: picks come out from 8 up to 1, each one announced,
 * then filled with the team's colors. Anyone can replay it. What follows on the
 * page (`children`) stays hidden while it runs, so nothing is given away.
 */
export function LotteryReveal({ year, picks, autoStart = false, children }: { year: number; picks: RevealPick[]; autoStart?: boolean; children?: React.ReactNode }) {
  const order = [...picks].sort((a, b) => b.pick - a.pick); // 8 to 1
  const last = order.length * 2; // two steps per pick: announced, then shown
  const [step, setStep] = useState(autoStart ? 0 : last);
  const running = step < last;

  useEffect(() => {
    if (step >= last) return;
    const waiting = step % 2 === 0, near = last - step <= 4;
    const t = setTimeout(() => setStep((s) => s + 1), (waiting ? WAIT : SHOW) * (near ? 1.7 : 1));
    return () => clearTimeout(t);
  }, [step, last]);

  const at = running ? order[Math.floor(step / 2)] : order.at(-1)!;
  const waiting = running && step % 2 === 0;
  const out = Math.ceil(step / 2); // how many are known

  return (
    <>
      <section className={c.stage} style={waiting ? undefined : paint(at.look)} data-waiting={waiting || undefined}>
        <div className={c.text} key={step} aria-live={running ? "polite" : undefined}>
          {waiting ? (
            <><p className={c.lead}>{year} draft lottery</p><p className={`big ${c.next}`}>Pick {at.pick}</p></>
          ) : (
            <>
              <h1 className="fit-box"><span className={`big fit ${c.name}`} style={fit(at.teamName)}>{at.teamName}</span></h1>
              <p className={c.lead}>{running ? `Pick ${at.pick}.` : `Won the ${year} lottery and the first pick.`} {at.manager}&apos;s chance at it was {at.chance}.{!running && at.owner && ` The pick was traded and belongs to ${at.owner}.`}</p>
            </>
          )}
          {running
            ? <button type="button" onClick={() => setStep(last)} className={c.btn}>Skip to the results</button>
            : <button type="button" onClick={() => setStep(0)} className={c.btn}>Replay the lottery</button>}
        </div>
        {!waiting && <div className={c.pic} key={at.pick}>{at.look.logo ? <Image src={at.look.logo} alt="" width={900} height={900} sizes="(max-width: 760px) 100vw, 46vw" priority /> : <i className="big">{initials(at.teamName)}</i>}</div>}
      </section>
      <ol className={c.slots}>
        {[...order].reverse().map((p) => {
          const known = p.pick > order.length - out, moved = p.seed - p.pick;
          return (
            <li key={p.pick} style={known ? paint(p.look) : undefined} data-known={known || undefined}>
              <b className="big">{p.pick}</b>
              {known && (
                <span className="fit-box">
                  <strong className="big fit" style={fit(p.teamName)}>{p.teamName}</strong>
                  <small>{moved > 0 ? `Up ${moved}` : moved < 0 ? `Down ${-moved}` : "Held its spot"}, {p.chance} chance</small>
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {!running && children}
    </>
  );
}
