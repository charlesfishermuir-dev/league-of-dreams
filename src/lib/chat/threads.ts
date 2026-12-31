import type { Franchise, Matchup } from "@/lib/history";
import type { Channel } from "./types";

/** The thread's address. The database makes the same one in chat_open_thread. */
export const threadSlug = (year: number, period: number, away: string, home: string) => `${year}-week-${period}-${away}-vs-${home}`;

/**
 * A game's thread before anyone has posted in it. It isn't in the database yet, so its id is the game's id made negative.
 * The first message makes the real one, which has the same address and takes its place.
 */
export function emptyThread(game: number, m: Pick<Matchup, "year" | "period" | "home_id" | "away_id">, week: string, teams: Map<number, Franchise>): Channel {
  const home = teams.get(m.home_id)!, away = teams.get(m.away_id)!;
  return { id: -game, slug: threadSlug(m.year, m.period!, away.slug, home.slug), topic: `${away.name} vs ${home.name}`, archived: false, position: 1_000_000, year: m.year, period: m.period, week, home_id: home.id, away_id: away.id };
}

/** The channel shown in the draft room. The commissioner can rename channels, so without one about the draft it's the first one open. */
export const draftChannel = (list: Channel[]) => {
  const open = list.filter((c) => !c.archived && !c.year);
  return open.find((c) => c.slug === "draft") ?? open.find((c) => c.slug.split("-").includes("draft")) ?? open[0];
};

/** What a channel is called on the page. */
export const channelName = (c: Channel) => (c.year ? c.topic : `#${c.slug}`);
