import { Card } from "@/components/ui";
import { posLabel, type Player } from "@/lib/league";

/** What just happened, from ?done= or ?error= in the address. */
export function Notice({ sp }: { sp: { done?: string; error?: string } }) {
  if (sp.error) return <Card className="mb-4 border-red/60 p-3 text-sm"><span role="alert">⚠ {sp.error}</span></Card>;
  if (sp.done) return <Card className="mb-4 border-emerald-500/50 p-3 text-sm"><span role="status">✓ {sp.done}</span></Card>;
  return null;
}

export function PlayerName({ p, extra }: { p: Player; extra?: React.ReactNode }) {
  return (
    <span className="block min-w-0">
      <span className="block truncate font-medium">
        {p.name}
        {p.on_il && <span className="ml-1.5 rounded bg-red/20 px-1 text-[11px] font-bold text-red" title={p.mlb_status ?? ""}>IL</span>}
      </span>
      <span className="block truncate text-xs text-mute">{posLabel(p)} · {p.team ?? "No team"}{p.level > 1 ? " (minors)" : ""}{extra}</span>
    </span>
  );
}

const HIT = ["R", "HR", "RBI", "SB", "AVG", "OPS"];
const PIT = ["IP", "W", "SV", "K", "ERA", "WHIP"];
export const statKeys = (p: Player) => (p.stats.IP && !(p.hitter && p.stats.AB) ? PIT : HIT);

/** One short stat line, e.g. "81 R · 27 HR · .275 AVG". */
export function StatLine({ p }: { p: Player }) {
  const keys = statKeys(p).filter((k) => p.stats[k] !== undefined);
  return <span className="text-xs text-mute num">{keys.length ? keys.map((k) => `${p.stats[k]} ${k}`).join(" · ") : "No MLB stats"}</span>;
}

/** `inIl`: players in IL slots, who don't take up a roster spot, so dropping them doesn't make room. */
export function DropSelect({ players, inIl, label = "Drop someone?" }: { players: Player[]; inIl?: Set<number>; label?: string }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-semibold">{label}</span>
      <select name="drop" className="field" defaultValue="">
        <option value="">No one</option>
        {players.map((p) => <option key={p.id} value={p.id}>{p.name} ({posLabel(p)}, {p.team ?? "no team"}){inIl?.has(p.id) ? " · IL slot, frees no room" : ""}</option>)}
      </select>
    </label>
  );
}
