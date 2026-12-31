// What an average player and a free pickup were worth over a finished season, by position, for the trade report card.
//
//   node --env-file=.env scripts/yardstick.ts 2026
//
// Uses each player's season stats as our own players table holds them, so run it after the season is over and before the next one starts.
// Only reads the database. Writes data/yardstick.json. The way it's measured is the player rankings', in src/lib/rankings.ts.
import { writeFileSync } from "node:fs";
import { SIDES, yardstick, type Entry, type Line } from "../src/lib/rankings.ts";

type Row = { id: number; positions: string[]; extra_positions: string[]; hitter: boolean; stats: Record<string, string> };
const year = Number(process.argv[2]), url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const rows: Row[] = [];
for (let n = 0; ; n += 1000) {
  const r = await fetch(`${url}/rest/v1/players?select=id,positions,extra_positions,hitter,stats&level=eq.1&order=id&offset=${n}&limit=1000`, { headers: { apikey: key } });
  if (!r.ok) throw new Error(`The database answered ${r.status}`);
  const page = (await r.json()) as Row[];
  rows.push(...page);
  if (page.length < 1000) break;
}
const innings = (s = "0") => { const [a, b] = s.split("."); return Number(a) + Number(b ?? 0) / 3; };
const players = rows.map((p): Entry => {
  const pos = [...p.positions, ...p.extra_positions], line: Line = {}, read = (side: "hit" | "pit") => { for (const c of SIDES[side]) line[c as keyof Line] = Number(p.stats[c]) || 0; };
  if (p.hitter && p.stats.AB) { line.AB = Number(p.stats.AB); read("hit"); }
  if (pos.some((x) => x === "SP" || x === "RP") && p.stats.IP) { line.IP = innings(p.stats.IP); read("pit"); }
  return { id: p.id, pos, line };
});
if (players.filter((p) => (p.line.AB ?? 0) > 450).length < 100) throw new Error("Those aren't a full season's stats.");
const y = yardstick(players);
writeFileSync(new URL("../data/yardstick.json", import.meta.url), JSON.stringify({ year, ...y }, (_, v) => (typeof v === "number" ? Number(v.toFixed(4)) : v), 1) + "\n");
console.log(`${players.length} players`, JSON.stringify(y));
