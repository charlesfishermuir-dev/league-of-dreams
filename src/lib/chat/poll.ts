import type { Poll, Vote } from "./types";

export const isClosed = (p: Poll, now = Date.now()) => !!p.closes && Date.parse(p.closes) <= now;

/** Each choice with the teams that picked it, how many teams voted at all, and the most picks any choice has. */
export function tally(p: Poll, votes: Vote[]) {
  const options = p.options.map((text, i) => ({ text, teams: votes.filter((v) => v.option === i).map((v) => v.franchise_id) }));
  return { options, voted: new Set(votes.map((v) => v.franchise_id)), most: Math.max(0, ...options.map((o) => o.teams.length)) };
}
