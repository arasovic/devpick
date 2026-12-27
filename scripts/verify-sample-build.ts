import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SITE_URL } from "../src/lib/url";

const dist = "dist";
const files = new Set(readdirSync(dist, { recursive: true, encoding: "utf8" }));
const readPage = (page: string) => readFileSync(join(dist, page), "utf8");
const visibleText = (page: string) =>
  readPage(page)
    .replace(/<(script|style)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, " ")
    .replace(/<(?:"[^"]*"|[^>"])+>/g, " ");

assert.ok(readPage("index.html").includes(`<link rel="canonical" href="${SITE_URL}/">`));
assert.match(visibleText("pkg/react-beautiful-dnd.html"), /\bDEPRECATED\b/);
assert.doesNotMatch(visibleText("pkg/prosemirror-state.html"), /\bDEPRECATED\b/);
for (const page of ["pkg/quill.html", "prosemirror-state-vs-quill.html"]) {
  assert.doesNotMatch(visibleText(page), /\b(?:undefined|null|NaN)\b/, page);
}

const broken = new Set<string>();
let links = 0;
for (const page of files) {
  if (!page.endsWith(".html")) continue;
  for (const [, path] of readPage(page).matchAll(/<a\b[^>]*?\shref="\/(?!\/)([^"#?]*)/g)) {
    links++;
    const target = decodeURI(path);
    const candidates = target === "" ? ["index.html"] : [`${target}.html`, target];
    if (!candidates.some((file) => files.has(file) && /\.\w+$/.test(file))) {
      broken.add(`${page}: /${target}`);
    }
  }
}
assert.ok(links > 0, "no internal links found");
assert.deepEqual([...broken], []);
process.stdout.write(`Sample build verified: ${links} internal links\n`);
