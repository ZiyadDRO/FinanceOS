import type { MetadataRoute } from "next";

/** Lets a browser install FinanceOS as an app, with its own window and icon. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FinanceOS", short_name: "FinanceOS", description: "Your money, on your own computer.",
    start_url: "/", display: "standalone", background_color: "#f4f5f7", theme_color: "#f4f5f7",
    icons: [
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
