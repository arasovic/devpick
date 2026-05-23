import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const base = readFileSync("src/layouts/Base.astro", "utf8");
const command = readFileSync("src/components/SearchCommand.tsx", "utf8");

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
