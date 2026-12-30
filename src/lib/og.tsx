/* eslint-disable @next/next/no-img-element -- these are drawn into a picture, not a page */
import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { width } from "./fit";
import { loadHistory } from "./history";
import { initials, leagueView, type Look } from "./teams";

// The pictures shown when someone pastes a link into a text or group chat.
export const size = { width: 1200, height: 630 };
export const contentType = "image/jpeg";
// Each folder is spelled out so the build only packs these files, not the whole project.
const fontFile = () => readFile(path.join(process.cwd(), "src/app/fonts/BarlowCondensed-ExtraBoldItalic.ttf"));
const badgeFile = () => readFile(path.join(process.cwd(), "public/league-badge.png"));
const logoFile = (logo: string) => readFile(path.join(process.cwd(), "public/logos", path.basename(logo)));
const BLACK = "#111316";

/** Draws a card. Sent as a JPEG because some chat apps skip pictures that are too heavy. */
export async function card(body: React.ReactElement) {
  const font = await fontFile(); // OFL-licensed
  const png = await new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", background: BLACK, color: "#fff", fontFamily: "Barlow", textTransform: "uppercase", lineHeight: 0.9 }}>{body}</div>,
    { ...size, fonts: [{ name: "Barlow", data: font, weight: 800, style: "normal" }] },
  ).arrayBuffer();
  const jpg = await sharp(Buffer.from(png)).jpeg({ quality: 86, chromaSubsampling: "4:4:4" }).toBuffer();
  return new Response(new Uint8Array(jpg), { headers: { "content-type": contentType, "cache-control": "public, max-age=0, s-maxage=600, stale-while-revalidate=86400" } });
}

/** The largest size, up to `max`, at which the text wraps inside w by h without splitting a word. */
export function fill(text: string, w: number, h: number, max: number): number {
  for (let s = max; s > 24; s -= 2) {
    let lines = 1, x = 0, ok = true;
    for (const word of text.split(/\s+/)) {
      const n = (width(word) + 0.06) * s;
      if (n > w) { ok = false; break; }
      if (x && x + 0.2 * s + n > w) { lines++; x = n; } else x += (x ? 0.2 * s : 0) + n;
    }
    if (ok && lines * s * 0.9 <= h) return s;
  }
  return 24;
}

/** A team's logo cropped to exactly w by h, the way the site crops it. */
async function Pic({ look, name, w, h }: { look: Look; name: string; w: number; h: number }) {
  const box = { display: "flex", width: w, height: h, alignItems: "center", justifyContent: "center" } as const;
  if (!look.logo) return <div style={{ ...box, backgroundColor: look.color, backgroundImage: "linear-gradient(rgba(0,0,0,.24), rgba(0,0,0,.24))", color: look.ink, fontSize: 170 }}>{initials(name)}</div>;
  const raw = sharp(await logoFile(look.logo)), pad = look.whole ? 0.1 : 0;
  const iw = Math.round(w * (1 - 2 * pad)), ih = Math.round(h * (1 - 2 * pad));
  let img: Buffer;
  if (look.whole) img = await raw.resize(iw, ih, { fit: "inside" }).png().toBuffer();
  else {
    const m = await raw.metadata(), k = Math.max(w / m.width!, h / m.height!), [px, py] = look.pos.split(" ").map((v) => parseFloat(v) / 100);
    const W = Math.max(w, Math.round(m.width! * k)), H = Math.max(h, Math.round(m.height! * k));
    img = await raw.resize(W, H, { fit: "fill" }).extract({ left: Math.round((W - w) * px), top: Math.round((H - h) * py), width: w, height: h }).png().toBuffer();
  }
  const { width: rw, height: rh } = await sharp(img).metadata();
  return <div style={{ ...box, background: look.whole ?? look.color }}><img src={`data:image/png;base64,${img.toString("base64")}`} width={rw} height={rh} alt="" /></div>;
}

const Badge = async ({ w }: { w: number }) =>
  <img src={`data:image/png;base64,${(await badgeFile()).toString("base64")}`} width={w} height={Math.round((w * 244) / 496)} alt="" />;

/** A page's name, over the twelve teams' colors. */
export async function titleCard(title: string, over = "League of Dreams") {
  const teams = leagueView(await loadHistory()).active;
  return card(
    <div style={{ display: "flex", flexDirection: "column", width: "100%" }}>
      <div style={{ display: "flex", alignItems: "center", padding: "44px 56px 0", fontSize: 54 }}>{await Badge({ w: 146 })}<div style={{ marginLeft: 26 }}>{over}</div></div>
      <div style={{ display: "flex", flex: 1, alignItems: "center", padding: "0 56px", fontSize: fill(title, 1080, 330, 300) }}>{title}</div>
      <div style={{ display: "flex", height: 100 }}>{teams.map((t) => <div key={t.slug} style={{ flex: 1, background: t.color }} />)}</div>
    </div>,
  );
}

