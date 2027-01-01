import type { Fresh } from "./live";

// When scores count as behind. Pure, so it runs the same on a visitor's phone and in the tests.

/** Behind: a game has been going for longer than the limit, and no update has come in for that long. */
export function behind(f: Fresh, now: number) {
  const slack = f.limit * 60_000, at = f.at ? Date.parse(f.at) : 0;
  return !!f.due && now - Date.parse(f.due) > slack && now - at > slack;
}
export function ago(iso: string, now: number) {
  const mins = Math.round((now - Date.parse(iso)) / 60_000);
  return mins < 1 ? "just now" : mins < 60 ? `${mins} min ago` : clock(iso, now);
}
/** "7:42 PM CT", with the date when it wasn't today. */
export function clock(iso: string, now?: number) {
  const o = { timeZone: "America/Chicago" } as const, day = (t: number) => new Date(t).toLocaleDateString("en-CA", o), d = new Date(iso);
  const same = now !== undefined && day(now) === day(d.getTime());
  return `${d.toLocaleString("en-US", { ...o, ...(same ? {} : { month: "short", day: "numeric" }), hour: "numeric", minute: "2-digit" })} CT`;
}
