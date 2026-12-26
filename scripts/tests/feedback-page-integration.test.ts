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
  'defaultType="inaccuracy"',
]);

includes("src/pages/pkg/[...name].astro", [
  'import FeedbackWidget from "../../components/FeedbackWidget.tsx";',
  "<FeedbackWidget",
  "client:idle",
  "pageSlug={pkg.name}",
  'pageType="package"',
  'defaultType="inaccuracy"',
]);

includes("src/pages/best/[category].astro", [
  'import FeedbackWidget from "../../components/FeedbackWidget.tsx";',
  "<FeedbackWidget",
  "client:idle",
  "pageSlug={category.slug}",
  'pageType="category"',
  'defaultType="suggestion"',
]);

includes("src/pages/404.astro", [
  'import FeedbackWidget from "../components/FeedbackWidget.tsx";',
  "<FeedbackWidget",
  "client:idle",
  'pageType="not_found"',
  'defaultType="package_request"',
]);

includes("src/pages/about.astro", [
  'import FeedbackWidget from "../components/FeedbackWidget.tsx";',
  "<FeedbackWidget",
  "client:idle",
  'pageSlug="about"',
  'pageType="general"',
  'defaultType="suggestion"',
  "Feedback is stored in Neon with the page address and a keyed hash of your IP address, which limits repeated messages. The message and the page address may be forwarded to a private Telegram chat for review. Do not include personal information in searches or feedback.",
]);

for (const path of [
  "src/pages/[comparison].astro",
  "src/pages/pkg/[...name].astro",
  "src/pages/best/[category].astro",
  "src/pages/404.astro",
  "src/pages/about.astro",
]) {
  assert.doesNotMatch(read(path), /pageUrl=\{/, `${path} must not pass a build-time pageUrl`);
}
assert.doesNotMatch(read("src/pages/404.astro"), /pageSlug=/);
includes("src/components/FeedbackWidget.tsx", [
  "const { origin, pathname } = window.location;",
  "page_slug: pageSlug ?? currentPageSlug(pathname)",
]);

console.log("feedback page integration tests passed");
