import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SearchIndexItem } from "../../src/lib/types";
import {
  createSearchIndex,
  createZeroResultTracker,
  searchItems,
} from "../../src/components/search.tsx";
import SearchCommand from "../../src/components/SearchCommand.tsx";

const base = readFileSync("src/layouts/Base.astro", "utf8");
const command = readFileSync("src/components/SearchCommand.tsx", "utf8");
const searchModule = readFileSync("src/components/search.tsx", "utf8");

assert.match(base, /import SearchCommand from "\.\.\/components\/SearchCommand\.tsx";/);
assert.match(base, /const showSearchCommandTrigger = cleanPath !== "\/";/);
assert.match(base, /<SearchCommand client:idle showTrigger=\{showSearchCommandTrigger\} \/>/);
assert.doesNotMatch(base, /<SearchBar client:idle variant="nav" \/>/);

assert.match(command, /showTrigger = true/);
assert.match(command, /\{showTrigger && \(/);
assert.match(command, /useSyncExternalStore\(/);
assert.match(command, /"Ctrl K"/);
const trigger = renderToStaticMarkup(createElement(SearchCommand));
assert.match(trigger, /<kbd[^>]*aria-hidden="true"[^>]*>⌘ K<\/kbd>/);
assert.doesNotMatch(trigger, /aria-label=/);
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
    type: "package",
    name: "date-fns",
    description: "Modern JavaScript date utility library",
    categories: ["Date & Time"],
    slug: "date-fns",
    url: "/pkg/date-fns",
  },
  {
    type: "package",
    name: "dayjs",
    description: "2KB immutable alternative to Moment.js",
    categories: ["Date & Time"],
    slug: "dayjs",
    url: "/pkg/dayjs",
  },
  {
    type: "package",
    name: "formik",
    description: "Build forms in React, without the tears",
    categories: ["Form"],
    slug: "formik",
    url: "/pkg/formik",
  },
  {
    type: "package",
    name: "react-hook-form",
    description: "Performant, flexible and extensible forms library with easy validation",
    categories: ["Form"],
    slug: "react-hook-form",
    url: "/pkg/react-hook-form",
  },
  {
    type: "package",
    name: "next-auth",
    description: "Authentication for Next.js",
    categories: ["Auth"],
    slug: "next-auth",
    url: "/pkg/next-auth",
  },
  {
    type: "package",
    name: "next",
    description: "The React Framework",
    categories: ["Meta Framework"],
    slug: "next",
    url: "/pkg/next",
  },
  {
    type: "package",
    name: "drizzle-orm",
    description: "Drizzle ORM package for SQL databases",
    categories: ["ORM & Database"],
    slug: "drizzle-orm",
    url: "/pkg/drizzle-orm",
  },
  {
    type: "package",
    name: "knex",
    description: "A batteries-included SQL query & schema builder",
    categories: ["ORM & Database"],
    slug: "knex",
    url: "/pkg/knex",
  },
  {
    type: "package",
    name: "gsap",
    description: "Animation library that works with React, Vue and plain JavaScript",
    categories: ["Animation"],
    slug: "gsap",
    url: "/pkg/gsap",
  },
  {
    type: "comparison",
    name: "@radix-ui/themes vs antd",
    slug: "antd-vs-radix-ui-themes",
    url: "/antd-vs-radix-ui-themes",
  },
  { type: "comparison", name: "joi vs yup", slug: "joi-vs-yup", url: "/joi-vs-yup" },
  { type: "comparison", name: "ow vs yup", slug: "ow-vs-yup", url: "/ow-vs-yup" },
  {
    type: "package",
    name: "framer-motion",
    description: "A simple and powerful JavaScript animation library",
    categories: ["Animation"],
    slug: "framer-motion",
    url: "/pkg/framer-motion",
  },
  { type: "comparison", name: "dayjs vs moment", slug: "dayjs-vs-moment", url: "/dayjs-vs-moment" },
  {
    type: "comparison",
    name: "framer-motion vs motion",
    slug: "framer-motion-vs-motion",
    url: "/framer-motion-vs-motion",
  },
  { type: "comparison", name: "react vs vue", slug: "react-vs-vue", url: "/react-vs-vue" },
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
const searchIndex = createSearchIndex(fixture);
const { fuse } = searchIndex;
const firstUrl = (term: string) => searchItems(searchIndex, term)[0]?.url;
const urls = (term: string) => searchItems(searchIndex, term).map((item) => item.url);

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
assert.deepEqual(urls("zod").slice(0, 2), ["/pkg/zod", "/yup-vs-zod"]);
assert.deepEqual(urls("react vue").slice(0, 2), ["/react-vs-vue", "/pkg/gsap"]);
assert.equal(firstUrl("dayjs moment"), "/dayjs-vs-moment");
assert.equal(firstUrl("motion framer-motion"), "/framer-motion-vs-motion");
assert.equal(firstUrl("framer motion"), "/pkg/framer-motion");
assert.equal(firstUrl("date library"), "/pkg/date-fns");
assert.equal(firstUrl("form validation"), "/pkg/react-hook-form");
assert.deepEqual(urls("next.js").slice(0, 2), ["/pkg/next", "/pkg/next-auth"]);
assert.deepEqual(urls("orm").slice(0, 2), ["/pkg/drizzle-orm", "/pkg/knex"]);
assert.ok(urls("moment alternative").includes("/pkg/dayjs"));
assert.equal(firstUrl("reddux"), "/pkg/redux");
assert.deepEqual(urls("qjxkwvpb"), []);
assert.deepEqual(urls("@@"), []);
const mergedHits = searchItems(searchIndex, "zod vs yup");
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
  tracker.record(term, term.trim() ? searchItems(searchIndex, term).length : 0);

const typed = newTracker();
const prefixes = ["qjx", "qjxk", "qjxkw", "qjxkwv", "qjxkwvp", "qjxkwvpb"];
for (const [index, prefix] of prefixes.entries()) {
  assert.equal(searchItems(searchIndex, prefix).length, 0);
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
