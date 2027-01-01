import type { SupabaseClient } from "@supabase/supabase-js";
import Image from "next/image";
import Link from "next/link";
import { Thread } from "@/components/chat/thread";
import { AutoRefresh } from "@/components/refresh";
import { loadRosterCards, ranked, rankedToKeep, statYear, toCards, withExpected } from "@/lib/cards";
import { chatPeople } from "@/lib/chat/people";
import { fit } from "@/lib/fit";
import { loadHistory } from "@/lib/history";
import { findPlayers, fmtTime, loadConfig, loadFranchises, loadOwned, loadPicks, must, pickLabel, posLabel, PLAYER_COLUMNS, type Player } from "@/lib/league";
import { playerHref } from "@/lib/player-href";
import { loadRanks, playsAt } from "@/lib/rank-list";
import { loadExpected } from "@/lib/savant-data";
import { initials, list as words, paint, teamLook } from "@/lib/teams";
import { loadTrades, type Trade } from "@/components/trades";
import { CardBody, Told, Top } from "./card";
import { MyBlock } from "./block";
import { Clock } from "./clock";
import { KeeperList } from "./keepers";
import { Picker } from "./picker";
import { Answer, TradeBuilder } from "./trade-builder";
import c from "./manage.module.css";

// The managers' pages besides the lineup. Each gets the database as the signed-in manager and shows what he may do;
// the database checks every rule again.

type Send = (f: FormData) => Promise<void>;
type Base = { db: SupabaseClient; team: number; sp: Record<string, string | undefined> };
const POS: [string, string][] = [["UT", "All hitters"], ["C", "Catchers"], ["1B", "First basemen"], ["2B", "Second basemen"], ["3B", "Third basemen"], ["SS", "Shortstops"], ["OF", "Outfielders"], ["P", "All pitchers"], ["SP", "Starting pitchers"], ["RP", "Relief pitchers"]];
const HIT_SORT = ["HR", "R", "RBI", "SB", "AVG", "OPS"], PIT_SORT = ["K", "W", "SV", "ERA", "WHIP"];
const plural = (n: number, s: string) => `${n} ${s}${n === 1 ? "" : "s"}`;
const Missing = () => <div className="wide"><Top title="Not set up yet" /></div>;

async function teamsOf(db: SupabaseClient) {
  const list = await loadFranchises(db);
  return { list, names: new Map(list.map((t) => [t.id, t.name])), look: (id: number) => paint(teamLook(list.find((t) => t.id === id)?.slug ?? "")) };
}

