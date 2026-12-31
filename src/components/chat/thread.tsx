"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { Channel, Person } from "@/lib/chat/types";

type Who = { me: string; team: number; admin: boolean; channels: Channel[] };
const Panel = dynamic(() => import("./thread-panel"), { ssr: false });

/**
 * The chat inside another page: a matchup's own thread under its score, or the draft channel when no game is given.
 * A matchup's page is public, so this asks the database who is looking, and shows nothing at all to anyone who isn't
 * a manager. Visitors never even load the chat's code.
 */
export function Thread({ game, people }: { game?: Channel; people: Person[] }) {
  const [who, setWho] = useState<Who | null>(null);
  useEffect(() => {
    if (!/(^|;\s*)sb-[^=]+-auth-token/.test(document.cookie)) return;
    let on = true;
    void import("@/lib/chat/who").then(({ whoAmI }) => whoAmI()).then((w) => { if (on) setWho(w); }).catch(() => { /* the score still shows without it */ });
    return () => { on = false; };
  }, []);
  return who && <Panel {...who} game={game} people={people} />;
}
