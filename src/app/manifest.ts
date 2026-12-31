import type { MetadataRoute } from "next";

/** Lets the site open full screen from a phone's home screen, like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", start_url: "/", scope: "/", display: "standalone",
    name: "League of Dreams", short_name: "LOD", description: "Live scores, standings and history for the League of Dreams.",
    background_color: "#111316", theme_color: "#111316",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-mask-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