/** The filters shared by Pickups and the Draft room. */
const RANK = "rank", YOUNG = "prospects", FAIR = "expected";
const pitching = (pos: string) => ["P", "SP", "RP"].includes(pos);
function find(sp: Base["sp"], savant = false) {
  const pos = POS.some(([k]) => k === sp.pos) ? sp.pos! : "UT", sorts = [RANK, YOUNG, ...(savant ? [FAIR] : []), ...(pitching(pos) ? PIT_SORT : HIT_SORT)], q = (sp.q ?? "").slice(0, 40).trim();
  return { pos, q, sorts, sort: sorts.includes(sp.sort ?? "") ? sp.sort! : sorts[0] };
}
/** Up to `limit` players for a search: in our order, or by one stat. A name search looks at everybody, minors included. */
async function search(db: SupabaseClient, f: ReturnType<typeof find>, owned: Set<number> | undefined, limit: number): Promise<Player[]> {
  const ours = [RANK, YOUNG, FAIR].includes(f.sort);
  if (!ours || f.q) return findPlayers(db, { q: f.q, pos: f.q ? undefined : f.pos, sort: ours ? "HR" : f.sort, owned, limit });
  if (f.sort === FAIR) {
    const pit = pitching(f.pos), { value } = await loadExpected(), all = await findPlayers(db, { pos: f.pos, owned, limit: 5000 });
    return all.flatMap((p) => { const v = value(p.id, pit); return v === undefined ? [] : [{ p, v }]; }).sort((a, b) => (pit ? a.v - b.v : b.v - a.v)).slice(0, limit).map((x) => x.p);
  }
  const ranks = await loadRanks();
  return (f.sort === YOUNG ? ranks.prospects : ranks.list).filter((r) => playsAt(r.player, f.pos) && !owned?.has(r.id)).slice(0, limit).map((r) => r.player);
}
function Finder({ path, f, all }: { path: string; f: ReturnType<typeof find>; all?: boolean }) {
  return (
    <form action={path} className={c.find} role="search">
      <label className={c.name}>Name<input name="q" type="search" defaultValue={f.q} autoComplete="off" /></label>
      <label>Position<select name="pos" defaultValue={f.pos}>{POS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
      <label>Best in<select name="sort" key={f.sort} defaultValue={f.sort}>{[...new Set([...f.sorts, ...HIT_SORT, ...PIT_SORT])].map((k) => <option key={k} value={k}>{k === RANK ? "Our rankings" : k === YOUNG ? "Prospects" : k === FAIR ? "Expected stats" : k}</option>)}</select></label>
      {all !== undefined && <label className={c.check}><input type="checkbox" name="all" value="1" defaultChecked={all} />Show owned players too</label>}
      <button>Search</button>
    </form>
  );
}

// ---------- pickups ----------

export async function Pickups({ db, team, sp, claim }: Base & { claim: Send }) {
  const f = find(sp, true), [config, owned, teams, roster, year] = await Promise.all([loadConfig(db), loadOwned(db), teamsOf(db), loadRosterCards(db, team), statYear()]);
  if (!config) return <Missing />;
  const [list, moves, rooms] = await Promise.all([
    search(db, f, sp.all ? undefined : new Set(owned.keys()), 60),
    must<{ occurred_at: string }[]>(db.from("transactions").select("occurred_at").eq("franchise_id", team).eq("type", "claim").like("fantrax_set_id", "site:%").order("occurred_at", { ascending: false }).limit(40)),
    must<{ status: string }[]>(db.from("draft_room").select("status").eq("year", config.year)),
  ]);
  const drafting = ["live", "paused"].includes(rooms[0]?.status) || (config.keepers_final && rooms[0]?.status !== "done"), can = config.claims_open && !drafting;
  const left = Math.max(0, config.max_weekly_claims - moves.filter((m) => eastern(m.occurred_at) >= monday()).length);
  const [cards, mine] = await Promise.all([toCards(list).then(ranked).then(withExpected), ranked(roster.cards).then(withExpected)]), back = new URLSearchParams(Object.entries({ q: f.q, pos: f.pos, sort: f.sort, all: sp.all ?? "" }).filter(([, v]) => v));
  return (
    <div className="wide">
      <Told sp={sp} />
      <Top title={can ? `${plural(left, "pickup")} left this week` : "Pickups are closed"}>
        <p>{can ? `First come, first served. You get ${config.max_weekly_claims} a week, and the count starts over on Sunday at 11 pm Central. If his game has already started, he joins you tomorrow.` : drafting ? "They open when the draft is over. You can still look around." : "The commissioner opens them. You can still look around."}</p>
      </Top>
      <Finder path="/pickups" f={f} all={!!sp.all} />
      <Expected />
      <Picker key={back.toString()} items={cards.map((p) => { const o = owned.get(p.id); return { ...p, owner: o ? { id: o, name: teams.names.get(o) ?? "", look: teams.look(o), me: o === team } : null }; })}
        look={teams.look(team)} year={year} roster={{ ...roster, cards: mine }} send={can && left > 0 ? claim : null} word={can && left > 0 ? "Add" : "See"} verb="Add" field="add" closed={can ? "You've used all your pickups this week." : ""} />
    </div>
  );
}
const eastern = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
/** This week's Monday in Eastern time, the day the database counts from. It begins at 11 pm Sunday in Central time. */
function monday() {
  const d = new Date(`${eastern(new Date().toISOString())}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** What the Savant line on each player means. */
const Expected = () => <p className={c.small} style={{ paddingTop: 16 }}><Link href="/players/savant" prefetch={false} className={c.link}>Expected OPS and ERA</Link> are Baseball Savant&apos;s. They say what a player&apos;s contact, strikeouts and walks usually lead to. Unlucky means his real number came out worse.</p>;

// ---------- trades ----------

const STATUS: Record<string, string> = { proposed: "Waiting for an answer", accepted: "Agreed. The commissioner has to approve it", rejected: "Turned down", cancelled: "Withdrawn", vetoed: "Not approved", done: "Completed" };

type Block = { player_id: number; roster_spots: { franchise_id: number; players: Player } };
/** Who's on the block, by team, and what each team wants. */
async function loadBlock(db: SupabaseClient) {
  const [men, wants] = await Promise.all([
    must<Block[]>(db.from("trade_block").select(`player_id, roster_spots(franchise_id, players(${PLAYER_COLUMNS}))`).order("added_at", { ascending: false }).order("player_id")),
    must<{ franchise_id: number; wants: string }[]>(db.from("trade_wants").select("franchise_id, wants")),
  ]);
  return { ids: men.map((m) => m.player_id), of: (id: number) => men.filter((m) => m.roster_spots.franchise_id === id).map((m) => m.roster_spots.players), wants: new Map(wants.map((w) => [w.franchise_id, w.wants])) };
}

export async function Trades({ db, team, sp, propose, answer, block: saveBlock }: Base & { propose: Send; answer: Send; block: Send }) {
  const rosterOf = async (id: number) => { const r = await loadRosterCards(db, id); return { ...r, cards: await ranked(r.cards).then(withExpected) }; };
  const [config, teams, trades, mine, allPicks, year, ranks, block, expected] = await Promise.all([loadConfig(db), teamsOf(db), loadTrades(db), rosterOf(team), loadPicks(db, team), statYear(), loadRanks(), loadBlock(db), loadExpected()]);
  if (!config) return <Missing />;
  // Picks from a draft that's over are used up.
  const drafted = await must<{ year: number }[]>(db.from("draft_room").select("year").eq("year", config.year).eq("status", "done")), ahead = (l: typeof allPicks) => l.filter((p) => p.year >= config.year + drafted.length), myPicks = ahead(allPicks);
  const say = (p: Player) => [ranks.place(p.id), expected.words(p.id, !p.hitter)].filter(Boolean).join(". ");
  const partner = teams.list.find((t) => String(t.id) === sp.with && t.id !== team);
  const [theirs, theirPicks] = partner ? await Promise.all([rosterOf(partner.id), loadPicks(db, partner.id).then(ahead)]) : [null, []];
  const own = trades.filter((t) => t.proposer_id === team || t.partner_id === team), open = own.filter((t) => ["proposed", "accepted"].includes(t.status)), past = own.filter((t) => !open.includes(t)).slice(0, 15);
  const asked = open.filter((t) => t.partner_id === team && t.status === "proposed"), late = !!config.trade_deadline && isPast(config.trade_deadline), can = config.trades_open && !late;
  const side = (id: number, roster: typeof mine, picks: typeof myPicks) => ({ name: teams.names.get(id) ?? "", look: teams.look(id), roster, picks: picks.map((p) => ({ id: p.id, label: pickLabel(p, teams.names) })) });
  /** How far over the limit saying yes would put this team, before dropping anyone. */
  const over = (t: Trade) => mine.used - t.items.filter((i) => i.from_id === team && mine.cards.some((p) => p.id === i.player_id && !p.inIl)).length + t.items.filter((i) => i.to_id === team && i.player_id && !i.players?.on_il).length - mine.max;
  const offered = teams.list.filter((t) => t.id !== team && (block.of(t.id).length || block.wants.has(t.id))), onBlock = block.of(team);
  return (
    <div className="wide">
      <Told sp={sp} />
      <Top title={asked.length ? `${plural(asked.length, "offer")} to answer` : open.length ? `${plural(open.length, "open offer")}` : late ? "The trade deadline has passed" : can ? "Make a trade" : "Trading is closed"}>
        <p>{can ? <>The commissioner approves every trade.{config.trade_deadline && <> The deadline is {fmtTime(config.trade_deadline)}.</>}</> : late ? "Trading opens again after the season." : "The commissioner opens it."}</p>
      </Top>
      {[...asked, ...open.filter((t) => !asked.includes(t))].map((t) => (
        <Deal key={t.id} t={t} team={team} teams={teams} say={say}>
          {asked.includes(t) ? <Answer trade={t.id} name={teams.names.get(t.proposer_id) ?? ""} cards={mine.cards.filter((p) => !t.items.some((i) => i.player_id === p.id))} over={over(t)} look={teams.look(team)} send={answer} />
            : t.proposer_id === team && <form action={answer} className={c.answer}><input type="hidden" name="trade" value={t.id} /><div><button name="answer" value="cancel" className={c.plain}>Take back the offer</button></div></form>}
        </Deal>
      ))}
      {!late && !partner && (
        <section id="block">
          <div className={c.bar}><h2 className="big">Trade block</h2></div>
          {offered.length ? <ul className={c.block}>
            {offered.map((t) => (
              <li key={t.id} style={teams.look(t.id)}>
                <h3 className="big">{t.name}</h3>
                {block.wants.has(t.id) && <p><b>Looking for</b> {block.wants.get(t.id)}</p>}
                {block.of(t.id).length > 0 && <ul>{block.of(t.id).map((p) => (
                  <li key={p.id}><span><Link href={playerHref(p.id, p.name)} prefetch={false}>{p.name}</Link><small>{p.team ?? "No team"} {posLabel(p).replaceAll(",", "/")}{p.on_il && ", injured"}. {say(p)}</small></span>{can && <Link href={`/trades?with=${t.id}&get=${p.id}#new`} prefetch={false} aria-label={`Make an offer for ${p.name}`}>Offer</Link>}</li>
                ))}</ul>}
                {can && !block.of(t.id).length && <Link href={`/trades?with=${t.id}#new`} prefetch={false} className={c.link}>Make an offer</Link>}
              </li>
            ))}
          </ul> : <p className={c.small}>No other team has anyone on it yet.</p>}
          <details className={c.mine}>
            <summary>{onBlock.length ? `Your block: ${words(onBlock.map((p) => p.name))}` : block.wants.has(team) ? "Your block: nobody yet" : "Put your own players on it"}<span>Change</span></summary>
            <MyBlock key={`${onBlock.map((p) => p.id)}${block.wants.get(team)}`} cards={mine.cards} on={onBlock.map((p) => p.id)} wants={block.wants.get(team) ?? ""} look={teams.look(team)} send={saveBlock} />
          </details>
        </section>
      )}
      {can && (
        <section id="new">
          <div className={c.bar}><h2 className="big">{partner ? "Your offer" : "Who with?"}</h2>{partner && <Link href="/trades" scroll={false} className={c.link}>Pick another team</Link>}</div>
          {partner && <Expected />}
          {partner && theirs ? <TradeBuilder key={`${partner.id}:${sp.get}`} block={block.ids} want={theirs.cards.find((p) => String(p.id) === sp.get)?.id} me={side(team, mine, myPicks)} them={side(partner.id, theirs, theirPicks)} partner={partner.id} year={year} send={propose} /> : (
            <ul className={c.teams}>
              {teams.list.filter((t) => t.id !== team).map((t) => { const l = teamLook(t.slug); return (
                <li key={t.id}><Link href={`/trades?with=${t.id}#new`} prefetch={false} style={paint(l)}>{l.logo ? <Image src={l.logo} alt="" width={160} height={160} sizes="80px" /> : <i className="big" aria-hidden>{initials(t.name)}</i>}<span className="fit-box"><b className="big fit" style={fit(t.name)}>{t.name}</b></span></Link></li>
              ); })}
            </ul>
          )}
        </section>
      )}
      <p className={c.small} style={{ paddingTop: 20 }}><Link href="/news/trades" className={c.link}>See who&apos;s winning this season&apos;s trades</Link></p>
      {past.length > 0 && <section><div className={c.bar}><h2 className="big">Past offers</h2></div>{past.map((t) => <Deal key={t.id} t={t} team={team} teams={teams} />)}</section>}
    </div>
  );
}
const isPast = (iso: string) => Date.parse(iso) < new Date().getTime();

