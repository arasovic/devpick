import assert from "node:assert/strict";
import {
  buildSourceSpans,
  MAX_SOURCE_SPAN_CHARS,
  resolveSourceSpans,
  SPAN_ALGORITHM_VERSION,
} from "../lib/source-spans";
import type { GroundingSource } from "../lib/package-grounding";

assert.equal(SPAN_ALGORITHM_VERSION, "v1");
assert.equal(MAX_SOURCE_SPAN_CHARS, 1_600);

const source: GroundingSource = {
  packageName: "tool",
  kind: "npm_readme",
  text: "# Tool\n\nPurpose paragraph.\n\n## API\n\n- `createTool()` creates a tool.\n- `close()` releases it.",
  hash: "source-hash",
};

const first = buildSourceSpans(source);
const second = buildSourceSpans(source);
assert.deepEqual(first, second);
assert.ok(first.length >= 3);
assert.ok(first.every((span) => span.text.length <= MAX_SOURCE_SPAN_CHARS));
assert.ok(first.every((span, index) => span.ordinal === index));
assert.ok(first.every((span) => /^span-\d{4}-[a-f0-9]{12}$/u.test(span.id)));
assert.deepEqual(resolveSourceSpans(first, [first[1]!.id]), {
  valid: true,
  spans: [first[1]],
});
assert.deepEqual(resolveSourceSpans(first, ["span-9999-deadbeefdead"]), {
  valid: false,
  missingIds: ["span-9999-deadbeefdead"],
});
assert.deepEqual(
  resolveSourceSpans(first, [first[0]!.id, first[0]!.id]),
  { valid: false, missingIds: [first[0]!.id] }
);
assert.deepEqual(resolveSourceSpans(first, []), { valid: true, spans: [] });

const fenced: GroundingSource = {
  packageName: "tool",
  kind: "npm_readme",
  text: "# Tool\n\n```ts\nconst x = 1;\n\nconst y = 2;\n```\n\nUsage follows.",
  hash: "source-hash",
};
const fencedSpans = buildSourceSpans(fenced);
assert.ok(fencedSpans.length >= 3);
const codeSpan = fencedSpans.find((span) => span.text.startsWith("```ts"))!;
assert.equal(codeSpan.text, "```ts\nconst x = 1;\n\nconst y = 2;\n```");
assert.ok(fencedSpans.find((span) => span.text === "Usage follows."));
assert.ok(fencedSpans.find((span) => span.text === "# Tool"));

const oversizedLines = Array.from({ length: 10 }, (_, index) => `line-${index} ` + "x".repeat(340));
const oversized: GroundingSource = {
  packageName: "tool",
  kind: "npm_readme",
  text: oversizedLines.join("\n"),
  hash: "source-hash",
};
const oversizedSpans = buildSourceSpans(oversized);
assert.ok(oversizedSpans.length >= 2);
assert.ok(oversizedSpans.every((span) => span.text.length <= MAX_SOURCE_SPAN_CHARS));
assert.ok(oversizedSpans.every((span, index) => span.ordinal === index));
assert.ok(oversizedSpans.every((span) => span.ordinal >= 0));
const joinedOversized = oversizedSpans.map((span) => span.text).join("\n");
for (const line of oversizedLines) {
  assert.ok(joinedOversized.includes(line));
}

const empty: GroundingSource = {
  packageName: "tool",
  kind: "npm_readme",
  text: "",
  hash: "source-hash",
};
assert.deepEqual(buildSourceSpans(empty), []);
