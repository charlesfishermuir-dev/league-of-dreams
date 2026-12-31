import { allTimeRecord, hasPlayed, type Finish, type History, type TeamSeason } from "./history";

/**
 * Each team's look. Colors are picked from the team's own logo and kept far
 * enough apart that all twelve can be told apart side by side.
 *  color: main field   ink: text on that field   trim: second color
 *  pos: which part of the logo to keep when it has to be cropped
 *  whole: never crop this logo; fill around it with this color (its own background)
 */
export type Look = { color: string; ink: string; trim: string; pos: string; logo: string | null; whole?: string };
const LOOKS: Record<string, Look> = {
  gizzle:     { color: "#b8141f", ink: "#ffffff", trim: "#ffffff", pos: "50% 30%", logo: "/logos/gizzle.webp" },
  kame:       { color: "#b4481a", ink: "#ffffff", trim: "#fbe6c8", pos: "50% 15%", logo: "/logos/kame.jpg" },
  hustlers:   { color: "#6e0b10", ink: "#ffffff", trim: "#d9d4d2", pos: "50% 50%", logo: "/logos/hustlers.jpg", whole: "#000000" },
  pineapples: { color: "#1f7a34", ink: "#ffffff", trim: "#ffc420", pos: "50% 50%", logo: "/logos/pineapples.webp", whole: "#ffffff" },
  warblers:   { color: "#ffffff", ink: "#111111", trim: "#111111", pos: "50% 50%", logo: "/logos/warblers.jpg", whole: "#ffffff" },
  mongers:    { color: "#f6cf1c", ink: "#141414", trim: "#c8451b", pos: "50% 40%", logo: "/logos/mongers.webp" },
  gorillas:   { color: "#0b0b0b", ink: "#ffffff", trim: "#ffffff", pos: "50% 50%", logo: "/logos/gorillas.jpg" },
  legends:    { color: "#552583", ink: "#ffffff", trim: "#fdb927", pos: "52% 40%", logo: "/logos/legends.jpg" },
  hitmen:     { color: "#b9bdc2", ink: "#111214", trim: "#111214", pos: "50% 50%", logo: "/logos/hitmen.jpg", whole: "#17181a" },
  steamers:   { color: "#17557f", ink: "#ffffff", trim: "#f0d9a4", pos: "50% 50%", logo: "/logos/steamers.jpg", whole: "#0b1a30" },
  dawgs:      { color: "#cfa04a", ink: "#14192b", trim: "#14192b", pos: "50% 50%", logo: "/logos/dawgs.webp", whole: "#000000" },
  vulcans:    { color: "#262a78", ink: "#ffffff", trim: "#f0a63c", pos: "62% 22%", logo: "/logos/vulcans.webp" },
};
const PLAIN: Look = { color: "#6d7075", ink: "#ffffff", trim: "#ffffff", pos: "50% 50%", logo: null };
/** Seats that looked different under an earlier manager. The Bad Ass Grasshoppers had no logo; the pineapple is Jake Schiller's, from 2026. */
const EARLIER: Record<string, { through: number; look: Look }> = {
  pineapples: { through: 2025, look: { ...LOOKS.pineapples, logo: null, whole: undefined } },
};
/** A team's look now, or as it was in a given season. */
export const teamLook = (slug: string, year?: number): Look =>
  (year && EARLIER[slug] && year <= EARLIER[slug].through ? EARLIER[slug].look : LOOKS[slug]) ?? PLAIN;

/** A team's colors as CSS variables, for any element that wears them. */
export const paint = (t: Look) =>
  ({ "--c": t.color, "--i": t.ink, "--t": t.trim, "--p": t.pos, "--f": t.whole ? "contain" : "cover", "--b": t.whole ?? "transparent", "--w": t.whole ? 1 : 0 }) as React.CSSProperties;

export type TeamView = Look & {
  id: number; slug: string; name: string; manager: string; first: number; last: number; seasons: number;
  w: number; l: number; t: number; pct: number;
  titles: number[]; finals: number; playoffs: number; fact: string;
  years: { year: number; place: number; finish: Finish }[];
};

/** "2007, 2008 and 2009" */
export const list = (y: (number | string)[]) => (y.length < 2 ? y.join("") : `${y.slice(0, -1).join(", ")} and ${y.at(-1)}`);
const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
export const word = (n: number) => COUNT[n] ?? String(n);
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Runs of back-to-back years, longest first, latest first on a tie. */
function runs(years: number[]): number[][] {
  const out: number[][] = [];
  for (const y of years) {
    const r = out.at(-1);
    if (r && r.at(-1) === y - 1) r.push(y); else out.push([y]);
  }
  return out.sort((a, b) => b.length - a.length || b[0] - a[0]);
}

/**
 * One true line about a team, worked out from its seasons. Each rule returns
 * nothing when it doesn't apply, and the strongest one that does is used, so
 * the line changes by itself when the history does.
 */