/** A trade in two halves, each in the color of the team getting what's listed. */
function Deal({ t, team, teams, say, children }: { t: Trade; team: number; say?: (p: Player) => string; teams: Awaited<ReturnType<typeof teamsOf>>; children?: React.ReactNode }) {
  const other = t.proposer_id === team ? t.partner_id : t.proposer_id, drops = t.items.filter((i) => i.to_id === null);
  const item = (i: Trade["items"][number], n: number) => <li key={n}>{i.players ? <><Link href={playerHref(i.players.id, i.players.name)} prefetch={false}>{i.players.name}</Link> <small>{i.players.team ?? "No team"} {posLabel(i.players).replaceAll(",", "/")}{say && `. ${say(i.players)}`}</small></> : i.pick_assets ? <b>{pickLabel({ ...i.pick_assets, owner_id: i.from_id }, teams.names)}</b> : null}</li>;
  return (
    <article className={c.deal}>
      <p><b>{t.proposer_id === team ? `You offered ${teams.names.get(other)}` : `${teams.names.get(other)} offered you`}</b> {fmtTime(t.decided_at ?? t.created_at)}. {STATUS[t.status]}.</p>
      <div>{[team, other].map((id) => <section key={id} style={teams.look(id)}><h3 className="big">{id === team ? "You get" : `${teams.names.get(id)} get`}</h3><ul>{t.items.filter((i) => i.to_id === id).map(item)}</ul></section>)}</div>
      {drops.length > 0 && <p>Dropped to make room: {drops.map((d) => `${d.players?.name} by ${d.from_id === team ? "you" : teams.names.get(d.from_id)}`).join(", ")}.</p>}
      {t.note && <p>{t.proposer_id === team ? "Your message" : "Their message"}: {t.note}</p>}
      {children}
    </article>
  );
}

