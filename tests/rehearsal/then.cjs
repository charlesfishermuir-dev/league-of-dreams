// Loaded into the site for a rehearsal: its clock stands at REHEARSAL_NOW (an ISO time, or a file holding one) and MLB is the time machine.
const fs = require("node:fs"), at = process.env.REHEARSAL_NOW, Real = Date;
const parse = Real.parse.bind(Real), now = () => parse(at.startsWith("/") ? fs.readFileSync(at, "utf8").trim() : at);
globalThis.Date = new Proxy(Real, {
  construct: (T, args, as) => Reflect.construct(T, args.length ? args : [now()], as),
  apply: () => new Real(now()).toString(),
  get: (T, key) => (key === "now" ? now : Reflect.get(T, key)),
});
const real = globalThis.fetch;
globalThis.fetch = (input, init) => real(typeof input === "string" || input instanceof URL ? String(input).replace("https://statsapi.mlb.com", process.env.REHEARSAL_MLB) : input, init);
