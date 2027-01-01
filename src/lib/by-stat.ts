/** Playing time it takes to be ranked by a rate; anyone with less is listed after everyone with enough. */
export const ENOUGH = { IP: 20, AB: 100 };
/** Lower is better. */
export const LOW = ["ERA", "WHIP"];
type Row = { name: string; level: number; stats: Record<string, string | undefined> };

/** Best first, or turned around with `up`. Either way, players with too little time for a rate stat come after the rest, and players without the stat come last. */
export function byStat(sort: string, up = false) {
  const low = LOW.includes(sort), rate = sort === "AVG" || sort === "OPS", turn = low !== up ? 1 : -1;
  const v = (p: Row) => parseFloat(p.stats[sort] ?? ""), few = (p: Row) => (low && parseFloat(p.stats.IP ?? "0") < ENOUGH.IP) || (rate && parseFloat(p.stats.AB ?? "0") < ENOUGH.AB);
  const shelf = (p: Row) => (Number.isNaN(v(p)) ? 2 : few(p) ? 1 : 0);
  return (a: Row, b: Row) => shelf(a) - shelf(b) || (shelf(a) < 2 ? turn * (v(a) - v(b)) : 0) || a.level - b.level || a.name.localeCompare(b.name);
}