/** One team filling the card: its logo, its name, a line over it, a line under it, and its championship flags. */
export async function teamCard({ look, name, over, under, flags = [] }: { look: Look; name: string; over?: string; under: string; flags?: number[] }) {
  const big = over ? 150 : 0, shown = flags.slice(-6);
  return card(
    <div style={{ display: "flex", width: "100%", position: "relative", color: look.ink }}>
      {await Pic({ look, name, w: 560, h: 630 })}
      <div style={{ position: "absolute", top: 0, left: 472, width: 728, height: 630, background: look.color, clipPath: "polygon(88px 0px, 728px 0px, 728px 630px, 0px 630px)" }} />
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", width: 640, padding: "0 44px 0 20px" }}>
        {over && <div style={{ display: "flex", fontSize: fill(over, 570, big, 130), marginBottom: 22, color: look.trim }}>{over}</div>}
        <div style={{ display: "flex", flexWrap: "wrap", fontSize: fill(name, 570, over ? 270 : 340, 150) }}>{name}</div>
        <div style={{ display: "flex", fontSize: 46, marginTop: 24 }}>{under}</div>
        {shown.length > 0 && <div style={{ display: "flex", marginTop: 30, marginLeft: 8 }}>{shown.map((y) => <div key={y} style={{ display: "flex", background: look.ink, color: look.color, fontSize: 42, padding: "8px 12px", marginRight: 8, transform: "skewX(-8deg)" }}>{String(y)}</div>)}</div>}
      </div>
    </div>,
  );
}

type Side = { look: Look; teamName: string; manager: string; wins: number | null };
/** Two managers in their colors, split on a slant, with the score between them. */
export async function rivalCard(a: Side, b: Side, line: string) {
  const H = 510, row = { position: "absolute", top: 0, height: H, display: "flex" } as const;
  // Colors first, then words on top, so nothing with words in it has to be cut on a slant.
  const words = (p: Side, right: boolean) => (
    <div style={{ ...row, left: right ? 622 : 306, width: 272, flexDirection: "column", justifyContent: "center", alignItems: right ? "flex-end" : "flex-start", color: p.look.ink }}>
      {p.wins !== null && <div style={{ display: "flex", fontSize: 260, lineHeight: 0.85 }}>{String(p.wins)}</div>}
      <div style={{ display: "flex", fontSize: fill(p.manager, 256, 150, 80), marginTop: 18, textAlign: right ? "right" : "left" }}>{p.manager}</div>
    </div>
  );
  return card(
    <div style={{ display: "flex", width: "100%", position: "relative" }}>
      <div style={{ ...row, left: 0 }}>{await Pic({ look: a.look, name: a.teamName, w: 300, h: H })}</div>
      <div style={{ ...row, left: 900 }}>{await Pic({ look: b.look, name: b.teamName, w: 300, h: H })}</div>
      <div style={{ ...row, left: 256, width: 366, background: a.look.color, clipPath: "polygon(44px 0px, 366px 0px, 366px 510px, 0px 510px)" }} />
      <div style={{ ...row, left: 578, width: 366, background: b.look.color, clipPath: "polygon(44px 0px, 366px 0px, 322px 510px, 0px 510px)" }} />
      {words(a, false)}{words(b, true)}
      <div style={{ position: "absolute", left: 0, bottom: 0, display: "flex", width: 1200, height: 120, alignItems: "center", padding: "0 40px", background: "#fff", color: BLACK, fontSize: fill(line, 1110, 60, 62) }}>{line}</div>
    </div>,
  );
}

type Game = { a: { look: Look; name: string }; b: { look: Look; name: string }; score: string | null };
/** A week's matchups, each in its two teams' colors. */
export async function weekCard(title: string, year: number, games: Game[]) {
  const h = Math.min(105, 630 / Math.max(games.length, 1)), side = (t: Game["a"], right: boolean) => (
    <div style={{ display: "flex", flex: 1, height: h, alignItems: "center", justifyContent: right ? "flex-end" : "flex-start", padding: "0 18px", background: t.look.color, color: t.look.ink, fontSize: fill(t.name, 270, h - 20, 42), textAlign: right ? "right" : "left" }}>{t.name}</div>
  );
  return card(
    <div style={{ display: "flex", width: "100%" }}>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 420, padding: "44px 20px 44px 48px" }}>
        {await Badge({ w: 146 })}
        <div style={{ display: "flex", flexWrap: "wrap", fontSize: fill(title, 345, 360, 190) }}>{title}</div>
        <div style={{ display: "flex", fontSize: 60 }}>{String(year)}</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", width: 780 }}>
        {games.map((g, i) => (
          <div key={i} style={{ display: "flex", height: h, borderBottom: i < games.length - 1 ? `4px solid ${BLACK}` : "none" }}>
            {side(g.a, false)}
            <div style={{ display: "flex", width: 150, height: h, alignItems: "center", justifyContent: "center", background: BLACK, fontSize: 46 }}>{g.score ?? "vs"}</div>
            {side(g.b, true)}
          </div>
        ))}
      </div>
    </div>,
  );
}
