import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "JEE Test Series",
    short_name: "JEE Series",
    description: "JEE Main and Advanced test series",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#212121",
    theme_color: "#212121",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
