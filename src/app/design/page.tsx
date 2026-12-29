import Link from "next/link";
import { Logo, LogoMark, LOGOS } from "@/components/logo";
import { LOOKS } from "./shared";

const ABOUT = {
  wall: "Painted outfield wall. Twenty championship banners hang across the top, and each team has its own painted sign. More titles, bigger sign.",
  broadcast: "Sports TV. Every team is a full-width bar in its own color with a huge name and its title years.",
  program: "Newspaper sports section. White page, big headline, and every season each team has played on one line.",
};
const GROUNDS = [
  { bg: "#0f3d2e", main: "#fff", accent: "#0a2119", tail: "#f2c230" },
  { bg: "#111316", main: "#fff", accent: "#111316", tail: "#e0262e" },
  { bg: "#fff", main: "#111", accent: "#111", tail: "#c8202c" },
];

export default function DesignIndex() {
  return (
    <div style={{ background: "#fff", color: "#111", minHeight: "100vh", padding: "32px 20px 60px" }}>
      <div style={{ maxWidth: 1080, margin: "0 auto" }}>
        <h1 style={{ fontSize: 40, fontWeight: 800, lineHeight: 1.05 }}>Pick a look and a logo</h1>
        <p style={{ marginTop: 12, maxWidth: 620 }}>
          Each look is a working Teams page using our real results. The bar along the bottom switches looks, and lets you try each logo inside each one.
        </p>
        <ol style={{ marginTop: 28, borderTop: "2px solid #111" }}>
          {LOOKS.map((l, i) => (
            <li key={l.key} style={{ borderBottom: "1px solid #bbb" }}>
              <Link href={`/design/${l.key}`} style={{ display: "block", padding: "18px 0" }}>
                <strong style={{ fontSize: 24, textDecoration: "underline" }}>Look {i + 1}: {l.name}</strong>
                <span style={{ display: "block", marginTop: 4 }}>{ABOUT[l.key]}</span>
              </Link>
            </li>
          ))}
        </ol>
        <h2 style={{ fontSize: 28, fontWeight: 800, marginTop: 44 }}>Logos</h2>
        {LOGOS.map((l, i) => (
          <section key={l.key} style={{ marginTop: 20 }}>
            <h3 style={{ fontWeight: 700, marginBottom: 8 }}>Logo {i + 1}: {l.name}</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", border: "1px solid #bbb" }}>
              {GROUNDS.map((g) => {
                const c = { main: g.main, accent: l.key === "script" ? g.tail : g.accent, ground: g.bg };
                return (
                  <div key={g.bg} style={{ background: g.bg, padding: 28, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 20 }}>
                    <div style={{ width: 210 }}><Logo kind={l.key} {...c} /></div>
                    <div style={{ width: 40 }}><LogoMark kind={l.key} {...c} /></div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
