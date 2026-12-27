import "dotenv/config";
import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SITE_URL } from "./src/lib/url";

const sitemapDatesPath = join(import.meta.dirname, "sitemap-dates.json");
const sitemapDates: Record<string, string> = existsSync(sitemapDatesPath)
  ? JSON.parse(readFileSync(sitemapDatesPath, "utf-8"))
  : {};

export default defineConfig({
  site: SITE_URL,
  output: "static",
  trailingSlash: "never",
  compressHTML: true,
  build: {
    format: "file",
  },
  integrations: [
    react(),
    sitemap({
      filter: (page) =>
        !page.includes("/404") && !page.includes("/search-index.json") && !page.includes("/og/"),
      serialize(item) {
        const path = new URL(item.url).pathname;
        const realDate = sitemapDates[path];
        return {
          ...item,
          lastmod: realDate || new Date().toISOString().split("T")[0],
        };
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
    build: {
      cssTarget: ["chrome111", "edge111", "firefox114", "safari16.4", "ios16.4"],
    },
  },
});
