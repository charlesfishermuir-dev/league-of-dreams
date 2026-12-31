// MLB's stats feed as it stood at a moment in the past, for rehearsals.   node time_machine.mjs PORT
// Set the moment with  curl -X POST localhost:PORT/clock/2026-08-19T00:30:00Z
// Schedules and box scores are answered as of that moment. Everything else is passed on as it is today.
import http from "node:http";

const MLB = "https://statsapi.mlb.com/api", kept = new Map();
let clock = new Date();
const load = async (url) => {
  if (!kept.has(url)) kept.set(url, (async () => {
    for (let i = 0; ; i++) {
      try { const r = await fetch(url, { signal: AbortSignal.timeout(20000) }); if (r.ok) return await r.json(); if (r.status === 404) return null; throw new Error(`${r.status}`); }
      catch (e) { if (i === 3) { kept.delete(url); throw e; } await new Promise((ok) => setTimeout(ok, 700 * (i + 1))); }
    }
  })());
  return kept.get(url);
};
const code = () => clock.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "_");
const LIVE = "metaData,timeStamp,gameData,status,abstractGameState,detailedState,startTimeTBD,liveData,linescore,currentInning,currentInningOrdinal,inningState,teams,home,away,runs,boxscore,battingOrder,outs,offense,defense,batter,onDeck,pitcher,id";

// For some games MLB kept no picture of the very end: if its newest one is half an hour old, the game is over.
const over = new Set();
const stamp = (t) => new Date(t.replace(/^(\d{4})(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)$/, "$1-$2-$3T$4:$5:$6Z"));

// A suspended game is listed twice, once for each day. Until it's played on, only the first was there to see.
const known = (games) => games.filter((g) => !(g.resumedFrom && new Date(g.gameDate) > clock && games.some((x) => x !== g && x.gamePk === g.gamePk)));

async function asOf(game) {
  const start = new Date(game.resumedFrom ?? game.gameDate), out = { ...game, status: { ...game.status } };
  const soon = start - clock < 4 * 3600e3;
  const then = soon ? await load(`${MLB}/v1.1/game/${game.gamePk}/feed/live?timecode=${code()}&fields=${LIVE}`) : null;
  if (then?.gameData?.status?.detailedState === "In Progress" && (then.liveData?.linescore?.currentInning ?? 0) >= 9 && game.status.abstractGameState === "Final" && clock - stamp(then.metaData.timeStamp) > 18e5 && clock - start > 2 * 3600e3) { over.add(String(game.gamePk)); return game; }
  over.delete(String(game.gamePk));
  const status = then?.gameData?.status ?? { abstractGameState: "Preview", detailedState: "Scheduled" }, line = then?.liveData?.linescore;
  Object.assign(out.status, { abstractGameState: status.abstractGameState, detailedState: status.detailedState });
  const on = status.abstractGameState !== "Preview";
  out.teams = Object.fromEntries(["home", "away"].map((s) => [s, { ...game.teams[s], score: on ? line?.teams?.[s]?.runs ?? 0 : undefined }]));
  if (game.linescore) out.linescore = on ? { currentInningOrdinal: line?.currentInningOrdinal, inningState: line?.inningState, outs: line?.outs, offense: line?.offense, defense: line?.defense } : {};
  if (game.lineups && ["home", "away"].some((s) => (then?.liveData?.boxscore?.teams?.[s]?.battingOrder?.length ?? 0) < 9)) out.lineups = {};
  return out;
}

http.createServer(async (q, r) => {
  try {
    const set = q.url.match(/^\/clock\/(.+)/);
    if (set) { clock = new Date(decodeURIComponent(set[1])); return r.end(clock.toISOString()); }
    const url = new URL(q.url.replace(/^\/api/, ""), "http://x"), box = url.pathname.match(/^\/v1\/game\/(\d+)\/boxscore$/);
    if (box && !over.has(box[1])) url.searchParams.set("timecode", code());
    // Working out what had happened by then takes each game's start, whether or not the site asks for it.
    const f = url.searchParams.get("fields");
    if (f && url.pathname === "/v1/schedule") url.searchParams.set("fields", `${f},gameDate,resumedFrom`);
    let data = await load(`${MLB}${url.pathname}${url.search}`);
    if (data && url.pathname === "/v1/schedule") data = { ...data, dates: await Promise.all((data.dates ?? []).map(async (d) => ({ ...d, games: await Promise.all(known(d.games).map(asOf)) }))) };
    r.writeHead(data ? 200 : 404, { "content-type": "application/json" });
    r.end(JSON.stringify(data ?? {}));
  } catch (e) { r.writeHead(502); r.end(String(e)); }
}).listen(Number(process.argv[2]), "127.0.0.1");