// ---------- keepers ----------

export async function Keepers({ db, team, sp, save }: Base & { save: Send }) {
  const [config, roster, picks, teams, year] = await Promise.all([loadConfig(db), loadRosterCards(db, team), loadPicks(db, team), teamsOf(db), statYear()]);
  if (!config) return <Missing />;
  const [cards, kept, lists] = await Promise.all([
    rankedToKeep(roster.cards),
    must<{ player_id: number }[]>(db.from("keepers").select("player_id").eq("year", config.year).eq("franchise_id", team)),
    must<{ franchise_id: number; saved_at: string }[]>(db.from("keeper_lists").select("*").eq("year", config.year)),
  ]);
  const mine = lists.find((s) => s.franchise_id === team), closed = config.keepers_final || (!!config.keeper_deadline && isPast(config.keeper_deadline));
  const draft = picks.filter((p) => p.year === config.year).length, room = Math.min(config.max_keepers, Math.max(0, config.max_roster - draft)), out = teams.list.filter((t) => !lists.some((s) => s.franchise_id === t.id));
  return (
    <div className="wide">
      <Told sp={sp} />
      <KeeperList key={mine?.saved_at ?? "new"} cards={cards} kept={kept.map((k) => k.player_id)} max={config.max_keepers} year={year} closed={closed} saved={!!mine} look={teams.look(team)} send={save}>
        <p>{closed ? "Keepers are closed." : <>Everyone else goes back in the draft pool.{config.keeper_deadline && <> The deadline is <b>{fmtTime(config.keeper_deadline)}</b>.</>} Until it&apos;s final, this site shows your list to nobody else, the commissioner included.</>}</p>
        {!closed && <p>You have {plural(draft, "pick")} in the {config.year} draft. Keep more than {room} healthy players and you&apos;ll have to drop someone when you draft.</p>}
        {mine && <p>Last saved {fmtTime(mine.saved_at)}.</p>}
      </KeeperList>
      <section>
        <div className={c.bar}><h2 className="big">{out.length ? "Still to save" : "Every list is in"}</h2></div>
        <ul className={c.chips}>{out.map((t) => <li key={t.id} style={teams.look(t.id)}>{t.name}</li>)}</ul>
      </section>
    </div>
  );
}