function teamFact(s: TeamSeason[], lastYear: number, size: Map<number, number>, firstYear: number): string {
  const titles = s.filter((x) => x.finish === "champion").map((x) => x.year);
  const finalsLost = s.filter((x) => x.finish === "runner_up").map((x) => x.year);
  const lasts = s.filter((x) => x.place === size.get(x.year)).map((x) => x.year);
  const firsts = s.filter((x) => x.place === 1).map((x) => x.year);
  const bestTitles = runs(titles)[0] ?? [];
  const lastRun = runs(lasts)[0] ?? [];
  const gap = s.slice(1).map((x, i) => [s[i].year, x.year]).find(([a, b]) => b - a > 1);

  if (bestTitles.length >= 3) {
    return bestTitles[0] === firstYear
      ? `Won the league's first ${word(bestTitles.length)} championships, ${list(bestTitles)}.`
      : `Won ${word(bestTitles.length)} championships in a row, ${list(bestTitles)}.`;
  }
  if (firsts.length >= 5 && lastRun.length >= 3 && lastRun.at(-1) === lastYear) {
    return `Best regular-season record ${word(firsts.length)} times. Last place ${word(lastRun.length)} years running, ${lastRun[0]} to ${lastRun.at(-1)}.`;
  }
  const fromLast = titles.map((t) => [Math.max(...lasts.filter((l) => l < t)), t]).filter(([l, t]) => t - l <= 3).sort((a, b) => a[1] - a[0] - (b[1] - b[0]))[0];
  if (fromLast) {
    const [l, t] = fromLast;
    return t - l === 1 ? `Finished last in ${l} and won it all the next year.` : `Finished last in ${l}. Won it all ${word(t - l)} years later.`;
  }
  if (titles.length >= 3 && titles.at(-1)! - titles.at(-3)! <= 4) {
    const t = titles.slice(-3);
    return `Won ${word(3)} championships in ${word(t[2] - t[0] + 1)} seasons, ${list(t)}.`;
  }
  if (gap && titles.some((t) => t >= gap[1])) {
    const t = titles.find((x) => x >= gap[1])!;
    return `Sat out ${gap[0] + 1} to ${gap[1] - 1}, came back, and won the ${t} championship.`;
  }
  if (!titles.length && finalsLost.length >= 3) return `Played in ${word(finalsLost.length)} championships and lost them all: ${list(finalsLost)}.`;
  if (!titles.length && firsts.length >= 2) return `Best regular-season record in ${list(firsts)}, and still no championship.`;
  if (!titles.length && finalsLost.length) return `Lost the championship in ${list(finalsLost)}. Still waiting on a first title.`;
  if (!titles.length && firsts.length) return `Best regular-season record in ${list(firsts)}, but has never reached the championship.`;
  const trips = s.filter((x) => x.finish).length;
  return trips ? `${cap(word(trips))} playoff ${trips === 1 ? "trip" : "trips"} in ${word(s.length)} ${s.length === 1 ? "season" : "seasons"}.` : `Never made the playoffs.`;
}

/** Says when the current manager arrived, so an earlier manager's seasons aren't read as theirs. */
function tookOver(s: TeamSeason[]): string {
  const now = s.at(-1)!.manager_label, before = s.findLastIndex((x) => x.manager_label !== now);
  return before < 0 ? "" : ` ${now} took over in ${s[before + 1].year}.`;
}

export type LeagueView = {
  years: number[];
  active: TeamView[];
  former: TeamView[];
  /** Winner of the most recent finished season, and how many in a row that makes. */
  champion: TeamView | undefined;
  championYear: number | undefined;
  streak: number;
  banners: { year: number; team: TeamView }[];
};

/** Everything the Teams page needs, all derived from the league's own results. */
export function leagueView(h: History): LeagueView {
  const size = new Map<number, number>();
  for (const t of h.teamSeasons.filter(hasPlayed)) size.set(t.year, Math.max(size.get(t.year) ?? 0, t.place));
  // First and last place are only facts once a season is over.
  const over = new Set(h.teamSeasons.filter((t) => t.finish === "champion").map((t) => t.year)), lastOver = Math.max(...over);
  const years = [...size.keys()].sort((a, b) => a - b);
  const views = h.franchises.map((f): TeamView | null => {
    const all = h.teamSeasons.filter((t) => t.franchise_id === f.id).sort((a, b) => a.year - b.year);
    if (!all.length) return null;
    const played = all.filter(hasPlayed), s = played.length ? played : all, told = s.filter((x) => over.has(x.year));
    const titles = s.filter((x) => x.finish === "champion").map((x) => x.year);
    return {
      ...teamLook(f.slug), id: f.id, slug: f.slug, name: f.name, manager: all.at(-1)!.manager_label,
      first: s[0].year, last: s.at(-1)!.year, seasons: s.length, ...allTimeRecord(s), titles,
      finals: s.filter((x) => x.finish === "champion" || x.finish === "runner_up").length,
      playoffs: s.filter((x) => x.finish).length,
      fact: ((told.length ? teamFact(told, lastOver, size, years[0]) : "") + tookOver(all)).trim(),
      years: s.map(({ year, place, finish }) => ({ year, place, finish })),
    };
  }).filter((x): x is TeamView => !!x);
  const banners = years.flatMap((year) => {
    const team = views.find((v) => v.titles.includes(year));
    return team ? [{ year, team }] : [];
  });
  const latest = banners.at(-1);
  let streak = 0;
  while (latest?.team.titles.includes(latest.year - streak)) streak++;
  const isActive = new Set(h.franchises.filter((f) => f.active).map((f) => f.id));
  const order = (a: TeamView, b: TeamView) => b.titles.length - a.titles.length || b.pct - a.pct;
  return {
    years, banners, champion: latest?.team, championYear: latest?.year, streak,
    active: views.filter((v) => isActive.has(v.id)).sort(order),
    former: views.filter((v) => !isActive.has(v.id)).sort((a, b) => b.titles.length - a.titles.length || b.seasons - a.seasons),
  };
}

/** The same look in a neutral color, for when two sides would otherwise wear the same one. */
export function unlike(look: Look, other: Look): Look {
  if (look.color !== other.color) return look;
  return look.color === PLAIN.color ? { ...look, color: "#d5d8dc", ink: "#111316", trim: "#111316" } : { ...look, color: PLAIN.color, ink: "#ffffff", trim: "#ffffff" };
}

/** Stands in for a logo on teams that never had one: "McPot Mustache Club" is MM. */
export const initials = (name: string) => name.split(" ").map((w) => w[0]).slice(0, 2).join("");
