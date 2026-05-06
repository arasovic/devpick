import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function includes(path: string, snippets: string[]): void {
  const source = read(path);
  const normalizedSource = source.replace(/\s+/g, " ");
  for (const snippet of snippets) {
    const normalizedSnippet = snippet.replace(/\s+/g, " ");
    assert.ok(
      source.includes(snippet) || normalizedSource.includes(normalizedSnippet),
      `${path} missing ${snippet}`
    );
  }
}

includes("src/pages/[comparison].astro", [
  'import FeedbackWidget from "../components/FeedbackWidget.tsx";',
  "<FeedbackWidget",
  "client:idle",
  "pageSlug={comparison.slug}",
  'pageType="comparison"',
  "pageUrl={pageUrl}",
  'defaultType="inaccuracy"',
]);

includes("src/pages/pkg/[...name].astro", [
  'import FeedbackWidget from "../../components/FeedbackWidget.tsx";',
  "<FeedbackWidget",
  "client:idle",
  "pageSlug={pkg.name}",
  'pageType="package"',
  "pageUrl={pageUrl}",
  'defaultType="inaccuracy"',
]);

includes("src/pages/best/[category].astro", [
  'import FeedbackWidget from "../../components/FeedbackWidget.tsx";',
  "<FeedbackWidget",
  "client:idle",
  "pageSlug={category.slug}",
  'pageType="category"',
  "pageUrl={pageUrl}",
  'defaultType="suggestion"',
]);

includes("src/pages/404.astro", [
  'import FeedbackWidget from "../components/FeedbackWidget.tsx";',
  "const pageUrl = `${siteUrl}${Astro.url.pathname}`;",
  "<FeedbackWidget",
  "client:idle",
  'pageSlug={Astro.url.pathname.replace(/^\\//, "") || "404"}',
  'pageType="not_found"',
  "pageUrl={pageUrl}",
  'defaultType="package_request"',
]);

includes("src/pages/about.astro", [
  'import FeedbackWidget from "../components/FeedbackWidget.tsx";',
  "<FeedbackWidget",
  "client:idle",
  'pageSlug="about"',
  'pageType="general"',
  "pageUrl={pageUrl}",
  'defaultType="suggestion"',
  "Anonymous feedback submissions are stored in Neon and may be forwarded to a private Telegram chat for review. Do not include personal information in feedback messages.",
]);

console.log("feedback page integration tests passed");
