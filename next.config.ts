import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Weeks used to live at /schedule?week=12. Keep links people have already shared working.
  redirects: async () => [
    { source: "/schedule", has: [{ type: "query", key: "week", value: "(?<week>\\d+)" }], destination: "/schedule/:week", permanent: false },
  ],
};

export default nextConfig;
