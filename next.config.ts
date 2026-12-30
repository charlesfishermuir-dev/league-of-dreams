import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The link pictures read these from disk.
  outputFileTracingIncludes: { "/**/opengraph-image*": ["./src/app/fonts/*.ttf", "./public/logos/*", "./public/league-badge.png"], "/schedule/*/*": ["./data/lineups_2026.json"] },
  // Weeks used to live at /schedule?week=12. Keep links people have already shared working.
  redirects: async () => [
    { source: "/schedule", has: [{ type: "query", key: "week", value: "(?<week>\\d+)" }], destination: "/schedule/:week", permanent: false },
  ],
};

export default nextConfig;
