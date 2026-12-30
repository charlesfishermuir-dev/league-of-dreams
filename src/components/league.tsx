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
