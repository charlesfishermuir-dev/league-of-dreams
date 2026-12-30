// The rules of moving players around a lineup, with no database or page code, so they can be tested alone
// (tests/lineup.test.ts). The database checks every move again when it's saved.

export type Spot = { id: number; name: string; slot: string; fits: string[]; locked: boolean; il: boolean; plays: Plays };
/** Is he expected to play that day? "yes" is confirmed by his club, "no" means he can't help. */
export type Plays = "yes" | "likely" | "no";
export type Places = Record<string, number | null>;
export type Change = Record<number, string>;
export type Choice = { to: string; other: number | null; change: Change };

export const resting = (slot: string) => slot === "BN" || slot === "IL";
const RANK: Record<Plays, number> = { yes: 0, likely: 1, no: 2 };

export const apply = <T extends Spot>(spots: T[], change: Change): T[] => spots.map((s) => (change[s.id] ? { ...s, slot: change[s.id] } : s));
const open = (spots: Spot[], places: Places, slot: string) => places[slot] == null || spots.filter((s) => s.slot === slot).length < places[slot];

/** Everything one player can do: trade places with a teammate, take an open spot, sit down, or go to the injured list. */
export function choices(spots: Spot[], places: Places, id: number): Choice[] {
  const me = spots.find((s) => s.id === id);
  if (!me || me.locked) return [];
  const swaps: Choice[] = [], moves: Choice[] = [];
  for (const to of me.fits) {
    if (to === me.slot) continue;
    if (open(spots, places, to)) moves.push({ to, other: null, change: { [id]: to } });
    if (resting(to)) continue;
    for (const o of spots) {
      if (o.slot !== to || o.locked) continue;
      // Coming off the injured list, he sends the other player to the bench.
      const back = me.slot === "IL" ? "BN" : me.slot;
      if (o.fits.includes(back)) swaps.push({ to, other: o.id, change: { [id]: to, [o.id]: back } });
    }
  }
  if (!resting(me.slot)) {
    for (const o of spots) {
      if (!resting(o.slot) || o.locked || (o.slot === "IL" && o.il) || !o.fits.includes(me.slot)) continue;
      swaps.push({ to: "BN", other: o.id, change: { [id]: "BN", [o.id]: me.slot } });
    }
  }
  const rank = (c: Choice) => (c.other ? RANK[spots.find((s) => s.id === c.other)!.plays] : 0);
  // From the starting lineup, the best replacement comes first. From the bench, the starter who can help least does.
  swaps.sort((a, b) => (resting(me.slot) ? rank(b) - rank(a) : Number(b.to === "BN") - Number(a.to === "BN") || rank(a) - rank(b)));
  return [...moves.filter((m) => !resting(m.to)), ...swaps, ...moves.filter((m) => resting(m.to))];
}

export type Problem = { slot: string; who: number | null; fix: number };
/** Starting spots that won't score today although someone on the bench could. Each bench player is offered once. */
export function problems(spots: Spot[], places: Places): Problem[] {
  const used = new Set<number>(), found: Problem[] = [];
  const bench = spots.filter((s) => s.slot === "BN" && !s.locked && !s.il && s.plays !== "no").sort((a, b) => RANK[a.plays] - RANK[b.plays]);
  const look = (slot: string, who: number | null) => {
    const b = bench.find((x) => !used.has(x.id) && x.fits.includes(slot));
    if (b) { used.add(b.id); found.push({ slot, who, fix: b.id }); }
  };
  for (const [slot, n] of Object.entries(places)) {
    if (resting(slot) || n == null) continue;
    const here = spots.filter((s) => s.slot === slot);
    for (const s of here) if (!s.locked && (s.plays === "no" || s.il)) look(slot, s.id);
    for (let i = here.length; i < n; i++) look(slot, null);
  }
  return found;
}

/** Who can take an open spot: the bench, surest to play first. */
export const takers = <T extends Spot>(spots: T[], slot: string): T[] =>
  spots.filter((s) => s.slot === "BN" && !s.locked && s.fits.includes(slot)).sort((a, b) => Number(a.il) - Number(b.il) || RANK[a.plays] - RANK[b.plays]);

/**
 * Fills as many open spots as the bench can. Players are taken in the order given within each kind (sure to play,
 * likely, not), and someone just placed may shift to another open spot to make room. Starters already set stay put.
 */
export function fill(spots: Spot[], places: Places): Change {
  const seats = Object.entries(places).flatMap(([slot, n]) => (resting(slot) || n == null ? [] : Array<string>(Math.max(0, n - spots.filter((s) => s.slot === slot).length)).fill(slot)));
  const sitting: (Spot | null)[] = seats.map(() => null);
  const seat = (p: Spot, tried: Set<number>): boolean => seats.some((slot, i) => {
    if (tried.has(i) || !p.fits.includes(slot)) return false;
    tried.add(i);
    const there = sitting[i];
    if (there && !seat(there, tried)) return false;
    sitting[i] = p;
    return true;
  });
  for (const p of spots.filter((s) => s.slot === "BN" && !s.locked && !s.il).sort((a, b) => RANK[a.plays] - RANK[b.plays])) seat(p, new Set());
  return Object.fromEntries(sitting.flatMap((p, i) => (p ? [[p.id, seats[i]]] : [])));
}