// ---------- the draft room ----------

type Room = { year: number; status: string; current_pick: number | null; deadline_at: string | null; hours_per_pick: number };
type Board = { pick: number; round: number; player: string | null; player_id: number | null; skipped: boolean; franchise_id: number };

export async function DraftRoom({ db, team, sp, draft, queue: change }: Base & { draft: Send; queue: Send }) {
  const f = find(sp), [config, teams, owned, roster, year, h] = await Promise.all([loadConfig(db), teamsOf(db), loadOwned(db), loadRosterCards(db, team), statYear(), loadHistory()]);
  if (!config) return <Missing />;
  const [rooms, board, rows] = await Promise.all([
    must<Room[]>(db.from("draft_room").select("*").eq("year", config.year)),
    must<Board[]>(db.from("draft_picks").select("pick, round, player, player_id, skipped, franchise_id").eq("year", config.year).order("pick")),
    must<{ players: Player }[]>(db.from("draft_queue").select(`rank, players(${PLAYER_COLUMNS})`).order("rank")),
  ]);
  const room = rooms[0], list = await search(db, f, new Set(owned.keys()), 50);
  const [cards, queued, mineRanked] = await Promise.all([toCards(list).then(ranked), toCards(rows.map((r) => r.players)).then(ranked), ranked(roster.cards)]), ids = queued.map((p) => p.id);
  const live = room?.status === "live", now = board.find((b) => b.pick === room?.current_pick), mine = live && now?.franchise_id === team, look = teams.look(team);
  // Missed when time ran out. Those teams can still pick whenever they like.
  const missed = live ? board.filter((b) => !b.player && b.skipped) : [], owed = missed.filter((b) => b.franchise_id === team), others = missed.filter((b) => b.franchise_id !== team), can = mine || owed.length > 0;
  const next = board.filter((b) => !b.player && !b.skipped && b.pick > (room?.current_pick ?? 0)), until = next.findIndex((b) => b.franchise_id === team), done = board.filter((b) => b.player).slice(-8).reverse();
  const late = !!room?.deadline_at && isPast(room.deadline_at), back = `/draft-room?${new URLSearchParams({ q: f.q, pos: f.pos, sort: f.sort })}`;
  const title = !room || room.status === "setup" ? `The ${config.year} draft hasn't started` : room.status === "done" ? "The draft is over" : room.status === "paused" ? "The draft is paused" : mine ? "You're on the clock" : !now ? (owed.length ? "You still have a pick" : "Waiting on missed picks") : `${teams.names.get(now?.franchise_id ?? 0)} are up`;
  const hidden = ids.map((id) => <input key={id} type="hidden" name="queue" value={id} />);
  return (
    <div className="wide">
      <AutoRefresh seconds={20} />
      <Told sp={sp} />
      <div className={c.room}>
      <div>
      <section className={c.clock} style={live && now ? teams.look(now.franchise_id) : undefined} data-live={live || undefined}>
        <h1 className="big">{title}</h1>
        {live && now && <><p><b>Round {now.round}, pick {now.pick}.</b> {late ? "Time is up. The next team is up in a moment." : room.deadline_at && <>Until {fmtTime(room.deadline_at)}. The clock stops from 10 pm to 7 am.</>}{!mine && until >= 0 && ` You pick ${until === 0 ? "next" : `after ${until} more`}.`}</p>
          {!late && room.deadline_at && <b className="big"><Clock until={room.deadline_at} /></b>}</>}
        {!live && <p>{room?.status === "done" ? <Link href={`/draft/${config.year}`}>See the full board</Link> : "You can line up your queue now. If your time runs out, the next team goes, and you can still make your pick later."}</p>}
        {live && !now && <p>Everyone has had a turn. The draft ends when the missed picks are in.</p>}
      </section>
      {owed.length > 0 && <p className={c.owed} style={look}><b>You missed {owed.length === 1 ? `pick ${owed[0].pick}` : `picks ${words(owed.map((b) => String(b.pick)))}`}.</b> You can still make {owed.length === 1 ? "it" : "them"} at any time.{mine && now && ` Your next player counts as pick ${now.pick}, so the draft keeps moving.`}</p>}
      {others.length > 0 && <p className={c.late}>Missed picks still to come: {words(others.map((b) => `${b.pick} (${teams.names.get(b.franchise_id)})`))}.</p>}
      {next.length > 0 && (
        <ol className={c.next} aria-label="Next picks">{next.slice(0, 12).map((b) => <li key={b.pick} style={teams.look(b.franchise_id)} data-me={b.franchise_id === team || undefined}><span>{b.pick}</span><b>{b.franchise_id === team ? "You" : teams.names.get(b.franchise_id)}</b></li>)}</ol>
      )}
      </div>
      <div className={c.chat}><Thread people={chatPeople(h)} /></div>
      <div>
      <section>
        <div className={c.bar}><h2 className="big">My queue</h2></div>
        <p className={c.small}>{queued.length ? "Only you can see this. It's your own list, and nobody is ever picked for you." : "Empty. Add players from the list below. Only you can see it."}</p>
        <form action={change} style={look}>
          {hidden}<input type="hidden" name="back" value={back} />
          <ol className={c.list}>
            {queued.map((p, i) => (
              <li key={p.id} className={c.card} data-queue data-on>
                <span className={c.chip}><b className="big">{i + 1}</b></span><CardBody p={p} />
                <span className={c.ops}>{i > 0 && <button name="op" value={`up:${p.id}`} aria-label={`Move ${p.name} up`}>Up</button>}<button name="op" value={`remove:${p.id}`} aria-label={`Take ${p.name} off my queue`}>Remove</button></span>
              </li>
            ))}
          </ol>
        </form>
      </section>
      <Finder path="/draft-room" f={f} />
      <Picker key={back} items={cards.map((p) => ({ ...p, owner: null }))} look={look} year={year} roster={{ ...roster, cards: mineRanked }} send={can ? draft : null} word={can ? "Draft" : "Queue"} verb="Draft" field="player" closed="" queue={{ ids, change, back }} />
      {done.length > 0 && (
        <section>
          <div className={c.bar}><h2 className="big">Latest picks</h2><Link href={`/draft/${config.year}`} className={c.link}>Full board</Link></div>
          <ol className={c.done}>{done.map((b) => <li key={b.pick} style={teams.look(b.franchise_id)}><span>{b.pick}</span>{b.player_id ? <Link href={playerHref(b.player_id, b.player!)} prefetch={false}>{b.player}</Link> : <b>{b.player}</b>}<small>{teams.names.get(b.franchise_id)}</small></li>)}</ol>
        </section>
      )}
      </div>
      </div>
    </div>
  );
}
