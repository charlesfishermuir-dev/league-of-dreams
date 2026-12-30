import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { loadHistory } from "@/lib/history";
import { leagueView } from "@/lib/teams";

// The picture shown when someone shares the site in a text or group chat.
export const alt = "League of Dreams, fantasy baseball since 2007";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const revalidate = 3600;

export default async function OpenGraphImage() {
  const [font, mark, h] = await Promise.all([
    readFile(path.join(process.cwd(), "src/app/fonts/BarlowCondensed-ExtraBoldItalic.ttf")), // OFL-licensed
    readFile(path.join(process.cwd(), "public/league-badge.png")),
    loadHistory(),
  ]);
  const teams = leagueView(h).active;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#111316", color: "#fff", fontFamily: "Barlow" }}>
        <div style={{ display: "flex", flex: 1, alignItems: "center", padding: "0 52px" }}>
          <img src={`data:image/png;base64,${mark.toString("base64")}`} width={447} height={220} alt="" />
          <div style={{ display: "flex", flexDirection: "column", marginLeft: 48, fontSize: 164, lineHeight: 0.86 }}>
            <div>LEAGUE OF</div><div>DREAMS</div>
          </div>
        </div>
        <div style={{ display: "flex", height: 112 }}>
          {teams.map((t) => <div key={t.slug} style={{ flex: 1, background: t.color }} />)}
        </div>
      </div>
    ),
    { ...size, fonts: [{ name: "Barlow", data: font, weight: 800, style: "normal" }] },
  );
}
