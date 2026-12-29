import Link from "next/link";
import { Notice, PlayerName } from "@/components/league";
import { Card, SectionTitle } from "@/components/ui";
import { fmtTime, loadConfig, loadFranchises, loadPicks, loadTeamPlayers, type Pick, pickLabel, type Player } from "@/lib/league";
import { requireManager } from "@/lib/supabase-server";
import { loadTrades, TradeSummary } from "@/components/trades";
import { answerTrade, proposeTrade } from "../actions";

type Props = { searchParams: Promise<{ with?: string; done?: string; error?: string }> };
const STATUS: Record<string, string> = { proposed: "Offered", accepted: "Waiting for the commissioner", rejected: "Turned down", cancelled: "Withdrawn", vetoed: "Not approved", done: "Completed" };

export default async function Trades({ searchParams }: Props) {
  const sp = await searchParams;
  const { supabase, team } = await requireManager();
  const [config, teams, trades, mine, myPicks] = await Promise.all([
    loadConfig(supabase), loadFranchises(supabase), loadTrades(supabase), loadTeamPlayers(supabase, team), loadPicks(supabase, team)]);
  const names = new Map(teams.map((t) => [t.id, t.name]));
  const partner = teams.find((t) => String(t.id) === sp.with && t.id !== team);
  const [theirs, theirPicks] = partner ? await Promise.all([loadTeamPlayers(supabase, partner.id), loadPicks(supabase, partner.id)]) : [[], []];
  const own = trades.filter((t) => t.proposer_id === team || t.partner_id === team);
  const open = own.filter((t) => ["proposed", "accepted"].includes(t.status));
  const closed = own.filter((t) => !open.includes(t)).slice(0, 15);
  const deadlinePassed = config?.trade_deadline && Date.parse(config.trade_deadline) < Date.now();

  return (
    <>
      <Notice sp={sp} />
      <SectionTitle kicker="Trades">Open offers</SectionTitle>
      {!open.length && <Card className="p-4 text-sm text-mute">No open offers.</Card>}
      <div className="space-y-3">
        {open.map((t) => {
          const incoming = t.partner_id === team;
          return (
            <Card key={t.id} className="p-4">
              <p className="mb-2 text-sm text-mute">
                {incoming ? `From ${names.get(t.proposer_id)}` : `To ${names.get(t.partner_id)}`} · {STATUS[t.status]} · {fmtTime(t.created_at)}
              </p>
              <TradeSummary t={t} names={names} />
              <form action={answerTrade} className="mt-3 space-y-3">
                <input type="hidden" name="trade" value={t.id} />
                {incoming && t.status === "proposed" && (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-mute hover:text-chalk">Need to drop someone to make room?</summary>
                    <Choices name="drop" players={mine.filter((p) => !t.items.some((i) => i.player_id === p.id))} />
                  </details>
                )}
                <div className="flex flex-wrap gap-2">
                  {incoming && t.status === "proposed" && <><button name="answer" value="accept" className="btn">Accept</button><button name="answer" value="reject" className="btn-quiet">Turn down</button></>}
                  {!incoming && <button name="answer" value="cancel" className="btn-quiet">Withdraw offer</button>}
                </div>
              </form>
            </Card>
          );
        })}
      </div>

      <SectionTitle kicker="New">Offer a trade</SectionTitle>
      {!config?.trades_open || deadlinePassed ? (
        <Card className="p-4 text-sm text-mute">{deadlinePassed ? "The trade deadline has passed." : "Trading is closed right now."}</Card>
      ) : (
        <>
          <p className="mb-2 text-sm text-mute">
            Pick a team, then tick what each side gives. The commissioner approves every trade.
            {config.trade_deadline && ` Deadline: ${fmtTime(config.trade_deadline)}.`}
          </p>
          <div className="mb-4 flex flex-wrap gap-1.5">
            {teams.filter((t) => t.id !== team).map((t) => (
              <Link key={t.id} prefetch={false} href={`/trades?with=${t.id}`} scroll={false} className={`rounded-full px-3 py-1 text-sm font-semibold ${t.id === partner?.id ? "bg-red text-white" : "bg-navy-800 text-mute hover:text-chalk"}`}>{t.name}</Link>
            ))}
          </div>
          {partner && (
            <form action={proposeTrade} className="space-y-4">
              <input type="hidden" name="partner" value={partner.id} />
              <div className="grid gap-3 md:grid-cols-2">
                <Side title="You give" name="give" players={mine} picks={myPicks} names={names} />
                <Side title={`${partner.name} gives`} name="get" players={theirs} picks={theirPicks} names={names} />
              </div>
              <details className="text-sm">
                <summary className="cursor-pointer text-mute hover:text-chalk">Need to drop someone to make room?</summary>
                <Choices name="drop" players={mine} />
              </details>
              <label className="block text-sm"><span className="mb-1 block font-semibold">Message (optional)</span><textarea name="note" maxLength={500} rows={2} className="field" /></label>
              <button className="btn">Send offer</button>
            </form>
          )}
        </>
      )}

      {closed.length > 0 && (
        <>
          <SectionTitle kicker="Earlier">Past offers</SectionTitle>
          <div className="space-y-3">
            {closed.map((t) => (
              <Card key={t.id} className="p-4">
                <p className="mb-2 text-sm text-mute">{names.get(t.proposer_id)} and {names.get(t.partner_id)} · {STATUS[t.status]}{t.decided_at && ` · ${fmtTime(t.decided_at)}`}</p>
                <TradeSummary t={t} names={names} />
              </Card>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function Choices({ name, players }: { name: string; players: Player[] }) {
  return (
    <ul className="mt-2 max-h-72 divide-y divide-line/60 overflow-y-auto">
      {players.map((p) => (
        <li key={p.id}>
          <label className="flex cursor-pointer items-center gap-3 px-3 py-1.5 text-sm hover:bg-navy-800/60">
            <input type="checkbox" name={name} value={p.id} className="h-4 w-4 shrink-0" /><PlayerName p={p} />
          </label>
        </li>
      ))}
    </ul>
  );
}

function Side({ title, name, players, picks, names }: { title: string; name: string; players: Player[]; picks: Pick[]; names: Map<number, string> }) {
  return (
    <Card>
      <p className="border-b border-line px-3 py-1.5 font-display text-xs font-semibold uppercase tracking-wider text-mute">{title}</p>
      <Choices name={name} players={players} />
      <p className="border-y border-line px-3 py-1.5 font-display text-xs font-semibold uppercase tracking-wider text-mute">Draft picks</p>
      <ul className="max-h-48 overflow-y-auto">
        {picks.map((p) => (
          <li key={p.id}>
            <label className="flex cursor-pointer items-center gap-3 px-3 py-1.5 text-sm hover:bg-navy-800/60">
              <input type="checkbox" name={`${name}_pick`} value={p.id} className="h-4 w-4 shrink-0" />{pickLabel(p, names)}
            </label>
          </li>
        ))}
      </ul>
    </Card>
  );
}
