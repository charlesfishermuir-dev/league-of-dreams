import yard from "../../data/yardstick.json";
import { statLine } from "./draft-picks";
import { addUp, cat, type Group, type Line } from "./mlb";
import { beyondPickup, SIDES, type Side, type Yardstick } from "./rankings";
import type { Asset, Trade } from "./trades";

// The trade report card: what each side of a trade has done for the team that got it, in category wins beyond a free pickup
// (the player rankings' measure). Only days on that team count, so someone dropped or traded again stops adding up.

/** Stretches of days, both ends counted. */
export type Days = [from: string, to: string][];
/** What became of something traded. `moved`: a pick its new team traded away again before using it. */
export type Fate = { id?: number; name?: string; days?: Days; moved?: boolean };
export type Scored = Asset & {
  /** Category wins beyond a pickup. Null for a pick not used yet, or someone who never played for them. */
  points: number | null;
  /** What he did for them, or why there's nothing. */
  did: string;
  /** Who a used pick became. */
  became?: { id: number; name: string };
  waiting: boolean;
};
export type Graded = { trade: Trade; sides: { id: number; total: number; got: Scored[] }[]; gap: number; ahead: number | null; waiting: number[]; undone: string | null; undoes: string | null };

const YARD = yard as unknown as Yardstick, EVEN = 1;

/** Adds up the games played on those days and scores them. */
export function score(log: Record<Group, (Line & { date: string })[]> | undefined, days: Days, pos: string[], hitter: boolean): { points: number; did: string } | null {
  const on = (g: Group) => addUp((log?.[g] ?? []).filter((x) => days.some(([a, b]) => x.date >= a && x.date <= b)));
  const parts = ([["hit", "hitting", hitter], ["pit", "pitching", pos.some((p) => p === "SP" || p === "RP")]] as [Side, Group, boolean][]).flatMap(([side, group, counts]) => {
    const l = on(group);
    if (!counts || !(side === "hit" ? l.AB : l.OUTS)) return [];
    const line = Object.fromEntries(SIDES[side].map((c) => [c, cat(l, c) ?? 0]));
    return [{ points: beyondPickup(side, { ...line, AB: l.AB, IP: l.OUTS / 3 }, pos, YARD), did: statLine({ kind: side, line }) }];
  });
  if (!parts.length) return null;
  // A two-way player's halves add up when both help; otherwise he'd only be used for the better one.
  const best = parts.reduce((a, b) => (b.points > a.points ? b : a));
  return parts.length > 1 && parts.every((p) => p.points > 0) ? { points: parts[0].points + parts[1].points, did: parts.map((p) => p.did).join(". ") } : best;
}

const same = (a: Trade, b: Trade) => a.sides.length === 2 && b.sides.length === 2 && a.id !== b.id
  && a.sides.every((s) => { const o = b.sides.find((x) => x.id !== s.id), keys = (x: Asset[]) => x.map((k) => k.key).sort().join(); return !!o && b.sides.some((x) => x.id === s.id) && keys(s.got) === keys(o.got); });

/** Grades every trade. `fate` says what became of each thing, `find` scores a player over some days. */
export function grade(trades: Trade[], fate: (trade: Trade, side: number, a: Asset) => Fate | null, find: (id: number, days: Days) => { points: number; did: string } | null): Graded[] {
  return trades.map((trade) => {
    const mirror = trades.find((t) => same(trade, t)), first = mirror && (trade.at ?? "") < (mirror.at ?? "");
    const sides = trade.sides.map((s) => {
      const got = s.got.map((a): Scored => {
        const f = fate(trade, s.id, a);
        if (a.pick && !f) return { ...a, points: null, did: "Not used yet", waiting: true };
        if (f?.moved) return { ...a, points: null, did: "Traded away again", waiting: false };
        const r = f?.id && f.days?.length ? find(f.id, f.days) : null;
        return { ...a, points: r?.points ?? null, did: r?.did ?? (f?.days?.length ? "Hasn't played for them in the majors" : "Never played for them"), became: a.pick && f?.id ? { id: f.id, name: f.name ?? "" } : undefined, waiting: false };
      });
      return { id: s.id, got, total: got.reduce((t, a) => t + (a.points ?? 0), 0) };
    });
    const order = [...sides].sort((a, b) => b.total - a.total), gap = order.length === 2 ? order[0].total - order[1].total : 0;
    return {
      trade, sides, gap, ahead: gap >= EVEN && !mirror ? order[0].id : null, waiting: sides.filter((s) => s.got.some((a) => a.waiting)).map((s) => s.id),
      undone: mirror && first ? mirror.at : null, undoes: mirror && !first ? mirror.at : null,
    };
  });
}
/** Trades that count: both sides known and not undone. */
export const counts = (g: Graded) => !g.undone && !g.undoes && g.sides.length === 2;
export const played = (g: Graded) => counts(g) && g.sides.some((s) => s.got.some((a) => a.points !== null));

export type Total = { id: number; trades: number; got: number; gave: number };
/** Each team over all its trades: what it got, against what it gave up has done for the teams that got it. */
export function totals(graded: Graded[]): Total[] {
  const out = new Map<number, Total>();
  for (const g of graded.filter(counts)) for (const [i, s] of g.sides.entries()) {
    const t = out.get(s.id) ?? { id: s.id, trades: 0, got: 0, gave: 0 };
    t.trades++; t.got += s.total; t.gave += g.sides[1 - i].total;
    out.set(s.id, t);
  }
  return [...out.values()].sort((a, b) => b.got - b.gave - (a.got - a.gave) || a.id - b.id);
}

/** "+3.4", "-1.0", and never "-0.0". */
export const signed = (x: number) => { const s = (Math.round(x * 10) / 10).toFixed(1); return s === "-0.0" || s === "0.0" ? "0.0" : x > 0 ? `+${s}` : s.replace("-", "\u2212"); };
