"use client";

/** The last resort, when even the header and menu can't load. It can't rely on the site's own styles. */
export default function GlobalError() {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", background: "#111316", color: "#fff", fontFamily: "system-ui, sans-serif", padding: "18vh 24px" }}>
        <title>League of Dreams</title>
        <h1 style={{ fontSize: "clamp(44px, 10vw, 110px)", fontStyle: "italic", lineHeight: 0.95, margin: 0, textTransform: "uppercase" }}>Rain delay</h1>
        <p style={{ fontSize: 20, maxWidth: "32em" }}>League of Dreams didn&apos;t load. Nothing is lost, and it usually works again within a minute.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ font: "inherit", fontSize: 18, fontWeight: 700, padding: "14px 24px", background: "#fff", color: "#111316", border: 0, cursor: "pointer" }}>Try again</button>
      </body>
    </html>
  );
}
