import { cache } from "react";
import { today } from "./league";
import { loadStatSeason } from "./mlb";
import { enough, EXTRA, inWords, MAIN, shape, shapePitches, STATS, type Group, type Pitch, type Savant } from "./savant";

// Baseball Savant's own download files. Like MLB's stats, nothing is saved: each answer is kept a few hours (Savant updates overnight), then asked for again.
const BASE = "https://baseballsavant.mlb.com/leaderboard";
async function get(path: string, params: Record<string, string>): Promise<string> {
  const r = await fetch(`${BASE}/${path}?${new URLSearchParams({ ...params, csv: "true" })}`, { next: { revalidate: 10_800 }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`Savant answered ${r.status} for ${path}`);
  return r.text();
}

/** Everyone on one side of the ball. Before a season's first games it's last season's, so go by the `year` that comes back. Null when Savant isn't answering. */
export const loadSavant = cache(async (g: Group, year: number): Promise<{ year: number; all: Map<number, Savant> } | null> => {
  const type = g === "hitting" ? "batter" : "pitcher";
  const read = async (y: number) => shape(g, ...await Promise.all([
    get("custom", { year: String(y), type, filter: "", min: "1", selections: [...EXTRA[g], ...STATS[g].map((s) => s.key)].join(",") }),
    get("percentile-rankings", { type, year: String(y), team: "" }),
  ]));
  try {
    const now = await read(year);
    return now.size ? { year, all: now } : { year: year - 1, all: await read(year - 1) };
  } catch (e) { console.error("savant", e); return null; }
});

/** For the managers' lists: a player's line in words, and his expected OPS or ERA to sort by. Both are blank for someone who's barely played, or when Savant is down. */
export const loadExpected = cache(async () => {
  const season = await loadStatSeason(today()).catch(() => null);
  const side = async (g: Group) => { const s = season && await loadSavant(g, season.year); return s && { ...s, least: enough(s.all.values()), old: s.year === season.year ? undefined : s.year }; };
  const [hitting, pitching] = await Promise.all([side("hitting"), side("pitching")]);
  const of = (pit: boolean) => (pit ? pitching : hitting), key = (pit: boolean): Group => (pit ? "pitching" : "hitting");
  return {
    words: (id: number, pit: boolean) => { const s = of(pit); return s ? inWords(key(pit), s.all.get(id), s.least, s.old) : undefined; },
    value: (id: number, pit: boolean) => { const s = of(pit), mine = s?.all.get(id); return mine && mine.n >= s!.least ? mine.fair[MAIN[key(pit)]] : undefined; },
  };
});

export const loadPitches = cache(async (year: number): Promise<Map<number, Pitch[]> | null> => {
  try {
    return shapePitches(...await Promise.all([
      get("pitch-arsenal-stats", { type: "pitcher", pitchType: "", year: String(year), team: "", min: "1" }),
      get("pitch-arsenals", { year: String(year), min: "1", type: "avg_speed", hand: "" }),
    ]));
  } catch (e) { console.error("savant", e); return null; }
});
