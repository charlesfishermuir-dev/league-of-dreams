/** Who's at bat, on deck and pitching right now, across every big-league game, and which game to watch. */
export type Role = "bat" | "pitch" | "deck" | "first" | "second" | "break" | "rest";
export type UpGame = {
  pk: number; score: string; when: string;
  /** Shown only on this channel, so MLB.TV doesn't have it. */
  only: string | null;
  /** A national game, which MLB.TV may black out. */
  national: string | null;
  men: [id: number, role: Role][];
};

/** Most worth watching first. */
export const ROLES: Record<Role, string> = {
  bat: "At bat", pitch: "Pitching", deck: "On deck", first: "Up first", second: "Up second", break: "Pitching next", rest: "Pitching later",
};
const RANK = Object.keys(ROLES) as Role[];
export const rank = (r: Role) => RANK.indexOf(r);

type Man = { id: number };
type Club = { team: { abbreviation?: string }; score?: number };
export type RawUp = {
  gamePk: number; status: { abstractGameState: string; detailedState: string }; teams: { home: Club; away: Club };
  linescore?: { currentInningOrdinal?: string; inningState?: string; outs?: number; offense?: { batter?: Man; onDeck?: Man; pitcher?: Man }; defense?: { pitcher?: Man } };
  broadcasts?: { type: string; name: string; language?: string; availability?: { availabilityCode?: string } }[];
};

/** Only games being played. Between innings MLB already lists the next hitters and pitcher. */
export function readUp(games: RawUp[]): UpGame[] {
  return games.filter((g) => g.status.abstractGameState === "Live" && !/^warmup/i.test(g.status.detailedState)).map((g) => {
    const l = g.linescore ?? {}, held = /^(delayed|suspended)/i.test(g.status.detailedState), gap = l.inningState === "Middle" || l.inningState === "End", men: UpGame["men"] = [];
    const add = (m: Man | undefined, r: Role) => { if (m && !men.some(([id]) => id === m.id)) men.push([m.id, r]); };
    if (!held && l.inningState) {
      add(l.offense?.batter, gap ? "first" : "bat");
      add(l.defense?.pitcher, gap ? "break" : "pitch");
      add(l.offense?.onDeck, gap ? "second" : "deck");
      add(l.offense?.pitcher, "rest");
    }
    const tv = (g.broadcasts ?? []).filter((b) => b.type === "TV"), on = (code: string) => [...new Set(tv.filter((b) => b.availability?.availabilityCode === code && b.language !== "es").map((b) => b.name))].join(" and ") || null;
    const side = (s: Club) => `${s.team.abbreviation ?? ""} ${s.score ?? 0}`, outs = l.outs ?? 0;
    return {
      pk: g.gamePk, score: `${side(g.teams.away)}, ${side(g.teams.home)}`,
      when: held ? g.status.detailedState : [l.inningState && `${l.inningState} of the ${l.currentInningOrdinal}`, !gap && l.inningState && (outs === 1 ? "1 out" : `${outs || "no"} outs`)].filter(Boolean).join(", "),
      only: on("exclusive"), national: on("national"), men,
    };
  });
}

/** MLB's own address for a game: its app on a phone that has it, the website anywhere else. */
export const watchUrl = (pk: number) => `https://www.mlb.com/tv/g${pk}`;

export type Following = { pk: number | null; id: number | null; batted: number };
/** The picture runs well behind the numbers, so stay a while after an at-bat ends or its last pitch is missed. */
export const HOLD = 45_000;
/** Where the MLB.TV window should be. It never leaves a hitter mid at-bat, and leaves a pitcher only for a hitter. With nobody up it stays put. */
export function follow(was: Following, games: UpGame[], mine: ReadonlySet<number>, now: number): Following {
  const up = games.filter((g) => !g.only).flatMap((g) => g.men.filter(([id]) => mine.has(id)).map(([id, role]) => ({ pk: g.pk, id, n: rank(role) === rank("first") ? rank("deck") : rank(role) }))).filter((x) => x.n <= rank("deck"));
  const cur = up.find((x) => x.id === was.id), batting = cur?.n === rank("bat");
  if (batting) return { ...was, batted: now };
  if (was.pk !== null && now - was.batted < HOLD) return was;
  // On a tie the game already on screen wins.
  const best = up.sort((a, b) => a.n - b.n || Number(b.pk === was.pk) - Number(a.pk === was.pk))[0];
  if (!best || (cur && best.n >= cur.n)) return was;
  return { pk: best.pk, id: best.id, batted: best.n === rank("bat") ? now : 0 };
}
