import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SearchIndexItem } from "../../src/lib/types";
import {
  createSearchFuse,
  createZeroResultTracker,
  searchItems,
} from "../../src/components/search.tsx";

const base = readFileSync("src/layouts/Base.astro", "utf8");
const command = readFileSync("src/components/SearchCommand.tsx", "utf8");
const searchModule = readFileSync("src/components/search.tsx", "utf8");

assert.match(base, /import SearchCommand from "\.\.\/components\/SearchCommand\.tsx";/);
assert.match(base, /const showSearchCommandTrigger = cleanPath !== "\/";/);
assert.match(base, /<SearchCommand client:idle showTrigger=\{showSearchCommandTrigger\} \/>/);
assert.doesNotMatch(base, /<SearchBar client:idle variant="nav" \/>/);

assert.match(command, /showTrigger = true/);
assert.match(command, /\{showTrigger && \(/);
assert.match(command, /<kbd className=/);
assert.match(command, /⌘ K/);
assert.match(command, /aria-keyshortcuts="Meta\+K Control\+K"/);
assert.match(command, /role="dialog"/);
assert.match(command, /aria-modal="true"/);
assert.match(command, /e\.key\.toLowerCase\(\) === "k"/);
assert.match(command, /e\.metaKey \|\| e\.ctrlKey/);
assert.doesNotMatch(
  command,
  /className="group flex h-8 items-center gap-2 border border-rule-strong/
);
assert.match(command, /className="h-4 w-4 -translate-y-0\.5"/);
assert.match(command, /border-b border-transparent/);
assert.match(command, /dark:bg-coal\/85/);
assert.match(command, /bg-ink\/20/);
assert.match(command, /bg-lab dark:bg-coal/);
assert.match(command, /text-ink dark:text-bone/);
assert.doesNotMatch(
  command,
  /className="fixed inset-0 z-50 bg-coal\/85 px-4 pt-\[12vh\] text-bone"/
);

assert.match(command, /if \(e\.button !== 0\) return;/);
assert.match(command, /ref=\{listRef\}/);
assert.match(
  command,
  /listRef\.current\.children\[activeIndex\][\s\S]*?scrollIntoView\(\{ block: "nearest" \}\)/
);
assert.match(command, /ref=\{dialogRef\}/);
assert.match(command, / !== "Tab" \|\| !open/);
assert.match(command, /!dialog\.contains\(document\.activeElement\)/);
assert.match(command, /\(e\.shiftKey \? last : first\)\.focus\(\)/);
const statusRegion = command.slice(
  command.indexOf('role="status"'),
  command.indexOf("Type a package")
);
assert.match(statusRegion, /Search unavailable/);
assert.match(statusRegion, /No results/);
assert.doesNotMatch(command, /&& \(\s*<div role="status"/);

assert.match(searchModule, /useEffect\(\(\) => \(\) => zeroResults\.flush\(\), \[zeroResults\]\)/);
assert.match(command, /const closePalette = useCallback\(\(\) => \{\s*flushZeroResults\(\);/);

const fixture: SearchIndexItem[] = [
  {
    type: "package",
    name: "redux",
    description: "Predictable state container for JavaScript apps",
    slug: "redux",
    url: "/pkg/redux",
  },
  {
    type: "package",
    name: "zustand",
    description: "Bear necessities for state management in React",
    slug: "zustand",
    url: "/pkg/zustand",
  },
  {
    type: "package",
    name: "zod",
    description: "TypeScript-first schema declaration and validation library",
    slug: "zod",
    url: "/pkg/zod",
  },
  {
    type: "package",
    name: "yup",
    description: "Dead simple Object schema validation",
    slug: "yup",
    url: "/pkg/yup",
  },
  {
    type: "comparison",
    name: "@radix-ui/themes vs antd",
    slug: "antd-vs-radix-ui-themes",
    url: "/antd-vs-radix-ui-themes",
  },
  { type: "comparison", name: "joi vs yup", slug: "joi-vs-yup", url: "/joi-vs-yup" },
  { type: "comparison", name: "ow vs yup", slug: "ow-vs-yup", url: "/ow-vs-yup" },
  { type: "comparison", name: "yup vs zod", slug: "yup-vs-zod", url: "/yup-vs-zod" },
  {
    type: "comparison",
    name: "recoil vs zustand",
    slug: "recoil-vs-zustand",
    url: "/recoil-vs-zustand",
  },
  {
    type: "comparison",
    name: "redux vs zustand",
    slug: "redux-vs-zustand",
    url: "/redux-vs-zustand",
  },
];
const fuse = createSearchFuse(fixture);
const firstUrl = (term: string) => searchItems(fuse, term)[0]?.url;

assert.equal(typeof fuse.search("zod")[0]?.score, "number");
assert.equal(fuse.search("zustand vs redux").length, 0);
assert.notEqual(fuse.search("zod vs yup")[0]?.item.url, "/yup-vs-zod");
assert.equal(firstUrl("zustand vs redux"), "/redux-vs-zustand");
assert.equal(firstUrl("redux vs zustand"), "/redux-vs-zustand");
assert.equal(firstUrl("zod vs yup"), "/yup-vs-zod");
assert.equal(firstUrl("Zod  VS.  yup"), "/yup-vs-zod");
assert.equal(firstUrl("yup  VS.  zod"), "/yup-vs-zod");
assert.equal(firstUrl("antd vs @radix-ui/themes"), "/antd-vs-radix-ui-themes");
assert.equal(firstUrl("@radix-ui/themes vs antd"), "/antd-vs-radix-ui-themes");
assert.deepEqual(
  searchItems(fuse, "zod"),
  fuse.search("zod", { limit: 8 }).map((hit) => hit.item)
);
const mergedHits = searchItems(fuse, "zod vs yup");
assert.ok(mergedHits.length <= 8);
assert.equal(new Set(mergedHits).size, mergedHits.length);

let clockNow = 0;
let nextTimerId = 0;
const pendingTimers = new Map<number, { at: number; run: () => void }>();
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
globalThis.setTimeout = ((run: () => void, ms = 0) => {
  pendingTimers.set(++nextTimerId, { at: clockNow + ms, run });
  return nextTimerId;
}) as unknown as typeof setTimeout;
globalThis.clearTimeout = ((id?: number) => {
  if (id !== undefined) pendingTimers.delete(id);
}) as unknown as typeof clearTimeout;
const advance = (ms: number) => {
  const end = clockNow + ms;
  for (;;) {
    const [due] = [...pendingTimers]
      .filter(([, timer]) => timer.at <= end)
      .sort((a, b) => a[1].at - b[1].at);
    if (!due) break;
    pendingTimers.delete(due[0]);
    clockNow = due[1].at;
    due[1].run();
  }
  clockNow = end;
};
const newTracker = () => {
  const sent: string[] = [];
  return { sent, tracker: createZeroResultTracker((term) => sent.push(term)) };
};
const record = (tracker: ReturnType<typeof createZeroResultTracker>, term: string) =>
  tracker.record(term, term.trim() ? searchItems(fuse, term).length : 0);

const typed = newTracker();
const prefixes = ["qjx", "qjxk", "qjxkw", "qjxkwv", "qjxkwvp", "qjxkwvpb"];
for (const [index, prefix] of prefixes.entries()) {
  assert.equal(searchItems(fuse, prefix).length, 0);
  if (index > 0) advance(index % 2 ? 200 : 300);
  record(typed.tracker, prefix);
}
advance(999);
assert.deepEqual(typed.sent, []);
advance(1);
assert.deepEqual(typed.sent, ["qjxkwvpb"]);
advance(10_000);
assert.deepEqual(typed.sent, ["qjxkwvpb"]);

const closed = newTracker();
record(closed.tracker, "qjxkwvpb");
advance(100);
closed.tracker.flush();
closed.tracker.flush();
assert.deepEqual(closed.sent, ["qjxkwvpb"]);
advance(10_000);
assert.deepEqual(closed.sent, ["qjxkwvpb"]);
record(closed.tracker, "qjxkwvpb");
advance(10_000);
assert.deepEqual(closed.sent, ["qjxkwvpb"]);
record(closed.tracker, "qjxk");
advance(100);
closed.tracker.flush();
record(closed.tracker, "");
advance(10_000);
assert.deepEqual(closed.sent, ["qjxkwvpb", "qjxk"]);

const resolved = newTracker();
record(resolved.tracker, "qjxkwvpb");
advance(500);
record(resolved.tracker, "zod");
resolved.tracker.flush();
advance(10_000);
record(resolved.tracker, "qjx");
advance(500);
record(resolved.tracker, "");
resolved.tracker.flush();
advance(10_000);
assert.deepEqual(resolved.sent, []);

globalThis.setTimeout = realSetTimeout;
globalThis.clearTimeout = realClearTimeout;
