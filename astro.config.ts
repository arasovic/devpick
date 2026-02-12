import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  site: "https://devpick.co",
  output: "static",
  trailingSlash: "never",
  build: {
    format: "file",
  },
  integrations: [
    react(),
    sitemap({
      filter: (page) =>
        !page.includes("/404") &&
        !page.includes("/search-index.json") &&
        !page.includes("/build-info.json") &&
        !page.includes("/og/"),
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
