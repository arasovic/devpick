import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const searchBar = readFileSync("src/components/SearchBar.tsx", "utf8");

assert.match(searchBar, /placeholder="Search packages, categories, comparisons\.\.\."/);
assert.doesNotMatch(searchBar, /Loading search index/);
